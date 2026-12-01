import { socialEventDiscoveryQueries, refreshSocialEventContext } from "./intelligence/social-context";
import { ingestOpenWeatherCountryWeather } from "./connectors/openweather";
import { ingestNwsAlerts } from "./connectors/nws";
import { ingestGdelt } from "./connectors/gdelt";
import { ingestInstitutionalRss } from "./connectors/institutional-rss";
import { ingestGovUkNews } from "./connectors/govuk-news";
import { ingestSecEdgar } from "./connectors/sec-edgar";
import { ingestEcbData } from "./connectors/ecb";
import { ingestOecdSharePrices } from "./connectors/oecd";
import { ingestFredMarketData } from "./connectors/fred";
import { ingestWorldBankIndicators } from "./connectors/world-bank";
import { ingestPodcastIndex, podcastParamsFromEnv, type PodcastIngestParams } from "./connectors/podcastindex";
import { ingestWikidataLeadership } from "./connectors/wikidata-leadership";
import {
  configuredSocialQueries,
  getSocialProviderStatuses,
  ingestSocialProvider,
  type SocialPlatform,
} from "./connectors/social-media";
import { queueNewsHeadlineTranslations } from "./news-translation";
import { createNewsProgressReporter, runIndependentNewsProviders, type NewsIngestionProgress } from "./news-ingestion-runner";
import { query, withTransaction } from "./db";

export type IngestionPipeline = "news" | "weather" | "market" | "podcasts" | "leadership" | "social";
export type IngestionRunStatus = "queued" | "running" | "success" | "failed" | "unknown";
export type IngestionLogLevel = "info" | "warn" | "error";

export type AdminIngestionRun = {
  id: number;
  pipeline: IngestionPipeline;
  source_name: string;
  status: IngestionRunStatus;
  started_at: string;
  finished_at: string | null;
  error: string | null;
  stats: any;
  trigger_mode: string | null;
  requested_by_email: string | null;
  request_payload: any;
  log_count: number;
};

export type AdminIngestionLog = {
  id: number;
  run_id: number;
  logged_at: string;
  level: IngestionLogLevel;
  message: string;
  context: any | null;
};

export type AdminIngestionMetricPoint = {
  date: string;
  pipeline: IngestionPipeline;
  run_count: number;
  success_count: number;
  failed_count: number;
  queued_count: number;
  running_count: number;
  inserted: number;
  updated: number;
  skipped: number;
  http_failures: number;
  db_errors: number;
};

export type AdminIngestionMetricTotal = {
  pipeline: IngestionPipeline;
  run_count: number;
  success_count: number;
  failed_count: number;
  queued_count: number;
  running_count: number;
  inserted: number;
  updated: number;
  skipped: number;
  http_failures: number;
  db_errors: number;
};

type SourceRow = {
  id: number;
  name: string;
};

type DbTimestamp = string | Date;

type RunRow = {
  id: number;
  pipeline: string | null;
  source_name: string;
  status: string | null;
  started_at: DbTimestamp;
  finished_at: DbTimestamp | null;
  error: string | null;
  stats: any;
  trigger_mode: string | null;
  requested_by_email: string | null;
  request_payload: any;
  log_count: number;
};

type RunLogRow = {
  id: number;
  run_id: number;
  logged_at: DbTimestamp;
  level: string;
  message: string;
  context: any | null;
};

type MetricRunRow = {
  pipeline: string | null;
  source_name: string;
  status: string | null;
  started_at: DbTimestamp;
  stats: any;
};

type TriggerActor = {
  userId: number | null;
  email: string | null;
  triggerMode: string;
};

type IngestionTotals = {
  inserted: number;
  updated: number;
  skipped: number;
  http_failures: number;
  db_errors: number;
};

type NewsRunProviders = {
  gdelt: boolean;
  institutionalRss: boolean;
  govUk: boolean;
};

type NewsRunPlan = {
  providers: NewsRunProviders;
  gdelt: { timespan: string; maxRecords: number; maxRawRows: number };
  runTranslations: boolean;
  releaseId?: string;
  requestPayload: Record<string, unknown>;
};

type TriggerNewsRunOptions = {
  /** Only a release run with this durable owner may be reused. */
  releaseId?: string;
};

type TriggerNewsRunResult = {
  runId: number;
  reused: boolean;
  blockedByOtherRun: boolean;
};

type WeatherRunPlan = {
  country?: string;
  providers: { openweather: boolean; nws: boolean };
  requestPayload: Record<string, unknown>;
};

type MarketRunPlan = {
  providers: { secEdgar: boolean; ecb: boolean; oecd: boolean; fred: boolean; worldBank: boolean };
  requestPayload: Record<string, unknown>;
};

type PodcastRunPlan = PodcastIngestParams & {
  requestPayload: Record<string, unknown>;
};

type LeadershipRunPlan = {
  requestPayload: Record<string, unknown>;
};

type SocialRunProviders = Record<SocialPlatform, boolean>;

export type SocialRunPlan = {
  providers: SocialRunProviders;
  queries: string[];
  maxResultsPerQuery: number;
  lookbackHours: number;
  requestPayload: Record<string, unknown>;
};

type StepResult = {
  step: string;
  status: "success" | "degraded" | "failed";
  started_at: string;
  finished_at: string;
  duration_ms: number;
  result?: Record<string, unknown>;
  error?: string;
};

type TriggerRunInput = {
  pipeline: IngestionPipeline;
  actor: TriggerActor;
  requestPayload: Record<string, unknown>;
  sourceNameOverride?: SourceConfigKey;
};

type SourceConfigKey =
  | "gdelt"
  | "institutionalRss"
  | "govUk"
  | "openweather"
  | "nws"
  | "secEdgar"
  | "ecb"
  | "oecd"
  | "fred"
  | "worldBank"
  | "podcastindex"
  | "wikidata"
  | "xSocial"
  | "redditSocial"
  | "youtubeSocial"
  | "blueskySocial";

const SOURCE_CONFIG: Record<
  SourceConfigKey,
  {
    sourceName: string;
    apiBaseUrl: string;
    provider: string;
    authType: "api_key" | "bearer_token" | "oauth2" | "none";
  }
> = {
  gdelt: {
    sourceName: "gdelt",
    apiBaseUrl: "https://api.gdeltproject.org/api/v2",
    provider: "gdelt",
    authType: "none",
  },
  institutionalRss: {
    sourceName: "institutional_rss",
    apiBaseUrl: "https://claritas.info/sources/institutional-rss",
    provider: "institutional_rss",
    authType: "none",
  },
  govUk: {
    sourceName: "govuk_search",
    apiBaseUrl: "https://www.gov.uk/api/search.json",
    provider: "govuk_search",
    authType: "none",
  },
  openweather: {
    sourceName: "openweather",
    apiBaseUrl: "https://api.openweathermap.org",
    provider: "openweather",
    authType: "api_key",
  },
  nws: {
    sourceName: "nws",
    apiBaseUrl: "https://api.weather.gov",
    provider: "nws",
    authType: "none",
  },
  secEdgar: {
    sourceName: "sec_edgar",
    apiBaseUrl: "https://data.sec.gov",
    provider: "sec_edgar",
    authType: "none",
  },
  ecb: {
    sourceName: "ecb",
    apiBaseUrl: "https://data-api.ecb.europa.eu/service/data",
    provider: "ecb",
    authType: "none",
  },
  oecd: {
    sourceName: "oecd",
    apiBaseUrl: "https://sdmx.oecd.org/public/rest/data",
    provider: "oecd",
    authType: "none",
  },
  fred: {
    sourceName: "fred",
    apiBaseUrl: "https://api.stlouisfed.org/fred",
    provider: "fred",
    authType: "api_key",
  },
  worldBank: {
    sourceName: "world_bank_wdi",
    apiBaseUrl: "https://api.worldbank.org/v2",
    provider: "world-bank",
    authType: "none",
  },
  podcastindex: {
    sourceName: "podcastindex",
    apiBaseUrl: "https://api.podcastindex.org/api/1.0",
    provider: "podcastindex",
    authType: "api_key",
  },
  wikidata: {
    sourceName: "wikidata",
    apiBaseUrl: "https://query.wikidata.org",
    provider: "wikidata",
    authType: "none",
  },
  xSocial: {
    sourceName: "x_social",
    apiBaseUrl: "https://api.x.com/2",
    provider: "x",
    authType: "bearer_token",
  },
  redditSocial: {
    sourceName: "reddit_social",
    apiBaseUrl: "https://oauth.reddit.com",
    provider: "reddit",
    authType: "oauth2",
  },
  youtubeSocial: {
    sourceName: "youtube_social",
    apiBaseUrl: "https://www.googleapis.com/youtube/v3",
    provider: "youtube",
    authType: "api_key",
  },
  blueskySocial: {
    sourceName: "bluesky_social",
    apiBaseUrl: "https://public.api.bsky.app",
    provider: "bluesky",
    authType: "none",
  },
};

