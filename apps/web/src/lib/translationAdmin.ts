export type TranslationAdminStatus = {
  runtime: { provider: string; model: string; enabled: boolean; available: boolean; reason: string | null; self_hosted: boolean; external_inference_fallback: false; limits: { daily_request_limit: number; automatic_daily_request_limit: number; daily_character_limit: number; daily_token_unit_limit: number } };
  service: { status: "ready" | "unavailable" | "not_configured"; checked_at: string; latency_ms: number | null; supported_languages: Array<{ code: string; name: string; targets: string[] }>; reason: string | null };
  totals: { eligible: number; cached: number; pending: number; retrying: number; unsupported: number };
  languages: Array<{ source_language: string; eligible: number; cached: number; pending: number; retrying: number; supported: boolean | null }>;
  queue: Array<{ item_id: number; title: string; source_language: string; target_language: string; status: string; reason_code: string | null; reason: string | null; attempts: number; next_attempt_at: string | null; provider_status: number | null }>;
  usage: { request_count: number; automatic_request_count: number; input_characters: number; token_units_reserved: number; usage_date: string };
  dispatch: Array<{ target_language: string; last_status: string; last_reason: string | null; next_attempt_at: string | null; updated_at: string }>;
};

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "include", ...init });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(typeof body?.error === "string" ? body.error : `Translation administration unavailable (${response.status})`);
  }
  return response.json();
}
export function fetchTranslationAdminStatus(signal?: AbortSignal) {
  return json<TranslationAdminStatus>("/api/admin/translations", { signal });
}
export function retryAdminTranslations(itemIds: number[], targetLanguage = "en") {
  return json<{ queued: boolean; reset_count: number; target_language: string }>("/api/admin/translations/retry", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ item_ids: itemIds, target_language: targetLanguage }) });
}
