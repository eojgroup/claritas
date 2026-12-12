#!/usr/bin/env node
"use strict";

const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");

function classifyError(value) {
  if (!value) return null;
  const message = typeof value === "string" ? value : String(value.message || "");
  const result = { fingerprint: createHash("sha256").update(message).digest("hex").slice(0, 16) };
  const patterns = [
    ["provider_budget_limit", /processing-unit ceiling.*reached/i],
    ["provider_policy_restriction", /guardrail|data policy|privacy settings|data collection/i],
    ["provider_tool_restriction", /support tool|tool use|tool calling/i],
    ["briefing_provider_unavailable", /no endpoints (?:available|found)/i],
    ["postgres_bind_type", /could not determine data type of parameter \$(\d+)/i],
    ["postgres_inconsistent_bind_type", /inconsistent types deduced for parameter \$(\d+)/i],
    ["postgres_bind_count", /bind message supplies (\d+) parameters, but prepared statement.*requires (\d+)/i],
    ["postgres_undefined_column", /column (?:"([a-z_][a-z0-9_.]*)"|([a-z_][a-z0-9_.]*)) does not exist/i],
    ["postgres_undefined_relation", /relation "([a-z_][a-z0-9_.]*)" does not exist/i],
    ["postgres_undefined_function", /function ([a-z_][a-z0-9_.]*)\([^)]*\) does not exist/i],
    ["postgres_operator", /operator does not exist/i],
    ["postgres_syntax", /syntax error at or near/i],
    ["postgres_invalid_input", /invalid input syntax for type ([a-z ]+):/i],
    ["postgres_json_shape", /cannot extract (?:elements|field) from a (?:scalar|object)|cannot get array length of a (?:scalar|non-array)/i],
    ["postgres_unique_constraint", /duplicate key value violates unique constraint/i],
    ["postgres_constraint", /violates (?:foreign key|check|not-null) constraint|null value in column/i],
    ["postgres_deadlock", /deadlock detected/i],
    ["postgres_connection_limit", /too many clients|remaining connection slots/i],
    ["postgres_connection", /connection terminated|connection closed|terminating connection/i],
    ["postgres_statement_timeout", /canceling statement due to statement timeout/i],
    ["javascript_reference", /([a-z_$][a-z0-9_$]*) is not defined/i],
    ["javascript_type", /is not a function|cannot read properties of|cannot convert undefined or null/i],
    ["invalid_date", /invalid time value/i],
    ["upstream_response_size", /response exceeds \d+ bytes/i],
    ["upstream_content_type", /unexpected .*content type/i],
    ["doc_empty", /no current persisted article/i],
    ["gal_empty", /no usable publisher headline/i],
    ["upstream_rate_limit", /\bHTTP\s+429\b/i],
    ["upstream_http", /\bHTTP\s+[1-5][0-9]{2}\b/i],
    ["timeout", /AbortError|TimeoutError|timeout|timed out|aborted/i],
    ["network", /ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|fetch failed|socket hang up|terminated/i],
  ];
  for (const [kind, pattern] of patterns) {
    const match = message.match(pattern);
    if (!match) continue;
    result.class = kind;
    if (kind === "postgres_bind_type" || kind === "postgres_inconsistent_bind_type") result.parameter = Number(match[1]);
    if (kind === "postgres_bind_count") {
      result.supplied = Number(match[1]);
      result.required = Number(match[2]);
    }
    const identifier = match[1] || match[2];
    if (kind.startsWith("postgres_undefined_") && identifier
        && /^(?:public\.)?(?:item|source|country|news_|gdelt_|canonical_news_|ingestion_)/.test(identifier)) {
      result.object = identifier;
    }
    if (kind === "postgres_invalid_input" && /^(?:json|jsonb|integer|bigint|boolean|timestamp with time zone|timestamp without time zone|double precision|numeric|uuid)$/.test(identifier)) {
      result.type = identifier;
    }
    break;
  }
  result.class ||= "unclassified";
  const http = message.match(/\bHTTP\s+([1-5][0-9]{2})\b/i);
  if (http) result.http_status = Number(http[1]);
  if (typeof value === "object" && /^[0-9A-Z]{5}$/.test(value.code || "")) result.sqlstate = value.code;
  return result;
}