const PIPELINE_SOURCE_DEFAULT: Record<IngestionPipeline, SourceConfigKey> = {
  news: "gdelt",
  weather: "openweather",
  market: "secEdgar",
  podcasts: "podcastindex",
  leadership: "wikidata",
  social: "blueskySocial",
};

const activeRunPromises = new Map<number, Promise<void>>();
const NEWS_RUN_LOCK_KEY = "claritas:ingestion-run:news";
const INGESTION_RUN_HEARTBEAT_SECONDS = clampInt(
  process.env.INGESTION_RUN_HEARTBEAT_SECONDS,
  5,
  60,
  15,
);
const NEWS_RELEASE_HANDOFF_STALE_SECONDS = clampInt(
  process.env.NEWS_RELEASE_HANDOFF_STALE_SECONDS,
  30,
  600,
  90,
);
const NEWS_ACTIVE_RUN_STALE_MINUTES = clampInt(
  process.env.NEWS_ACTIVE_RUN_STALE_MINUTES,
  15,
  240,
  90,
);

const INGESTION_SOURCE_NAMES = [
  "gdelt",
  "institutional_rss",
  "govuk_search",
  "openweather",
  "nws",
  "sec_edgar",
  "ecb",
  "oecd",
  "fred",
  "world_bank_wdi",
  "podcastindex",
  "wikidata",
  "x_social",
  "reddit_social",
  "youtube_social",
  "bluesky_social",
] as const;

const INGESTION_SOURCE_SQL = `('${INGESTION_SOURCE_NAMES.join("', '")}')`;

export class IngestionValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IngestionValidationError";
  }
}

function toIsoNow(): string {
  return new Date().toISOString();
}

function timestampToString(value: unknown): string {
  if (value instanceof Date) {
    const ts = value.getTime();
    if (!Number.isNaN(ts)) return value.toISOString();
    return toIsoNow();
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed) return trimmed;
  }
  return toIsoNow();
}

function timestampToDateKey(value: unknown): string | null {
  if (value instanceof Date) {
    const ts = value.getTime();
    if (!Number.isNaN(ts)) return value.toISOString().slice(0, 10);
    return null;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10);
    const parsed = Date.parse(trimmed);
    if (Number.isNaN(parsed)) return null;
    return new Date(parsed).toISOString().slice(0, 10);
  }
  return null;
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function asString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

function asBoolean(value: unknown, fallback: boolean): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "true" || normalized === "1" || normalized === "yes" || normalized === "on") return true;
    if (normalized === "false" || normalized === "0" || normalized === "no" || normalized === "off") return false;
  }
  return fallback;
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const parsed =
    typeof value === "number" && Number.isFinite(value)
      ? Math.trunc(value)
      : typeof value === "string" && value.trim()
        ? Number.parseInt(value, 10)
        : Number.NaN;
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(parsed, min), max);
}

function normalizeIso2(value: unknown, allowEmpty = false): string | undefined {
  const text = asString(value);
  if (!text) return allowEmpty ? undefined : undefined;
  if (!/^[a-zA-Z]{2}$/.test(text)) {
    throw new IngestionValidationError(`Invalid ISO2 country code: "${text}"`);
  }
  return text.toLowerCase();
}

function toErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function getPath(obj: unknown, path: string): unknown {
  if (!obj || typeof obj !== "object") return undefined;
  const parts = path.split(".");
  let current: unknown = obj;
  for (const part of parts) {
    if (!current || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

function emptyTotals(): IngestionTotals {
  return {
    inserted: 0,
    updated: 0,
    skipped: 0,
    http_failures: 0,
    db_errors: 0,
  };
}

function readTotal(stats: unknown, paths: string[]): number {
  for (const path of paths) {
    const value = getPath(stats, path);
    const numeric = toFiniteNumber(value);
    if (numeric != null) return numeric;
  }
  return 0;
}

function extractTotals(stats: unknown): IngestionTotals {
  return {
    inserted: readTotal(stats, ["totals.inserted", "inserted"]),
    updated: readTotal(stats, ["totals.updated", "updated"]),
    skipped: readTotal(stats, ["totals.skipped", "skipped"]),
    http_failures: readTotal(stats, ["totals.http_failures", "http_failures"]),
    db_errors: readTotal(stats, ["totals.db_errors", "db_errors"]),
  };
}

function mergeTotals(target: IngestionTotals, delta: IngestionTotals): void {
  target.inserted += delta.inserted;
  target.updated += delta.updated;
  target.skipped += delta.skipped;
  target.http_failures += delta.http_failures;
  target.db_errors += delta.db_errors;
}

function resolvePipeline(pipeline: string | null, sourceName: string): IngestionPipeline {
  if (
    pipeline === "news" ||
    pipeline === "weather" ||
    pipeline === "market" ||
    pipeline === "podcasts" ||
    pipeline === "leadership" ||
    pipeline === "social"
  ) {
    return pipeline;
  }
  if (sourceName === "gdelt") return "news";
  if (sourceName === "institutional_rss") return "news";
  if (sourceName === "govuk_search") return "news";
  if (sourceName === "openweather") return "weather";
  if (sourceName === "nws") return "weather";
  if (["sec_edgar", "ecb", "oecd", "fred", "world_bank_wdi"].includes(sourceName)) return "market";
  if (sourceName === "podcastindex") return "podcasts";
  if (sourceName === "wikidata") return "leadership";
  if (["x_social", "reddit_social", "youtube_social", "bluesky_social"].includes(sourceName)) return "social";
  return "news";
}

function normalizeStatus(status: string | null): IngestionRunStatus {
  if (status === "queued" || status === "running" || status === "success" || status === "failed") {
    return status;
  }
  return "unknown";
}

function normalizeLogLevel(level: string): IngestionLogLevel {
  if (level === "warn" || level === "error") return level;
  return "info";
}

function toAdminRun(row: RunRow): AdminIngestionRun {
  return {
    id: row.id,
    pipeline: resolvePipeline(row.pipeline, row.source_name),
    source_name: row.source_name,
    status: normalizeStatus(row.status),
    started_at: timestampToString(row.started_at),
    finished_at: row.finished_at == null ? null : timestampToString(row.finished_at),
    error: row.error,
    stats: row.stats ?? null,
    trigger_mode: row.trigger_mode,
    requested_by_email: row.requested_by_email,
    request_payload: row.request_payload ?? null,
    log_count: Number(row.log_count ?? 0),
  };
}

function toAdminLog(row: RunLogRow): AdminIngestionLog {
  return {
    id: row.id,
    run_id: row.run_id,
    logged_at: timestampToString(row.logged_at),
    level: normalizeLogLevel(row.level),
    message: row.message,
    context: row.context ?? null,
  };
}

async function ensureSource(
  pipeline: IngestionPipeline,
  sourceNameOverride?: SourceConfigKey
): Promise<SourceRow> {
  const sourceName = sourceNameOverride ?? PIPELINE_SOURCE_DEFAULT[pipeline];
  const cfg = SOURCE_CONFIG[sourceName];
  const { rows } = await query<SourceRow>(
    `INSERT INTO source (name, api_base_url, auth_type, metadata)
     VALUES ($1, $2, $4, jsonb_build_object('provider', $3::text))
     ON CONFLICT (name)
     DO UPDATE SET
       api_base_url = EXCLUDED.api_base_url,
       auth_type = EXCLUDED.auth_type,
       metadata = COALESCE(source.metadata, '{}'::jsonb) || jsonb_build_object('provider', $3::text)
     RETURNING id, name`,
    [cfg.sourceName, cfg.apiBaseUrl, cfg.provider, cfg.authType]
  );
  return rows[0];
}

async function createRun(input: TriggerRunInput): Promise<{ id: number }> {
  const source = await ensureSource(input.pipeline, input.sourceNameOverride);
  const stats = {
    pipeline: input.pipeline,
    steps: [],
    totals: emptyTotals(),
  };
  const { rows } = await query<{ id: number }>(
    `INSERT INTO ingestion_run (
      source_id, feed_id, started_at, finished_at, status, error, stats,
      pipeline, trigger_mode, requested_by_user_id, requested_by_email, request_payload
     )
     VALUES ($1, NULL, now(), NULL, 'queued', NULL, $2, $3, $4, $5, $6, $7)
     RETURNING id`,
    [
      source.id,
      JSON.stringify(stats),
      input.pipeline,
      input.actor.triggerMode,
      input.actor.userId,
      input.actor.email,
      JSON.stringify(input.requestPayload),
    ]
  );
  return rows[0];
}

async function createOrReuseNewsRun(
  input: TriggerRunInput,
  options: TriggerNewsRunOptions,
): Promise<{ id: number; shouldStart: boolean; reused: boolean; blockedByOtherRun: boolean }> {
  const source = await ensureSource(input.pipeline, input.sourceNameOverride);
  const stats = {
    pipeline: input.pipeline,
    steps: [],
    totals: emptyTotals(),
  };

  return withTransaction(async (client) => {
    // Every news trigger (automation, admin, and release) takes the same
    // transaction-scoped lock. The active check and insert are therefore one
    // atomic decision across API replicas without requiring a post-V52 index.
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended($1,0))",
      [NEWS_RUN_LOCK_KEY],
    );
    await client.query(
      `WITH reclaimed AS (
         UPDATE ingestion_run
         SET status='failed',
             finished_at=now(),
             updated_at=now(),
             error=COALESCE(error,$1),
             stats=COALESCE(stats,'{}'::jsonb) || jsonb_build_object(
               'reclaimed',true,
               'reclaimed_at',now(),
               'stale_timeout_minutes',$2::int
             )
         WHERE pipeline='news'
           AND status IN ('queued','running')
           AND started_at < now()-make_interval(mins => $2::int)
         RETURNING id
       )
       INSERT INTO ingestion_run_log (run_id,logged_at,level,message,context)
       SELECT id,now(),'error',$1,jsonb_build_object('stale_timeout_minutes',$2::int)
       FROM reclaimed`,
      [
        "Reclaimed stale news ingestion run before queuing a replacement.",
        NEWS_ACTIVE_RUN_STALE_MINUTES,
      ],
    );

    if (options.releaseId) {
      // A news task executes inside the API process. Once a rollout replaces
      // that process, its durable row can otherwise block the release for the
      // generic 90-minute stale window. Current processes heartbeat active
      // rows, so a release may safely reclaim only a row whose executor has
      // stopped reporting for the bounded handoff interval.
      await client.query(
        `WITH reclaimed AS (
           UPDATE ingestion_run
           SET status='failed',
               finished_at=now(),
               updated_at=now(),
               error=COALESCE(error,$1),
               stats=COALESCE(stats,'{}'::jsonb) || jsonb_build_object(
                 'release_handoff_reclaimed',true,
                 'release_handoff_reclaimed_at',now(),
                 'stale_heartbeat_seconds',$2::int,
                 'replacement_release_id',$3::text
               )
           WHERE pipeline='news'
             AND status IN ('queued','running')
             AND updated_at < now()-make_interval(secs => $2::int)
           RETURNING id
         )
         INSERT INTO ingestion_run_log (run_id,logged_at,level,message,context)
         SELECT id,now(),'error',$1,jsonb_build_object(
           'stale_heartbeat_seconds',$2::int,
           'replacement_release_id',$3::text
         )
         FROM reclaimed`,
        [
          "Reclaimed an orphaned news ingestion run during release handoff.",
          NEWS_RELEASE_HANDOFF_STALE_SECONDS,
          options.releaseId,
        ],
      );
    }

    const active = await client.query<{ id: number; release_id: string | null }>(
      `SELECT id,request_payload->>'release_id' AS release_id
       FROM ingestion_run
       WHERE pipeline='news' AND status IN ('queued','running')
       ORDER BY started_at DESC,id DESC
       LIMIT 1
       FOR UPDATE`,
    );
    if (active.rows[0]) {
      const sameReleaseOwner = !options.releaseId
        || active.rows[0].release_id === options.releaseId;
      return {
        id: active.rows[0].id,
        shouldStart: false,
        reused: sameReleaseOwner,
        blockedByOtherRun: !sameReleaseOwner,
      };
    }

    const inserted = await client.query<{ id: number }>(
      `INSERT INTO ingestion_run (
         source_id,feed_id,started_at,finished_at,status,error,stats,
         pipeline,trigger_mode,requested_by_user_id,requested_by_email,request_payload
       )
       VALUES ($1,NULL,now(),NULL,'queued',NULL,$2,$3,$4,$5,$6,$7)
       RETURNING id`,
      [
        source.id,
        JSON.stringify(stats),
        input.pipeline,
        input.actor.triggerMode,
        input.actor.userId,
        input.actor.email,
        JSON.stringify(input.requestPayload),
      ],
    );
    return {
      id: inserted.rows[0].id,
      shouldStart: true,
      reused: false,
      blockedByOtherRun: false,
    };
  });
}

async function updateRunStatus(
  runId: number,
  status: "running" | "success" | "failed",
  details?: { error?: string | null; stats?: Record<string, unknown>; finished?: boolean }
): Promise<boolean> {
  const finishedAt = details?.finished ? "now()" : "NULL";
  const { rows } = await query<{ id: number }>(
    `UPDATE ingestion_run
     SET status = $2,
         error = $3,
         stats = COALESCE($4::jsonb, stats),
         finished_at = ${finishedAt},
         updated_at = now()
     WHERE id = $1
       AND (($2='running' AND status='queued')
         OR ($2 IN ('success','failed') AND status='running'))
     RETURNING id`,
    [runId, status, details?.error ?? null, details?.stats ? JSON.stringify(details.stats) : null]
  );
  return Boolean(rows[0]);
}

async function appendRunLog(
  runId: number,
  level: IngestionLogLevel,
  message: string,
  context?: Record<string, unknown>
): Promise<void> {
  await query(
    `INSERT INTO ingestion_run_log (run_id, logged_at, level, message, context)
     VALUES ($1, now(), $2, $3, $4)`,
    [runId, level, message, context ? JSON.stringify(context) : null]
  );
}

async function safeAppendRunLog(
  runId: number,
  level: IngestionLogLevel,
  message: string,
  context?: Record<string, unknown>
): Promise<void> {
  try {
    await appendRunLog(runId, level, message, context);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error("Failed to append ingestion log:", err);
  }
}

function startRunTask(runId: number, task: () => Promise<void>) {
  let heartbeatInFlight = false;
  const heartbeat = setInterval(() => {
    if (heartbeatInFlight) return;
    heartbeatInFlight = true;
    void query(
      `UPDATE ingestion_run
       SET updated_at=now()
       WHERE id=$1 AND status IN ('queued','running')`,
      [runId],
    ).catch((error) => {
      // A missed beat remains recoverable; the release handoff requires
      // several consecutive misses before it can reclaim the row.
      console.warn(`Failed to heartbeat ingestion run ${runId}:`, error);
    }).finally(() => {
      heartbeatInFlight = false;
    });
  }, INGESTION_RUN_HEARTBEAT_SECONDS * 1_000);
  heartbeat.unref();
  const promise = (async () => {
    try {
      await task();
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(`Unhandled error in ingestion run ${runId}:`, err);
    } finally {
      clearInterval(heartbeat);
      activeRunPromises.delete(runId);
    }
  })();
  activeRunPromises.set(runId, promise);
}

export function buildNewsRunPlan(rawBody: unknown): NewsRunPlan {
  const body = asRecord(rawBody);
  const providersRaw = asRecord(body.providers);
  const gdeltRaw = asRecord(body.gdelt);
  const providers: NewsRunProviders = {
    gdelt: asBoolean(providersRaw.gdelt, true),
    institutionalRss: asBoolean(providersRaw.institutionalRss ?? providersRaw.institutional_rss, true),
    govUk: asBoolean(providersRaw.govUk ?? providersRaw.gov_uk ?? providersRaw.govuk, true),
  };
  if (!providers.gdelt && !providers.institutionalRss && !providers.govUk) {
    throw new IngestionValidationError("Select at least one news provider.");
  }
  const requestedTimespan = asString(gdeltRaw.timespan) ?? "1h";
  const timespanMatch = /^(\d+)(min|h|d)$/i.exec(requestedTimespan);
  if (!timespanMatch) {
    throw new IngestionValidationError("gdelt.timespan must use GDELT duration syntax such as 1h or 1d.");
  }
  const timespanMinutes = Number.parseInt(timespanMatch[1], 10)
    * ({ min: 1, h: 60, d: 1440 }[timespanMatch[2].toLowerCase()] ?? 0);
  if (!Number.isFinite(timespanMinutes) || timespanMinutes < 60) {
    throw new IngestionValidationError("gdelt.timespan must be at least 1h; the DOC API rejects shorter windows.");
  }
  const gdelt = {
    timespan: requestedTimespan.toLowerCase(),
    // Incremental metadata acquisition is independent of DOC search limits.
    // Keep each run bounded while admitting a broader multilingual sample.
    maxRecords: clampInt(gdeltRaw.maxRecords ?? gdeltRaw.max_records, 1, 250, 120),
    // Event and GKG archives previously processed 750 rows once per hour.
    // Four 190-row polls retain roughly that hourly workload at lower latency.
    maxRawRows: clampInt(gdeltRaw.maxRawRows ?? gdeltRaw.max_raw_rows, 25, 190, 190),
  };
  const runTranslations = asBoolean(
    body.runTranslations ?? body.run_translations ?? body.translateHeadlines ?? body.translate_headlines,
    true,
  );
  const releaseId = asString(body.releaseId ?? body.release_id);
  if (releaseId && !/^[A-Za-z0-9._-]{1,128}$/.test(releaseId)) {
    throw new IngestionValidationError("releaseId must contain only letters, numbers, dots, underscores, or hyphens.");
  }
  return {
    providers,
    gdelt,
    runTranslations,
    ...(releaseId ? { releaseId } : {}),
    requestPayload: {
      providers,
      gdelt,
      run_translations: runTranslations,
      ...(releaseId ? { release_id: releaseId } : {}),
    },
  };
}

export function classifyGdeltNewsCoverage(
  result: Record<string, unknown>,
): "success" | "degraded" | "failed" {
  const primary = asRecord(result.gal_primary);
  if (primary.health === "busy") return "degraded";
  const intervalMs = Date.parse(asString(primary.latest_interval_at) ?? "");
  const healthyNoChange = primary.no_new_articles === true && Number.isFinite(intervalMs)
    && intervalMs <= Date.now() + 5 * 60_000 && Date.now() - intervalMs <= 30 * 60_000;
  if (["healthy", "degraded"].includes(asString(primary.health) ?? "")
      && (Number(primary.selected) > 0 || healthyNoChange)
      && Number.isFinite(Date.parse(asString(primary.latest_event_time) ?? ""))) {
    return primary.health === "degraded" || result.raw_archive_status === "degraded" ? "degraded" : "success";
  }
  const docRateLimitedWithRawCoverage = result.doc_status === "degraded"
    && result.raw_archive_status === "healthy"
    && /\bGDELT HTTP 429\b/i.test(asString(result.doc_error) ?? "")
    && Number(result.gkg_archives_scanned) >= 1
    && Number(result.gkg_sampled) >= 1
    && Number(result.gkg_canonical_country_url_probes) >= 1;
  // DOC is only one GDELT product. A provider throttle is degraded coverage,
  // rather than a total GDELT failure, when the same exact run still proves
  // that the raw archive path decoded and persisted country-bearing data.
  // Release health separately requires a fresh, assessed, diverse publisher
  // stream, so machine archives cannot stand in for user-visible reporting.
  if (docRateLimitedWithRawCoverage) return "degraded";
  if (result.health === "failed") return "failed";
  const rawArchiveDegraded = result.raw_archive_status === "degraded"
    || result.health === "degraded";
  if (result.doc_status === "healthy") return rawArchiveDegraded ? "degraded" : "success";
  if (result.doc_status === "healthy_partial") return "degraded";
  if (result.doc_status === "degraded_fallback") {
    const fallback = asRecord(result.gal_fallback);
    const selected = Number(fallback.selected);
    const latestEventTime = typeof fallback.latest_event_time === "string"
      ? Date.parse(fallback.latest_event_time)
      : Number.NaN;
    if (Number.isFinite(selected) && selected > 0 && Number.isFinite(latestEventTime)) return "degraded";
  }
  return "failed";
}

export function buildWeatherRunPlan(rawBody: unknown): WeatherRunPlan {
  const body = asRecord(rawBody);
  const country = normalizeIso2(body.country, true);
  const providerInput = asRecord(body.providers);
  const providers = {
    openweather: asBoolean(providerInput.openweather, true),
    nws: asBoolean(providerInput.nws, true),
  };
  if (!providers.openweather && !providers.nws) {
    throw new IngestionValidationError("Select at least one weather provider.");
  }
  if (providers.openweather && !process.env.OPENWEATHER_API_KEY) {
    throw new IngestionValidationError("OpenWeather selected but OPENWEATHER_API_KEY is not configured.");
  }
  return {
    country: country ? country.toUpperCase() : undefined,
    providers,
    requestPayload: { providers, ...(country ? { country: country.toUpperCase() } : {}) },
  };
}

export function buildMarketRunPlan(rawBody: unknown): MarketRunPlan {
  const body = asRecord(rawBody);
  const providerInput = asRecord(body.providers);
  const providers = {
    secEdgar: asBoolean(providerInput.secEdgar ?? providerInput.sec_edgar, true),
    ecb: asBoolean(providerInput.ecb, true),
    oecd: asBoolean(providerInput.oecd, true),
    fred: asBoolean(providerInput.fred, Boolean(process.env.FRED_API_KEY?.trim())),
    worldBank: asBoolean(providerInput.worldBank ?? providerInput.world_bank, true),
  };
  if (!providers.secEdgar && !providers.ecb && !providers.oecd && !providers.fred && !providers.worldBank) {
    throw new IngestionValidationError("Select at least one market provider.");
  }
  if (providers.fred && !process.env.FRED_API_KEY?.trim()) {
    throw new IngestionValidationError("FRED selected but FRED_API_KEY is not configured.");
  }

  return {
    providers,
    requestPayload: { providers },
  };
}

export function buildPodcastRunPlan(rawBody: unknown): PodcastRunPlan {
  if (!process.env.PODCASTINDEX_API_KEY?.trim() || !process.env.PODCASTINDEX_API_SECRET?.trim()) {
    throw new IngestionValidationError("PODCASTINDEX_API_KEY and PODCASTINDEX_API_SECRET must be configured.");
  }
  const body = asRecord(rawBody);
  const toList = (value: unknown): unknown[] => Array.isArray(value) ? value : value == null ? [] : [value];
  const feedIds = toList(body.feedIds ?? body.feed_ids)
    .map(Number)
    .filter((value) => Number.isSafeInteger(value) && value > 0)
    .slice(0, 50);
  const searchTerms = toList(body.searchTerms ?? body.search_terms)
    .map(asString)
    .filter((value): value is string => Boolean(value))
    .slice(0, 20);
  const params = podcastParamsFromEnv({
    feedIds,
    searchTerms,
    maxFeeds: clampInt(body.maxFeeds ?? body.max_feeds, 1, 50, 10),
    maxEpisodesPerFeed: clampInt(body.maxEpisodesPerFeed ?? body.max_episodes_per_feed, 1, 100, 10),
    since: toFiniteNumber(body.since) ?? undefined,
    fetchTranscripts: asBoolean(body.fetchTranscripts ?? body.fetch_transcripts, true),
    extractIntelligence: asBoolean(body.extractIntelligence ?? body.extract_intelligence, true),
  });
  if (!params.feedIds?.length && !params.searchTerms?.length) {
    throw new IngestionValidationError(
      "Provide feedIds/searchTerms or configure PODCAST_FEED_IDS/PODCAST_DISCOVERY_TERMS."
    );
  }
  return {
    ...params,
    requestPayload: {
      feedIds: params.feedIds,
      searchTerms: params.searchTerms,
      maxFeeds: params.maxFeeds,
      maxEpisodesPerFeed: params.maxEpisodesPerFeed,
      since: params.since,
      fetchTranscripts: params.fetchTranscripts,
      extractIntelligence: params.extractIntelligence,
    },
  };
}

export function buildLeadershipRunPlan(_rawBody: unknown): LeadershipRunPlan {
  return { requestPayload: {} };
}

export function buildSocialRunPlan(rawBody: unknown): SocialRunPlan {
  const body = asRecord(rawBody);
  const providerInput = asRecord(body.providers);
  const hasExplicitProviderSelection = body.providers != null;
  const statuses = new Map(getSocialProviderStatuses().map((status) => [status.id, status]));
  const selected = (platform: SocialPlatform, ...aliases: string[]): boolean => {
    const provided = [platform, ...aliases]
      .map((key) => providerInput[key])
      .find((value) => value !== undefined);
    return asBoolean(
      provided,
      hasExplicitProviderSelection ? false : Boolean(statuses.get(platform)?.available),
    );
  };
  const providers: SocialRunProviders = {
    x: selected("x", "twitter"),
    reddit: selected("reddit"),
    youtube: selected("youtube", "youTube"),
    bluesky: selected("bluesky", "blueSky", "bsky"),
  };
  const enabledProviders = (Object.entries(providers) as Array<[SocialPlatform, boolean]>)
    .filter(([, enabled]) => enabled)
    .map(([platform]) => platform);
  if (enabledProviders.length === 0) {
    throw new IngestionValidationError("Select at least one configured social provider.");
  }
  for (const platform of enabledProviders) {
    const status = statuses.get(platform);
    if (!status?.enabled) {
      throw new IngestionValidationError(`${status?.label ?? platform} social ingestion is disabled by configuration.`);
    }
    if (!status.configured) {
      throw new IngestionValidationError(
        `${status.label} selected but required access is not configured: ${status.required_environment.join(", ")}.`,
      );
    }
  }

  const queriesInput = body.queries ?? body.searchTerms ?? body.search_terms;
  const rawQueries = Array.isArray(queriesInput)
    ? queriesInput
    : typeof queriesInput === "string"
      ? queriesInput.split(/[|,\n]/g)
      : configuredSocialQueries();
  const queries = Array.from(new Set(
    rawQueries
      .map((value) => asString(value)?.replace(/\s+/g, " ").slice(0, 512).trim())
      .filter((value): value is string => Boolean(value)),
  )).slice(0, 10);
  if (queries.length === 0) {
    throw new IngestionValidationError("Provide at least one non-empty social discovery query.");
  }
  const maxResultsPerQuery = clampInt(
    body.maxResultsPerQuery ?? body.max_results_per_query,
    1,
    100,
    clampInt(process.env.SOCIAL_MAX_RESULTS_PER_QUERY, 1, 100, 25),
  );
  const lookbackHours = clampInt(
    body.lookbackHours ?? body.lookback_hours,
    1,
    168,
    clampInt(process.env.SOCIAL_LOOKBACK_HOURS, 1, 168, 24),
  );
  return {
    providers,
    queries,
    maxResultsPerQuery,
    lookbackHours,
    requestPayload: {
      providers,
      queries,
      max_results_per_query: maxResultsPerQuery,
      lookback_hours: lookbackHours,
      content_classification: "unverified_social_claim",
    },
  };
}

export function classifySocialProviderResult(
  result: Record<string, unknown>,
  expectedQueries: number,
): "success" | "degraded" | "failed" {
  const successfulQueries = Math.max(0, Number(result.successful_queries) || 0);
  const failedQueries = Math.max(0, Number(result.failed_queries) || 0);
  const httpFailures = Math.max(0, Number(result.http_failures) || 0);
  const dbErrors = Math.max(0, Number(result.db_errors) || 0);
  const fetched = Math.max(0, Number(result.fetched) || 0);
  const persisted = Math.max(0, Number(result.inserted) || 0) + Math.max(0, Number(result.updated) || 0);
  if (expectedQueries > 0 && (successfulQueries === 0 || failedQueries >= expectedQueries)) return "failed";
  if (fetched > 0 && persisted === 0 && dbErrors >= fetched) return "failed";
  if (failedQueries > 0 || httpFailures > 0 || dbErrors > 0 || Number(result.deferred_queries) > 0) return "degraded";
  return "success";
}

async function executeProviderStep(
  runId: number,
  steps: StepResult[],
  totals: IngestionTotals,
  step: string,
  action: () => Promise<Record<string, unknown>>,
  classifyResult?: (result: Record<string, unknown>) => "success" | "degraded" | "failed",
): Promise<boolean> {
  const startedAt = Date.now();
  await safeAppendRunLog(runId, "info", `Running ${step} ingest.`);
  try {
    const result = await action();
    mergeTotals(totals, extractTotals(result));
    const status = classifyResult?.(result) ?? "success";
    steps.push({
      step,
      status,
      started_at: new Date(startedAt).toISOString(),
      finished_at: toIsoNow(),
      duration_ms: Date.now() - startedAt,
      result,
    });
    await safeAppendRunLog(
      runId,
      status === "failed" ? "error" : status === "degraded" ? "warn" : "info",
      status === "failed"
        ? `${step} ingest completed without usable publisher coverage.`
        : status === "degraded" ? `${step} ingest completed in degraded mode.` : `${step} ingest completed.`,
      { result },
    );
    return status !== "failed";
  } catch (error) {
    const message = toErrorMessage(error);
    steps.push({
      step,
      status: "failed",
      started_at: new Date(startedAt).toISOString(),
      finished_at: toIsoNow(),
      duration_ms: Date.now() - startedAt,
      error: message,
    });
    totals.http_failures += 1;
    await safeAppendRunLog(runId, "error", `${step} ingest failed.`, { error: message });
    return false;
  }
}

async function executeNewsRun(runId: number, plan: NewsRunPlan): Promise<void> {
  const runStartedAt = Date.now();
  const steps: StepResult[] = [];
  const totals = emptyTotals();

  try {
    const started = await updateRunStatus(runId, "running");
    if (!started) {
      await safeAppendRunLog(runId, "warn", "News ingestion task did not start because the run is no longer queued.");
      return;
    }
    await safeAppendRunLog(runId, "info", "News ingestion run started.", {
      request: plan.requestPayload,
    });

    let currentProgress: NewsIngestionProgress = {};
    const progressWriter = createNewsProgressReporter(async (progress, step, phase) => {
      currentProgress = progress;
      await query(
        `UPDATE ingestion_run SET stats=$2::jsonb,updated_at=now()
         WHERE id=$1 AND status='running'`,
        [runId, JSON.stringify({ pipeline: "news", steps, totals, progress,
          duration_ms: Date.now() - runStartedAt })],
      );
      await safeAppendRunLog(runId, "info", `News acquisition progress: ${step} / ${phase}.`, progress[step]?.details);
    });
    const reportProgress = async (step: string, phase: string, details?: Record<string, unknown>) => {
      try { await progressWriter(step, phase, details); }
      catch (error) { console.warn("News acquisition progress reporting deferred:", toErrorMessage(error)); }
    };
    const providerTasks: Array<() => Promise<unknown>> = [];
    if (plan.providers.gdelt) {
      providerTasks.push(async () => {
        await executeProviderStep(runId, steps, totals, "gdelt/doc-event-gkg", async () => ingestGdelt({
          timespan: plan.gdelt.timespan,
          maxRecords: plan.gdelt.maxRecords,
          maxRawRows: plan.gdelt.maxRawRows,
          signal: AbortSignal.timeout(180_000),
          onProgress: (phase, details) => reportProgress("gdelt", phase, details),
        }), classifyGdeltNewsCoverage);
        await reportProgress("gdelt", "finished");
      });
    }
    if (plan.providers.institutionalRss) {
      providerTasks.push(async () => {
        await reportProgress("institutional_rss", "acquiring");
        await executeProviderStep(runId, steps, totals, "institutional-rss/primary-source-releases",
          ingestInstitutionalRss, (result) => result.health === "degraded" ? "degraded" : "success");
        await reportProgress("institutional_rss", "finished");
      });
    }
    if (plan.providers.govUk) {
      providerTasks.push(async () => {
        await reportProgress("govuk", "acquiring");
        await executeProviderStep(runId, steps, totals, "govuk-search/primary-source-news", ingestGovUkNews);
        await reportProgress("govuk", "finished");
      });
    }
    await runIndependentNewsProviders(providerTasks);

    const providerSteps = [...steps];
    const providerSucceeded = providerSteps.filter((step) => step.status !== "failed").length;
    if (providerSucceeded === 0) throw new Error("All selected news providers failed.");

    // Acquisition is complete once source records persist. Model availability
    // must not hold up this run or the next source poll; the durable translation
    // worker can resume unprocessed headlines after a restart or quota reset.
    const translation = plan.runTranslations
      ? queueNewsHeadlineTranslations()
      : { queued: false, reason: "Handled by the independent translation worker." };
    if (plan.runTranslations) {
      await safeAppendRunLog(runId, translation.queued ? "info" : "warn",
        translation.queued ? "Headline translations queued for background processing."
          : "Headline translations are awaiting background availability.", translation);
    }

    const degradedSteps = providerSteps.filter((step) => step.status !== "success").map((step) => step.step);
    const health = degradedSteps.length > 0 ? "degraded" : "healthy";
    const stats = {
      pipeline: "news",
      health,
      degraded_steps: degradedSteps,
      duration_ms: Date.now() - runStartedAt,
      steps,
      totals,
      progress: currentProgress,
      translation,
    };

    const completed = await updateRunStatus(runId, "success", {
      error: degradedSteps.length > 0 ? `Degraded provider steps: ${degradedSteps.join(", ")}` : null,
      stats,
      finished: true,
    });
    if (!completed) {
      await safeAppendRunLog(runId, "warn", "News ingestion acquisition completed after the run was cancelled or reclaimed.", {
        totals,
      });
      return;
    }
    await safeAppendRunLog(runId, health === "degraded" ? "warn" : "info", health === "degraded"
      ? "News ingestion run finished with degraded provider coverage."
      : "News ingestion run finished successfully.", {
      totals,
      degraded_steps: degradedSteps,
    });
  } catch (err) {
    const errorMessage = toErrorMessage(err);
    const stats = {
      pipeline: "news",
      duration_ms: Date.now() - runStartedAt,
      steps,
      totals,
    };
    const failed = await updateRunStatus(runId, "failed", {
      error: errorMessage,
      stats,
      finished: true,
    });
    if (!failed) return;
    await safeAppendRunLog(runId, "error", "News ingestion run failed.", {
      error: errorMessage,
      totals,
    });
  }
}

async function executeWeatherRun(runId: number, plan: WeatherRunPlan): Promise<void> {
  const runStartedAt = Date.now();
  const steps: StepResult[] = [];
  const totals = emptyTotals();

  try {
    await updateRunStatus(runId, "running");
    await safeAppendRunLog(runId, "info", "Weather ingestion run started.", {
      request: plan.requestPayload,
    });

    if (plan.providers.openweather) {
      await executeProviderStep(runId, steps, totals, "openweather/current-forecast5-air", async () =>
        ingestOpenWeatherCountryWeather(plan.country));
    }
    if (plan.providers.nws && (!plan.country || plan.country === "US")) {
      await executeProviderStep(runId, steps, totals, "nws/active-alerts", ingestNwsAlerts);
    }

    const succeeded = steps.filter((step) => step.status === "success").length;
    if (succeeded === 0) throw new Error("All selected weather providers failed.");

    const stats = {
      pipeline: "weather",
      duration_ms: Date.now() - runStartedAt,
      steps,
      totals,
    };

    await updateRunStatus(runId, "success", { stats, finished: true });
    await safeAppendRunLog(runId, "info", "Weather ingestion run finished successfully.", {
      totals,
    });
  } catch (err) {
    const errorMessage = toErrorMessage(err);
    const stats = {
      pipeline: "weather",
      duration_ms: Date.now() - runStartedAt,
      steps,
      totals,
    };
    await updateRunStatus(runId, "failed", {
      error: errorMessage,
      stats,
      finished: true,
    });
    await safeAppendRunLog(runId, "error", "Weather ingestion run failed.", {
      error: errorMessage,
      totals,
    });
  }
}

async function executeMarketRun(runId: number, plan: MarketRunPlan): Promise<void> {
  const runStartedAt = Date.now();
  const steps: StepResult[] = [];
  const totals = emptyTotals();

  try {
    await updateRunStatus(runId, "running");
    await safeAppendRunLog(runId, "info", "Market ingestion run started.", {
      request: plan.requestPayload,
    });

    // FRED is a small, allowlisted request set. Run it first so slower bulk
    // providers cannot delay configured energy and macro observations.
    if (plan.providers.fred) {
      await executeProviderStep(runId, steps, totals, "fred/public-institution-commodities-macro", ingestFredMarketData);
    }
    if (plan.providers.secEdgar) {
      await executeProviderStep(runId, steps, totals, "sec-edgar/filings-companyfacts", async () =>
        ingestSecEdgar());
    }
    if (plan.providers.ecb) {
      await executeProviderStep(runId, steps, totals, "ecb/fx-rates", async () => ingestEcbData());
    }
    if (plan.providers.oecd) {
      await executeProviderStep(runId, steps, totals, "oecd/monthly-share-price-indices", ingestOecdSharePrices);
    }
    if (plan.providers.worldBank) {
      await executeProviderStep(runId, steps, totals, "world-bank/world-development-indicators", ingestWorldBankIndicators);
    }
    const succeeded = steps.filter((step) => step.status === "success").length;
    if (succeeded === 0) throw new Error("All selected market providers failed.");

    const stats = {
      pipeline: "market",
      duration_ms: Date.now() - runStartedAt,
      steps,
      totals,
    };

    await updateRunStatus(runId, "success", { stats, finished: true });
    await safeAppendRunLog(runId, "info", "Market ingestion run finished successfully.", {
      totals,
    });
  } catch (err) {
    const errorMessage = toErrorMessage(err);
    const stats = {
      pipeline: "market",
      duration_ms: Date.now() - runStartedAt,
      steps,
      totals,
    };
    await updateRunStatus(runId, "failed", {
      error: errorMessage,
      stats,
      finished: true,
    });
    await safeAppendRunLog(runId, "error", "Market ingestion run failed.", {
      error: errorMessage,
      totals,
    });
  }
}

async function executePodcastRun(runId: number, plan: PodcastRunPlan): Promise<void> {
  const startedAt = Date.now();
  const totals = emptyTotals();
  try {
    await updateRunStatus(runId, "running");
    await safeAppendRunLog(runId, "info", "PodcastIndex ingestion run started.", { request: plan.requestPayload });
    const result = await ingestPodcastIndex(plan);
    totals.inserted = result.inserted;
    totals.updated = result.updated;
    totals.skipped = result.skipped;
    const stats = {
      pipeline: "podcasts",
      duration_ms: Date.now() - startedAt,
      totals,
      podcast: result,
    };
    await updateRunStatus(runId, "success", { stats, finished: true });
    await safeAppendRunLog(runId, "info", "PodcastIndex ingestion run finished successfully.", {
      totals,
      feeds: result.feeds,
      episodes: result.episodes,
      evidence_segments: result.evidence_segments,
      intelligence_signals: result.intelligence_signals,
    });
  } catch (err) {
    const errorMessage = toErrorMessage(err);
    await updateRunStatus(runId, "failed", {
      error: errorMessage,
      stats: { pipeline: "podcasts", duration_ms: Date.now() - startedAt, totals },
      finished: true,
    });
    await safeAppendRunLog(runId, "error", "PodcastIndex ingestion run failed.", { error: errorMessage, totals });
  }
}

async function executeLeadershipRun(runId: number, plan: LeadershipRunPlan): Promise<void> {
  const startedAt = Date.now();
  const totals = emptyTotals();
  try {
    await updateRunStatus(runId, "running");
    await safeAppendRunLog(runId, "info", "Wikidata leadership ingestion run started.", {
      request: plan.requestPayload,
    });
    const result = await ingestWikidataLeadership();
    totals.inserted = result.inserted;
    totals.updated = result.updated;
    totals.skipped = result.skipped;
    const stats = {
      pipeline: "leadership",
      duration_ms: Date.now() - startedAt,
      totals,
      leadership: result,
    };
    await updateRunStatus(runId, "success", { stats, finished: true });
    await safeAppendRunLog(runId, "info", "Wikidata leadership ingestion run finished successfully.", {
      totals,
      countries: result.countries,
      roles: result.roles,
      source_updated_at: result.source_updated_at,
      retrieved_at: result.retrieved_at,
    });
  } catch (err) {
    const errorMessage = toErrorMessage(err);
    await updateRunStatus(runId, "failed", {
      error: errorMessage,
      stats: { pipeline: "leadership", duration_ms: Date.now() - startedAt, totals },
      finished: true,
    });
    await safeAppendRunLog(runId, "error", "Wikidata leadership ingestion run failed.", {
      error: errorMessage,
      totals,
    });
  }
}

async function executeSocialRun(runId: number, plan: SocialRunPlan): Promise<void> {
  const startedAt = Date.now();
  const steps: StepResult[] = [];
  const totals = emptyTotals();
  try {
    await updateRunStatus(runId, "running");
    await safeAppendRunLog(runId, "info", "Social signal ingestion run started.", {
      request: plan.requestPayload,
      trust_policy: "Reviewed official publisher accounts are attributed reporting; other accounts remain unverified claims. Neither is independent corroboration.",
    });
    // Event discovery enriches acquisition; a correlation query failure must
    // not prevent an otherwise available provider from fetching new posts.
    let eventQueries: string[] = [];
    try {
      eventQueries = await socialEventDiscoveryQueries();
    } catch (error) {
      await safeAppendRunLog(runId, "warn", "Event-specific social discovery deferred; using configured queries.", {
        error: toErrorMessage(error),
      });
    }
    for (const platform of ["x", "reddit", "youtube", "bluesky"] as const) {
      const queries = platform === "bluesky" ? [...new Set([...plan.queries, ...eventQueries])].slice(0, 10) : plan.queries;
      if (!plan.providers[platform]) continue;
      await executeProviderStep(
        runId,
        steps,
        totals,
        `${platform}/attributed-social-signals`,
        () => ingestSocialProvider(platform, {
          queries,
          maxResultsPerQuery: plan.maxResultsPerQuery,
          lookbackHours: plan.lookbackHours,
        }),
        (result) => classifySocialProviderResult(result, queries.length),
      );
    }
    const succeeded = steps.filter((step) => step.status !== "failed").length;
    if (succeeded === 0) throw new Error("All selected social providers failed.");
    await executeProviderStep(runId, steps, totals, "social-context/event-linkage", async () => ({
      linked: await refreshSocialEventContext(),
    }));
    const degradedSteps = steps.filter((step) => step.status !== "success").map((step) => step.step);
    const stats = {
      pipeline: "social",
      health: degradedSteps.length > 0 ? "degraded" : "healthy",
      content_classification: "unverified_social_claim",
      duration_ms: Date.now() - startedAt,
      steps,
      totals,
    };
    await updateRunStatus(runId, "success", {
      error: degradedSteps.length > 0 ? `Degraded provider steps: ${degradedSteps.join(", ")}` : null,
      stats,
      finished: true,
    });
    await safeAppendRunLog(
      runId,
      degradedSteps.length > 0 ? "warn" : "info",
      degradedSteps.length > 0
        ? "Social signal ingestion finished with degraded provider coverage."
        : "Social signal ingestion finished successfully.",
      { totals, degraded_steps: degradedSteps },
    );
  } catch (err) {
    const errorMessage = toErrorMessage(err);
    await updateRunStatus(runId, "failed", {
      error: errorMessage,
      stats: {
        pipeline: "social",
        content_classification: "unverified_social_claim",
        duration_ms: Date.now() - startedAt,
        steps,
        totals,
      },
      finished: true,
    });
    await safeAppendRunLog(runId, "error", "Social signal ingestion run failed.", {
      error: errorMessage,
      totals,
    });
  }
}

export async function triggerNewsRun(input: {
  actor: TriggerActor;
  plan: NewsRunPlan;
}, options: TriggerNewsRunOptions = {}): Promise<TriggerNewsRunResult> {
  const sourceNameOverride: SourceConfigKey = input.plan.providers.gdelt
    ? "gdelt"
    : input.plan.providers.govUk ? "govUk" : "institutionalRss";
  const run = await createOrReuseNewsRun({
    pipeline: "news",
    actor: input.actor,
    requestPayload: input.plan.requestPayload,
    sourceNameOverride,
  }, options);
  if (run.blockedByOtherRun) {
    return {
      runId: run.id,
      reused: false,
      blockedByOtherRun: true,
    };
  }
  if (run.reused) {
    return {
      runId: run.id,
      reused: true,
      blockedByOtherRun: false,
    };
  }
  await safeAppendRunLog(run.id, "info", "News ingestion run queued.", {
    requested_by: input.actor.email || input.actor.userId,
    release_id: input.plan.releaseId ?? null,
    run_translations: input.plan.runTranslations,
  });
  startRunTask(run.id, () => executeNewsRun(run.id, input.plan));
  return {
    runId: run.id,
    reused: false,
    blockedByOtherRun: false,
  };
}

export async function cancelReleaseNewsRun(input: {
  runId: number;
  releaseId: string;
}): Promise<boolean> {
  return withTransaction(async (client) => {
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended($1,0))",
      [NEWS_RUN_LOCK_KEY],
    );
    const { rows } = await client.query<{ id: number }>(
      `UPDATE ingestion_run
       SET status='failed',
           finished_at=now(),
           updated_at=now(),
           error='Cancelled because its owning application release was rolled back.',
           stats=COALESCE(stats,'{}'::jsonb) || jsonb_build_object(
             'release_cancelled',true,
             'release_cancelled_at',now()
           )
       WHERE id=$1
         AND pipeline='news'
         AND trigger_mode='release_gate'
         AND request_payload->>'release_id'=$2
         AND status IN ('queued','running')
       RETURNING id`,
      [input.runId, input.releaseId],
    );
    if (!rows[0]) return false;
    await client.query(
      `INSERT INTO ingestion_run_log (run_id,logged_at,level,message,context)
       VALUES ($1,now(),'warn',$2,jsonb_build_object('release_id',$3::text))`,
      [
        input.runId,
        "Release-owned news ingestion run cancelled before application rollback.",
        input.releaseId,
      ],
    );
    return true;
  });
}

