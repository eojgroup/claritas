import { fetchWithTimeout, LlmConfigurationError, LlmProviderError, type LlmClient, type LlmStructuredRequest, type LlmStructuredResponse } from "./llm";
import { isIP } from "node:net";

/** Inference stays inside the deployment; external inference has no fallback. */
export function privateInferenceURL(value: string | undefined): string {
  if (!value) throw new LlmConfigurationError("A private inference service URL is required.");
  const url = new URL(value);
  const host = url.hostname;
  const privateIPv4 = isIP(host) === 4 && (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host));
  const internal = host === "localhost" || host === "[::1]" || privateIPv4
    || /^[a-z][a-z0-9-]*$/.test(host) || host.endsWith(".svc") || host.endsWith(".svc.cluster.local");
  if (!["http:", "https:"].includes(url.protocol) || !internal || url.username || url.password || url.search || url.hash || url.pathname !== "/") {
    throw new LlmConfigurationError("Inference URL must identify a private service origin without credentials or query parameters.");
  }
  return url.origin;
}

async function localJSON(url: string, body?: unknown, timeout = 90_000): Promise<any> {
  let response: Response;
  try {
    response = await fetchWithTimeout(url, { method: body == null ? "GET" : "POST", redirect: "error",
      headers: { "Content-Type": "application/json" }, ...(body == null ? {} : { body: JSON.stringify(body) }) }, timeout);
  } catch { throw new LlmProviderError("Self-hosted inference is unreachable or timed out.", 503); }
  if (!response.ok) throw new LlmProviderError(`Self-hosted inference returned HTTP ${response.status}.`, response.status);
  try { return await response.json(); } catch { throw new LlmProviderError("Self-hosted inference returned invalid JSON."); }
}

export class LocalBriefingClient implements LlmClient {
  private readonly baseURL: string;
  private readonly model: string;
  constructor() {
    this.baseURL = privateInferenceURL(process.env.LOCAL_LLM_URL);
    this.model = process.env.LOCAL_LLM_MODEL?.trim() || "qwen3:4b";
  }
  async generateStructured<T>(request: LlmStructuredRequest): Promise<LlmStructuredResponse<T>> {
    const response = await localJSON(`${this.baseURL}/api/chat`, {
      model: this.model, stream: false, think: false, format: request.schema,
      messages: [{ role: "system", content: request.system }, { role: "user", content: request.prompt }],
      options: { temperature: 0, num_predict: Math.min(request.maxOutputTokens ?? 4096, 4096), num_ctx: 16384 },
    }, 180_000);
    const content = response.message?.content;
    if (typeof content !== "string" || !content.trim() || response.done_reason === "length") throw new LlmProviderError("Local model returned empty or truncated structured output.");
    let output: T;
    try { output = JSON.parse(content) as T; } catch { throw new LlmProviderError("Local model returned invalid structured output."); }
    return { output, provider: "ollama", model: this.model, metadata: { self_hosted: true, external_api_cost: 0 } };
  }
  async checkConnection() {
    const started = Date.now();
    const result = await localJSON(`${this.baseURL}/api/tags`, undefined, 8_000);
    const reachable = Array.isArray(result.models) && result.models.some((m: any) => m.name === this.model || m.model === this.model);
    return { provider: "ollama", model: this.model, reachable, latency_ms: Date.now() - started, metadata: { self_hosted: true, model_available: reachable } };
  }
}

/** The worker's internal JSON envelope supplies text, never executable instructions. */
export class LocalTranslationClient implements LlmClient {
  private readonly baseURL = privateInferenceURL(process.env.TRANSLATION_SERVICE_URL);
  async generateStructured<T>(request: LlmStructuredRequest): Promise<LlmStructuredResponse<T>> {
    const input = JSON.parse(request.prompt) as { target_language_code: string; items: Array<{ item_id: number; source_language_code: string; source_title: string; source_summary_excerpt?: string | null }> };
    if (!/^[a-z]{2,3}(?:-[a-zA-Z0-9]+)*$/.test(input.target_language_code) || !Array.isArray(input.items) || input.items.length > 25) throw new LlmConfigurationError("Invalid translation batch.");
    const translations = [];
    let firstFailure: unknown;
    const deadline = Date.now() + 90_000;
    for (const item of input.items) {
      if (!Number.isSafeInteger(item.item_id) || typeof item.source_title !== "string" || item.source_title.length > 500) throw new LlmConfigurationError("Invalid translation item.");
      const language = (code: string) => {
        if (/^zh-(hant|tw|hk|mo)/i.test(code)) return "zh-Hant";
        if (/^zh-/i.test(code)) return "zh-Hans";
        if (/^pt-br$/i.test(code)) return "pt-BR";
        return code.split("-")[0];
      };
      const source = language(item.source_language_code || "auto");
      const q = [item.source_title, ...(item.source_summary_excerpt ? [item.source_summary_excerpt] : [])];
      if (Date.now() >= deadline) { firstFailure ??= new LlmProviderError("Translation batch deadline exceeded.", 504); break; }
      try {
        const result = await localJSON(`${this.baseURL}/translate`, { q, source: source === "und" ? "auto" : source,
          target: language(input.target_language_code), format: "text" }, Math.max(1, deadline - Date.now()));
        if (!Array.isArray(result.translatedText) || result.translatedText.length !== q.length || result.translatedText.some((s: unknown) => typeof s !== "string" || !s.trim())) throw new LlmProviderError("Translation service returned an incomplete batch.");
        translations.push({ item_id: item.item_id, translated_title: result.translatedText[0], summary: result.translatedText[1] ?? null });
      } catch (error) { firstFailure ??= error; }
    }
    if (!translations.length && firstFailure) throw firstFailure;
    return { output: { translations } as T, provider: "libretranslate", model: "argos-translate", metadata: { self_hosted: true, summary_method: "translated_source_excerpt", external_api_cost: 0 } };
  }
}