function counters(value = {}) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const output = {};
  for (const key of ["fetched", "accepted", "selected", "inserted", "updated", "unchanged", "skipped", "candidates", "budget", "gkg_sampled", "gkg_archives_scanned", "gkg_canonical_country_url_probes", "persistence_failures", "alias_synchronization_failures", "duration_ms", "assessed", "feed_candidates", "minutes_scanned", "minutes_missing", "known_urls", "quota_omitted", "skipped_backlog_minutes", "expired_retry_minutes", "requested", "translated", "failed", "remaining", "requests_reserved", "summaries_generated", "summaries_insufficient"]) {
    if (typeof value[key] === "number" && Number.isFinite(value[key])) output[key] = value[key];
  }
  for (const key of ["quality_rejections", "persistence_failure_classes"]) {
    if (value[key] && typeof value[key] === "object") {
      output[key] = Object.fromEntries(Object.entries(value[key]).filter(([name, count]) => /^[a-z_]{1,64}$/.test(name) && typeof count === "number").slice(0, 30));
    }
  }
  return output;
}

function summarizeRun(run) {
  const steps = Array.isArray(run.stats?.steps) ? run.stats.steps : [];
  const step = steps.find((candidate) => candidate?.step === "gdelt/doc-event-gkg");
  const result = step?.result || {};
  const primary = result.gal_primary || {};
  const lanes = Array.isArray(result.articles?.discovery_lanes) ? result.articles.discovery_lanes : [];
  return {
    run_id: Number(run.id), status: run.status, trigger_mode: run.trigger_mode,
    started_at: run.started_at, finished_at: run.finished_at,
    gdelt_step_status: step?.status, counters: counters(result),
    acquisition_strategy: result.acquisition_strategy,
    headline_status: result.headline_status,
    primary: { ...counters(primary), health: primary.health,
      latest_interval_at: primary.latest_interval_at, latest_event_time: primary.latest_event_time,
      error: classifyError(primary.error),
      file_errors: Array.isArray(primary.file_errors) ? primary.file_errors.slice(0, 34).map((file) => ({
        minute: /^\d{14}$/.test(file?.minute || "") ? file.minute : undefined,
        error: classifyError(file?.error),
      })) : [] },
    step_error: classifyError(step?.error), doc_error: classifyError(result.doc_error),
    gal_error: classifyError(result.gal_error || result.gal_supplement_error),
    doc: counters(result.articles), gal: counters(result.gal_fallback || result.gal_supplement),
    doc_lanes: lanes.filter((lane) => lane && typeof lane === "object").slice(0, 12).map((lane) => ({
      id: /^[a-z_]{1,40}$/.test(lane.id) ? lane.id : "other",
      status: lane.status, counters: counters(lane), error: classifyError(lane.error),
    })),
  };
}