export async function triggerWeatherRun(input: {
  actor: TriggerActor;
  plan: WeatherRunPlan;
}): Promise<{ runId: number }> {
  const run = await createRun({
    pipeline: "weather",
    actor: input.actor,
    requestPayload: input.plan.requestPayload,
    sourceNameOverride: input.plan.providers.openweather ? "openweather" : "nws",
  });
  await safeAppendRunLog(run.id, "info", "Weather ingestion run queued.", {
    requested_by: input.actor.email || input.actor.userId,
  });
  startRunTask(run.id, () => executeWeatherRun(run.id, input.plan));
  return { runId: run.id };
}

export async function triggerMarketRun(input: {
  actor: TriggerActor;
  plan: MarketRunPlan;
}): Promise<{ runId: number }> {
  const run = await createRun({
    pipeline: "market",
    actor: input.actor,
    requestPayload: input.plan.requestPayload,
    sourceNameOverride: input.plan.providers.secEdgar
      ? "secEdgar" : input.plan.providers.ecb ? "ecb" : input.plan.providers.oecd ? "oecd"
        : input.plan.providers.fred ? "fred" : "worldBank",
  });
  await safeAppendRunLog(run.id, "info", "Market ingestion run queued.", {
    requested_by: input.actor.email || input.actor.userId,
  });
  startRunTask(run.id, () => executeMarketRun(run.id, input.plan));
  return { runId: run.id };
}

