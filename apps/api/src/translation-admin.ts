import { query } from "./db";
import { configuredNewsTranslationTargets, getNewsTranslationRuntimeConfig, normalizeNewsLanguageCode } from "./news-translation";
import { getLocalTranslationServiceStatus, supportedTranslationLanguage, type TranslationServiceStatus } from "./local-translation";
import { sourceLanguageBaseSql } from "./source-language";

const activeItems = `i.kind='news_article' AND i.title IS NOT NULL
  AND NOT (i.payload ? 'canonical_alias_of_item_id')
  AND COALESCE(i.payload->>'quality_status','accepted')='accepted'
  AND COALESCE(i.event_time,i.created_at) BETWEEN now()-interval '48 hours' AND now()+interval '5 minutes'
  AND ${sourceLanguageBaseSql("i.language_code")} <> split_part($1,'-',1)`;
const currentCache = `translation.item_id=i.id AND translation.target_language_code=$1
  AND translation.source_title_hash=md5(COALESCE(i.title,''))
  AND translation.source_summary_hash IS NOT DISTINCT FROM md5(i.summary)`;
const currentRetry = `retry.item_id=i.id AND retry.target_language_code=$1
  AND retry.source_title_hash=md5(COALESCE(i.title,''))
  AND retry.source_summary_hash IS NOT DISTINCT FROM md5(i.summary)`;
const reasons: Record<string, string> = {
  unsupported_language: "No installed model route for this source and target language. Original text remains available.",
  timeout: "Translation timed out; the worker will retry.", batch_deadline: "The batch time limit was reached; this item remains queued.",
  service_unavailable: "The private translator is temporarily unavailable.", invalid_response: "The translator returned an invalid or incomplete response.",
  malformed_output: "The translated headline was malformed and was rejected.", model_refusal: "The output was not a usable translation.",
  wrong_target_script: "Output did not use the target language's writing system.", numeric_evidence_lost: "A source quantity was missing from the translation; output was rejected.",
  unchanged_output: "The translator returned the original foreign-language headline unchanged.",
  persistence_error: "A translation could not be stored; the worker will retry.",
  omitted_output: "The previous output was missing or failed validation. Its exact older failure category was not retained.",
};
export function translationFailureReason(error: string | null, providerStatus: number | null): { code: string; reason: string } {
  const code = error?.match(/^\[([a-z_]+)\]/)?.[1];
  if (code && reasons[code]) return { code, reason: reasons[code] };
  if (providerStatus === 429) return { code: "rate_limited", reason: "The translator temporarily limited requests." };
  if (providerStatus && providerStatus >= 500) return { code: "service_unavailable", reason: reasons.service_unavailable };
  if (error) return { code: "omitted_output", reason: reasons.omitted_output };
  return { code: "queued", reason: "Waiting for the next bounded translation batch." };
}
function number(value: unknown): number { const parsed = Number(value); return Number.isFinite(parsed) ? parsed : 0; }
function iso(value: unknown): string | null { if (!value) return null; const date = new Date(String(value)); return Number.isFinite(date.getTime()) ? date.toISOString() : null; }
function supports(source: string, target: string, service: TranslationServiceStatus): boolean | null {
  if (service.status !== "ready" || source === "und" || source === "auto") return null;
  const sourceCode = supportedTranslationLanguage(source, service.supported_languages);
  const targetCode = supportedTranslationLanguage(target, service.supported_languages);
  return Boolean(sourceCode && targetCode && (sourceCode === targetCode || service.supported_languages.find(row => row.code === sourceCode)?.targets.includes(targetCode)));
}