async function main() {
  if (process.argv[2] === "--logs") {
    for (const line of readFileSync(0, "utf8").split("\n")) {
      const start = line.indexOf("{");
      if (start < 0) continue;
      let value;
      try { value = JSON.parse(line.slice(start)); } catch { continue; }
      if (!/^(?:news_|gdelt_|ingestion_|database_)[a-z_]*$/.test(value.event || "")) continue;
      console.log(JSON.stringify({ event: value.event, ...counters(value), error: classifyError(value.error || value.message) }));
    }
    return;
  }
  const latest = process.argv[2] === "--latest";
  const runID = latest ? "" : process.argv[2] || "";
  if (runID && !/^[1-9][0-9]{0,14}$/.test(runID)) throw new Error("Invalid run identifier");
  // Exercise the same stored-data reads as the dashboard without user data,
  // tokens, titles or URLs in the diagnostic output.
  process.env.PGOPTIONS = "-c default_transaction_read_only=on";
  process.env.DB_POOL_MAX = "1";
  const { listIntelligenceEvents } = require(process.cwd() + "/dist/intelligence/service.js");
  const db = require(process.cwd() + "/dist/db.js");
  const { pool } = db;
  const originalQuery = db.query;
  let explained = false;
  db.query = async (sql, params) => {
    if (!explained && typeof sql === "string" && /WITH (?:candidates|eligible) AS/.test(sql)) {
      explained = true;
      const plan = await originalQuery(`EXPLAIN (FORMAT JSON) ${sql}`, params);
      const summarizePlan = (node) => ({
        node: node["Node Type"], relation: node["Relation Name"], index: node["Index Name"],
        subplan: node["Subplan Name"], rows: node["Plan Rows"], cost: node["Total Cost"],
        plans: (node.Plans || []).map(summarizePlan),
      });
      console.log(JSON.stringify({ intelligence_feed_plan: summarizePlan(plan.rows[0]["QUERY PLAN"][0].Plan) }));
    }
    return originalQuery(sql, params);
  };
  try {
    const started = Date.now();
    try {
      const events = await listIntelligenceEvents({ limit: 4 });
      console.log(JSON.stringify({ intelligence_feed_probe: { count: events.length, duration_ms: Date.now() - started } }));
    } catch (error) {
      console.log(JSON.stringify({ intelligence_feed_probe: { duration_ms: Date.now() - started, error: classifyError(error) } }));
    }
  } finally { await pool.end(); }
  const { Client } = require("pg");
  const client = new Client({
    host: process.env.DB_HOST, port: Number(process.env.DB_PORT || 5432),
    database: process.env.DB_NAME, user: process.env.DB_USER, password: process.env.DB_PASSWORD,
    ssl: false, application_name: "claritas-read-only-diagnostics",
    connectionTimeoutMillis: 5000, statement_timeout: 10000,
    options: "-c default_transaction_read_only=on",
  });
  try {
    await client.connect();
    try {
      const snapshots = await client.query(`SELECT snapshot.hours,snapshot.priority,snapshot.generated_at,snapshot.payload
        FROM intelligence_overview_state state JOIN intelligence_overview_snapshot snapshot
          ON snapshot.generation_id=state.generation_id
        WHERE state.singleton=true AND snapshot.hours IN (24,168) AND snapshot.priority='all'`);
      console.log(JSON.stringify({ overview_map_runtime: snapshots.rows.map(({ payload, ...snapshot }) => {
        const events = [...new Map([...(payload.events || []), ...(payload.map_events || []), ...(payload.visual_events || [])].map(event => [event.id,event])).values()];
        const types = {};
        for (const event of events) types[event.event_type] = (types[event.event_type] || 0) + 1;
        const captures = (payload.satellite_captures || []).filter(capture => Date.parse(capture.captured_at) >= Date.now()-7*86400_000
          && Date.parse(capture.captured_at) <= Date.now() && (!capture.expires_at || Date.parse(capture.expires_at) > Date.now()));
        return { ...snapshot, event_count: payload.summary?.event_count, card_count: payload.events?.length,
          map_count: payload.map_events?.length, visual_count: payload.visual_events?.length,
          available_weekly_satellite_captures: captures.length, event_types: types,
          image_sources: events.reduce((counts,event) => { if (event.imagery) { const kind=event.imagery.source_kind || "unknown"; counts[kind]=(counts[kind] || 0)+1; } return counts; }, {}) };
      }) }));
    } catch (error) { console.log(JSON.stringify({ overview_map_runtime: { error: classifyError(error) } })); }
    try {
      const providers = await client.query(`SELECT provider,enabled,last_attempt_at,last_success_at,consecutive_failures,
        circuit_open_until,rate_limited_until,last_error FROM provider_runtime_state
        WHERE provider IN ('copernicus','nasa_gibs')`);
      const observations = await client.query(`SELECT status,product_type,analysis_kind,count(*)::int AS count,
        max(captured_at) AS latest_capture,max(updated_at) AS latest_update FROM earth_observation GROUP BY status,product_type,analysis_kind`);
      const jobs = await client.query(`SELECT provider,job_type,status,count(*)::int AS count,max(updated_at) AS latest_update
        FROM earth_processing_job GROUP BY provider,job_type,status`);
      const usage = await client.query(`SELECT COALESCE(sum(processing_units) FILTER (WHERE usage_date=(now() AT TIME ZONE 'UTC')::date),0) AS daily_used,
        COALESCE(sum(processing_units),0) AS monthly_used FROM earth_provider_usage WHERE provider='copernicus'
          AND usage_date>=date_trunc('month',now() AT TIME ZONE 'UTC')::date
          AND usage_date<(date_trunc('month',now() AT TIME ZONE 'UTC')+interval '1 month')::date`);
      const failures = await client.query(`SELECT provider,job_type,status,last_error,updated_at FROM earth_processing_job
        WHERE last_error IS NOT NULL ORDER BY updated_at DESC LIMIT 8`);
      console.log(JSON.stringify({ satellite_collection_runtime: {
        enabled: process.env.EARTH_OBSERVATION_ENABLED, copernicus_enabled: process.env.COPERNICUS_ENABLED,
        credentials_configured: Boolean(process.env.COPERNICUS_CLIENT_ID && process.env.COPERNICUS_CLIENT_SECRET),
        providers: providers.rows.map(({last_error,...row}) => ({...row,error:classifyError(last_error)})),
        observations: observations.rows, jobs: jobs.rows, budget_usage: usage.rows[0],
        daily_ceiling: Number(process.env.EO_MAX_DAILY_PROCESSING_UNITS || 100), monthly_ceiling: Number(process.env.EO_MAX_MONTHLY_PROCESSING_UNITS || 3000),
        failures: failures.rows.map(({last_error,...row}) => ({...row,error:classifyError(last_error)})),
      } }));
    } catch (error) { console.log(JSON.stringify({ satellite_collection_runtime: { error: classifyError(error) } })); }
    const briefings = await client.query(`SELECT
      (SELECT max(briefing_date) FROM daily_signal_briefing WHERE status='published') AS latest_published_date,
      (SELECT count(*)::int FROM user_daily_briefing_schedule WHERE enabled=true) AS enabled_schedules,
      (SELECT count(*)::int FROM user_daily_briefing_schedule WHERE enabled=true
        AND (last_scheduled_for IS NULL OR last_scheduled_for < timezone(schedule_timezone,now())::date)
        AND timezone(schedule_timezone,now())::time >= scheduled_time) AS due_schedules`);
    const briefingJobs = await client.query(`SELECT briefing_date,status,created_at,finished_at,error,generation->>'provider' AS provider
      FROM daily_signal_briefing_generation_job ORDER BY created_at DESC LIMIT 5`);
    console.log(JSON.stringify({ briefing_runtime: briefings.rows[0],
      recent_briefing_jobs: briefingJobs.rows.map(({ error, ...job }) => ({ ...job, error: classifyError(error) })) }));
    const published = await client.query(`SELECT briefing_date,metadata->'llm'->>'fallback' AS fallback,
      metadata->'llm'->>'provider_status' AS provider_status,metadata->'llm'->>'fallback_reason' AS fallback_reason
      FROM daily_signal_briefing WHERE status='published' ORDER BY briefing_date DESC LIMIT 1`);
    console.log(JSON.stringify({ published_briefing_runtime: published.rows[0] || null }));
    console.log(JSON.stringify({ narrative_runtime: {
      provider: process.env.BRIEFING_LLM_PROVIDER || "opencode",
      model: process.env.OPENCODE_MODEL || null,
      provider_id: process.env.OPENCODE_PROVIDER_ID || null,
      model_id: process.env.OPENCODE_MODEL_ID || null,
      tools_disabled: process.env.OPENCODE_DISABLE_TOOLS || null,
    } }));
    const translationUsage = await client.query(`SELECT * FROM news_translation_usage
      WHERE usage_date = (now() AT TIME ZONE 'UTC')::date`);
    const translationCache = await client.query(`SELECT max(title_generated_at) AS latest_translation,
      count(*)::int AS retained_translations FROM item_translation`);
    const translationProviders = await client.query(`SELECT provider,model,count(*)::int AS retained,
      count(*) FILTER (WHERE title_generated_at > now()-interval '1 hour')::int AS generated_last_hour,
      max(title_generated_at) AS latest FROM item_translation GROUP BY provider,model`);
    const translationRetries = await client.query(`SELECT target_language_code,count(*)::int AS retrying,
      min(next_attempt_at) AS next_attempt FROM news_translation_retry GROUP BY target_language_code`);
    const translationDispatch = await client.query(`SELECT target_language_code,last_status,next_attempt_at,last_reason
      FROM news_translation_dispatch`);
    const recentTranslationFailures = await client.query(`SELECT provider_status,last_error,count(*)::int AS count
      FROM news_translation_retry WHERE updated_at > now()-interval '30 minutes'
      GROUP BY provider_status,last_error ORDER BY count(*) DESC LIMIT 5`);
    const translationConfig = require(process.cwd() + "/dist/news-translation.js").getNewsTranslationRuntimeConfig();
    console.log(JSON.stringify({ translation_runtime: {
      provider: process.env.NEWS_TRANSLATION_PROVIDER || "libretranslate",
      private_service_configured: Boolean(process.env.TRANSLATION_SERVICE_URL),
      available: translationConfig.available,
      provider_cache: translationProviders.rows, retries: translationRetries.rows,
      dispatch: translationDispatch.rows, recent_failures: recentTranslationFailures.rows,
      enabled: process.env.NEWS_TRANSLATION_ENABLED !== "false",
      key_configured: Boolean(process.env.OPENROUTER_API_KEY?.trim()),
      model: translationConfig.model,
      targets: process.env.NEWS_TRANSLATION_TARGET_LANGUAGES || "en",
      cache: translationCache.rows[0], usage: translationUsage.rows[0] || null,
    } }));
    try {
    const social = await client.query(`SELECT
      (SELECT count(*)::int FROM social_signal WHERE expires_at > now()) AS retained_posts,
      (SELECT max(posted_at) FROM social_signal WHERE expires_at > now()) AS latest_post,
      (SELECT count(DISTINCT link.signal_id)::int FROM social_event_context link JOIN social_signal ss ON ss.id=link.signal_id WHERE ss.expires_at > now()) AS posts_with_investigations,
      (SELECT count(DISTINCT event_id)::int FROM social_event_context link JOIN social_signal ss ON ss.id=link.signal_id WHERE ss.expires_at > now()) AS linked_investigations,
      (SELECT count(*)::int FROM intelligence_event_evidence WHERE domain='podcast') AS podcast_evidence_links,
      (SELECT jsonb_build_object('enabled',enabled,'scheduled',schedule_enabled,'next_run',next_scheduled_at)
       FROM ingestion_automation_rule WHERE pipeline='social') AS collection,
      (SELECT jsonb_build_object('id',id,'status',status,'started_at',started_at,'stats',stats)
       FROM ingestion_run WHERE pipeline='social' ORDER BY id DESC LIMIT 1) AS last_run`);
    console.log(JSON.stringify({ social_runtime: social.rows[0] }));
    } catch (error) { console.log(JSON.stringify({ social_runtime: { error: classifyError(error) } })); }
    try {
      const { fetchBlueskySignals } = require(process.cwd() + "/dist/connectors/social-media.js");
      const probe = await fetchBlueskySignals("from:did:plc:jbvnehrrdqoulco4rf5gxg5r", 3);
      console.log(JSON.stringify({ social_provider_probe: { provider: "bluesky", posts: probe.signals.length, requests: probe.requests } }));
    } catch (error) {
      console.log(JSON.stringify({ social_provider_probe: { provider: "bluesky", error: classifyError(error) } }));
    }
    const result = await client.query(`SELECT id,status,trigger_mode,started_at,finished_at,stats
      FROM ingestion_run WHERE pipeline='news' AND ($2::boolean OR trigger_mode='release_gate')
        AND ($1::bigint IS NULL OR id=$1::bigint) ORDER BY id DESC LIMIT 1`, [runID || null, latest]);
    if (!result.rows.length) throw new Error("Requested news run was not found");
    console.log(JSON.stringify(summarizeRun(result.rows[0])));
  } finally { await client.end(); }
}

module.exports = { classifyError, summarizeRun };
if (require.main === module || module.id === "[stdin]") {
  main().catch((error) => { console.error(JSON.stringify({ diagnostic_error: classifyError(error) })); process.exitCode = 1; });
}