export async function triggerPodcastRun(input: {
  actor: TriggerActor;
  plan: PodcastRunPlan;
}): Promise<{ runId: number }> {
  const run = await createRun({
    pipeline: "podcasts",
    actor: input.actor,
    requestPayload: input.plan.requestPayload,
    sourceNameOverride: "podcastindex",
  });
  await safeAppendRunLog(run.id, "info", "PodcastIndex ingestion run queued.", {
    requested_by: input.actor.email || input.actor.userId,
  });
  startRunTask(run.id, () => executePodcastRun(run.id, input.plan));
  return { runId: run.id };
}

export async function triggerLeadershipRun(input: {
  actor: TriggerActor;
  plan: LeadershipRunPlan;
}): Promise<{ runId: number }> {
  const run = await createRun({
    pipeline: "leadership",
    actor: input.actor,
    requestPayload: input.plan.requestPayload,
    sourceNameOverride: "wikidata",
  });
  await safeAppendRunLog(run.id, "info", "Wikidata leadership ingestion run queued.", {
    requested_by: input.actor.email || input.actor.userId,
  });
  startRunTask(run.id, () => executeLeadershipRun(run.id, input.plan));
  return { runId: run.id };
}

export async function triggerSocialRun(input: {
  actor: TriggerActor;
  plan: SocialRunPlan;
}): Promise<{ runId: number }> {
  const sourceNameOverride: SourceConfigKey = input.plan.providers.x
    ? "xSocial"
    : input.plan.providers.reddit
      ? "redditSocial"
      : input.plan.providers.youtube
        ? "youtubeSocial"
        : "blueskySocial";
  const run = await createRun({
    pipeline: "social",
    actor: input.actor,
    requestPayload: input.plan.requestPayload,
    sourceNameOverride,
  });
  await safeAppendRunLog(run.id, "info", "Social signal ingestion run queued.", {
    requested_by: input.actor.email || input.actor.userId,
    providers: input.plan.providers,
    content_classification: "unverified_social_claim",
  });
  startRunTask(run.id, () => executeSocialRun(run.id, input.plan));
  return { runId: run.id };
}