export async function getTranslationAdminStatus(options: { targetLanguage?: string; forceServiceCheck?: boolean } = {}) {
  const target = normalizeNewsLanguageCode(options.targetLanguage ?? configuredNewsTranslationTargets()[0] ?? "en");
  if (!target) throw new Error("Invalid target language.");
  const runtime = getNewsTranslationRuntimeConfig();
  const provider = process.env.NEWS_TRANSLATION_PROVIDER || "libretranslate";
  const service = provider === "libretranslate" ? await getLocalTranslationServiceStatus(options.forceServiceCheck) : {
    status: "not_configured" as const, checked_at: new Date().toISOString(), latency_ms: null, reason: "A private translator is not selected.", supported_languages: [],
  };
  const { rows: grouped } = await query(`SELECT COALESCE(NULLIF(lower(i.language_code),''),'und') AS source_language,
    count(*)::int AS eligible,count(translation.item_id)::int AS cached,
    count(retry.item_id) FILTER (WHERE translation.item_id IS NULL)::int AS retrying
    FROM item i LEFT JOIN item_translation translation ON ${currentCache}
    LEFT JOIN news_translation_retry retry ON ${currentRetry}
    WHERE ${activeItems} GROUP BY 1 ORDER BY count(*) DESC LIMIT 300`, [target]);
  const { rows: queueRows } = await query(`SELECT i.id AS item_id,i.title,
    COALESCE(NULLIF(lower(i.language_code),''),'und') AS source_language,
    retry.attempts,retry.next_attempt_at,retry.last_error,retry.provider_status
    FROM item i LEFT JOIN item_translation translation ON ${currentCache}
    LEFT JOIN news_translation_retry retry ON ${currentRetry}
    WHERE ${activeItems} AND translation.item_id IS NULL
    ORDER BY (retry.item_id IS NOT NULL) DESC,COALESCE(retry.updated_at,i.created_at) DESC,i.id DESC LIMIT 100`, [target]);
  const { rows: usageRows } = await query(`SELECT usage_date,request_count,automatic_request_count,input_characters,token_units_reserved
    FROM news_translation_usage WHERE usage_date=(now() AT TIME ZONE 'UTC')::date`);
  const { rows: dispatchRows } = await query(`SELECT target_language_code AS target_language,last_status,last_reason,next_attempt_at,updated_at
    FROM news_translation_dispatch WHERE target_language_code=$1`, [target]);
  const languages = grouped.map(row => ({ source_language: row.source_language, eligible: number(row.eligible), cached: number(row.cached),
    pending: number(row.eligible) - number(row.cached), retrying: number(row.retrying), supported: supports(row.source_language, target, service) }));
  const totals = languages.reduce((sum, language) => ({ eligible: sum.eligible + language.eligible, cached: sum.cached + language.cached,
    pending: sum.pending + language.pending, retrying: sum.retrying + language.retrying,
    unsupported: sum.unsupported + (language.supported === false ? language.pending : 0) }), { eligible: 0, cached: 0, pending: 0, retrying: 0, unsupported: 0 });
  const queue = queueRows.map(row => {
    const support = supports(row.source_language, target, service);
    const unsupported = support === false;
    const previousFailure = translationFailureReason(row.last_error, row.provider_status);
    const failure = unsupported ? { code: "unsupported_language", reason: reasons.unsupported_language }
      : support === true && previousFailure.code === "unsupported_language" ? { code: "model_available", reason: "The required model route is now installed. This item can be retried." } : previousFailure;
    return { item_id: number(row.item_id), title: String(row.title).slice(0, 500), source_language: row.source_language, target_language: target,
      status: unsupported ? "unsupported" : number(row.attempts) > 0 ? "retrying" : "pending", reason_code: failure.code, reason: failure.reason,
      attempts: number(row.attempts), next_attempt_at: iso(row.next_attempt_at), provider_status: row.provider_status == null ? null : number(row.provider_status) };
  });
  const usage = usageRows[0];
  return { runtime: { provider, model: runtime.model, enabled: runtime.enabled, available: runtime.available, reason: runtime.reason,
    self_hosted: provider === "libretranslate", external_inference_fallback: false,
    process_role: process.env.CLARITAS_RUNTIME_ROLE || "combined", limits: {
      daily_request_limit: runtime.daily_request_limit, automatic_daily_request_limit: runtime.automatic_daily_request_limit,
      daily_character_limit: runtime.daily_character_limit, daily_token_unit_limit: runtime.daily_token_unit_limit,
    } }, service, totals, languages, queue,
    usage: { usage_date: iso(usage?.usage_date)?.slice(0, 10) ?? new Date().toISOString().slice(0, 10), request_count: number(usage?.request_count),
      automatic_request_count: number(usage?.automatic_request_count), input_characters: number(usage?.input_characters), token_units_reserved: number(usage?.token_units_reserved) },
    dispatch: dispatchRows.map(row => ({ ...row, next_attempt_at: iso(row.next_attempt_at), updated_at: iso(row.updated_at) })) };
}

/** A retry only schedules existing active source items; it never resets work limits or runs ML in the reader process. */
export async function retryAdminTranslations(input: { item_ids: unknown; target_language?: unknown }) {
  const target = normalizeNewsLanguageCode(input.target_language ?? configuredNewsTranslationTargets()[0] ?? "en");
  if (!target || !Array.isArray(input.item_ids) || !input.item_ids.length || input.item_ids.length > 20 || input.item_ids.some(id => !Number.isSafeInteger(id) || id < 1)) throw new Error("Select between one and twenty valid item IDs and a target language.");
  if ((process.env.NEWS_TRANSLATION_PROVIDER || "libretranslate") !== "libretranslate" || !getNewsTranslationRuntimeConfig().available) throw new Error("Private translation must be configured before retrying.");
  const service = await getLocalTranslationServiceStatus();
  if (service.status !== "ready") throw new Error("Private translation must be reachable before retrying.");
  const { rows } = await query(`SELECT i.id,COALESCE(NULLIF(lower(i.language_code),''),'und') AS source_language
    FROM item i LEFT JOIN item_translation translation ON ${currentCache}
    WHERE ${activeItems} AND i.id=ANY($2::bigint[]) AND translation.item_id IS NULL`, [target, [...new Set(input.item_ids)]]);
  const selectedIds = rows.filter(row => supports(row.source_language, target, service) !== false).map(row => number(row.id));
  if (!selectedIds.length) return { queued: false, reset_count: 0, target_language: target };
  await query(`DELETE FROM news_translation_retry WHERE target_language_code=$1 AND item_id=ANY($2::bigint[])`, [target, selectedIds]);
  await query(`INSERT INTO news_translation_dispatch(target_language_code,next_attempt_at,last_status,last_reason)
    VALUES($1,now(),'pending','An administrator queued a bounded retry; daily work limits remain in force.')
    ON CONFLICT(target_language_code) DO UPDATE SET next_attempt_at=now(),last_status='pending',last_reason=EXCLUDED.last_reason,updated_at=now()`, [target]);
  return { queued: true, reset_count: selectedIds.length, target_language: target };
}
