import { fetchWithTimeout, LlmConfigurationError, LlmProviderError, type LlmClient, type LlmStructuredRequest, type LlmStructuredResponse } from "./llm";
import { isIP } from "node:net";

export type TranslationFailureCode = "unsupported_language" | "timeout" | "service_unavailable" | "invalid_response" | "batch_deadline";
export class LocalTranslationError extends LlmProviderError {
  constructor(public readonly code: TranslationFailureCode, message: string, status = 503) { super(message, status); }
}
export type TranslationServiceStatus = {
  status: "ready" | "unavailable" | "not_configured";
  checked_at: string; latency_ms: number | null; reason: string | null;
  supported_languages: Array<{ code: string; name: string; targets: string[] }>;
};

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
  } catch (error) {
    const timedOut = error instanceof Error && /abort|timeout/i.test(error.name + error.message);
    throw new LocalTranslationError(timedOut ? "timeout" : "service_unavailable", timedOut ? "Self-hosted translation timed out." : "Self-hosted translation is unreachable.");
  }
  if (!response.ok) throw new LocalTranslationError(response.status === 400 ? "unsupported_language" : "service_unavailable", `Self-hosted translation returned HTTP ${response.status}.`, response.status);
  try { return await response.json(); } catch { throw new LocalTranslationError("invalid_response", "Self-hosted translation returned invalid JSON."); }
}

let serviceCache: { origin: string; expires_at: number; value: TranslationServiceStatus } | null = null;
let serviceRequest: { origin: string; promise: Promise<TranslationServiceStatus> } | null = null;
export function invalidateTranslationServiceStatus() { serviceCache = null; }
export async function getLocalTranslationServiceStatus(force = false): Promise<TranslationServiceStatus> {
  let origin: string;
  try { origin = privateInferenceURL(process.env.TRANSLATION_SERVICE_URL); }
  catch { return { status: "not_configured", checked_at: new Date().toISOString(), latency_ms: null, reason: "A private translation service URL is required.", supported_languages: [] }; }
  if (!force && serviceCache?.origin === origin && serviceCache.expires_at > Date.now()) return serviceCache.value;
  if (serviceRequest?.origin === origin) return serviceRequest.promise;
  const promise = (async (): Promise<TranslationServiceStatus> => {
    const started = Date.now();
    let value: TranslationServiceStatus;
    try {
      const response = await localJSON(`${origin}/languages`, undefined, 5_000);
      if (!Array.isArray(response) || !response.length || response.length > 300) throw new Error("Invalid language inventory");
      const supported_languages = response.filter((row: any) => typeof row?.code === "string" && /^[a-zA-Z0-9-]{2,20}$/.test(row.code) && Array.isArray(row.targets))
        .map((row: any) => ({ code: row.code, name: typeof row.name === "string" ? row.name.slice(0, 100) : row.code, targets: row.targets.filter((code: unknown) => typeof code === "string" && /^[a-zA-Z0-9-]{2,20}$/.test(code)).slice(0, 300) }));
      if (!supported_languages.length) throw new Error("Empty language inventory");
      value = { status: "ready", checked_at: new Date().toISOString(), latency_ms: Date.now() - started, reason: null, supported_languages };
    } catch (error) {
      value = { status: "unavailable", checked_at: new Date().toISOString(), latency_ms: Date.now() - started, reason: error instanceof LocalTranslationError ? error.message : "Self-hosted translation returned an invalid language inventory.", supported_languages: [] };
    }
    serviceCache = { origin, expires_at: Date.now() + (value.status === "ready" ? 300_000 : 30_000), value };
    return value;
  })();
  serviceRequest = { origin, promise };
  try { return await promise; } finally { if (serviceRequest?.promise === promise) serviceRequest = null; }
}