export async function listRuns(options: {
  pipeline?: IngestionPipeline;
  limit?: number;
  offset?: number;
}): Promise<AdminIngestionRun[]> {
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
  const offset = Math.max(options.offset ?? 0, 0);
  const params: any[] = [];
  const where: string[] = [
    `s.name IN ${INGESTION_SOURCE_SQL}`,
  ];
  if (options.pipeline) {
    const pipelineIdx = params.push(options.pipeline);
    where.push(
      `(r.pipeline = $${pipelineIdx}
        OR ($${pipelineIdx} = 'news' AND s.name = 'gdelt')
        OR ($${pipelineIdx} = 'news' AND s.name = 'institutional_rss')
        OR ($${pipelineIdx} = 'news' AND s.name = 'govuk_search')
        OR ($${pipelineIdx} = 'weather' AND s.name = 'openweather')
        OR ($${pipelineIdx} = 'weather' AND s.name = 'nws')
        OR ($${pipelineIdx} = 'market' AND s.name = 'sec_edgar')
        OR ($${pipelineIdx} = 'market' AND s.name = 'ecb')
        OR ($${pipelineIdx} = 'market' AND s.name = 'oecd')
        OR ($${pipelineIdx} = 'market' AND s.name = 'fred')
        OR ($${pipelineIdx} = 'market' AND s.name = 'world_bank_wdi')
        OR ($${pipelineIdx} = 'podcasts' AND s.name = 'podcastindex')
        OR ($${pipelineIdx} = 'leadership' AND s.name = 'wikidata')
        OR ($${pipelineIdx} = 'social' AND s.name IN ('x_social','reddit_social','youtube_social','bluesky_social')))`
    );
  }
  const limitIdx = params.push(limit);
  const offsetIdx = params.push(offset);

  const { rows } = await query<RunRow>(
    `SELECT
       r.id,
       r.pipeline,
       s.name AS source_name,
       r.status,
       r.started_at,
       r.finished_at,
       r.error,
       r.stats,
       r.trigger_mode,
       r.requested_by_email,
       r.request_payload,
       COALESCE((
         SELECT COUNT(*)::int
         FROM ingestion_run_log l
         WHERE l.run_id = r.id
       ), 0) AS log_count
     FROM ingestion_run r
     JOIN source s ON s.id = r.source_id
     WHERE ${where.join(" AND ")}
     ORDER BY r.started_at DESC, r.id DESC
     LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
    params
  );

  return rows.map(toAdminRun);
}

export async function getRunDetail(
  runId: number,
  logLimit = 200
): Promise<{ run: AdminIngestionRun; logs: AdminIngestionLog[] } | null> {
  const { rows } = await query<RunRow>(
    `SELECT
       r.id,
       r.pipeline,
       s.name AS source_name,
       r.status,
       r.started_at,
       r.finished_at,
       r.error,
       r.stats,
       r.trigger_mode,
       r.requested_by_email,
       r.request_payload,
       COALESCE((
         SELECT COUNT(*)::int
         FROM ingestion_run_log l
         WHERE l.run_id = r.id
       ), 0) AS log_count
     FROM ingestion_run r
     JOIN source s ON s.id = r.source_id
     WHERE r.id = $1
       AND s.name IN ${INGESTION_SOURCE_SQL}
     LIMIT 1`,
    [runId]
  );
  if (!rows[0]) return null;

  const logs = await getRunLogs(runId, { limit: logLimit });
  return { run: toAdminRun(rows[0]), logs };
}

export async function getRunLogs(
  runId: number,
  options?: { afterId?: number; limit?: number }
): Promise<AdminIngestionLog[]> {
  const limit = Math.min(Math.max(options?.limit ?? 200, 1), 1000);
  const afterId = Math.max(options?.afterId ?? 0, 0);
  const { rows } = await query<RunLogRow>(
    `SELECT id, run_id, logged_at, level, message, context
     FROM ingestion_run_log
     WHERE run_id = $1
       AND id > $2
     ORDER BY id ASC
     LIMIT $3`,
    [runId, afterId, limit]
  );
  return rows.map(toAdminLog);
}

export async function getMetrics(options?: {
  days?: number;
  pipeline?: IngestionPipeline;
}): Promise<{ days: number; points: AdminIngestionMetricPoint[]; totals: AdminIngestionMetricTotal[] }> {
  const days = Math.min(Math.max(options?.days ?? 30, 1), 180);
  const params: any[] = [days];
  const where: string[] = [
    "r.started_at >= now() - make_interval(days => $1::int)",
    `s.name IN ${INGESTION_SOURCE_SQL}`,
  ];
  if (options?.pipeline) {
    const pipelineIdx = params.push(options.pipeline);
    where.push(
      `(r.pipeline = $${pipelineIdx}
        OR ($${pipelineIdx} = 'news' AND s.name = 'gdelt')
        OR ($${pipelineIdx} = 'news' AND s.name = 'institutional_rss')
        OR ($${pipelineIdx} = 'news' AND s.name = 'govuk_search')
        OR ($${pipelineIdx} = 'weather' AND s.name = 'openweather')
        OR ($${pipelineIdx} = 'weather' AND s.name = 'nws')
        OR ($${pipelineIdx} = 'market' AND s.name = 'sec_edgar')
        OR ($${pipelineIdx} = 'market' AND s.name = 'ecb')
        OR ($${pipelineIdx} = 'market' AND s.name = 'oecd')
        OR ($${pipelineIdx} = 'market' AND s.name = 'fred')
        OR ($${pipelineIdx} = 'market' AND s.name = 'world_bank_wdi')
        OR ($${pipelineIdx} = 'podcasts' AND s.name = 'podcastindex')
        OR ($${pipelineIdx} = 'leadership' AND s.name = 'wikidata')
        OR ($${pipelineIdx} = 'social' AND s.name IN ('x_social','reddit_social','youtube_social','bluesky_social')))`
    );
  }

  const { rows } = await query<MetricRunRow>(
    `SELECT
       r.pipeline,
       s.name AS source_name,
       r.status,
       r.started_at,
       r.stats
     FROM ingestion_run r
     JOIN source s ON s.id = r.source_id
     WHERE ${where.join(" AND ")}
     ORDER BY r.started_at ASC, r.id ASC`,
    params
  );

  const pointsByKey = new Map<string, AdminIngestionMetricPoint>();
  for (const row of rows) {
    const resolvedPipeline = resolvePipeline(row.pipeline, row.source_name);
    const dateKey = timestampToDateKey(row.started_at);
    if (!dateKey) continue;
    const key = `${dateKey}:${resolvedPipeline}`;
    if (!pointsByKey.has(key)) {
      pointsByKey.set(key, {
        date: dateKey,
        pipeline: resolvedPipeline,
        run_count: 0,
        success_count: 0,
        failed_count: 0,
        queued_count: 0,
        running_count: 0,
        inserted: 0,
        updated: 0,
        skipped: 0,
        http_failures: 0,
        db_errors: 0,
      });
    }
    const point = pointsByKey.get(key)!;
    point.run_count += 1;
    const status = normalizeStatus(row.status);
    if (status === "success") point.success_count += 1;
    if (status === "failed") point.failed_count += 1;
    if (status === "queued") point.queued_count += 1;
    if (status === "running") point.running_count += 1;

    const totals = extractTotals(row.stats);
    mergeTotals(point, totals);
  }

  const points = Array.from(pointsByKey.values()).sort((a, b) => {
    const dateCompare = a.date.localeCompare(b.date);
    if (dateCompare !== 0) return dateCompare;
    return a.pipeline.localeCompare(b.pipeline);
  });

  const totalsByPipeline = new Map<IngestionPipeline, AdminIngestionMetricTotal>();
  for (const point of points) {
    if (!totalsByPipeline.has(point.pipeline)) {
      totalsByPipeline.set(point.pipeline, {
        pipeline: point.pipeline,
        run_count: 0,
        success_count: 0,
        failed_count: 0,
        queued_count: 0,
        running_count: 0,
        inserted: 0,
        updated: 0,
        skipped: 0,
        http_failures: 0,
        db_errors: 0,
      });
    }
    const total = totalsByPipeline.get(point.pipeline)!;
    total.run_count += point.run_count;
    total.success_count += point.success_count;
    total.failed_count += point.failed_count;
    total.queued_count += point.queued_count;
    total.running_count += point.running_count;
    total.inserted += point.inserted;
    total.updated += point.updated;
    total.skipped += point.skipped;
    total.http_failures += point.http_failures;
    total.db_errors += point.db_errors;
  }

  return {
    days,
    points,
    totals: Array.from(totalsByPipeline.values()).sort((a, b) => a.pipeline.localeCompare(b.pipeline)),
  };
}