const LANGUAGE_ALIASES: Record<string, string> = {
  eng: "en", english: "en", fra: "fr", fre: "fr", spa: "es", deu: "de", ger: "de", ara: "ar", rus: "ru", por: "pt", zho: "zh-Hans", chi: "zh-Hans",
  jpn: "ja", kor: "ko", ita: "it", nld: "nl", dut: "nl", pol: "pl", ukr: "uk", swe: "sv", dan: "da", fin: "fi", nor: "no", tur: "tr", ind: "id", vie: "vi", tha: "th", hin: "hi", ben: "bn", urd: "ur", fas: "fa", per: "fa", heb: "he", ces: "cs", cze: "cs", ell: "el", gre: "el", ron: "ro", rum: "ro", hun: "hu", bul: "bg", cat: "ca", slk: "sk", slo: "sk", slv: "sl", lit: "lt", lav: "lv", est: "et", aze: "az", sqi: "sq", alb: "sq", srp: "sr", hrv: "hr", bos: "bs", tam: "ta", tel: "te", mar: "mr", msa: "ms", may: "ms", fil: "tl", tgl: "tl",
};
export function translationServiceLanguage(code: string): string {
  const normalized = code.trim().replace(/_/g, "-").toLowerCase();
  if (LANGUAGE_ALIASES[normalized]) return LANGUAGE_ALIASES[normalized];
  if (/^zh-(hant|tw|hk|mo)/.test(normalized)) return "zh-Hant";
  if (/^zh/.test(normalized)) return "zh-Hans";
  if (normalized === "pt-br") return "pt-BR";
  return LANGUAGE_ALIASES[normalized.split("-")[0]] || normalized.split("-")[0];
}
export function supportedTranslationLanguage(code: string, inventory: TranslationServiceStatus["supported_languages"]): string | null {
  const normalized = translationServiceLanguage(code);
  return inventory.find(row => row.code.toLowerCase() === normalized.toLowerCase())?.code
    ?? inventory.find(row => row.code.toLowerCase() === normalized.split("-")[0])?.code ?? null;
}

/** The worker's internal JSON envelope supplies text, never executable instructions. */
export class LocalTranslationClient implements LlmClient {
  private readonly baseURL = privateInferenceURL(process.env.TRANSLATION_SERVICE_URL);
  async generateStructured<T>(request: LlmStructuredRequest): Promise<LlmStructuredResponse<T>> {
    const input = JSON.parse(request.prompt) as { target_language_code: string; items: Array<{ item_id: number; source_language_code: string; source_title: string; source_summary_excerpt?: string | null }> };
    if (!/^[a-z]{2,3}(?:-[a-zA-Z0-9]+)*$/.test(input.target_language_code) || !Array.isArray(input.items) || input.items.length > 25) throw new LlmConfigurationError("Invalid translation batch.");
    const service = await getLocalTranslationServiceStatus();
    if (service.status !== "ready") throw new LocalTranslationError("service_unavailable", service.reason || "Self-hosted translation is unavailable.");
    const target = supportedTranslationLanguage(input.target_language_code, service.supported_languages);
    const translations = [];
    const failures: Array<{ item_id: number; code: TranslationFailureCode; status?: number }> = [];
    const deadline = Date.now() + 90_000;
    for (const item of input.items) {
      if (!Number.isSafeInteger(item.item_id) || typeof item.source_title !== "string" || item.source_title.length > 500) throw new LlmConfigurationError("Invalid translation item.");
      if (Date.now() >= deadline) { failures.push({ item_id: item.item_id, code: "batch_deadline", status: 504 }); continue; }
      const auto = !item.source_language_code || ["und", "auto"].includes(item.source_language_code.toLowerCase());
      const source = auto ? "auto" : supportedTranslationLanguage(item.source_language_code, service.supported_languages);
      const route = service.supported_languages.find(row => row.code === source);
      if (!target || !source || (route && source !== target && !route.targets.some(code => code.toLowerCase() === target.toLowerCase()))) {
        failures.push({ item_id: item.item_id, code: "unsupported_language", status: 400 }); continue;
      }
      const q = [item.source_title, ...(item.source_summary_excerpt ? [item.source_summary_excerpt] : [])];
      try {
        const numericTerms = [...new Set(q.flatMap(text => text.match(/\p{Decimal_Number}+(?:[.,]\p{Decimal_Number}+)*/gu) ?? []))].slice(0, 200);
        const glossary = Object.fromEntries(numericTerms.map(term => [term, term]));
        const result = await localJSON(`${this.baseURL}/translate`, { q, source, target, format: "text", glossary }, Math.max(1, deadline - Date.now()));
        if (!Array.isArray(result.translatedText) || result.translatedText.length !== q.length || result.translatedText.some((s: unknown) => typeof s !== "string" || !s.trim())) throw new LocalTranslationError("invalid_response", "Translation service returned an incomplete batch.");
        translations.push({ item_id: item.item_id, translated_title: result.translatedText[0], summary: result.translatedText[1] ?? null });
      } catch (error) { failures.push({ item_id: item.item_id, code: error instanceof LocalTranslationError ? error.code : "invalid_response", ...(error instanceof LlmProviderError && error.status ? { status: error.status } : {}) }); }
    }
    return { output: { translations } as T, provider: "libretranslate", model: "argos-translate", metadata: { self_hosted: true, failed_items: failures, summary_method: "translated_source_excerpt", external_api_cost: 0 } };
  }
}
