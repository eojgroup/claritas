import { addCustomSocialSource } from "./custom-social-sources";
import { getTranslationAdminStatus, retryAdminTranslations } from "./translation-admin";
import { getEventConnections, generateEventExplanation } from "./intelligence/event-connections";
import { transportPositionFilters } from "./connectors/transport-position-filters";
import { applyOverviewSubscriptions, getSocialSubscriptions, saveSocialSubscriptions } from "./social-subscriptions";
import { getTransportOutlook } from "./connectors/transport-outlook";
import { startNewsImageWorker } from "./image-analysis/news-image-worker";
import { listNewsImages, getNewsImagePreview } from "./image-analysis/news-image-store";
import { startNewsTranslationWorker } from "./news-translation";
import express from "express";
import { createHash, randomBytes, randomUUID } from "crypto";
import { fetchPublicImage, ImageProxyError } from "./image-proxy";
import {
  discoverPodcastFeeds,
  ingestPodcastIndex,
  podcastParamsFromEnv,
  type PodcastIngestParams,
} from "./connectors/podcastindex";
import { ingestOpenWeatherCountryWeather } from "./connectors/openweather";
import { ingestNwsAlerts } from "./connectors/nws";
import { getCountryWeatherForecast, getCountryWeatherLatest } from "./connectors/weather";
import { ingestInstitutionalRss } from "./connectors/institutional-rss";
import {
  SOCIAL_SIGNAL_WARNING,
  getSocialCoverage,
  getSocialProviderStatuses,
  listSocialSignals,
} from "./connectors/social-media";
import { getGdeltEvents, getGdeltSignals, ingestGdelt } from "./connectors/gdelt";
import { getMarketFilings, getMarketIndicators, ingestSecEdgar } from "./connectors/sec-edgar";
import { getLatestFxRates, getLatestPolicyRates, ingestEcbData } from "./connectors/ecb";
import { ingestOecdSharePrices } from "./connectors/oecd";
import { getCountryMarketDetail, getCountryMarketOverview } from "./connectors/market-overview";
import { getMarketInstrumentCoverage, getMarketInstrumentSnapshots } from "./connectors/market-instruments";
import {
  getCountryLeadershipLatest,
  ingestWikidataLeadership,
} from "./connectors/wikidata-leadership";
import {
  getTransportEntity,
  getTransportPositions,
  getTransportPortActivity,
  getTransportOverview,
  getTransportRuntimeHealth,
  startTransportIngestionWorkers,
  type TransportMode,
} from "./connectors/transport";
import { isLoopbackAddress } from "./connectors/transport-runtime-health";
import {
  SINGAPORE_TRANSPORT_COUNTRY,
  buildSingaporeTransportHealthQuery,
  evaluateSingaporeTransportHealth,
  type SingaporeTransportHealthRow,
} from "./connectors/singapore-transport-health";
import {
  getDatabasePoolStats,
  isDatabaseUnavailableError,
  pool,
  query,
  startDatabasePoolMonitoring,
  withTransaction,
  withWorkerLease,
} from "./db";
import authRouter, { requireAuth, requirePaidAccess, requireRole } from "./auth";
import {
  IngestionValidationError,
  buildMarketRunPlan,
  buildNewsRunPlan,
  buildLeadershipRunPlan,
  buildPodcastRunPlan,
  buildSocialRunPlan,
  buildWeatherRunPlan,
  cancelReleaseNewsRun,
  getMetrics,
  getRunDetail,
  getRunLogs,
  listRuns,
  triggerMarketRun,
  triggerNewsRun,
  triggerLeadershipRun,
  triggerPodcastRun,
  triggerSocialRun,
  triggerWeatherRun,
  type IngestionPipeline,
} from "./ingestion-admin";
import {
  AutomationValidationError,
  getAutomationOverview,
  parseAutomationRulePatch,
  startIngestionAutomationWorker,
  trackDemandSignal,
  updateAutomationRule,
} from "./ingestion-automation";
import {
  ensureNewsSummaryTranslation,
  normalizeNewsLanguageCode,
} from "./news-translation";
import {
  NEWS_ASSESSMENT_METHODOLOGY,
  NEWS_CATEGORIES,
} from "./news-intelligence";
import { startNewsAssessmentWorker } from "./news-assessment-worker";
import { buildNewsReaderQuery } from "./news-reader-query";
import { getNewsTranslationAvailability } from "./news-translation";
import { attachTranslationAvailability, needsTranslationAvailability, type TranslationAvailability } from "./news-translation-presentation";
import { SharedReadCache } from "./shared-read-cache";
import { routeReadPriority, withReadPriority } from "./reader-work";
import { runsBackgroundWorkers, runtimeRole } from "./runtime-role";
import { DailyBriefingDispatcher } from "./daily-briefing-dispatch";
import { getIntelligenceOverview, normalizeOverviewOptions } from "./intelligence/overview";
import { startIntelligenceOverviewWorker } from "./intelligence/overview-snapshot";
import { normalizeIntelligenceDisplayLanguage } from "./intelligence/display-language";
import { NewsSearchValidationError } from "./news-search";
import { buildNewsCountryStatsQuery } from "./news-country-attribution";
import {
  buildNewsRuntimeHealthQuery,
  evaluateNewsRuntimeHealth,
  type NewsRuntimeHealthRow,
} from "./news-runtime-health";
import {
  BriefingGenerationError,
  generateDailySignalBriefing,
  getDailyBriefingGeneratorConfig,
  type DailyBriefingGenerationOptions,
  type GeneratedBriefingStatus,
} from "./briefing-generator";
import { checkLlmConnectionFromEnv, LlmConfigurationError, LlmProviderError } from "./llm";
import { getEmailRuntimeConfig, sendEmailVerificationEmail } from "./email";
import {
  getImportantEventEmailStatus,
  startImportantEventEmailWorker,
} from "./alert-email";
import {
  enqueueDuePersonalBriefingJobs,
  enqueuePersonalBriefingJob,
  getLatestPersonalBriefing,
  getPersonalBriefingJob,
  getPersonalBriefingReferenceOptions,
  processPersonalBriefingJob,
  startPersonalBriefingWorker,
} from "./personal-briefing";
import {
  getAlertCandidates,
  getIntelligenceEvent,
  listIntelligenceEvents,
  listIntelligenceLocations,
} from "./intelligence/service";
import { getEventBackboneHealth, startEventBackbone } from "./intelligence/event-bus";
import { getEventWeather } from "./intelligence/event-weather";
import { getEventTransport } from "./intelligence/event-transport";
import { parseInvestigationSource, resolveInvestigationSource } from "./intelligence/source-resolution";
import { getRapidSourceStatus, runFirmsNow, runUsgsNow, startRapidSourceWorker } from "./intelligence/rapid-sources";
import {
  enqueueEarthDiscovery,
  getEarthAssetBuffer,
  getGibsEventContext,
  getEarthObservationStatus,
  getEarthScene,
  listEarthObservations,
  requestEarthComparison,
  startEarthObservationWorker,
  requestEarthObservationAnalysis,
} from "./earth-observation/service";
import {
  ApnsRegistrationError,
  deactivateUserPushDevicesTx,
  getApnsStatus,
  registerPushDevice,
  startApnsDeliveryWorker,
  unregisterAllPushDevices,
  unregisterPushDevice,
} from "./apns";

const app = express();
// These caches contain shared provider / event data only. Their routes still
// execute the session and paid-access middleware for every request. Short TTLs
// bound ingestion visibility delay; simultaneous clients share one DB read.
const newsReadCache = new SharedReadCache({ ttlMs: 15_000, maxEntries: 64, maxBytes: 12 * 1024 * 1024 });
const eventReadCache = new SharedReadCache({ ttlMs: 10_000, staleWhileRevalidateMs: 30_000, maxEntries: 128, maxBytes: 8 * 1024 * 1024 });
const workspaceReadCache = new SharedReadCache({ ttlMs: 60_000, staleWhileRevalidateMs: 300_000, maxEntries: 128, maxBytes: 8 * 1024 * 1024 });
const sharedReadKey = (namespace: string, scope: unknown) =>
  `${namespace}:${createHash("sha256").update(JSON.stringify(scope, (_key, value) =>
    typeof value === "number" && !Number.isFinite(value) ? String(value) : value)).digest("hex")}`;
const PORT = process.env.PORT ? Number(process.env.PORT) : 8080;
const DAILY_BRIEFING_SCHEDULER_POLL_SECONDS = parseBoundedIntEnv(
  process.env.DAILY_BRIEFING_SCHEDULER_POLL_SECONDS,
  30,
  3600,
  60
);
const DAILY_BRIEFING_SCHEDULER_BATCH_SIZE = parseBoundedIntEnv(
  process.env.DAILY_BRIEFING_SCHEDULER_BATCH_SIZE,
  1,
  500,
  100
);
const DAILY_BRIEFING_SCHEDULER_RETRY_MINUTES = parseBoundedIntEnv(
  process.env.DAILY_BRIEFING_SCHEDULER_RETRY_MINUTES,
  5,
  240,
  15,
);

app.set("trust proxy", 1);
app.get("/healthz", (_req, res) => res.status(200).send("ok"));
app.get("/readyz", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    const poolStats = getDatabasePoolStats();
    res.setHeader("X-Claritas-DB-Pool-Waiting", String(poolStats.waiting));
    return res.status(200).send("ready");
  } catch (error) {
    console.warn("Readiness check failed: database unavailable.");
    return res.status(503).send("not ready");
  }
});
app.get("/internal/transport/runtime-health", (req, res) => {
  // This is a deployment-local release gate, not a public observability API.
  // Inspect the actual socket peer rather than proxy headers so the route
  // cannot be made public by spoofing X-Forwarded-For.
  if (!isLoopbackAddress(req.socket.remoteAddress)) {
    return res.status(404).send("not found");
  }
  const health = getTransportRuntimeHealth();
  res.setHeader("Cache-Control", "no-store");
  return res.status(health.ready ? 200 : 503).json(health);
});
app.get("/internal/transport/singapore-health", async (req, res) => {
  // Query the persisted snapshot directly on every request. This deliberately
  // bypasses the transport overview cache so release verification proves that
  // a vessel is currently positioned in Singapore, rather than merely linked
  // by flag, origin, destination or route metadata.
  if (!isLoopbackAddress(req.socket.remoteAddress)) {
    return res.status(404).send("not found");
  }
  res.setHeader("Cache-Control", "no-store");
  const freshnessSeconds = parseBoundedIntEnv(
    process.env.TRANSPORT_RUNTIME_FRESHNESS_SECONDS,
    60,
    1_800,
    900,
  );
  try {
    const result = await query<SingaporeTransportHealthRow>(
      buildSingaporeTransportHealthQuery(),
      [SINGAPORE_TRANSPORT_COUNTRY, freshnessSeconds],
    );
    const health = evaluateSingaporeTransportHealth(result.rows[0], {
      now: Date.now(),
      freshnessMilliseconds: freshnessSeconds * 1_000,
    });
    return res.status(health.ready ? 200 : 503).json(health);
  } catch (error) {
    console.error(JSON.stringify({
      event: "singapore_transport_health_failed",
      message: error instanceof Error ? error.message : String(error),
    }));
    return res.status(503).json({
      ready: false,
      state: "query_failed",
      country: SINGAPORE_TRANSPORT_COUNTRY,
      mode: "maritime",
      position_basis: "current_country_iso2",
      cache_bypassed: true,
    });
  }
});
app.get("/internal/news/runtime-health", async (req, res) => {
  if (!isLoopbackAddress(req.socket.remoteAddress)) {
    return res.status(404).send("not found");
  }
  res.setHeader("Cache-Control", "no-store");
  try {
    const rawRunId = typeof req.query.runId === "string" ? req.query.runId.trim() : "";
    const runId = /^[1-9][0-9]*$/.test(rawRunId) ? Number(rawRunId) : Number.NaN;
    if (!Number.isSafeInteger(runId) || runId <= 0) {
      return res.status(400).json({ ready: false, state: "invalid_release_run" });
    }
    const result = await query<NewsRuntimeHealthRow>(
      buildNewsRuntimeHealthQuery(),
      [NEWS_ASSESSMENT_METHODOLOGY, runId],
    );
    const health = evaluateNewsRuntimeHealth(result.rows[0]);
    return res.status(health.ready ? 200 : 503).json(health);
  } catch (error) {
    console.error(JSON.stringify({
      event: "news_runtime_health_failed",
      message: error instanceof Error ? error.message : String(error),
    }));
    return res.status(503).json({ ready: false, state: "query_failed" });
  }
});
app.post("/internal/news/refresh", async (req, res) => {
  if (!isLoopbackAddress(req.socket.remoteAddress)) {
    return res.status(404).send("not found");
  }
  res.setHeader("Cache-Control", "no-store");
  try {
    const releaseId = typeof req.query.releaseId === "string" ? req.query.releaseId.trim() : "";
    if (!/^[A-Za-z0-9._-]{1,128}$/.test(releaseId)) {
      return res.status(400).json({ error: "A valid releaseId is required." });
    }
    const run = await triggerNewsRun({
      actor: { userId: null, email: "release-gate@claritas.internal", triggerMode: "release_gate" },
      // Release verification only needs durable provider acquisition. Optional
      // AI translation continues on ordinary scheduled runs and cannot delay
      // or orphan the deployment gate.
      plan: buildNewsRunPlan({ runTranslations: false, releaseId }),
    }, { releaseId });
    return res.status(run.blockedByOtherRun ? 409 : 202).json({
      runId: run.runId,
      reused: run.reused,
      blocked_by_other_run: run.blockedByOtherRun,
      releaseId,
    });
  } catch (error) {
    return res.status(503).json({ error: error instanceof Error ? error.message : String(error) });
  }
});
app.post("/internal/news/refresh/:runId/cancel", async (req, res) => {
  if (!isLoopbackAddress(req.socket.remoteAddress)) {
    return res.status(404).send("not found");
  }
  res.setHeader("Cache-Control", "no-store");
  const runId = /^[1-9][0-9]*$/.test(req.params.runId) ? Number(req.params.runId) : Number.NaN;
  const releaseId = typeof req.query.releaseId === "string" ? req.query.releaseId.trim() : "";
  if (!Number.isSafeInteger(runId) || runId <= 0 || !/^[A-Za-z0-9._-]{1,128}$/.test(releaseId)) {
    return res.status(400).json({ cancelled: false, error: "A valid runId and releaseId are required." });
  }
  try {
    const cancelled = await cancelReleaseNewsRun({ runId, releaseId });
    return res.status(cancelled ? 200 : 409).json({ runId, releaseId, cancelled });
  } catch (error) {
    return res.status(503).json({
      runId,
      releaseId,
      cancelled: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
});
app.use(express.json());
app.use(express.urlencoded({ extended: false }));
app.use((req, _res, next) => withReadPriority(routeReadPriority(req.path, req.query.include_context === "true"), next));
app.get("/api/hello", (_req, res) => res.json({ hello: "world" }));
app.use("/api/auth", authRouter);

const requireAdminRole = requireRole("admin");
const requireSession = requireAuth();
const requireAuthenticated = requirePaidAccess();
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

let dailyBriefingSchedulerTimer: NodeJS.Timeout | null = null;
let dailyBriefingSchedulerRunning = false;

type AdminRoleRow = {
  id: number;
  key: string;
  description: string | null;
  user_count: number;
};

type AdminUserRow = {
  id: number;
  email: string | null;
  display_name: string | null;
  avatar_url: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  roles: string[] | null;
  providers: string[] | null;
  last_seen_at: string | null;
  subscription_id: number | null;
  subscription_status: string | null;
  subscription_provider: string | null;
  subscription_started_at: string | null;
  subscription_current_period_end: string | null;
  subscription_canceled_at: string | null;
  subscription_plan_code: string | null;
  subscription_plan_name: string | null;
};

type BillingPlanRow = {
  id: number;
  code: string;
  name: string;
  description: string | null;
  price_cents: number;
  currency: string;
  interval_unit: string;
  is_active: boolean;
  metadata: unknown;
};

type DailySignalBriefingStatus = "draft" | "published" | "archived";

type DailySignalBriefingRow = {
  id: number;
  briefing_date: string | Date;
  title: string;
  update_text: string;
  key_takeaways: unknown;
  status: DailySignalBriefingStatus;
  source_window_start: string | Date | null;
  source_window_end: string | Date | null;
  generated_by: string | null;
  metadata: unknown;
  published_at: string | Date | null;
  created_at: string | Date;
  updated_at: string | Date;
};

type DailySignalBriefingPayload = {
  title: string;
  update_text: string;
  key_takeaways: string[];
  status: DailySignalBriefingStatus;
  source_window_start: string | null;
  source_window_end: string | null;
  generated_by: string | null;
  metadata: Record<string, unknown>;
  published_at: string | null;
};

type DailyBriefingGenerationJobStatus = "queued" | "running" | "success" | "failed";

type DailyBriefingGenerationJobRow = {
  id: string;
  briefing_date: string | Date;
  status: DailyBriefingGenerationJobStatus;
  options: unknown;
  briefing_id: number | null;
  generation: unknown;
  error: string | null;
  created_at: string | Date;
  started_at: string | Date | null;
  finished_at: string | Date | null;
  updated_at: string | Date;
};

type DailyBriefingScheduleRow = {
  user_id: number;
  enabled: boolean;
  email_enabled: boolean;
  email_theme: "light" | "dark";
  scheduled_time: string;
  schedule_timezone: string;
  industries: string[];
  company_symbols: string[];
  country_iso2s: string[];
  regions: string[];
  max_items: number;
  last_scheduled_for: string | Date | null;
  last_triggered_at: string | Date | null;
  last_job_id: string | null;
  last_personal_job_id: string | null;
  created_at: string | Date;
  updated_at: string | Date;
};

type DueDailyBriefingScheduleRow = DailyBriefingScheduleRow & {
  local_schedule_date: string | Date;
};

class AdminApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const ADMIN_USER_BASE_SELECT = `
  SELECT
    u.id,
    u.email,
    u.display_name,
    u.avatar_url,
    u.is_active,
    u.created_at,
    u.updated_at,
    COALESCE(ARRAY_REMOVE(ARRAY_AGG(DISTINCT r.key), NULL), '{}') AS roles,
    COALESCE(ARRAY_REMOVE(ARRAY_AGG(DISTINCT ai.provider), NULL), '{}') AS providers,
    MAX(s.last_seen_at) AS last_seen_at,
    bs_latest.subscription_id,
    bs_latest.subscription_status,
    bs_latest.subscription_provider,
    bs_latest.subscription_started_at,
    bs_latest.subscription_current_period_end,
    bs_latest.subscription_canceled_at,
    bs_latest.subscription_plan_code,
    bs_latest.subscription_plan_name
  FROM app_user u
  LEFT JOIN auth_user_role ur ON ur.user_id = u.id
  LEFT JOIN auth_role r ON r.id = ur.role_id
  LEFT JOIN auth_identity ai ON ai.user_id = u.id
  LEFT JOIN auth_session s ON s.user_id = u.id
  LEFT JOIN LATERAL (
    SELECT
      bs.id AS subscription_id,
      bs.status AS subscription_status,
      bs.provider AS subscription_provider,
      bs.started_at AS subscription_started_at,
      bs.current_period_end AS subscription_current_period_end,
      bs.canceled_at AS subscription_canceled_at,
      bp.code AS subscription_plan_code,
      bp.name AS subscription_plan_name
    FROM billing_subscription bs
    JOIN billing_plan bp ON bp.id = bs.plan_id
    WHERE bs.user_id = u.id
    ORDER BY
      CASE
        WHEN bs.status IN ('active', 'trialing', 'grace_period') THEN 0
        WHEN bs.status = 'past_due' THEN 1
        ELSE 2
      END,
      COALESCE(bs.current_period_end, 'infinity'::timestamptz) DESC,
      bs.started_at DESC,
      bs.id DESC
    LIMIT 1
  ) bs_latest ON true
`;

function isValidRoleKey(key: string): boolean {
  return /^[a-z][a-z0-9_-]{1,31}$/.test(key);
}

function normalizeRoleKeys(raw: unknown): string[] {
  if (!Array.isArray(raw)) throw new AdminApiError(400, "body.roles must be an array of role keys.");
  const keys = raw
    .map((value) => (typeof value === "string" ? value.trim().toLowerCase() : ""))
    .filter(Boolean);
  for (const key of keys) {
    if (!isValidRoleKey(key)) throw new AdminApiError(400, `Invalid role key: ${key}`);
  }
  return Array.from(new Set(keys)).sort();
}

function toAdminUser(row: AdminUserRow) {
  const subscription =
    row.subscription_id == null
      ? null
      : {
          id: row.subscription_id,
          status: row.subscription_status,
          provider: row.subscription_provider,
          started_at: row.subscription_started_at,
          current_period_end: row.subscription_current_period_end,
          canceled_at: row.subscription_canceled_at,
          plan: {
            code: row.subscription_plan_code,
            name: row.subscription_plan_name,
          },
        };
  return {
    id: row.id,
    email: row.email,
    display_name: row.display_name,
    avatar_url: row.avatar_url,
    is_active: row.is_active,
    created_at: row.created_at,
    updated_at: row.updated_at,
    roles: row.roles || [],
    providers: row.providers || [],
    last_seen_at: row.last_seen_at,
    subscription,
  };
}

async function getAdminUserById(userId: number): Promise<ReturnType<typeof toAdminUser> | null> {
  const { rows } = await query<AdminUserRow>(
    `${ADMIN_USER_BASE_SELECT}
     WHERE u.id = $1
     GROUP BY
       u.id,
       bs_latest.subscription_id,
       bs_latest.subscription_status,
       bs_latest.subscription_provider,
       bs_latest.subscription_started_at,
       bs_latest.subscription_current_period_end,
       bs_latest.subscription_canceled_at,
       bs_latest.subscription_plan_code,
       bs_latest.subscription_plan_name
     LIMIT 1`,
    [userId]
  );
  return rows[0] ? toAdminUser(rows[0]) : null;
}

async function getActiveAdminCountTx(client: import("pg").PoolClient): Promise<number> {
  const { rows } = await client.query<{ count: number }>(
    `SELECT COUNT(DISTINCT ur.user_id)::int AS count
     FROM auth_user_role ur
     JOIN auth_role r ON r.id = ur.role_id
     JOIN app_user u ON u.id = ur.user_id
     WHERE r.key = 'admin'
       AND u.is_active = true`
  );
  return Number(rows[0]?.count || 0);
}

function parsePipeline(value: unknown): IngestionPipeline | undefined {
  if (
    value === "news" ||
    value === "weather" ||
    value === "market" ||
    value === "podcasts" ||
    value === "leadership" ||
    value === "social"
  ) {
    return value;
  }
  return undefined;
}

function parseBoundedIntEnv(raw: unknown, min: number, max: number, fallback: number): number {
  const parsed =
    typeof raw === "number" && Number.isFinite(raw)
      ? Math.trunc(raw)
      : typeof raw === "string" && raw.trim()
        ? Number.parseInt(raw, 10)
        : Number.NaN;
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(parsed, min), max);
}

function parsePodcastIngestParams(raw: unknown): PodcastIngestParams {
  const body = raw && typeof raw === "object" && !Array.isArray(raw)
    ? raw as Record<string, unknown>
    : {};
  const list = (value: unknown): unknown[] => Array.isArray(value) ? value : value == null ? [] : [value];
  const feedIds = list(body.feed_ids ?? body.feedIds)
    .map(Number)
    .filter((value) => Number.isSafeInteger(value) && value > 0)
    .slice(0, 50);
  const searchTerms = list(body.queries ?? body.search_terms ?? body.searchTerms)
    .map((value) => typeof value === "string" ? value.trim() : "")
    .filter(Boolean)
    .slice(0, 20);
  const booleanValue = (value: unknown, fallback: boolean) => {
    if (typeof value === "boolean") return value;
    if (typeof value === "string") return !["0", "false", "no", "off"].includes(value.trim().toLowerCase());
    return fallback;
  };
  return podcastParamsFromEnv({
    feedIds,
    searchTerms,
    maxFeeds: parseBoundedIntEnv(body.max_feeds_per_query ?? body.maxFeedsPerQuery ?? body.max_feeds ?? body.maxFeeds, 1, 50, 10),
    maxEpisodesPerFeed: parseBoundedIntEnv(body.max_episodes_per_feed ?? body.maxEpisodesPerFeed, 1, 100, 10),
    fetchTranscripts: booleanValue(body.fetch_transcripts ?? body.fetchTranscripts, true),
    extractIntelligence: booleanValue(body.process_intelligence ?? body.processIntelligence ?? body.extract_intelligence ?? body.extractIntelligence, true),
  });
}

function podcastErrorStatus(message: string): number {
  return message.includes("PODCASTINDEX_") || message.startsWith("Provide") ? 400 : 502;
}

function timestampToApiString(value: string | Date | null): string | null {
  if (value == null) return null;
  if (value instanceof Date) {
    const ts = value.getTime();
    return Number.isNaN(ts) ? null : value.toISOString();
  }
  const parsed = Date.parse(value);
  if (!Number.isNaN(parsed)) return new Date(parsed).toISOString();
  return value;
}

function dateToApiString(value: string | Date): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return value.slice(0, 10);
}

function timeToApiString(value: string | Date): string {
  if (value instanceof Date) return value.toISOString().slice(11, 16);
  const match = value.trim().match(/^(\d{2}):(\d{2})/);
  return match ? `${match[1]}:${match[2]}` : value.trim();
}

function parseBriefingDate(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new AdminApiError(400, "briefing_date is required.");
  }
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    throw new AdminApiError(400, "briefing_date must use YYYY-MM-DD.");
  }
  const parsed = Date.parse(`${trimmed}T00:00:00Z`);
  if (Number.isNaN(parsed) || new Date(parsed).toISOString().slice(0, 10) !== trimmed) {
    throw new AdminApiError(400, "briefing_date must be a valid date.");
  }
  return trimmed;
}

function parseBriefingStatus(value: unknown): DailySignalBriefingStatus {
  if (value == null || value === "") return "draft";
  if (typeof value !== "string") throw new AdminApiError(400, "status must be draft, published, or archived.");
  const normalized = value.trim().toLowerCase();
  if (normalized === "draft" || normalized === "published" || normalized === "archived") return normalized;
  throw new AdminApiError(400, "status must be draft, published, or archived.");
}

function parseGeneratedBriefingStatus(value: unknown): GeneratedBriefingStatus {
  const status = parseBriefingStatus(value);
  if (status === "archived") {
    throw new AdminApiError(400, "Generated briefings can only be draft or published.");
  }
  return status;
}

function sanitizeBriefingPayload(raw: unknown): DailySignalBriefingPayload {
  const body =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};

  const titleRaw = typeof body.title === "string" ? body.title.trim() : "";
  const updateRaw =
    typeof body.update_text === "string"
      ? body.update_text.trim()
      : typeof body.update === "string"
        ? body.update.trim()
        : "";
  const rawTakeaways = Array.isArray(body.key_takeaways)
    ? body.key_takeaways
    : Array.isArray(body.takeaways)
      ? body.takeaways
      : [];
  const keyTakeaways = rawTakeaways
    .map((value) => (typeof value === "string" ? value.trim() : ""))
    .filter(Boolean)
    .slice(0, 12);
  const metadata =
    body.metadata && typeof body.metadata === "object" && !Array.isArray(body.metadata)
      ? (body.metadata as Record<string, unknown>)
      : {};

  return {
    title: titleRaw || "Daily signal brief",
    update_text: updateRaw,
    key_takeaways: keyTakeaways,
    status: parseBriefingStatus(body.status),
    source_window_start: parseOptionalIsoDateTime(body.source_window_start, "source_window_start") ?? null,
    source_window_end: parseOptionalIsoDateTime(body.source_window_end, "source_window_end") ?? null,
    generated_by: typeof body.generated_by === "string" && body.generated_by.trim() ? body.generated_by.trim() : null,
    metadata,
    published_at: parseOptionalIsoDateTime(body.published_at, "published_at") ?? null,
  };
}

function toDailySignalBriefing(row: DailySignalBriefingRow) {
  return {
    id: Number(row.id),
    briefing_date: dateToApiString(row.briefing_date),
    title: row.title,
    update_text: row.update_text,
    key_takeaways: Array.isArray(row.key_takeaways) ? row.key_takeaways : [],
    status: row.status,
    source_window_start: timestampToApiString(row.source_window_start),
    source_window_end: timestampToApiString(row.source_window_end),
    generated_by: row.generated_by,
    metadata: row.metadata && typeof row.metadata === "object" ? row.metadata : {},
    published_at: timestampToApiString(row.published_at),
    created_at: timestampToApiString(row.created_at) || new Date().toISOString(),
    updated_at: timestampToApiString(row.updated_at) || new Date().toISOString(),
  };
}

async function upsertDailySignalBriefing(
  briefingDate: string,
  payload: DailySignalBriefingPayload
) {
  const { rows } = await query<DailySignalBriefingRow>(
    `INSERT INTO daily_signal_briefing (
       briefing_date,
       title,
       update_text,
       key_takeaways,
       status,
       source_window_start,
       source_window_end,
       generated_by,
       metadata,
       published_at
     )
     VALUES (
       $1::date,
       $2,
       $3,
       $4::jsonb,
       $5,
       $6,
       $7,
       $8,
       $9::jsonb,
       CASE WHEN $5 = 'published' THEN COALESCE($10::timestamptz, now()) ELSE $10::timestamptz END
     )
     ON CONFLICT (briefing_date)
     DO UPDATE SET
       title = EXCLUDED.title,
       update_text = EXCLUDED.update_text,
       key_takeaways = EXCLUDED.key_takeaways,
       status = EXCLUDED.status,
       source_window_start = EXCLUDED.source_window_start,
       source_window_end = EXCLUDED.source_window_end,
       generated_by = EXCLUDED.generated_by,
       metadata = EXCLUDED.metadata,
       published_at = CASE
         WHEN EXCLUDED.status = 'published'
           THEN COALESCE(EXCLUDED.published_at, daily_signal_briefing.published_at, now())
         ELSE EXCLUDED.published_at
       END,
       updated_at = now()
     RETURNING
       id,
       briefing_date,
       title,
       update_text,
       key_takeaways,
       status,
       source_window_start,
       source_window_end,
       generated_by,
       metadata,
       published_at,
       created_at,
       updated_at`,
    [
      briefingDate,
      payload.title,
      payload.update_text,
      JSON.stringify(payload.key_takeaways),
      payload.status,
      payload.source_window_start,
      payload.source_window_end,
      payload.generated_by,
      JSON.stringify(payload.metadata),
      payload.published_at,
    ]
  );
  if (!rows[0]) throw new AdminApiError(500, "Failed to upsert daily briefing.");
  return toDailySignalBriefing(rows[0]);
}

function asPlainObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

async function getDailySignalBriefingById(id: number) {
  const { rows } = await query<DailySignalBriefingRow>(
    `SELECT
       id,
       briefing_date,
       title,
       update_text,
       key_takeaways,
       status,
       source_window_start,
       source_window_end,
       generated_by,
       metadata,
       published_at,
       created_at,
       updated_at
     FROM daily_signal_briefing
     WHERE id = $1
     LIMIT 1`,
    [id]
  );
  return rows[0] ? toDailySignalBriefing(rows[0]) : null;
}

function toDailyBriefingGenerationJob(
  row: DailyBriefingGenerationJobRow,
  briefing: ReturnType<typeof toDailySignalBriefing> | null = null
) {
  return {
    id: row.id,
    briefing_date: dateToApiString(row.briefing_date),
    status: row.status,
    options: asPlainObject(row.options),
    briefing_id: row.briefing_id == null ? null : Number(row.briefing_id),
    briefing,
    generation: row.generation && typeof row.generation === "object" ? row.generation : null,
    error: row.error,
    created_at: timestampToApiString(row.created_at) || new Date().toISOString(),
    started_at: timestampToApiString(row.started_at),
    finished_at: timestampToApiString(row.finished_at),
    updated_at: timestampToApiString(row.updated_at) || new Date().toISOString(),
  };
}

function optionsFromGenerationJob(row: DailyBriefingGenerationJobRow): DailyBriefingGenerationOptions {
  const options = asPlainObject(row.options);
  const status = options.status === "draft" ? "draft" : "published";
  const optionalNumber = (value: unknown): number | undefined => {
    return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.trunc(value) : undefined;
  };
  return {
    briefingDate: dateToApiString(row.briefing_date),
    status,
    instructions: typeof options.instructions === "string" ? options.instructions : null,
    lookbackHours: optionalNumber(options.lookbackHours),
    maxNewsItems: optionalNumber(options.maxNewsItems),
    maxPodcastItems: optionalNumber(options.maxPodcastItems),
    maxMarketItems: optionalNumber(options.maxMarketItems),
    maxWeatherItems: optionalNumber(options.maxWeatherItems),
  };
}

function describeGenerationError(error: unknown): string {
  if (
    error instanceof AdminApiError ||
    error instanceof BriefingGenerationError ||
    error instanceof LlmConfigurationError ||
    error instanceof LlmProviderError
  ) {
    return error.message;
  }
  return error instanceof Error ? error.message : String(error);
}

async function createDailyBriefingGenerationJob(
  briefingDate: string,
  options: DailyBriefingGenerationOptions
) {
  const id = randomUUID();
  const { rows } = await query<DailyBriefingGenerationJobRow>(
    `INSERT INTO daily_signal_briefing_generation_job (
       id,
       briefing_date,
       status,
       options
     )
     VALUES ($1, $2::date, 'queued', $3::jsonb)
     RETURNING
       id,
       briefing_date,
       status,
       options,
       briefing_id,
       generation,
       error,
       created_at,
       started_at,
       finished_at,
       updated_at`,
    [id, briefingDate, JSON.stringify(options)]
  );
  if (!rows[0]) throw new AdminApiError(500, "Failed to queue daily briefing generation.");
  return toDailyBriefingGenerationJob(rows[0]);
}

async function getDailyBriefingGenerationJob(jobId: string) {
  const { rows } = await query<DailyBriefingGenerationJobRow>(
    `SELECT
       id,
       briefing_date,
       status,
       options,
       briefing_id,
       generation,
       error,
       created_at,
       started_at,
       finished_at,
       updated_at
     FROM daily_signal_briefing_generation_job
     WHERE id = $1
     LIMIT 1`,
    [jobId]
  );
  if (!rows[0]) return null;
  const briefing = rows[0].briefing_id == null ? null : await getDailySignalBriefingById(Number(rows[0].briefing_id));
  return toDailyBriefingGenerationJob(rows[0], briefing);
}

async function runDailyBriefingGenerationJob(jobId: string): Promise<void> {
  const { rows } = await query<DailyBriefingGenerationJobRow>(
    `UPDATE daily_signal_briefing_generation_job
     SET status = 'running',
         started_at = COALESCE(started_at, now()),
         updated_at = now()
     WHERE id = $1
       AND status = 'queued'
     RETURNING
       id,
       briefing_date,
       status,
       options,
       briefing_id,
       generation,
       error,
       created_at,
       started_at,
       finished_at,
       updated_at`,
    [jobId]
  );
  const job = rows[0];
  if (!job) return;

  try {
    const options = optionsFromGenerationJob(job);
    const generated = await generateDailySignalBriefing({ ...options, beforeGeneration: async () => {
      // A failure after inference starts must still count toward the daily model-call limit.
      await query(`UPDATE daily_signal_briefing_generation_job SET generation='{"phase":"inference_started"}'::jsonb,updated_at=now() WHERE id=$1`, [jobId]);
    } });
    const briefing = await upsertDailySignalBriefing(options.briefingDate, generated.payload);
    await query(
      `UPDATE daily_signal_briefing_generation_job
       SET status = 'success',
           briefing_id = $2,
           generation = $3::jsonb,
           error = NULL,
           finished_at = now(),
           updated_at = now()
       WHERE id = $1`,
      [jobId, briefing.id, JSON.stringify(generated.generation)]
    );
    await query(
      `UPDATE user_daily_briefing_schedule
       SET last_scheduled_for = pending_scheduled_for,
           pending_scheduled_for = NULL,
           updated_at = now()
       WHERE last_job_id = $1
         AND pending_scheduled_for IS NOT NULL`,
      [jobId],
    );
  } catch (error) {
    const message = describeGenerationError(error);
    console.error(`[daily-briefing-generation] job ${jobId} failed: ${message}`);
    await query(
      `UPDATE daily_signal_briefing_generation_job
       SET status = 'failed',
           error = $2,
           finished_at = now(),
           updated_at = now()
       WHERE id = $1`,
      [jobId, message]
    );
  }
}

function startDailyBriefingGenerationJob(jobId: string): void {
  if (!runsBackgroundWorkers) return;
  void dailyBriefingDispatcher.run(jobId).catch((error) => {
    console.error(`[daily-briefing-generation] job ${jobId} crashed:`, error);
  });
}

const dailyBriefingDispatcher = new DailyBriefingDispatcher({
  read: (sql) => query<{ id: string }>(sql),
  lease: withWorkerLease,
  process: runDailyBriefingGenerationJob,
});

function startDailyBriefingDispatchWorker(): void {
  const dispatch = () => void dailyBriefingDispatcher.run().catch((error) => {
    console.error(JSON.stringify({ event: "daily_briefing_dispatch_failed", message: describeGenerationError(error) }));
  });
  setInterval(dispatch, 15_000).unref();
  setTimeout(dispatch, 1_000).unref();
}

function normalizeBriefingScheduleTime(value: unknown): string {
  if (typeof value !== "string") {
    throw new AdminApiError(400, "scheduled_time must use HH:mm.");
  }
  const trimmed = value.trim();
  const match = trimmed.match(/^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/);
  if (!match) {
    throw new AdminApiError(400, "scheduled_time must use HH:mm.");
  }
  return `${match[1]}:${match[2]}`;
}

function normalizeBriefingScheduleTimezone(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new AdminApiError(400, "timezone is required.");
  }
  const timezone = value.trim();
  if (timezone.length > 64) {
    throw new AdminApiError(400, "timezone is too long.");
  }
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format(new Date());
  } catch {
    throw new AdminApiError(400, "timezone must be a valid IANA timezone.");
  }
  return timezone;
}

function normalizeBriefingSelectionList(
  value: unknown,
  fieldName: string,
  options: {
    maxItems: number;
    maxLength: number;
    uppercase?: boolean;
    pattern?: RegExp;
  }
): string[] {
  if (!Array.isArray(value)) {
    throw new AdminApiError(400, `${fieldName} must be an array of strings.`);
  }
  if (value.length > options.maxItems) {
    throw new AdminApiError(400, `${fieldName} supports at most ${options.maxItems} selections.`);
  }
  const values = value.map((entry) => {
    if (typeof entry !== "string") {
      throw new AdminApiError(400, `${fieldName} must contain only strings.`);
    }
    const trimmed = entry.replace(/\s+/g, " ").trim();
    if (!trimmed || trimmed.length > options.maxLength) {
      throw new AdminApiError(
        400,
        `${fieldName} values must be between 1 and ${options.maxLength} characters.`
      );
    }
    const normalized = options.uppercase ? trimmed.toUpperCase() : trimmed;
    if (options.pattern && !options.pattern.test(normalized)) {
      throw new AdminApiError(400, `${fieldName} contains an invalid value: ${trimmed}.`);
    }
    return normalized;
  });
  return Array.from(new Set(values));
}

function parseBriefingSchedulePatch(raw: unknown): {
  enabled?: boolean;
  email_enabled?: boolean;
  email_theme?: "light" | "dark";
  scheduled_time?: string;
  schedule_timezone?: string;
  industries?: string[];
  company_symbols?: string[];
  country_iso2s?: string[];
  regions?: string[];
  max_items?: number;
} {
  const body = asPlainObject(raw);
  const patch: {
    enabled?: boolean;
    email_enabled?: boolean;
    email_theme?: "light" | "dark";
    scheduled_time?: string;
    schedule_timezone?: string;
    industries?: string[];
    company_symbols?: string[];
    country_iso2s?: string[];
    regions?: string[];
    max_items?: number;
  } = {};

  if (Object.prototype.hasOwnProperty.call(body, "enabled")) {
    if (typeof body.enabled !== "boolean") {
      throw new AdminApiError(400, "enabled must be a boolean.");
    }
    patch.enabled = body.enabled;
  }

  if (Object.prototype.hasOwnProperty.call(body, "email_enabled")) {
    if (typeof body.email_enabled !== "boolean") {
      throw new AdminApiError(400, "email_enabled must be a boolean.");
    }
    patch.email_enabled = body.email_enabled;
  }

  if (Object.prototype.hasOwnProperty.call(body, "email_theme")) {
    if (body.email_theme !== "light" && body.email_theme !== "dark") {
      throw new AdminApiError(400, "email_theme must be light or dark.");
    }
    patch.email_theme = body.email_theme;
  }

  const scheduledTime = body.scheduled_time ?? body.schedule_time;
  if (typeof scheduledTime !== "undefined") {
    patch.scheduled_time = normalizeBriefingScheduleTime(scheduledTime);
  }

  const timezone = body.schedule_timezone ?? body.timezone;
  if (typeof timezone !== "undefined") {
    patch.schedule_timezone = normalizeBriefingScheduleTimezone(timezone);
  }

  if (Object.prototype.hasOwnProperty.call(body, "industries")) {
    patch.industries = normalizeBriefingSelectionList(body.industries, "industries", {
      maxItems: 20,
      maxLength: 80,
    });
  }
  if (Object.prototype.hasOwnProperty.call(body, "company_symbols")) {
    patch.company_symbols = normalizeBriefingSelectionList(
      body.company_symbols,
      "company_symbols",
      {
        maxItems: 50,
        maxLength: 16,
        uppercase: true,
        pattern: /^[A-Z0-9][A-Z0-9._-]*$/,
      }
    );
  }
  if (Object.prototype.hasOwnProperty.call(body, "country_iso2s")) {
    patch.country_iso2s = normalizeBriefingSelectionList(body.country_iso2s, "country_iso2s", {
      maxItems: 50,
      maxLength: 2,
      uppercase: true,
      pattern: /^[A-Z]{2}$/,
    });
  }
  if (Object.prototype.hasOwnProperty.call(body, "regions")) {
    patch.regions = normalizeBriefingSelectionList(body.regions, "regions", {
      maxItems: 20,
      maxLength: 80,
    });
  }
  if (Object.prototype.hasOwnProperty.call(body, "max_items")) {
    if (
      typeof body.max_items !== "number" ||
      !Number.isInteger(body.max_items) ||
      body.max_items < 3 ||
      body.max_items > 25
    ) {
      throw new AdminApiError(400, "max_items must be an integer between 3 and 25.");
    }
    patch.max_items = body.max_items;
  }

  return patch;
}

function toDailyBriefingSchedule(row: DailyBriefingScheduleRow) {
  return {
    user_id: Number(row.user_id),
    enabled: !!row.enabled,
    email_enabled: !!row.email_enabled,
    email_theme: row.email_theme === "light" ? "light" : "dark",
    scheduled_time: timeToApiString(row.scheduled_time),
    timezone: row.schedule_timezone,
    industries: Array.isArray(row.industries) ? row.industries : [],
    company_symbols: Array.isArray(row.company_symbols) ? row.company_symbols : [],
    country_iso2s: Array.isArray(row.country_iso2s) ? row.country_iso2s : [],
    regions: Array.isArray(row.regions) ? row.regions : [],
    max_items: Number(row.max_items) || 10,
    last_scheduled_for: row.last_scheduled_for ? dateToApiString(row.last_scheduled_for) : null,
    last_triggered_at: timestampToApiString(row.last_triggered_at),
    last_job_id: row.last_job_id,
    last_personal_job_id: row.last_personal_job_id,
    created_at: timestampToApiString(row.created_at) || new Date().toISOString(),
    updated_at: timestampToApiString(row.updated_at) || new Date().toISOString(),
  };
}

async function ensureUserDailyBriefingSchedule(userId: number): Promise<void> {
  await query(
    `INSERT INTO user_daily_briefing_schedule (user_id)
     VALUES ($1)
     ON CONFLICT (user_id) DO NOTHING`,
    [userId]
  );
}

async function getUserDailyBriefingSchedule(userId: number) {
  await ensureUserDailyBriefingSchedule(userId);
  const { rows } = await query<DailyBriefingScheduleRow>(
    `SELECT
       user_id,
       enabled,
       email_enabled,
       email_theme,
       scheduled_time::text AS scheduled_time,
       schedule_timezone,
       industries,
       company_symbols,
       country_iso2s,
       regions,
       max_items,
       last_scheduled_for,
       last_triggered_at,
       last_job_id,
       last_personal_job_id,
       created_at,
       updated_at
     FROM user_daily_briefing_schedule
     WHERE user_id = $1
     LIMIT 1`,
    [userId]
  );
  if (!rows[0]) throw new AdminApiError(500, "Failed to load daily briefing schedule.");
  return toDailyBriefingSchedule(rows[0]);
}

async function updateUserDailyBriefingSchedule(
  userId: number,
  patch: ReturnType<typeof parseBriefingSchedulePatch>
) {
  await ensureUserDailyBriefingSchedule(userId);
  const { rows } = await query<DailyBriefingScheduleRow>(
    `UPDATE user_daily_briefing_schedule
     SET enabled = COALESCE($2, enabled),
         scheduled_time = COALESCE($3::time, scheduled_time),
         schedule_timezone = COALESCE($4, schedule_timezone),
         email_enabled = COALESCE($5, email_enabled),
         industries = COALESCE($6::text[], industries),
         company_symbols = COALESCE($7::text[], company_symbols),
         country_iso2s = COALESCE($8::text[], country_iso2s),
         regions = COALESCE($9::text[], regions),
         max_items = COALESCE($10::int, max_items),
         email_theme = COALESCE($11, email_theme),
         updated_at = now()
     WHERE user_id = $1
     RETURNING
       user_id,
       enabled,
       email_enabled,
       email_theme,
       scheduled_time::text AS scheduled_time,
       schedule_timezone,
       industries,
       company_symbols,
       country_iso2s,
       regions,
       max_items,
       last_scheduled_for,
       last_triggered_at,
       last_job_id,
       last_personal_job_id,
       created_at,
       updated_at`,
    [
      userId,
      typeof patch.enabled === "boolean" ? patch.enabled : null,
      patch.scheduled_time ?? null,
      patch.schedule_timezone ?? null,
      typeof patch.email_enabled === "boolean" ? patch.email_enabled : null,
      patch.industries ?? null,
      patch.company_symbols ?? null,
      patch.country_iso2s ?? null,
      patch.regions ?? null,
      patch.max_items ?? null,
      patch.email_theme ?? null,
    ]
  );
  if (!rows[0]) throw new AdminApiError(500, "Failed to update daily briefing schedule.");
  return toDailyBriefingSchedule(rows[0]);
}

function getUtcBriefingDateForSchedule(localScheduleDate: string): string {
  const utcToday = new Date().toISOString().slice(0, 10);
  return localScheduleDate > utcToday ? utcToday : localScheduleDate;
}

async function getDueDailyBriefingSchedules(): Promise<DueDailyBriefingScheduleRow[]> {
  const { rows } = await query<DueDailyBriefingScheduleRow>(
    `SELECT
       user_id,
       enabled,
       scheduled_time::text AS scheduled_time,
       schedule_timezone,
       last_scheduled_for,
       last_triggered_at,
       last_job_id,
       timezone(schedule_timezone, now())::date AS local_schedule_date
     FROM user_daily_briefing_schedule
     WHERE enabled = true
       AND timezone(schedule_timezone, now())::time >= scheduled_time
       AND (
         last_scheduled_for IS NULL
         OR last_scheduled_for < timezone(schedule_timezone, now())::date
       )
       AND NOT EXISTS (
         SELECT 1
         FROM daily_signal_briefing_generation_job active_job
         WHERE active_job.id = user_daily_briefing_schedule.last_job_id
           AND active_job.status IN ('queued', 'running')
       )
       AND NOT EXISTS (
         SELECT 1
         FROM daily_signal_briefing_generation_job recent_failure
         WHERE recent_failure.id = user_daily_briefing_schedule.last_job_id
           AND recent_failure.status = 'failed'
           AND recent_failure.finished_at > now() - make_interval(mins => $2::int)
       )
     ORDER BY schedule_timezone ASC, scheduled_time ASC, user_id ASC
     LIMIT $1`,
    [DAILY_BRIEFING_SCHEDULER_BATCH_SIZE, DAILY_BRIEFING_SCHEDULER_RETRY_MINUTES]
  );
  return rows;
}

async function getActiveDailyBriefingGenerationJob(
  briefingDate: string
): Promise<DailyBriefingGenerationJobRow | null> {
  const { rows } = await query<DailyBriefingGenerationJobRow>(
    `SELECT id, briefing_date, status, options, briefing_id, generation, error,
            created_at, started_at, finished_at, updated_at
     FROM daily_signal_briefing_generation_job
     WHERE briefing_date = $1::date
       AND status IN ('queued', 'running')
     ORDER BY created_at DESC
     LIMIT 1`,
    [briefingDate]
  );
  return rows[0] ?? null;
}

async function ensurePublishedDailyBriefingGenerationJob(briefingDate: string): Promise<string | null> {
  const published = await query<{ id: number; is_digest: boolean }>(
    `SELECT id, COALESCE(metadata->'llm'->>'fallback', 'false') = 'true' AS is_digest
     FROM daily_signal_briefing
     WHERE briefing_date = $1::date AND status = 'published'
     LIMIT 1`,
    [briefingDate]
  );
  if (published.rows[0] && !published.rows[0].is_digest) return null;
  if (published.rows[0]?.is_digest) {
    const retries = await query<{ allowed: boolean }>(
      `SELECT count(*) < 3 AND COALESCE(max(created_at), '-infinity'::timestamptz) < now() - interval '1 hour' AS allowed
       FROM daily_signal_briefing_generation_job WHERE briefing_date = $1::date
         AND NOT (status='failed' AND generation IS NULL AND COALESCE(error,'') ~* '(canceling statement due to statement timeout|query read timeout|connection timeout|connection terminated)')`,
      [briefingDate],
    );
    if (!retries.rows[0]?.allowed) return null;
  }

  const activeJob = await getActiveDailyBriefingGenerationJob(briefingDate);
  if (activeJob) {
    if (activeJob.status === "queued") startDailyBriefingGenerationJob(activeJob.id);
    return activeJob.id;
  }

  const job = await createDailyBriefingGenerationJob(briefingDate, {
    briefingDate,
    status: "published",
    lookbackHours: 24,
  });
  startDailyBriefingGenerationJob(job.id);
  return job.id;
}

async function markDailyBriefingSchedulesTriggered(
  userIds: number[],
  localScheduleDate: string,
  jobId: string | null,
): Promise<void> {
  if (userIds.length === 0) return;
  await query(
    `UPDATE user_daily_briefing_schedule
     SET last_scheduled_for = CASE WHEN $3::text IS NULL THEN $2::date ELSE last_scheduled_for END,
         pending_scheduled_for = CASE WHEN $3::text IS NULL THEN NULL ELSE $2::date END,
         last_triggered_at = now(),
         last_job_id = COALESCE($3, last_job_id),
         updated_at = now()
     WHERE user_id = ANY($1::bigint[])`,
    [userIds, localScheduleDate, jobId]
  );
}

async function recoverStaleDailyBriefingGenerationJobs(): Promise<void> {
  await query(
    `UPDATE daily_signal_briefing_generation_job
     SET status = 'failed',
         error = COALESCE(error, 'Recovered abandoned generation job after worker timeout.'),
         finished_at = COALESCE(finished_at, now()),
         updated_at = now()
     WHERE status = 'running' AND updated_at < now() - interval '30 minutes'`,
  );
}

async function runDailyBriefingSchedulerCycle(): Promise<void> {
  if (dailyBriefingSchedulerRunning) return;
  dailyBriefingSchedulerRunning = true;

  try {
    await withWorkerLease("daily-briefing-scheduler", 120, async () => {
      await recoverStaleDailyBriefingGenerationJobs();
      // A published fallback is useful coverage, but must not suppress synthesis
      // recovery for the rest of the day after a transient provider outage.
      const digests = await query<{ briefing_date: string | Date }>(
        `SELECT briefing_date FROM daily_signal_briefing
         WHERE briefing_date = (now() AT TIME ZONE 'UTC')::date
           AND status = 'published' AND metadata->'llm'->>'fallback' = 'true'`,
      );
      for (const digest of digests.rows) {
        await ensurePublishedDailyBriefingGenerationJob(dateToApiString(digest.briefing_date));
      }
      const dueSchedules = await getDueDailyBriefingSchedules();
      const scheduleGroups = new Map<string, {
        localScheduleDate: string;
        briefingDate: string;
        userIds: number[];
      }>();

      for (const row of dueSchedules) {
        const localScheduleDate = dateToApiString(row.local_schedule_date);
        const briefingDate = getUtcBriefingDateForSchedule(localScheduleDate);
        const key = `${localScheduleDate}:${briefingDate}`;
        const group = scheduleGroups.get(key) ?? { localScheduleDate, briefingDate, userIds: [] };
        group.userIds.push(Number(row.user_id));
        scheduleGroups.set(key, group);
      }

      for (const group of scheduleGroups.values()) {
        const jobId = await ensurePublishedDailyBriefingGenerationJob(group.briefingDate);
        await markDailyBriefingSchedulesTriggered(group.userIds, group.localScheduleDate, jobId);
      }

      await enqueueDuePersonalBriefingJobs(DAILY_BRIEFING_SCHEDULER_BATCH_SIZE);
    });
  } finally {
    dailyBriefingSchedulerRunning = false;
  }
}

function parseDailyBriefingSchedulerEnabled(): boolean {
  const raw = (process.env.DAILY_BRIEFING_SCHEDULER_ENABLED || "true").trim().toLowerCase();
  return !["false", "0", "off", "no"].includes(raw);
}

function startDailyBriefingSchedulerWorker(): void {
  if (!parseDailyBriefingSchedulerEnabled()) {
    console.log("Daily briefing scheduler disabled via DAILY_BRIEFING_SCHEDULER_ENABLED.");
    return;
  }
  if (dailyBriefingSchedulerTimer) return;

  console.log(`Daily briefing scheduler started (interval=${DAILY_BRIEFING_SCHEDULER_POLL_SECONDS}s).`);
  dailyBriefingSchedulerTimer = setInterval(() => {
    void runDailyBriefingSchedulerCycle().catch((error) => {
      console.error("Daily briefing scheduler cycle failed:", error);
    });
  }, DAILY_BRIEFING_SCHEDULER_POLL_SECONDS * 1000);

  setTimeout(() => {
    void runDailyBriefingSchedulerCycle().catch((error) => {
      console.error("Daily briefing scheduler initial cycle failed:", error);
    });
  }, 5_000);
}

function parseBillingStatus(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim().toLowerCase();
  if (
    normalized === "trialing" ||
    normalized === "active" ||
    normalized === "past_due" ||
    normalized === "grace_period" ||
    normalized === "canceled" ||
    normalized === "unpaid" ||
    normalized === "incomplete"
  ) {
    return normalized;
  }
  return undefined;
}

function parseOptionalIsoDateTime(value: unknown, fieldName: string): string | null | undefined {
  if (typeof value === "undefined") return undefined;
  if (value === null || value === "") return null;
  if (typeof value !== "string") {
    throw new AdminApiError(400, `${fieldName} must be an ISO date-time string or null.`);
  }
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) {
    throw new AdminApiError(400, `${fieldName} must be a valid date-time.`);
  }
  return new Date(parsed).toISOString();
}

function parseOptionalPositiveInt(value: unknown, fieldName: string, max: number): number | undefined {
  if (typeof value === "undefined" || value === null || value === "") return undefined;
  const parsed =
    typeof value === "number"
      ? Math.trunc(value)
      : typeof value === "string"
        ? Number.parseInt(value, 10)
        : Number.NaN;
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new AdminApiError(400, `${fieldName} must be a positive integer.`);
  }
  return Math.min(parsed, max);
}

function parseBriefingGenerationOptions(
  briefingDate: string,
  raw: unknown
): DailyBriefingGenerationOptions {
  const body =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const status =
    typeof body.publish === "boolean"
      ? body.publish
        ? "published"
        : "draft"
      : typeof body.status === "undefined"
        ? "published"
        : parseGeneratedBriefingStatus(body.status);
  const instructions =
    typeof body.instructions === "string"
      ? body.instructions.trim().slice(0, 2000)
      : typeof body.prompt === "string"
        ? body.prompt.trim().slice(0, 2000)
        : null;

  return {
    briefingDate,
    status,
    instructions,
    lookbackHours: parseOptionalPositiveInt(body.lookback_hours ?? body.lookbackHours, "lookback_hours", 168),
    maxNewsItems: parseOptionalPositiveInt(body.max_news_items ?? body.maxNewsItems, "max_news_items", 80),
    maxPodcastItems: parseOptionalPositiveInt(body.max_podcast_items ?? body.maxPodcastItems, "max_podcast_items", 40),
    maxMarketItems: parseOptionalPositiveInt(body.max_market_items ?? body.maxMarketItems, "max_market_items", 60),
    maxWeatherItems: parseOptionalPositiveInt(body.max_weather_items ?? body.maxWeatherItems, "max_weather_items", 80),
    maxLeadershipItems: parseOptionalPositiveInt(
      body.max_leadership_items ?? body.maxLeadershipItems,
      "max_leadership_items",
      250
    ),
  };
}

function sanitizeAutomationPayload(value: unknown): Record<string, unknown> | undefined {
  if (typeof value === "undefined") return undefined;
  if (value === null) return {};
  if (typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  throw new AdminApiError(400, "default_payload must be an object.");
}

function getRequestActor(res: express.Response): { userId: number | null; email: string | null; triggerMode: string } {
  const locals = res.locals as {
    auth?: {
      user?: {
        id?: number;
        email?: string | null;
      };
    };
  };
  return {
    userId: typeof locals.auth?.user?.id === "number" ? locals.auth.user.id : null,
    email: typeof locals.auth?.user?.email === "string" ? locals.auth.user.email : null,
    triggerMode: "admin_ui",
  };
}

function getAuthenticatedUserId(res: express.Response): number {
  const locals = res.locals as {
    auth?: {
      user?: {
        id?: number;
      };
    };
  };
  const userId = locals.auth?.user?.id;
  if (typeof userId !== "number") throw new AdminApiError(401, "unauthorized");
  return userId;
}

function requireIngestionAccess(req: express.Request, res: express.Response, next: express.NextFunction) {
  const sharedToken = process.env.INGEST_API_TOKEN;
  if (sharedToken) {
    const supplied = req.get("x-ingest-token");
    if (supplied && supplied === sharedToken) return next();
  }
  return requireAdminRole(req, res, next);
}

// Simple endpoint to test DB connectivity
app.get("/api/db/ping", async (_req, res) => {
  try {
    const { rows } = await pool.query("SELECT 1 as ok");
    res.json(rows[0]);
  } catch (e: any) {
    res.status(500).json({ error: e.message || String(e) });
  }
});

app.get("/api/billing/me", requireSession, async (_req, res) => {
  try {
    const locals = res.locals as {
      auth?: {
        user?: {
          billing?: unknown;
        };
      };
    };
    const billing = locals.auth?.user?.billing ?? null;
    if (!billing) return res.status(503).json({ error: "Subscription status is temporarily unavailable. Retry shortly." });
    return res.json({ billing });
  } catch (e: any) {
    return res.status(500).json({ error: e.message || String(e) });
  }
});

const handleGetDailyBriefingSchedule: express.RequestHandler = async (_req, res) => {
  try {
    const userId = getAuthenticatedUserId(res);
    const schedule = await getUserDailyBriefingSchedule(userId);
    return res.json({ schedule });
  } catch (e: any) {
    if (e instanceof AdminApiError) return res.status(e.status).json({ error: e.message });
    return res.status(500).json({ error: e.message || String(e) });
  }
};

const handleUpdateDailyBriefingSchedule: express.RequestHandler = async (req, res) => {
  try {
    const userId = getAuthenticatedUserId(res);
    const patch = parseBriefingSchedulePatch(req.body);
    const schedule = await updateUserDailyBriefingSchedule(userId, patch);
    return res.json({ schedule });
  } catch (e: any) {
    if (e instanceof AdminApiError) return res.status(e.status).json({ error: e.message });
    return res.status(500).json({ error: e.message || String(e) });
  }
};

app.get("/api/briefings/daily/schedule", requireSession, handleGetDailyBriefingSchedule);
app.put("/api/briefings/daily/schedule", requireSession, handleUpdateDailyBriefingSchedule);
app.get("/api/me/briefings/daily/schedule", requireSession, handleGetDailyBriefingSchedule);
app.put("/api/me/briefings/daily/schedule", requireSession, handleUpdateDailyBriefingSchedule);
app.get("/api/auth/me/briefings/daily/schedule", requireSession, handleGetDailyBriefingSchedule);
app.put("/api/auth/me/briefings/daily/schedule", requireSession, handleUpdateDailyBriefingSchedule);

app.get("/api/briefings/daily/preferences/options", requireSession, async (_req, res) => {
  try {
    const options = await getPersonalBriefingReferenceOptions();
    return res.json({ options });
  } catch (e: any) {
    return res.status(500).json({ error: e.message || String(e) });
  }
});

app.get("/api/briefings/daily/email/status", requireSession, async (_req, res) => {
  try {
    const userId = getAuthenticatedUserId(res);
    const { rows } = await query<{ email: string | null; email_verified: boolean }>(
      `SELECT email, email_verified FROM app_user WHERE id = $1 LIMIT 1`,
      [userId]
    );
    const emailConfig = getEmailRuntimeConfig();
    return res.json({
      email: {
        configured: emailConfig.configured,
        from: emailConfig.from,
        recipient: rows[0]?.email ?? null,
        recipient_verified: !!rows[0]?.email_verified,
      },
    });
  } catch (e: any) {
    return res.status(500).json({ error: e.message || String(e) });
  }
});

function validEmail(value: string | null): value is string {
  return !!value && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function verificationRedirect(verified: boolean): string {
  const base = getEmailRuntimeConfig().public_base_url;
  return `${base || ""}/?email_verification=${verified ? "success" : "invalid"}`;
}

app.post("/api/email-verifications", requireSession, async (_req, res) => {
  try {
    const userId = getAuthenticatedUserId(res);
    const { rows } = await query<{ email: string | null; email_verified: boolean; last_requested_at: string | Date | null }>(
      `SELECT u.email, u.email_verified, MAX(t.created_at) AS last_requested_at
       FROM app_user u LEFT JOIN email_verification_token t ON t.user_id = u.id
       WHERE u.id = $1 GROUP BY u.id`, [userId]
    );
    const user = rows[0];
    if (!user || !validEmail(user.email)) return res.status(400).json({ error: "Your account has no valid email address." });
    if (user.email_verified) return res.json({ ok: true, already_verified: true });
    if (user.last_requested_at && Date.now() - new Date(user.last_requested_at).getTime() < 60_000) {
      return res.status(429).json({ error: "Please wait one minute before requesting another verification email." });
    }
    const emailConfig = getEmailRuntimeConfig();
    if (!emailConfig.configured) return res.status(503).json({ error: "SMTP is not configured." });
    if (!emailConfig.public_base_url) return res.status(503).json({ error: "EMAIL_PUBLIC_BASE_URL is not configured." });
    const token = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    await query(`UPDATE email_verification_token SET consumed_at = now() WHERE user_id = $1 AND consumed_at IS NULL`, [userId]);
    await query(`INSERT INTO email_verification_token (user_id, email, token_hash, expires_at) VALUES ($1, $2, $3, now() + interval '1 hour')`, [userId, user.email, tokenHash]);
    await sendEmailVerificationEmail(user.email, `${emailConfig.public_base_url}/api/email-verifications/confirm?token=${encodeURIComponent(token)}`);
    return res.status(202).json({ ok: true });
  } catch (e: any) { return res.status(500).json({ error: e.message || String(e) }); }
});

app.get("/api/email-verifications/confirm", async (req, res) => {
  const token = typeof req.query.token === "string" ? req.query.token : "";
  if (!token) return res.redirect(303, verificationRedirect(false));
  try {
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const updated = await withTransaction(async (client) => {
      const { rows } = await client.query<{ user_id: number; email: string }>(
        `UPDATE email_verification_token SET consumed_at = now()
         WHERE token_hash = $1 AND consumed_at IS NULL AND expires_at > now()
         RETURNING user_id, email`, [tokenHash]
      );
      const verification = rows[0];
      if (!verification) return false;
      const result = await client.query(`UPDATE app_user SET email_verified = true WHERE id = $1 AND email = $2`, [verification.user_id, verification.email]);
      return result.rowCount === 1;
    });
    return res.redirect(303, verificationRedirect(updated));
  } catch { return res.redirect(303, verificationRedirect(false)); }
});

app.get("/api/briefings/daily/personal/latest", requireSession, async (_req, res) => {
  try {
    const userId = getAuthenticatedUserId(res);
    const briefing = await getLatestPersonalBriefing(userId);
    return res.json({ briefing });
  } catch (e: any) {
    return res.status(500).json({ error: e.message || String(e) });
  }
});

app.post("/api/briefings/daily/personal/preview", requireAuthenticated, async (_req, res) => {
  try {
    const userId = getAuthenticatedUserId(res);
    await ensureUserDailyBriefingSchedule(userId);
    const { rows } = await query<{ briefing_date: string | Date }>(
      `SELECT timezone(schedule_timezone, now())::date AS briefing_date
       FROM user_daily_briefing_schedule
       WHERE user_id = $1
       LIMIT 1`,
      [userId]
    );
    const briefingDate = dateToApiString(rows[0]?.briefing_date ?? new Date());
    const job = await enqueuePersonalBriefingJob(userId, briefingDate, {
      deliveryRequested: true,
      force: true,
    });
    void processPersonalBriefingJob(job.id).catch((error) => {
      console.error(`Personal briefing preview job ${job.id} failed to start:`, error);
    });
    return res.status(202).json({ job });
  } catch (e: any) {
    return res.status(500).json({ error: e.message || String(e) });
  }
});

app.get("/api/briefings/daily/personal/jobs/:id", requireSession, async (req, res) => {
  try {
    const userId = getAuthenticatedUserId(res);
    const job = await getPersonalBriefingJob(userId, req.params.id);
    if (!job) return res.status(404).json({ error: "Personal briefing job not found." });
    return res.json({ job });
  } catch (e: any) {
    return res.status(500).json({ error: e.message || String(e) });
  }
});

app.get("/api/briefings/daily/latest", requireAuthenticated, async (_req, res) => {
  try {
    const { rows } = await query<DailySignalBriefingRow>(
      `SELECT
         id,
         briefing_date,
         title,
         update_text,
         key_takeaways,
         status,
         source_window_start,
         source_window_end,
         generated_by,
         metadata,
         published_at,
         created_at,
         updated_at
       FROM daily_signal_briefing
       WHERE status = 'published'
       ORDER BY briefing_date DESC, updated_at DESC
       LIMIT 1`
    );
    return res.json({ briefing: rows[0] ? toDailySignalBriefing(rows[0]) : null });
  } catch (e: any) {
    return res.status(500).json({ error: e.message || String(e) });
  }
});

app.get("/api/admin/briefings/daily", requireAdminRole, async (req, res) => {
  try {
    const limit = Math.min(Math.max(parseInt(String(req.query.limit || "20"), 10) || 20, 1), 100);
    const { rows } = await query<DailySignalBriefingRow>(
      `SELECT
         id,
         briefing_date,
         title,
         update_text,
         key_takeaways,
         status,
         source_window_start,
         source_window_end,
         generated_by,
         metadata,
         published_at,
         created_at,
         updated_at
       FROM daily_signal_briefing
       ORDER BY briefing_date DESC, updated_at DESC
       LIMIT $1`,
      [limit]
    );
    return res.json({ briefings: rows.map(toDailySignalBriefing) });
  } catch (e: any) {
    return res.status(500).json({ error: e.message || String(e) });
  }
});

app.get("/api/admin/briefings/daily/generation/config", requireAdminRole, async (_req, res) => {
  try {
    return res.json({ generator: getDailyBriefingGeneratorConfig() });
  } catch (e: any) {
    return res.status(500).json({ error: e.message || String(e) });
  }
});

app.post("/api/admin/briefings/daily/generation/test", requireAdminRole, async (_req, res) => {
  try {
    const connection = await checkLlmConnectionFromEnv();
    return res.json({ connection });
  } catch (e: any) {
    if (e instanceof LlmConfigurationError) return res.status(503).json({ error: e.message });
    if (e instanceof LlmProviderError) return res.status(e.status).json({ error: e.message });
    return res.status(500).json({ error: e.message || String(e) });
  }
});

app.get("/api/admin/briefings/daily/generation/jobs/:jobId", requireAdminRole, async (req, res) => {
  try {
    const jobId = String(req.params.jobId || "").trim();
    if (!jobId) throw new AdminApiError(400, "jobId is required.");
    const job = await getDailyBriefingGenerationJob(jobId);
    if (!job) return res.status(404).json({ error: "Daily briefing generation job not found." });
    if (job.status === "queued") startDailyBriefingGenerationJob(job.id);
    return res.json({ job });
  } catch (e: any) {
    if (e instanceof AdminApiError) return res.status(e.status).json({ error: e.message });
    return res.status(500).json({ error: e.message || String(e) });
  }
});

app.post("/api/admin/briefings/daily/:date/generate", requireAdminRole, async (req, res) => {
  try {
    const briefingDate = parseBriefingDate(req.params.date);
    const options = parseBriefingGenerationOptions(briefingDate, req.body);
    const job = await createDailyBriefingGenerationJob(briefingDate, options);
    startDailyBriefingGenerationJob(job.id);
    res.setHeader("Location", `/api/admin/briefings/daily/generation/jobs/${encodeURIComponent(job.id)}`);
    return res.status(202).json({ job });
  } catch (e: any) {
    if (e instanceof AdminApiError) return res.status(e.status).json({ error: e.message });
    if (e instanceof BriefingGenerationError) return res.status(e.status).json({ error: e.message });
    if (e instanceof LlmConfigurationError) return res.status(503).json({ error: e.message });
    if (e instanceof LlmProviderError) return res.status(e.status).json({ error: e.message });
    return res.status(500).json({ error: e.message || String(e) });
  }
});

app.put("/api/admin/briefings/daily/:date", requireAdminRole, async (req, res) => {
  try {
    const briefingDate = parseBriefingDate(req.params.date);
    const payload = sanitizeBriefingPayload(req.body);
    const briefing = await upsertDailySignalBriefing(briefingDate, payload);
    return res.json({ briefing });
  } catch (e: any) {
    if (e instanceof AdminApiError) return res.status(e.status).json({ error: e.message });
    return res.status(500).json({ error: e.message || String(e) });
  }
});

app.post("/api/ingest/briefings/daily/:date/generate", requireIngestionAccess, async (req, res) => {
  try {
    const briefingDate = parseBriefingDate(req.params.date);
    const generated = await generateDailySignalBriefing(parseBriefingGenerationOptions(briefingDate, req.body));
    const briefing = await upsertDailySignalBriefing(briefingDate, generated.payload);
    return res.json({ briefing, generation: generated.generation });
  } catch (e: any) {
    if (e instanceof AdminApiError) return res.status(e.status).json({ error: e.message });
    if (e instanceof BriefingGenerationError) return res.status(e.status).json({ error: e.message });
    if (e instanceof LlmConfigurationError) return res.status(503).json({ error: e.message });
    if (e instanceof LlmProviderError) return res.status(e.status).json({ error: e.message });
    return res.status(500).json({ error: e.message || String(e) });
  }
});

app.put("/api/ingest/briefings/daily/:date", requireIngestionAccess, async (req, res) => {
  try {
    const briefingDate = parseBriefingDate(req.params.date);
    const payload = sanitizeBriefingPayload(req.body);
    const briefing = await upsertDailySignalBriefing(briefingDate, payload);
    return res.json({ briefing });
  } catch (e: any) {
    if (e instanceof AdminApiError) return res.status(e.status).json({ error: e.message });
    return res.status(500).json({ error: e.message || String(e) });
  }
});

// Cross-domain intelligence graph. These routes return evidence references and
// governed EO metadata; they never expose upstream provider credentials.
app.post("/api/intelligence/resolve-source", requireAuthenticated, async (req, res) => {
  const source = parseInvestigationSource(req.body);
  if (!source) return res.status(400).json({ error: "A supported source domain, record type and record id are required." });
  try {
    res.setHeader("Cache-Control", "no-store");
    return res.json(await resolveInvestigationSource(source));
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.get("/api/intelligence/overview", requireAuthenticated, async (req, res) => {
  let options;
  try {
    options = normalizeOverviewOptions({ hours: req.query.hours, country: req.query.country, topic: req.query.topic,
      priority: req.query.priority, bucket: req.query.bucket, q: req.query.q,
      displayLanguage: req.query.display_language });
  } catch (error) {
    return res.status(400).json({ error: error instanceof Error ? error.message : String(error) });
  }
  try {
    const [result, subscriptions] = await Promise.all([
      getIntelligenceOverview(options), getSocialSubscriptions(getAuthenticatedUserId(res)),
    ]);
    res.setHeader("Cache-Control", "private, no-store");
    return res.json(applyOverviewSubscriptions(result, subscriptions.accounts.filter(account => account.subscribed).map(account => account.account_id)));
  } catch (error) {
    console.error(JSON.stringify({ event: "overview_read_failed", message: describeGenerationError(error), pool: getDatabasePoolStats() }));
    res.setHeader("Retry-After", "5");
    return res.status(503).json({ error: "The overview is temporarily unavailable. Please retry shortly." });
  }
});

app.get("/api/intelligence/events", requireAuthenticated, async (req, res) => {
  let displayLanguage: string;
  try { displayLanguage = normalizeIntelligenceDisplayLanguage(req.query.display_language); }
  catch (error) { return res.status(400).json({ error: error instanceof Error ? error.message : String(error) }); }
  try {
    const since = typeof req.query.since === "string" && !Number.isNaN(Date.parse(req.query.since))
      ? new Date(req.query.since) : undefined;
    const country = typeof req.query.country === "string" ? req.query.country.trim().toUpperCase() : undefined;
    if (country && !/^[A-Z]{2}$/.test(country)) return res.status(400).json({ error: "country must be an ISO alpha-2 code." });
    const locationId = typeof req.query.location_id === "string" ? req.query.location_id.trim() : undefined;
    if (locationId && !UUID_PATTERN.test(locationId)) return res.status(400).json({ error: "location_id must be a UUID." });
    const status = typeof req.query.status === "string" ? req.query.status.trim().toLowerCase() : undefined;
    if (status && !["emerging", "active", "monitoring", "resolved", "dismissed"].includes(status)) {
      return res.status(400).json({ error: "Invalid event status." });
    }
    const severity = typeof req.query.severity === "string" ? req.query.severity.trim().toLowerCase() : undefined;
    if (severity && !["low", "medium", "high", "critical"].includes(severity)) {
      return res.status(400).json({ error: "Invalid event severity." });
    }
    const eventOptions = {
      limit: Number(req.query.limit) || 30,
      offset: Number(req.query.offset) || 0,
      status,
      severity,
      country,
      locationId,
      eventType: typeof req.query.event_type === "string" ? req.query.event_type.trim() : undefined,
      since,
      includeExpired: req.query.include_expired === "true",
      displayLanguage,
    };
    const events = await eventReadCache.get(sharedReadKey("events", eventOptions),
      () => listIntelligenceEvents(eventOptions));
    res.setHeader("Cache-Control", "private, max-age=15, stale-while-revalidate=30");
    return res.json({ events, count: events.length, generated_at: new Date().toISOString() });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.get("/api/intelligence/events/:id", requireAuthenticated, async (req, res) => {
  let displayLanguage: string;
  try { displayLanguage = normalizeIntelligenceDisplayLanguage(req.query.display_language); }
  catch (error) { return res.status(400).json({ error: error instanceof Error ? error.message : String(error) }); }
  try {
    if (!UUID_PATTERN.test(req.params.id)) return res.status(400).json({ error: "Event id must be a UUID." });
    const includeContext = req.query.include_context === "true";
    const result = await eventReadCache.get(sharedReadKey("event", { id: req.params.id, displayLanguage, includeContext }),
      () => getIntelligenceEvent(req.params.id, { displayLanguage, includeContext }));
    if (!result) return res.status(404).json({ error: "Intelligence event not found." });
    res.setHeader("Cache-Control", "private, max-age=15, stale-while-revalidate=30");
    return res.json(result);
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.get("/api/intelligence/events/:id/connections", requireAuthenticated, async (req, res) => {
  if (!UUID_PATTERN.test(req.params.id)) return res.status(400).json({ error: "Invalid event id." });
  try {
    const result = await getEventConnections(req.params.id);
    return result ? res.json(result) : res.status(404).json({ error: "Development not found" });
  } catch { return res.status(500).json({ error: "Development context unavailable" }); }
});
app.post("/api/intelligence/events/:id/connections/explanation", requireAuthenticated, async (req, res) => {
  if (!UUID_PATTERN.test(req.params.id)) return res.status(400).json({ error: "Invalid event id." });
  try {
    const result = await generateEventExplanation(req.params.id);
    return result ? res.json(result) : res.status(404).json({ error: "Development not found" });
  } catch { return res.status(500).json({ error: "Development context unavailable" }); }
});

app.get("/api/intelligence/events/:id/weather", requireAuthenticated, async (req, res) => {
  try {
    if (!UUID_PATTERN.test(req.params.id)) return res.status(400).json({ error: "Event id must be a UUID." });
    const displayLanguage = normalizeIntelligenceDisplayLanguage(req.query.display_language);
    const detail = await eventReadCache.get(sharedReadKey("event", { id: req.params.id, displayLanguage, includeContext: false }),
      () => getIntelligenceEvent(req.params.id, { displayLanguage }));
    if (!detail) return res.status(404).json({ error: "Intelligence event not found." });
    const weather = await workspaceReadCache.get(sharedReadKey("event-weather", { id: req.params.id, activity: detail.event.last_activity_time }),
      () => getEventWeather(detail.event));
    return res.json({ weather });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.get("/api/intelligence/events/:id/transport", requireAuthenticated, async (req, res) => {
  try {
    if (!UUID_PATTERN.test(req.params.id)) return res.status(400).json({ error: "Event id must be a UUID." });
    const displayLanguage = normalizeIntelligenceDisplayLanguage(req.query.display_language);
    const detail = await eventReadCache.get(sharedReadKey("event", { id: req.params.id, displayLanguage, includeContext: false }),
      () => getIntelligenceEvent(req.params.id, { displayLanguage }));
    if (!detail) return res.status(404).json({ error: "Intelligence event not found." });
    const transport = await workspaceReadCache.get(sharedReadKey("event-transport", { id: req.params.id, activity: detail.event.last_activity_time }),
      () => getEventTransport(detail.event, detail.evidence));
    return res.json({ transport });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.get("/api/intelligence/locations", requireAuthenticated, async (req, res) => {
  try {
    const locations = await listIntelligenceLocations({
      query: typeof req.query.q === "string" ? req.query.q.slice(0, 120) : undefined,
      type: typeof req.query.type === "string" ? req.query.type.trim() : undefined,
      country: typeof req.query.country === "string" ? req.query.country.trim() : undefined,
      monitoringTier: typeof req.query.monitoring_tier === "string" ? Number(req.query.monitoring_tier) : undefined,
      limit: Number(req.query.limit) || 100,
    });
    return res.json({ locations, count: locations.length });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.get("/api/intelligence/watchlist", requireAuthenticated, async (_req, res) => {
  try {
    const userId = getAuthenticatedUserId(res);
    const { rows } = await query(
      `SELECT id,user_id,watch_type,watch_key,minimum_severity,alerts_enabled,
              (COALESCE(metadata,'{}'::jsonb)-'email_enabled')
                || jsonb_build_object(
                     'email_enabled',metadata->'email_enabled'='true'::jsonb
                   ) AS metadata,
              created_at,updated_at
       FROM user_intelligence_watchlist
       WHERE user_id=$1 ORDER BY watch_type,watch_key`,
      [userId],
    );
    return res.json({ watches: rows });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.put("/api/intelligence/watchlist", requireAuthenticated, async (req, res) => {
  try {
    const userId = getAuthenticatedUserId(res);
    const watchType = typeof req.body?.watch_type === "string" ? req.body.watch_type.trim().toLowerCase() : "";
    const watchKey = typeof req.body?.watch_key === "string" ? req.body.watch_key.trim() : "";
    const severity = typeof req.body?.minimum_severity === "string" ? req.body.minimum_severity.trim().toLowerCase() : "high";
    const watchMetadata = {
      // Important-event email is a distinct, explicit opt-in. Unknown client
      // metadata is not persisted through this public mutation endpoint.
      email_enabled: req.body?.metadata?.email_enabled === true,
    };
    if (!["country", "location", "port", "airport", "chokepoint", "commodity", "market_symbol", "event_type"].includes(watchType)
        || !watchKey || watchKey.length > 160 || !["low", "medium", "high", "critical"].includes(severity)) {
      return res.status(400).json({ error: "A valid watch_type, watch_key and minimum_severity are required." });
    }
    const { rows } = await query(
      `INSERT INTO user_intelligence_watchlist (user_id,watch_type,watch_key,minimum_severity,alerts_enabled,metadata)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb)
       ON CONFLICT (user_id,watch_type,watch_key) DO UPDATE SET
         minimum_severity=EXCLUDED.minimum_severity,alerts_enabled=EXCLUDED.alerts_enabled,
         metadata=user_intelligence_watchlist.metadata || EXCLUDED.metadata,updated_at=now() RETURNING *`,
      [userId, watchType, watchKey, severity, req.body?.alerts_enabled !== false,
       JSON.stringify(watchMetadata)],
    );
    await query(`SELECT materialize_alert_candidate_recipients(NULL, $1)`, [userId]);
    return res.json({ watch: rows[0] });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.get("/api/intelligence/alerts", requireAuthenticated, async (req, res) => {
  try {
    const userId = getAuthenticatedUserId(res);
    const includeAcknowledged = ["1", "true", "yes"].includes(String(req.query.include_acknowledged ?? "").toLowerCase());
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 30));
    const { rows } = await query(
      `SELECT candidate.id,candidate.event_id,candidate.severity,candidate.title,candidate.body,
              candidate.created_at,candidate.updated_at,recipient.eligibility_status,
              recipient.acknowledged_at,recipient.matched_watch_id,recipient.metadata,
              event.event_type,event.primary_country_iso2,event.relevance_score,
              location.canonical_name AS location_name
       FROM alert_candidate_recipient recipient
       JOIN alert_candidate candidate ON candidate.id=recipient.candidate_id
       JOIN intelligence_event event ON event.id=candidate.event_id
       LEFT JOIN intelligence_location location ON location.id=event.primary_location_id
       WHERE recipient.user_id=$1 AND recipient.channel='in_app'
         AND recipient.eligibility_status IN ('eligible','delivered')
         AND ($2::boolean OR recipient.acknowledged_at IS NULL)
       ORDER BY CASE candidate.severity WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC,
                candidate.updated_at DESC
       LIMIT $3`,
      [userId, includeAcknowledged, limit],
    );
    return res.json({ alerts: rows, count: rows.length });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.patch("/api/intelligence/alerts/:id", requireAuthenticated, async (req, res) => {
  try {
    if (!UUID_PATTERN.test(req.params.id)) return res.status(400).json({ error: "Alert id must be a UUID." });
    const action = typeof req.body?.action === "string" ? req.body.action.trim().toLowerCase() : "";
    if (!['acknowledge', 'mute'].includes(action)) return res.status(400).json({ error: "action must be acknowledge or mute." });
    const userId = getAuthenticatedUserId(res);
    const { rows } = await query(
      `UPDATE alert_candidate_recipient SET
         acknowledged_at=CASE WHEN $3='acknowledge' THEN now() ELSE acknowledged_at END,
         eligibility_status=CASE WHEN $3='mute' THEN 'muted' ELSE eligibility_status END,
         updated_at=now()
       WHERE candidate_id=$1::uuid AND user_id=$2 AND channel='in_app'
       RETURNING *`,
      [req.params.id, userId, action],
    );
    return rows[0] ? res.json({ alert: rows[0] }) : res.status(404).json({ error: "Alert not found." });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.post("/api/intelligence/devices", requireAuthenticated, async (req, res) => {
  try {
    const device = await registerPushDevice(getAuthenticatedUserId(res), req.body ?? {});
    res.setHeader("Cache-Control", "private, no-store");
    return res.status(201).json({
      device,
      delivery_semantics: "APNs acceptance is tracked separately from user acknowledgement.",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (error instanceof ApnsRegistrationError) {
      return res.status(error.status).json({ error: message });
    }
    if (/device_token|environment|platform|installation_id|app_bundle_id/.test(message)) {
      return res.status(400).json({ error: message });
    }
    return res.status(500).json({ error: message });
  }
});

app.delete("/api/intelligence/devices", requireSession, async (_req, res) => {
  try {
    await unregisterAllPushDevices(getAuthenticatedUserId(res));
    return res.status(204).send();
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.delete("/api/intelligence/devices/:id", requireSession, async (req, res) => {
  try {
    if (!UUID_PATTERN.test(req.params.id)) return res.status(400).json({ error: "Device id must be a UUID." });
    const removed = await unregisterPushDevice(getAuthenticatedUserId(res), req.params.id);
    return removed ? res.status(204).send() : res.status(404).json({ error: "Push device not found." });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.delete("/api/intelligence/watchlist/:id", requireAuthenticated, async (req, res) => {
  try {
    if (!UUID_PATTERN.test(req.params.id)) return res.status(400).json({ error: "Watch id must be a UUID." });
    const userId = getAuthenticatedUserId(res);
    const { rows } = await query<{ id: string }>(
      `DELETE FROM user_intelligence_watchlist WHERE id=$1::uuid AND user_id=$2 RETURNING id`,
      [req.params.id, userId],
    );
    if (rows.length) await query(`SELECT materialize_alert_candidate_recipients(NULL, $1)`, [userId]);
    return rows.length ? res.status(204).send() : res.status(404).json({ error: "Watch not found." });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.get("/api/news-images", requireAuthenticated, async (req, res) => {
  try {
    const eventId = typeof req.query.event_id === "string" ? req.query.event_id : undefined;
    const country = typeof req.query.country === "string" ? req.query.country.toUpperCase() : undefined;
    if (eventId && !UUID_PATTERN.test(eventId)) return res.status(400).json({ error: "Invalid event id." });
    if (country && !/^[A-Z]{2}$/.test(country)) return res.status(400).json({ error: "Invalid country." });
    const images = await listNewsImages({ eventId, country, search: typeof req.query.search === "string" ? req.query.search : undefined, limit: Number(req.query.limit) || 30 });
    return res.json({ images, count: images.length });
  } catch (error) { return res.status(500).json({ error: error instanceof Error ? error.message : String(error) }); }
});
app.get("/api/news-images/:id/preview", requireAuthenticated, async (req, res) => {
  try {
    if (!UUID_PATTERN.test(req.params.id)) return res.status(400).send("Invalid image id.");
    const asset = await getNewsImagePreview(req.params.id);
    if (!asset) return res.status(404).send("Image unavailable or expired.");
    if (req.get("if-none-match") === `"${asset.content_hash}"`) return res.status(304).send();
    res.setHeader("Content-Type", "image/jpeg");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("ETag", `"${asset.content_hash}"`);
    res.setHeader("Cache-Control", "private, max-age=3600");
    return res.send(asset.preview);
  } catch { return res.status(503).send("Image temporarily unavailable."); }
});

app.get("/api/earth-observation/events/:eventId/gibs", requireAuthenticated, async (req, res) => {
  try {
    if (!UUID_PATTERN.test(req.params.eventId)) return res.status(400).json({ error: "Event id must be a UUID." });
    const context = await getGibsEventContext(req.params.eventId);
    return context ? res.json(context) : res.status(404).json({ error: "Intelligence event not found." });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const unavailable = /disabled|unavailable|requires .*geography|country centroids|no AOI/i.test(message);
    return res.status(unavailable ? 503 : 500).json({ error: message });
  }
});

app.get("/api/earth-observation/events/:eventId", requireAuthenticated, async (req, res) => {
  try {
    if (!UUID_PATTERN.test(req.params.eventId)) return res.status(400).json({ error: "Event id must be a UUID." });
    const observations = await listEarthObservations({ eventId: req.params.eventId, limit: Number(req.query.limit) || 30 });
    return res.json({ observations, count: observations.length, provider_notice: observations.length ? null : "No suitable observation is currently available. Core event evidence remains available." });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.get("/api/earth-observation/locations/:locationId", requireAuthenticated, async (req, res) => {
  try {
    if (!UUID_PATTERN.test(req.params.locationId)) return res.status(400).json({ error: "Location id must be a UUID." });
    const observations = await listEarthObservations({ locationId: req.params.locationId, limit: Number(req.query.limit) || 30 });
    return res.json({ observations, count: observations.length });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.get("/api/earth-observation/observations", requireAuthenticated, async (req, res) => {
  try {
    const product = typeof req.query.product === "string" ? req.query.product.trim() : undefined;
    if (product && !["true_color", "false_color", "ndvi", "ndwi", "burn_index", "sar", "gibs_layer"].includes(product)) {
      return res.status(400).json({ error: "Invalid Earth Observation product." });
    }
    const observations = await listEarthObservations({
      provider: typeof req.query.provider === "string" ? req.query.provider.trim() : undefined,
      product: product as import("./earth-observation/types").EarthProductType | undefined,
      limit: Number(req.query.limit) || 30,
    });
    const status = await getEarthObservationStatus();
    return res.json({ observations, count: observations.length, providers: status.providers });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.get("/api/earth-observation/scenes/:sceneId", requireAuthenticated, async (req, res) => {
  try {
    if (!UUID_PATTERN.test(req.params.sceneId)) return res.status(400).json({ error: "Scene id must be a UUID." });
    const scene = await getEarthScene(req.params.sceneId);
    return scene ? res.json({ scene }) : res.status(404).json({ error: "Earth Observation scene not found." });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.post("/api/earth-observation/observations/:id/compare", requireAuthenticated, async (req, res) => {
  try {
    if (!UUID_PATTERN.test(req.params.id)) return res.status(400).json({ error: "Observation id must be a UUID." });
    const comparison = await requestEarthComparison(req.params.id);
    return comparison ? res.json(comparison) : res.status(404).json({ error: "Earth Observation record not found." });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.post("/api/earth-observation/observations/:id/analyze", requireAuthenticated, async (req,res) => {
  try {
    if (!UUID_PATTERN.test(req.params.id)) return res.status(400).json({ error: "Invalid observation id." });
    const result = await requestEarthObservationAnalysis(req.params.id);
    return result ? res.status(202).json(result) : res.status(404).json({ error: "Available image not found." });
  } catch (error) { return res.status(503).json({ error: error instanceof Error ? error.message : String(error) }); }
});

app.get("/api/earth-observation/assets/:id", requireAuthenticated, async (req, res) => {
  try {
    if (!UUID_PATTERN.test(req.params.id)) return res.status(400).send("invalid asset id");
    const asset = await getEarthAssetBuffer(req.params.id);
    if (!asset) return res.status(404).send("asset not found");
    if (req.get("if-none-match") === `\"${asset.etag}\"`) return res.status(304).send();
    res.setHeader("Content-Type", asset.mimeType);
    res.setHeader("ETag", `\"${asset.etag}\"`);
    res.setHeader("Cache-Control", "private, max-age=86400, immutable");
    return res.send(asset.bytes);
  } catch (error) {
    return res.status(503).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.get("/api/admin/translations", requireAdminRole, async (req, res) => {
  try {
    const result = await getTranslationAdminStatus({ targetLanguage: typeof req.query.target_language === "string" ? req.query.target_language : undefined,
      forceServiceCheck: req.query.refresh === "true" });
    res.setHeader("Cache-Control", "private, no-store");
    return res.json(result);
  } catch { return res.status(503).json({ error: "Translation status is temporarily unavailable." }); }
});
app.post("/api/admin/translations/retry", requireAdminRole, async (req, res) => {
  try {
    return res.json(await retryAdminTranslations({ item_ids: req.body?.item_ids, target_language: req.body?.target_language }));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to queue a translation retry.";
    if (/^Select between|^Private translation/.test(message)) return res.status(400).json({ error: message });
    return res.status(503).json({ error: "Unable to queue a translation retry." });
  }
});

app.get("/api/admin/intelligence/status", requireAdminRole, async (_req, res) => {
  try {
    const [backbone, earth, rapidSources, alerts, apns, alertEmail] = await Promise.all([
      getEventBackboneHealth(), getEarthObservationStatus(), getRapidSourceStatus(), getAlertCandidates(50), getApnsStatus(), getImportantEventEmailStatus(),
    ]);
    return res.json({ backbone, earth_observation: earth, rapid_sources: rapidSources, alert_candidates: alerts, apns, alert_email: alertEmail, generated_at: new Date().toISOString() });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.post("/api/admin/intelligence/providers/:provider/run", requireAdminRole, async (req, res) => {
  try {
    const provider = req.params.provider.trim().toLowerCase();
    if (provider === "usgs") return res.status(202).json(await runUsgsNow());
    if (provider === "nasa-firms") return res.status(202).json(await runFirmsNow({ locationId: req.body?.location_id, forceAll: req.body?.force_all === true }));
    if (provider === "copernicus") {
      const locationId = typeof req.body?.location_id === "string" ? req.body.location_id : "";
      const eventId = typeof req.body?.event_id === "string" ? req.body.event_id : null;
      if (!UUID_PATTERN.test(locationId) || (eventId && !UUID_PATTERN.test(eventId))) {
        return res.status(400).json({ error: "A valid location_id and optional event_id are required." });
      }
      return res.status(202).json({ job: await enqueueEarthDiscovery(locationId, eventId, req.body?.force === true) });
    }
    return res.status(400).json({ error: "provider must be usgs, nasa-firms, or copernicus." });
  } catch (error) {
    return res.status(503).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.post("/api/admin/intelligence/earth-jobs/:id/retry", requireAdminRole, async (req, res) => {
  try {
    if (!UUID_PATTERN.test(req.params.id)) return res.status(400).json({ error: "Job id must be a UUID." });
    const { rows } = await query(
      `UPDATE earth_processing_job SET status='queued',attempts=0,available_at=now(),last_error=NULL,finished_at=NULL,updated_at=now()
       WHERE id=$1::uuid AND status IN ('failed','dead_letter','budget_deferred') RETURNING *`,
      [req.params.id],
    );
    return rows[0] ? res.status(202).json({ job: rows[0] }) : res.status(409).json({ error: "Only failed, dead-lettered, or budget-deferred jobs can be retried." });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

// List recent news items with optional filters
app.get("/api/news", requireAuthenticated, async (req, res) => {
  try {
    trackDemandSignal("news");
    const limit = Math.min(Math.max(parseInt(String(req.query.limit || "20"), 10) || 20, 1), 200);
    const offset = Math.max(parseInt(String(req.query.offset || "0"), 10) || 0, 0);
    if (req.query.q !== undefined && typeof req.query.q !== "string") {
      throw new NewsSearchValidationError("News search q must be a single string.");
    }
    const q = typeof req.query.q === "string" ? req.query.q : "";
    const country = typeof req.query.country === "string" ? req.query.country.trim().toUpperCase() : "";
    const language = typeof req.query.language === "string" ? req.query.language.trim().toLowerCase() : "";
    const sourceCountry = typeof req.query.source_country === "string" ? req.query.source_country.trim().toUpperCase() : "";
    const provider = typeof req.query.provider === "string" ? req.query.provider.trim().toLowerCase() : "";
    const category = typeof req.query.category === "string" ? req.query.category.trim().toLowerCase() : "";
    const sort = typeof req.query.sort === "string" ? req.query.sort.trim().toLowerCase() : "newest";
    const archive = ["1", "true"].includes(String(req.query.archive ?? "").trim().toLowerCase());
    const includeMetadata = !["0", "false"].includes(String(req.query.include_metadata ?? "").trim().toLowerCase());
    if (category && !NEWS_CATEGORIES.some((candidate) => candidate === category)) {
      return res.status(400).json({ error: `category must be one of: ${NEWS_CATEGORIES.join(", ")}.` });
    }
    if (!['importance', 'newest'].includes(sort)) {
      return res.status(400).json({ error: "sort must be importance or newest." });
    }
    const displayLanguage = normalizeNewsLanguageCode(
      typeof req.query.display_language === "string" ? req.query.display_language : "en",
    );
    if (!displayLanguage) {
      return res.status(400).json({ error: "display_language must be a valid BCP 47 language code." });
    }

    const newsQuery = buildNewsReaderQuery({
      displayLanguage,
      limit,
      offset,
      q,
      country,
      language,
      sourceCountry,
      provider,
      category,
      sort: sort as "importance" | "newest",
      archive,
      daily: req.query.window === "day",
      includeMetadata,
    });
    const result = await newsReadCache.get(sharedReadKey("news", newsQuery), async () => {
      const { rows } = await query(newsQuery.sql, newsQuery.params);
      return rows[0] ?? {};
    });
    const items: Record<string, unknown>[] = Array.isArray(result.items) ? result.items : [];
    let translationAvailability: TranslationAvailability | null = null;
    if (items.some((item) => needsTranslationAvailability(item, displayLanguage))) {
      try {
        translationAvailability = await workspaceReadCache.get(`news-translation:${displayLanguage}`,
          () => getNewsTranslationAvailability(displayLanguage));
      } catch {
        // Optional translation telemetry must not suppress available reporting.
        translationAvailability = { status: "unavailable", reason: "Translation status is temporarily unavailable." };
      }
    }
    res.json({
      items: attachTranslationAvailability(items, displayLanguage, translationAvailability),
      facets: { categories: Array.isArray(result.category_facets) ? result.category_facets : [] },
      ranking: {
        methodology: NEWS_ASSESSMENT_METHODOLOGY,
        sort,
        category: category || null,
        archive,
        daily: req.query.window === "day",
        assessed_at: result.latest_assessed_at ?? null,
        unassessed_count: result.unassessed_count == null ? null : Number(result.unassessed_count),
        selected_unassessed_count: result.selected_unassessed_count == null
          ? null
          : Number(result.selected_unassessed_count),
        diversification: sort === "importance" ? "bounded-publisher-penalty-v1" : "none",
      },
      page: {
        limit,
        offset,
        total: result.total_count == null ? null : Number(result.total_count),
        metadata_included: includeMetadata,
      },
    });
  } catch (e: any) {
    res.status(e instanceof NewsSearchValidationError ? 400 : 500).json({ error: e.message || String(e) });
  }
});

app.post("/api/news/:id/translation", requireAuthenticated, async (req, res) => {
  try {
    const itemId = Number(req.params.id);
    if (!Number.isSafeInteger(itemId) || itemId <= 0) {
      return res.status(400).json({ error: "News item id must be a positive integer." });
    }
    const targetLanguage = normalizeNewsLanguageCode(
      typeof req.body?.target_language === "string" ? req.body.target_language : "en",
    );
    if (!targetLanguage) {
      return res.status(400).json({ error: "target_language must be a valid BCP 47 language code." });
    }
    const translation = await ensureNewsSummaryTranslation({
      itemId,
      targetLanguage,
    });
    if (!translation) {
      return res.status(404).json({
        error: "A non-English news item with source text was not found.",
      });
    }
    res.setHeader("Cache-Control", "private, no-store");
    return res.json({ translation });
  } catch (error) {
    return res.status(503).json({
      error: error instanceof Error ? error.message : String(error),
    });
  }
});

// Available languages, source countries and providers for global-news discovery.
app.get("/api/news/coverage", requireAuthenticated, async (req, res) => {
  try {
    trackDemandSignal("news");
    const days = Math.min(Math.max(Number(req.query.days) || 30, 1), 365);
    const { rows } = await query(
      `SELECT COALESCE(i.language_code, 'unknown') AS language,
              i.source_country_iso2 AS source_country, s.name AS provider,
              COUNT(*)::int AS article_count,
              MAX(COALESCE(i.event_time, i.created_at)) AS latest_at
       FROM item i JOIN source s ON s.id = i.source_id
       WHERE i.kind = 'news_article'
         AND (lower(s.name) <> 'gdelt' OR i.payload->>'quality_status' = 'accepted')
         AND NOT (lower(s.name) = 'gdelt' AND i.payload ? 'canonical_alias_of_item_id')
         AND COALESCE(i.event_time, i.created_at) >= now() - ($1 || ' days')::interval
       GROUP BY COALESCE(i.language_code, 'unknown'), i.source_country_iso2, s.name
       ORDER BY article_count DESC`,
      [days]
    );
    return res.json({ coverage: rows, window_days: days });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.get("/api/news/events", requireAuthenticated, async (req, res) => {
  try {
    trackDemandSignal("news");
    const events = await getGdeltEvents({
      country: typeof req.query.country === "string" ? req.query.country : undefined,
      limit: typeof req.query.limit === "string" ? Number(req.query.limit) : undefined,
    });
    return res.json({ events, count: events.length, attribution: "GDELT Project" });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.get("/api/news/signals", requireAuthenticated, async (req, res) => {
  try {
    trackDemandSignal("news");
    const signals = await getGdeltSignals({
      country: typeof req.query.country === "string" ? req.query.country : undefined,
      theme: typeof req.query.theme === "string" ? req.query.theme : undefined,
      limit: typeof req.query.limit === "string" ? Number(req.query.limit) : undefined,
    });
    return res.json({ signals, count: signals.length, attribution: "GDELT Project" });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

// Social media remains a separate evidence lane. These endpoints describe
// what an account published, never what Claritas has established as fact.
app.get("/api/me/social/subscriptions", requireSession, async (_req, res) => {
  try {
    res.setHeader("Cache-Control", "private, no-store");
    return res.json(await getSocialSubscriptions(getAuthenticatedUserId(res)));
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.post("/api/me/social/sources", requireAuthenticated, async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  try {
    const userId = getAuthenticatedUserId(res);
    await addCustomSocialSource(userId, req.body?.handle);
    return res.json(await getSocialSubscriptions(userId));
  } catch (error) {
    return res.status((error as { status?: number }).status ?? 503)
      .json({ error: error instanceof Error ? error.message : "Unable to add account." });
  }
});

app.put("/api/me/social/subscriptions", requireSession, async (req, res) => {
  try {
    res.setHeader("Cache-Control", "private, no-store");
    return res.json(await saveSocialSubscriptions(getAuthenticatedUserId(res), req.body?.account_ids));
  } catch (error) {
    return res.status((error as { status?: number }).status ?? 500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.get("/api/social/signals", requireAuthenticated, async (req, res) => {
  try {
    trackDemandSignal("social");
    const subscriptions = req.query.following === "true" ? await getSocialSubscriptions(getAuthenticatedUserId(res)) : null;
    const result = await listSocialSignals({
      accountIds: subscriptions?.accounts.filter(account => account.subscribed).map(account => account.account_id),
      hours: typeof req.query.hours === "string" ? Number(req.query.hours) : undefined,
      eventId: typeof req.query.eventId === "string" ? req.query.eventId : undefined,
      platform: typeof req.query.platform === "string" ? req.query.platform : undefined,
      country: typeof req.query.country === "string" ? req.query.country : undefined,
      q: typeof req.query.q === "string" ? req.query.q : undefined,
      limit: typeof req.query.limit === "string" ? Number(req.query.limit) : undefined,
      offset: typeof req.query.offset === "string" ? Number(req.query.offset) : undefined,
    });
    res.setHeader("Cache-Control", "private, no-store");
    return res.json({
      ...result,
      count: result.items.length,
      classification: {
        content_type: "social_post",
        signal_nature: "claim",
        default_verification_status: "unverified",
        is_fact: false,
        warning: SOCIAL_SIGNAL_WARNING,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const status = /^(platform|country|eventId) must/.test(message) ? 400 : 500;
    return res.status(status).json({ error: message });
  }
});

app.get("/api/social/coverage", requireAuthenticated, async (req, res) => {
  try {
    trackDemandSignal("social");
    const coverage = await getSocialCoverage(
      typeof req.query.days === "string" ? Number(req.query.days) : undefined,
    );
    res.setHeader("Cache-Control", "private, no-store");
    return res.json({
      ...coverage,
      providers: getSocialProviderStatuses(),
      classification: {
        content_type: "social_post",
        signal_nature: "claim",
        default_verification_status: "unverified",
        is_fact: false,
        warning: SOCIAL_SIGNAL_WARNING,
      },
    });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.get("/api/social/providers", requireAuthenticated, (_req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  return res.json({
    providers: getSocialProviderStatuses(),
    secrets_exposed: false,
    warning: SOCIAL_SIGNAL_WARNING,
  });
});

// Podcast episodes are intelligence sources. Audio remains external; Claritas returns evidence and outbound links.
app.get("/api/podcasts", requireAuthenticated, async (req, res) => {
  try {
    const limit = Math.min(Math.max(Number(req.query.limit) || 30, 1), 100);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 300) : "";
    const signalType = typeof req.query.signal_type === "string" ? req.query.signal_type.trim().toLowerCase() : "";
    if (signalType && !["entity", "topic", "claim", "event", "risk"].includes(signalType)) {
      return res.status(400).json({ error: "signal_type must be entity, topic, claim, event, or risk." });
    }
    trackDemandSignal("podcasts");
    const { rows } = await query(
      `SELECT
         i.id, pe.id AS episode_id, pe.podcast_index_id, i.kind, i.title, i.summary,
         i.url, i.event_time, i.payload, pf.id AS feed_id,
         pf.podcast_index_id AS podcast_index_feed_id, pf.title AS feed_title,
         pf.author AS feed_author, pf.image_url AS feed_image_url, pf.site_url AS feed_site_url,
         pe.duration_seconds, pe.image_url, pe.transcript_status,
         COALESCE((SELECT jsonb_agg(linked) FROM (
           SELECT DISTINCT event.id,event.title,event.primary_country_iso2 AS country_iso2,
             'Transcript-backed claim linked to this investigation; inspect the cited segment.' AS rationale
           FROM intelligence_signal signal
           JOIN intelligence_event_evidence evidence
             ON evidence.source_record_type='intelligence_signal' AND evidence.source_record_id=signal.id::text AND evidence.domain='podcast'
           JOIN intelligence_event event ON event.id=evidence.event_id
           WHERE signal.episode_id=pe.id ORDER BY event.title LIMIT 5
         ) linked),'[]'::jsonb) AS linked_events,
         CASE
           WHEN jsonb_typeof(pe.external_links) = 'array' THEN pe.external_links
           ELSE '[]'::jsonb
         END AS external_links,
         COALESCE((
           SELECT jsonb_agg(jsonb_build_object(
             'id', sr.id, 'type', sr.signal_type, 'title', sr.title, 'summary', sr.summary,
             'entities', sr.entities, 'topics', sr.topics, 'risk_level', sr.risk_level,
             'confidence', sr.confidence,
             'countries', CASE
               WHEN jsonb_typeof(sr.metadata->'countries') = 'array' THEN sr.metadata->'countries'
               ELSE '[]'::jsonb
             END
           ) ORDER BY sr.id)
           FROM (
             SELECT s.* FROM intelligence_signal s
             WHERE s.episode_id = pe.id AND ($4::text = '' OR s.signal_type = $4::text)
             ORDER BY CASE s.signal_type WHEN 'risk' THEN 0 WHEN 'event' THEN 1 WHEN 'claim' THEN 2 ELSE 3 END, s.id
             LIMIT 12
           ) sr
         ), '[]'::jsonb) AS signals,
         COALESCE((
           SELECT jsonb_agg(jsonb_build_object(
             'id', er.id, 'segment_index', er.segment_index, 'start_ms', er.start_ms,
             'end_ms', er.end_ms, 'speaker', er.speaker, 'text', er.text,
             'timing_method', er.timing_method, 'source_url', er.source_url
           ) ORDER BY er.segment_index)
           FROM (
             SELECT es.* FROM evidence_segment es
             WHERE es.episode_id = pe.id
               AND ($3::text = '' OR es.search_vector @@ websearch_to_tsquery('simple', $3::text))
             ORDER BY es.segment_index LIMIT 6
           ) er
         ), '[]'::jsonb) AS evidence
       FROM podcast_episode pe
       JOIN item i ON i.id = pe.item_id
       JOIN podcast_feed pf ON pf.id = pe.feed_id
       WHERE ($3::text = '' OR i.title ILIKE '%' || $3::text || '%' OR
              i.summary ILIKE '%' || $3::text || '%' OR pf.title ILIKE '%' || $3::text || '%' OR
              EXISTS (SELECT 1 FROM evidence_segment es WHERE es.episode_id = pe.id AND es.search_vector @@ websearch_to_tsquery('simple', $3::text)) OR
              EXISTS (SELECT 1 FROM intelligence_signal s WHERE s.episode_id = pe.id AND (s.title ILIKE '%' || $3::text || '%' OR s.summary ILIKE '%' || $3::text || '%')))
         AND ($4::text = '' OR EXISTS (SELECT 1 FROM intelligence_signal s WHERE s.episode_id = pe.id AND s.signal_type = $4::text))
       ORDER BY COALESCE(i.event_time, i.created_at) DESC, i.id DESC
       LIMIT $1 OFFSET $2`,
      [limit, offset, q, signalType]
    );
    return res.json({ items: rows, limit, offset, query: q || null });
  } catch (error) {
    console.error("Failed to list podcast intelligence:", error);
    return res.status(500).json({ error: "Failed to list podcast intelligence." });
  }
});

app.get("/api/podcasts/:itemId/evidence", requireAuthenticated, async (req, res) => {
  try {
    const itemId = Number(req.params.itemId);
    if (!Number.isSafeInteger(itemId) || itemId <= 0) return res.status(400).json({ error: "Invalid podcast item id." });
    const { rows } = await query(
      `SELECT es.id, es.segment_index, es.start_ms, es.end_ms, es.speaker, es.text,
              es.source_url, es.mime_type, es.timing_method,
              COALESCE(jsonb_agg(jsonb_build_object(
                'id', s.id, 'type', s.signal_type, 'title', s.title,
                'risk_level', s.risk_level, 'confidence', s.confidence
              )) FILTER (WHERE s.id IS NOT NULL), '[]'::jsonb) AS signals
       FROM podcast_episode pe
       JOIN evidence_segment es ON es.episode_id = pe.id
       LEFT JOIN intelligence_signal_evidence se ON se.evidence_segment_id = es.id
       LEFT JOIN intelligence_signal s ON s.id = se.signal_id
       WHERE pe.item_id = $1
       GROUP BY es.id
       ORDER BY es.segment_index`,
      [itemId]
    );
    return res.json({ item_id: itemId, evidence: rows });
  } catch (error) {
    console.error("Failed to load podcast evidence:", error);
    return res.status(500).json({ error: "Failed to load podcast evidence." });
  }
});

app.get("/api/intelligence/entities/:name/evidence", requireAuthenticated, async (req, res) => {
  try {
    const name = req.params.name.trim().slice(0, 200);
    if (!name) return res.status(400).json({ error: "Entity name is required." });
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);
    const { rows } = await query(
      `SELECT i.id AS item_id, i.title AS episode_title, i.event_time,
              pf.title AS feed_title, pe.external_links,
              s.id AS signal_id, s.signal_type, s.title AS signal_title, s.summary,
              s.entities, s.topics, s.risk_level, s.confidence,
              es.id AS evidence_id, es.start_ms, es.end_ms, es.speaker, es.text, es.source_url
       FROM intelligence_signal s
       JOIN podcast_episode pe ON pe.id = s.episode_id
       JOIN podcast_feed pf ON pf.id = pe.feed_id
       JOIN item i ON i.id = pe.item_id
       LEFT JOIN intelligence_signal_evidence se ON se.signal_id = s.id
       LEFT JOIN evidence_segment es ON es.id = se.evidence_segment_id
       WHERE EXISTS (SELECT 1 FROM jsonb_array_elements_text(s.entities) entity WHERE lower(entity) = lower($1))
          OR lower(s.title) = lower($1)
       ORDER BY COALESCE(i.event_time, i.created_at) DESC, es.start_ms ASC NULLS LAST
       LIMIT $2`,
      [name, limit]
    );
    return res.json({ entity: name, evidence: rows });
  } catch (error) {
    console.error("Failed to load entity podcast evidence:", error);
    return res.status(500).json({ error: "Failed to load entity evidence." });
  }
});

app.get("/api/podcasts/discover", requireAdminRole, async (req, res) => {
  try {
    const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 200) : "";
    if (!q) return res.status(400).json({ error: "q is required." });
    const feeds = await discoverPodcastFeeds(q, Math.min(Math.max(Number(req.query.limit) || 20, 1), 50));
    return res.json({ feeds, query: q });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return res.status(podcastErrorStatus(message)).json({ error: message });
  }
});

app.post("/api/ingest/podcastindex/episodes", requireIngestionAccess, async (req, res) => {
  try {
    return res.json(await ingestPodcastIndex(parsePodcastIngestParams(req.body)));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return res.status(podcastErrorStatus(message)).json({ error: message });
  }
});

app.post("/api/admin/ingestion/podcasts/run", requireAdminRole, async (req, res) => {
  try {
    const plan = buildPodcastRunPlan(req.body);
    const { runId } = await triggerPodcastRun({ actor: getRequestActor(res), plan });
    const detail = await getRunDetail(runId, 150);
    if (!detail) return res.status(500).json({ error: "Failed to load created run." });
    return res.status(202).json(detail);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return res.status(error instanceof IngestionValidationError ? 400 : 500).json({ error: message });
  }
});

app.post("/api/admin/ingestion/leadership/run", requireAdminRole, async (req, res) => {
  try {
    const plan = buildLeadershipRunPlan(req.body);
    const { runId } = await triggerLeadershipRun({ actor: getRequestActor(res), plan });
    const detail = await getRunDetail(runId, 150);
    if (!detail) return res.status(500).json({ error: "Failed to load created run." });
    return res.status(202).json(detail);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return res.status(error instanceof IngestionValidationError ? 400 : 500).json({ error: message });
  }
});

// Aggregate counts by country (for map bubbles)
app.get("/api/news/country-stats", requireAuthenticated, async (req, res) => {
  try {
    trackDemandSignal("news");
    // The interactive clients expose at most a 45-day heatmap. Keeping the API
    // to that same bound prevents an authenticated request from repeatedly
    // expanding and de-duplicating a full year of JSON geography evidence.
    const days = Math.min(Math.max(parseInt(String(req.query.days || "30"), 10) || 30, 1), 45);
    const result = await workspaceReadCache.get(sharedReadKey("news-country-stats", days), async () => {
      const result = await query<{
        stats: Array<{
          country: string;
          count: number;
          verified_count: number;
          latest_at: string | null;
          provider_count: number;
        }>;
        total: number;
        mapped: number;
      }>(buildNewsCountryStatsQuery(), [days, NEWS_ASSESSMENT_METHODOLOGY]);
      return result.rows[0];
    });
    const stats = Array.isArray(result?.stats) ? result.stats : [];
    const total = Number(result?.total ?? 0);
    const mapped = Number(result?.mapped ?? 0);
    res.json({
      stats,
      coverage: {
        window_days: days,
        total,
        mapped,
        unmapped: Math.max(0, total - mapped),
      },
    });
  } catch (e: any) {
    res.status(500).json({ error: e.message || String(e) });
  }
});

// Admin user/role management
app.get("/api/admin/roles", requireAdminRole, async (_req, res) => {
  try {
    const { rows } = await query<AdminRoleRow>(
      `SELECT
         r.id,
         r.key,
         r.description,
         COUNT(ur.user_id)::int AS user_count
       FROM auth_role r
       LEFT JOIN auth_user_role ur ON ur.role_id = r.id
       GROUP BY r.id
       ORDER BY r.key ASC`
    );
    return res.json({ roles: rows });
  } catch (e: any) {
    return res.status(500).json({ error: e.message || String(e) });
  }
});

app.post("/api/admin/roles", requireAdminRole, async (req, res) => {
  try {
    const keyRaw = typeof req.body?.key === "string" ? req.body.key.trim().toLowerCase() : "";
    const descriptionRaw = typeof req.body?.description === "string" ? req.body.description.trim() : "";
    if (!keyRaw) return res.status(400).json({ error: "body.key is required." });
    if (!isValidRoleKey(keyRaw)) {
      return res.status(400).json({ error: "Invalid role key format. Use lowercase letters, numbers, '-' or '_'." });
    }
    const { rows } = await query<{ id: number; key: string; description: string | null }>(
      `INSERT INTO auth_role (key, description)
       VALUES ($1, $2)
       RETURNING id, key, description`,
      [keyRaw, descriptionRaw || null]
    );
    return res.status(201).json({ role: rows[0] });
  } catch (e: any) {
    if (e?.code === "23505") {
      return res.status(409).json({ error: "Role already exists." });
    }
    return res.status(500).json({ error: e.message || String(e) });
  }
});

app.get("/api/admin/users", requireAdminRole, async (req, res) => {
  try {
    const limit = Math.min(Math.max(parseInt(String(req.query.limit || "100"), 10) || 100, 1), 250);
    const offset = Math.max(parseInt(String(req.query.offset || "0"), 10) || 0, 0);
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const role = typeof req.query.role === "string" ? req.query.role.trim().toLowerCase() : "";
    const includeInactive = String(req.query.includeInactive || "false").toLowerCase() === "true";
    if (role && !isValidRoleKey(role)) {
      return res.status(400).json({ error: "Invalid role filter." });
    }

    const params: any[] = [];
    const where: string[] = [];
    if (!includeInactive) {
      where.push("u.is_active = true");
    }
    if (q) {
      const qi = params.push(`%${q}%`);
      where.push(`(u.email ILIKE $${qi} OR u.display_name ILIKE $${qi})`);
    }
    if (role) {
      const ri = params.push(role);
      where.push(
        `EXISTS (
          SELECT 1
          FROM auth_user_role ur2
          JOIN auth_role r2 ON r2.id = ur2.role_id
          WHERE ur2.user_id = u.id
            AND r2.key = $${ri}
        )`
      );
    }
    const whereClause = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
    const limitIdx = params.push(limit);
    const offsetIdx = params.push(offset);

    const { rows } = await query<AdminUserRow>(
      `${ADMIN_USER_BASE_SELECT}
       ${whereClause}
       GROUP BY
         u.id,
         bs_latest.subscription_id,
         bs_latest.subscription_status,
         bs_latest.subscription_provider,
         bs_latest.subscription_started_at,
         bs_latest.subscription_current_period_end,
         bs_latest.subscription_canceled_at,
         bs_latest.subscription_plan_code,
         bs_latest.subscription_plan_name
       ORDER BY COALESCE(MAX(s.last_seen_at), u.created_at) DESC
       LIMIT $${limitIdx} OFFSET $${offsetIdx}`
      ,
      params
    );

    const { rows: countRows } = await query<{ total: number }>(
      `SELECT COUNT(*)::int AS total
       FROM app_user u
       ${whereClause}`,
      params.slice(0, params.length - 2)
    );
    const users = rows.map(toAdminUser);
    const total = Number(countRows[0]?.total || 0);
    return res.json({ users, total, limit, offset });
  } catch (e: any) {
    return res.status(500).json({ error: e.message || String(e) });
  }
});

app.patch("/api/admin/users/:userId/roles", requireAdminRole, async (req, res) => {
  try {
    const userId = parseInt(req.params.userId, 10);
    if (!Number.isFinite(userId) || userId <= 0) {
      return res.status(400).json({ error: "Invalid user id." });
    }
    const nextRoleKeys = normalizeRoleKeys(req.body?.roles);

    await withTransaction(async (client) => {
      const { rows: userRows } = await client.query<{ id: number; is_active: boolean }>(
        `SELECT id, is_active FROM app_user WHERE id = $1 LIMIT 1`,
        [userId]
      );
      const user = userRows[0];
      if (!user) throw new AdminApiError(404, "User not found.");

      const { rows: currentRoleRows } = await client.query<{ key: string }>(
        `SELECT r.key
         FROM auth_user_role ur
         JOIN auth_role r ON r.id = ur.role_id
         WHERE ur.user_id = $1`,
        [userId]
      );
      const currentRoles = new Set(currentRoleRows.map((row) => row.key));
      const removingAdmin = user.is_active && currentRoles.has("admin") && !nextRoleKeys.includes("admin");
      if (removingAdmin) {
        const adminCount = await getActiveAdminCountTx(client);
        if (adminCount <= 1) {
          throw new AdminApiError(400, "Cannot remove the last active admin.");
        }
      }

      let roleIds: number[] = [];
      if (nextRoleKeys.length > 0) {
        const { rows: roleRows } = await client.query<{ id: number; key: string }>(
          `SELECT id, key
           FROM auth_role
           WHERE key = ANY($1::text[])`,
          [nextRoleKeys]
        );
        if (roleRows.length !== nextRoleKeys.length) {
          const found = new Set(roleRows.map((row) => row.key));
          const missing = nextRoleKeys.filter((key) => !found.has(key));
          throw new AdminApiError(400, `Unknown role keys: ${missing.join(", ")}`);
        }
        roleIds = roleRows.map((row) => row.id);
      }

      await client.query(`DELETE FROM auth_user_role WHERE user_id = $1`, [userId]);
      if (roleIds.length > 0) {
        const params: any[] = [userId, ...roleIds];
        const values = roleIds.map((_, idx) => `($1, $${idx + 2})`).join(", ");
        await client.query(
          `INSERT INTO auth_user_role (user_id, role_id)
           VALUES ${values}
           ON CONFLICT DO NOTHING`,
          params
        );
      }
    });

    const user = await getAdminUserById(userId);
    return res.json({ user });
  } catch (e: any) {
    if (e instanceof AdminApiError) {
      return res.status(e.status).json({ error: e.message });
    }
    return res.status(500).json({ error: e.message || String(e) });
  }
});

app.patch("/api/admin/users/:userId/status", requireAdminRole, async (req, res) => {
  try {
    const userId = parseInt(req.params.userId, 10);
    if (!Number.isFinite(userId) || userId <= 0) {
      return res.status(400).json({ error: "Invalid user id." });
    }
    if (typeof req.body?.is_active !== "boolean") {
      return res.status(400).json({ error: "body.is_active (boolean) is required." });
    }
    const nextIsActive = req.body.is_active as boolean;

    await withTransaction(async (client) => {
      const { rows: userRows } = await client.query<{ id: number; is_active: boolean; is_admin: boolean }>(
        `SELECT
           u.id,
           u.is_active,
           EXISTS (
             SELECT 1
             FROM auth_user_role ur
             JOIN auth_role r ON r.id = ur.role_id
             WHERE ur.user_id = u.id
               AND r.key = 'admin'
           ) AS is_admin
         FROM app_user u
         WHERE u.id = $1
         LIMIT 1`,
        [userId]
      );
      const user = userRows[0];
      if (!user) throw new AdminApiError(404, "User not found.");
      if (user.is_active === nextIsActive) return;

      if (user.is_admin && user.is_active && !nextIsActive) {
        const adminCount = await getActiveAdminCountTx(client);
        if (adminCount <= 1) {
          throw new AdminApiError(400, "Cannot deactivate the last active admin.");
        }
      }

      await client.query(`UPDATE app_user SET is_active = $2 WHERE id = $1`, [userId, nextIsActive]);
      if (!nextIsActive) {
        await client.query(
          `UPDATE auth_session
           SET revoked_at = now()
           WHERE user_id = $1
             AND revoked_at IS NULL`,
          [userId]
        );
        await deactivateUserPushDevicesTx(client, userId, "account_deactivated");
      }
    });

    const user = await getAdminUserById(userId);
    return res.json({ user });
  } catch (e: any) {
    if (e instanceof AdminApiError) {
      return res.status(e.status).json({ error: e.message });
    }
    return res.status(500).json({ error: e.message || String(e) });
  }
});

app.get("/api/admin/billing/plans", requireAdminRole, async (_req, res) => {
  try {
    const { rows } = await query<BillingPlanRow>(
      `SELECT
         id,
         code,
         name,
         description,
         price_cents,
         currency,
         interval_unit,
         is_active,
         metadata
       FROM billing_plan
       ORDER BY price_cents ASC, code ASC`
    );
    return res.json({ plans: rows });
  } catch (e: any) {
    return res.status(500).json({ error: e.message || String(e) });
  }
});

app.post("/api/admin/billing/plans", requireAdminRole, async (req, res) => {
  try {
    const code = typeof req.body?.code === "string" ? req.body.code.trim().toLowerCase() : "";
    const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
    const description = typeof req.body?.description === "string" ? req.body.description.trim() : "";
    const intervalUnitRaw =
      typeof req.body?.interval_unit === "string" ? req.body.interval_unit.trim().toLowerCase() : "month";
    const currencyRaw = typeof req.body?.currency === "string" ? req.body.currency.trim().toUpperCase() : "USD";
    const priceCentsRaw = req.body?.price_cents;
    const isActive = typeof req.body?.is_active === "boolean" ? req.body.is_active : true;
    const metadata = req.body?.metadata;

    if (!code || !/^[a-z][a-z0-9_-]{1,63}$/.test(code)) {
      return res.status(400).json({ error: "code must match ^[a-z][a-z0-9_-]{1,63}$." });
    }
    if (!name) {
      return res.status(400).json({ error: "name is required." });
    }
    if (!/^[A-Z]{3}$/.test(currencyRaw)) {
      return res.status(400).json({ error: "currency must be a 3-letter ISO code." });
    }
    if (intervalUnitRaw !== "month" && intervalUnitRaw !== "year" && intervalUnitRaw !== "one_time") {
      return res.status(400).json({ error: "interval_unit must be one of: month, year, one_time." });
    }
    const priceCents =
      typeof priceCentsRaw === "number" && Number.isFinite(priceCentsRaw)
        ? Math.trunc(priceCentsRaw)
        : typeof priceCentsRaw === "string" && priceCentsRaw.trim()
          ? Number.parseInt(priceCentsRaw, 10)
          : 0;
    if (!Number.isFinite(priceCents) || priceCents < 0) {
      return res.status(400).json({ error: "price_cents must be a non-negative integer." });
    }
    if (typeof metadata !== "undefined" && (!metadata || typeof metadata !== "object" || Array.isArray(metadata))) {
      return res.status(400).json({ error: "metadata must be an object when provided." });
    }

    const { rows } = await query<BillingPlanRow>(
      `INSERT INTO billing_plan (
         code,
         name,
         description,
         price_cents,
         currency,
         interval_unit,
         is_active,
         metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING
         id,
         code,
         name,
         description,
         price_cents,
         currency,
         interval_unit,
         is_active,
         metadata`,
      [
        code,
        name,
        description || null,
        priceCents,
        currencyRaw,
        intervalUnitRaw,
        isActive,
        JSON.stringify((metadata as Record<string, unknown>) || {}),
      ]
    );

    return res.status(201).json({ plan: rows[0] });
  } catch (e: any) {
    if (e?.code === "23505") {
      return res.status(409).json({ error: "Billing plan code already exists." });
    }
    return res.status(500).json({ error: e.message || String(e) });
  }
});

app.put("/api/admin/users/:userId/subscription", requireAdminRole, async (req, res) => {
  try {
    const userId = parseInt(req.params.userId, 10);
    if (!Number.isFinite(userId) || userId <= 0) {
      return res.status(400).json({ error: "Invalid user id." });
    }

    const planCode = typeof req.body?.plan_code === "string" ? req.body.plan_code.trim().toLowerCase() : "";
    if (!planCode) {
      return res.status(400).json({ error: "plan_code is required." });
    }
    const status = parseBillingStatus(req.body?.status);
    if (!status) {
      return res.status(400).json({
        error:
          "status is required and must be one of: trialing, active, past_due, grace_period, canceled, unpaid, incomplete.",
      });
    }

    const provider = typeof req.body?.provider === "string" ? req.body.provider.trim() : "manual";
    const startedAt = parseOptionalIsoDateTime(req.body?.started_at, "started_at");
    const currentPeriodEnd = parseOptionalIsoDateTime(req.body?.current_period_end, "current_period_end");
    const canceledAtRaw = parseOptionalIsoDateTime(req.body?.canceled_at, "canceled_at");
    const canceledAt =
      typeof canceledAtRaw !== "undefined" ? canceledAtRaw : status === "canceled" ? new Date().toISOString() : null;
    const providerCustomerId =
      typeof req.body?.provider_customer_id === "string" ? req.body.provider_customer_id.trim() || null : null;
    const providerSubscriptionId =
      typeof req.body?.provider_subscription_id === "string" ? req.body.provider_subscription_id.trim() || null : null;
    const metadata = req.body?.metadata;
    if (typeof metadata !== "undefined" && (!metadata || typeof metadata !== "object" || Array.isArray(metadata))) {
      return res.status(400).json({ error: "metadata must be an object when provided." });
    }

    await withTransaction(async (client) => {
      const { rows: userRows } = await client.query<{ id: number }>(
        `SELECT id FROM app_user WHERE id = $1 LIMIT 1`,
        [userId]
      );
      if (!userRows[0]) throw new AdminApiError(404, "User not found.");

      const { rows: planRows } = await client.query<{ id: number }>(
        `SELECT id FROM billing_plan WHERE code = $1 LIMIT 1`,
        [planCode]
      );
      const planId = planRows[0]?.id;
      if (!planId) {
        throw new AdminApiError(400, `Unknown billing plan code: ${planCode}`);
      }

      // Close any currently-accessible subscription before writing the new state.
      // This keeps billing access deterministic when admins change a user to non-active statuses.
      await client.query(
        `UPDATE billing_subscription
         SET status = 'canceled',
             canceled_at = COALESCE(canceled_at, now()),
             updated_at = now()
         WHERE user_id = $1
           AND status IN ('trialing', 'active', 'grace_period')
           AND canceled_at IS NULL`,
        [userId]
      );

      await client.query(
        `INSERT INTO billing_subscription (
           user_id,
           plan_id,
           status,
           provider,
           provider_customer_id,
           provider_subscription_id,
           started_at,
           current_period_end,
           canceled_at,
           metadata
         ) VALUES (
           $1, $2, $3, $4, $5, $6, $7, $8, $9, $10
         )`,
        [
          userId,
          planId,
          status,
          provider || "manual",
          providerCustomerId,
          providerSubscriptionId,
          startedAt || new Date().toISOString(),
          currentPeriodEnd ?? null,
          canceledAt ?? null,
          JSON.stringify((metadata as Record<string, unknown>) || {}),
        ]
      );
    });

    const user = await getAdminUserById(userId);
    return res.json({ user });
  } catch (e: any) {
    if (e instanceof AdminApiError) {
      return res.status(e.status).json({ error: e.message });
    }
    if (e?.code === "23505") {
      return res.status(409).json({ error: "Only one active or trial subscription is allowed per user." });
    }
    return res.status(500).json({ error: e.message || String(e) });
  }
});

app.get("/api/admin/ingestion/automation", requireAdminRole, async (_req, res) => {
  try {
    const overview = await getAutomationOverview();
    return res.json(overview);
  } catch (e: any) {
    if (isDatabaseUnavailableError(e)) {
      res.setHeader("Retry-After", "5");
      return res.status(503).json({ error: "Data service is reconnecting. Retry shortly." });
    }
    return res.status(500).json({ error: e.message || String(e) });
  }
});

app.patch("/api/admin/ingestion/automation/:pipeline", requireAdminRole, async (req, res) => {
  try {
    const pipeline = parsePipeline(req.params.pipeline?.trim().toLowerCase());
    if (!pipeline) {
      return res.status(400).json({
        error: "Invalid pipeline. Expected one of: news, weather, market, podcasts, leadership, social.",
      });
    }

    const patchInput: Record<string, unknown> = { ...(req.body || {}) };
    if (Object.prototype.hasOwnProperty.call(patchInput, "default_payload")) {
      patchInput.default_payload = sanitizeAutomationPayload(patchInput.default_payload);
    }
    const patch = parseAutomationRulePatch(patchInput);
    const rule = await updateAutomationRule(pipeline, patch);
    return res.json({ rule });
  } catch (e: any) {
    if (e instanceof AutomationValidationError || e instanceof IngestionValidationError || e instanceof AdminApiError) {
      return res.status(400).json({ error: e.message || String(e) });
    }
    return res.status(500).json({ error: e.message || String(e) });
  }
});

// Admin ingestion orchestration (run + logs + metrics)
app.post("/api/admin/ingestion/news/run", requireAdminRole, async (req, res) => {
  try {
    const plan = buildNewsRunPlan(req.body || {});
    const run = await triggerNewsRun({
      actor: getRequestActor(res),
      plan,
    });
    const detail = await getRunDetail(run.runId, 150);
    if (!detail) return res.status(500).json({ error: "Failed to load created run." });
    return res.status(202).json(detail);
  } catch (e: any) {
    if (e instanceof IngestionValidationError) {
      return res.status(400).json({ error: e.message || String(e) });
    }
    return res.status(500).json({ error: e.message || String(e) });
  }
});

app.post("/api/admin/ingestion/weather/run", requireAdminRole, async (req, res) => {
  try {
    const plan = buildWeatherRunPlan(req.body || {});
    const run = await triggerWeatherRun({
      actor: getRequestActor(res),
      plan,
    });
    const detail = await getRunDetail(run.runId, 150);
    if (!detail) return res.status(500).json({ error: "Failed to load created run." });
    return res.status(202).json(detail);
  } catch (e: any) {
    if (e instanceof IngestionValidationError) {
      return res.status(400).json({ error: e.message || String(e) });
    }
    return res.status(500).json({ error: e.message || String(e) });
  }
});

app.post("/api/admin/ingestion/market/run", requireAdminRole, async (req, res) => {
  try {
    const plan = buildMarketRunPlan(req.body || {});
    const run = await triggerMarketRun({
      actor: getRequestActor(res),
      plan,
    });
    const detail = await getRunDetail(run.runId, 150);
    if (!detail) return res.status(500).json({ error: "Failed to load created run." });
    return res.status(202).json(detail);
  } catch (e: any) {
    if (e instanceof IngestionValidationError) {
      return res.status(400).json({ error: e.message || String(e) });
    }
    return res.status(500).json({ error: e.message || String(e) });
  }
});

app.post("/api/admin/ingestion/social/run", requireAdminRole, async (req, res) => {
  try {
    const plan = buildSocialRunPlan(req.body || {});
    const run = await triggerSocialRun({
      actor: getRequestActor(res),
      plan,
    });
    const detail = await getRunDetail(run.runId, 150);
    if (!detail) return res.status(500).json({ error: "Failed to load created run." });
    return res.status(202).json(detail);
  } catch (e: any) {
    if (e instanceof IngestionValidationError) {
      return res.status(400).json({ error: e.message || String(e) });
    }
    return res.status(500).json({ error: e.message || String(e) });
  }
});

app.get("/api/admin/ingestion/runs", requireAdminRole, async (req, res) => {
  try {
    const pipelineRaw = typeof req.query.pipeline === "string" ? req.query.pipeline.trim().toLowerCase() : undefined;
    const pipeline = parsePipeline(pipelineRaw);
    if (pipelineRaw && !pipeline) {
      return res.status(400).json({
        error: "Invalid pipeline. Expected one of: news, weather, market, podcasts, leadership, social.",
      });
    }
    const limit = Math.min(Math.max(parseInt(String(req.query.limit || "50"), 10) || 50, 1), 200);
    const offset = Math.max(parseInt(String(req.query.offset || "0"), 10) || 0, 0);
    const runs = await listRuns({ pipeline, limit, offset });
    return res.json({ runs });
  } catch (e: any) {
    return res.status(500).json({ error: e.message || String(e) });
  }
});

app.get("/api/admin/ingestion/runs/:runId", requireAdminRole, async (req, res) => {
  try {
    const runId = parseInt(req.params.runId, 10);
    if (!Number.isFinite(runId) || runId <= 0) {
      return res.status(400).json({ error: "Invalid run id." });
    }
    const logLimit = Math.min(Math.max(parseInt(String(req.query.logLimit || "200"), 10) || 200, 1), 1000);
    const detail = await getRunDetail(runId, logLimit);
    if (!detail) return res.status(404).json({ error: "Run not found." });
    return res.json(detail);
  } catch (e: any) {
    return res.status(500).json({ error: e.message || String(e) });
  }
});

app.get("/api/admin/ingestion/runs/:runId/logs", requireAdminRole, async (req, res) => {
  try {
    const runId = parseInt(req.params.runId, 10);
    if (!Number.isFinite(runId) || runId <= 0) {
      return res.status(400).json({ error: "Invalid run id." });
    }
    const afterId = Math.max(parseInt(String(req.query.afterId || "0"), 10) || 0, 0);
    const limit = Math.min(Math.max(parseInt(String(req.query.limit || "200"), 10) || 200, 1), 1000);
    const logs = await getRunLogs(runId, { afterId, limit });
    return res.json({ logs });
  } catch (e: any) {
    return res.status(500).json({ error: e.message || String(e) });
  }
});

app.get("/api/admin/ingestion/metrics", requireAdminRole, async (req, res) => {
  try {
    const days = Math.min(Math.max(parseInt(String(req.query.days || "30"), 10) || 30, 1), 180);
    const pipelineRaw = typeof req.query.pipeline === "string" ? req.query.pipeline.trim().toLowerCase() : undefined;
    const pipeline = parsePipeline(pipelineRaw);
    if (pipelineRaw && !pipeline) {
      return res.status(400).json({ error: "Invalid pipeline. Expected one of: news, weather, market, podcasts, leadership, social." });
    }
    const metrics = await getMetrics({ days, pipeline });
    return res.json({
      ...metrics,
      database_pool: getDatabasePoolStats(),
    });
  } catch (e: any) {
    return res.status(500).json({ error: e.message || String(e) });
  }
});

app.post("/api/ingest/podcastindex", requireIngestionAccess, async (req, res) => {
  try {
    return res.json(await ingestPodcastIndex(parsePodcastIngestParams(req.body)));
  } catch (e: any) {
    const message = e.message || String(e);
    return res.status(podcastErrorStatus(message)).json({ error: message });
  }
});

app.post("/api/ingest/wikidata/leadership", requireIngestionAccess, async (_req, res) => {
  try {
    return res.json(await ingestWikidataLeadership());
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return res.status(502).json({ error: message });
  }
});

// GDELT DOC + latest Event/GKG archives. All three feeds are keyless.
app.post("/api/ingest/gdelt", requireIngestionAccess, async (req, res) => {
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const result = await ingestGdelt({
      query: typeof body.query === "string" ? body.query : undefined,
      maxRecords: Number.isFinite(Number(body.maxRecords)) ? Number(body.maxRecords) : undefined,
      timespan: typeof body.timespan === "string" ? body.timespan : undefined,
      includeDoc: body.includeDoc !== false,
      includeEvents: body.includeEvents !== false,
      includeGkg: body.includeGkg !== false,
    });
    return res.json(result);
  } catch (error) {
    return res.status(502).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.post("/api/ingest/institutional-rss", requireIngestionAccess, async (_req, res) => {
  try {
    return res.json(await ingestInstitutionalRss());
  } catch (error) {
    return res.status(502).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

// OpenWeather standard current conditions, 5-day forecasts and air quality.
app.post("/api/ingest/openweather/country-current", requireIngestionAccess, async (req, res) => {
  try {
    const { country } = req.body || {};
    const result = await ingestOpenWeatherCountryWeather(typeof country === 'string' ? country : undefined);
    res.json(result);
  } catch (e: any) {
    res.status(500).json({ error: e.message || String(e) });
  }
});

app.post("/api/ingest/nws/alerts", requireIngestionAccess, async (_req, res) => {
  try {
    return res.json(await ingestNwsAlerts());
  } catch (error) {
    return res.status(502).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.post("/api/ingest/sec-edgar", requireIngestionAccess, async (req, res) => {
  try {
    const symbols = Array.isArray(req.body?.symbols)
      ? req.body.symbols.filter((value: unknown): value is string => typeof value === "string")
      : typeof req.body?.symbols === "string" ? req.body.symbols.split(/[\s,]+/).filter(Boolean) : undefined;
    const forms = Array.isArray(req.body?.forms)
      ? req.body.forms.filter((value: unknown): value is string => typeof value === "string")
      : typeof req.body?.forms === "string" ? req.body.forms.split(/[\s,]+/).filter(Boolean) : undefined;
    return res.json(await ingestSecEdgar({
      symbols,
      forms,
      includeCompanyFacts: req.body?.includeCompanyFacts !== false,
      maxFilingsPerCompany: Number.isFinite(Number(req.body?.maxFilingsPerCompany))
        ? Number(req.body.maxFilingsPerCompany) : undefined,
    }));
  } catch (error) {
    return res.status(502).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.post("/api/ingest/ecb", requireIngestionAccess, async (req, res) => {
  try {
    const currencies = Array.isArray(req.body?.currencies)
      ? req.body.currencies.filter((value: unknown): value is string => typeof value === "string")
      : typeof req.body?.currencies === "string" ? req.body.currencies.split(/[\s,]+/).filter(Boolean) : undefined;
    return res.json(await ingestEcbData({
      currencies,
      lookbackDays: Number.isFinite(Number(req.body?.lookbackDays)) ? Number(req.body.lookbackDays) : undefined,
      includeInterestRates: req.body?.includeInterestRates !== false,
    }));
  } catch (error) {
    return res.status(502).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.post("/api/ingest/oecd", requireIngestionAccess, async (_req, res) => {
  try { return res.json(await ingestOecdSharePrices()); }
  catch (error) { return res.status(502).json({ error: error instanceof Error ? error.message : String(error) }); }
});

// Latest weather per country for map overlay
app.get("/api/weather/country-latest", requireAuthenticated, async (_req, res) => {
  try {
    trackDemandSignal("weather");
    const rows = await workspaceReadCache.get("country-weather", getCountryWeatherLatest);
    res.json({ stats: rows });
  } catch (e: any) {
    res.status(500).json({ error: e.message || String(e) });
  }
});

app.get("/api/weather/forecast", requireAuthenticated, async (req, res) => {
  try {
    trackDemandSignal("weather");
    const country = typeof req.query.country === "string" ? req.query.country.trim().toUpperCase() : "";
    if (!/^[A-Z]{2}$/.test(country)) return res.status(400).json({ error: "country must be an ISO alpha-2 code." });
    const hours = typeof req.query.hours === "string" ? Number(req.query.hours) : 48;
    const forecast = await getCountryWeatherForecast(country, Number.isFinite(hours) ? hours : 48);
    if (!forecast) return res.status(404).json({ error: "No forecast is available for this country." });
    return res.json(forecast);
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.get("/api/leadership/countries", requireAuthenticated, async (_req, res) => {
  try {
    trackDemandSignal("leadership");
    const countries = await workspaceReadCache.get("country-leadership", getCountryLeadershipLatest);
    res.json({ countries });
  } catch (e: any) {
    res.status(500).json({ error: e.message || String(e) });
  }
});

app.get("/api/transport/outlook", requireAuthenticated, async (req, res) => {
  const country = String(req.query.country ?? "").trim().toUpperCase();
  const days = Number(req.query.days ?? 7);
  const mode = req.query.mode == null ? undefined : String(req.query.mode);
  if (!/^[A-Z]{2}$/.test(country) || ![7,30,90].includes(days) || (mode && !["aviation","maritime"].includes(mode))) return res.status(400).json({error:"Valid country, days (7,30,90) and optional maritime/aviation mode required."});
  try { return res.json(await workspaceReadCache.get(sharedReadKey("transport-outlook",{country,days,mode}),()=>getTransportOutlook(country,days as 7|30|90,mode))); }
  catch { return res.status(503).json({error:"Saved transport outlook is temporarily unavailable."}); }
});

app.get("/api/transport/ports", requireAuthenticated, async (req,res)=>{
  const country = String(req.query.country??"").trim().toUpperCase();
  if(country&&!/^[A-Z]{2}$/.test(country))return res.status(400).json({error:"Valid country required."});
  try{return res.json(await workspaceReadCache.get(sharedReadKey("transport-port-activity",{country}),()=>getTransportPortActivity(country||undefined)));}
  catch{return res.status(503).json({error:"Saved port activity is temporarily unavailable."});}
});

app.get("/api/transport/positions", requireAuthenticated, async (req, res) => {
  let filters;
  try { filters = transportPositionFilters(req.query); }
  catch (error) { return res.status(400).json({ error: error instanceof Error ? error.message : "Invalid map selection." }); }
  try {
    res.setHeader("Cache-Control", "private, max-age=30");
    return res.json(await workspaceReadCache.get(sharedReadKey("transport-positions", filters), () => getTransportPositions(filters)));
  } catch { return res.status(503).json({ error: "Current transport positions are temporarily unavailable." }); }
});

app.get("/api/transport/overview", requireAuthenticated, async (req, res) => {
  try {
    const detail = req.query.detail === "full" ? "full" : "aggregate";
    const modeRaw = typeof req.query.mode === "string" ? req.query.mode.trim().toLowerCase() : "";
    const mode: TransportMode | undefined =
      modeRaw === "maritime" || modeRaw === "aviation" ? modeRaw : undefined;
    if (modeRaw && !mode) {
      return res.status(400).json({ error: "mode must be maritime or aviation." });
    }
    const country =
      typeof req.query.country === "string" ? req.query.country.trim().toUpperCase() : "";
    if (country && !/^[A-Z]{2}$/.test(country)) {
      return res.status(400).json({ error: "country must be an ISO alpha-2 code." });
    }
    const corridorCountry =
      typeof req.query.corridor === "string"
        ? req.query.corridor.trim().toUpperCase()
        : "";
    if (corridorCountry && !/^[A-Z]{2}$/.test(corridorCountry)) {
      return res.status(400).json({ error: "corridor must be an ISO alpha-2 code." });
    }
    if (corridorCountry && !country) {
      return res.status(400).json({ error: "corridor requires a country scope." });
    }
    if (corridorCountry && corridorCountry === country) {
      return res.status(400).json({ error: "corridor must identify a different country." });
    }
    const entityLimitRaw =
      typeof req.query.entity_limit === "string"
        ? Number.parseInt(req.query.entity_limit, 10)
        : undefined;
    const refresh =
      typeof req.query.refresh === "string" &&
      ["1", "true", "yes", "on"].includes(req.query.refresh.trim().toLowerCase());
    const historyDays = req.query.history_days === "400" ? 400 : 90;
    if (req.query.history_days != null && !["90", "400"].includes(String(req.query.history_days))) {
      return res.status(400).json({ error: "history_days must be 90 or 400." });
    }
    const overview = await getTransportOverview({
      historyDays,
      detail,
      mode,
      country: country || undefined,
      corridorCountry: corridorCountry || undefined,
      entityLimit: Number.isFinite(entityLimitRaw as number) ? entityLimitRaw : undefined,
      bypassCache: refresh,
    });
    res.setHeader(
      "Cache-Control",
      refresh ? "private, no-store" : "private, max-age=30, stale-while-revalidate=30",
    );
    return res.json(overview);
  } catch (error) {
    if (isDatabaseUnavailableError(error)) {
      res.setHeader("Retry-After", "5");
      return res.status(503).json({ error: "Transport data service is reconnecting. Retry shortly." });
    }
    return res.status(500).json({
      error: error instanceof Error ? error.message : String(error),
    });
  }
});

app.get("/api/transport/entities/:mode/:entityId", requireAuthenticated, async (req, res) => {
  try {
    const modeRaw = req.params.mode?.trim().toLowerCase();
    if (modeRaw !== "maritime" && modeRaw !== "aviation") {
      return res.status(400).json({ error: "mode must be maritime or aviation." });
    }
    const entityId = req.params.entityId?.trim();
    if (!entityId || entityId.length > 64) {
      return res.status(400).json({ error: "A valid entity id is required." });
    }
    const result = await getTransportEntity(modeRaw, entityId);
    if (!result) return res.status(404).json({ error: "Tracked entity not found." });
    return res.json(result);
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : String(error),
    });
  }
});

// Compatibility endpoint backed by the standardized instrument catalogue.
app.get("/api/market/quotes", requireAuthenticated, async (req, res) => {
  try {
    trackDemandSignal("market");
    const symbols = typeof req.query.symbols === "string"
      ? req.query.symbols.split(/[\s,]+/).map((value) => value.trim().toUpperCase()).filter(Boolean)
      : [];
    if (symbols.some((symbol) => !/^[A-Z0-9.^:_=-]{1,32}$/.test(symbol)) || symbols.length > 100) {
      return res.status(400).json({ error: "symbols must contain at most 100 valid market identifiers." });
    }
    const quotes = await workspaceReadCache.get(sharedReadKey("market-quotes", symbols),
      () => getMarketInstrumentSnapshots({ symbols }));
    res.json({ quotes, refreshed: false, count: quotes.length, generated_at: new Date().toISOString() });
  } catch (e: any) {
    res.status(500).json({ error: e.message || String(e) });
  }
});

app.get("/api/market/instruments", requireAuthenticated, async (req, res) => {
  try {
    trackDemandSignal("market");
    const symbols = typeof req.query.symbols === "string"
      ? req.query.symbols.split(/[\s,]+/).map((value) => value.trim().toUpperCase()).filter(Boolean)
      : [];
    const country = typeof req.query.country === "string" ? req.query.country.trim().toUpperCase() : undefined;
    const instrumentType = typeof req.query.type === "string" ? req.query.type.trim().toLowerCase() : undefined;
    if (symbols.some((symbol) => !/^[A-Z0-9.^:_=-]{1,32}$/.test(symbol)) || symbols.length > 100) {
      return res.status(400).json({ error: "symbols must contain at most 100 valid market identifiers." });
    }
    if (country && !/^[A-Z]{2}$/.test(country)) return res.status(400).json({ error: "country must be an ISO2 code." });
    if (instrumentType && !["equity_index", "commodity", "macro"].includes(instrumentType)) {
      return res.status(400).json({ error: "type must be equity_index, commodity, or macro." });
    }
    const instrumentOptions = {
      symbols, country, instrumentType,
      limit: typeof req.query.limit === "string" ? Number(req.query.limit) : undefined,
    };
    const instruments = await workspaceReadCache.get(sharedReadKey("market-instruments", instrumentOptions),
      () => getMarketInstrumentSnapshots(instrumentOptions));
    const coverage = await workspaceReadCache.get("market-instrument-coverage", getMarketInstrumentCoverage);
    return res.json({ instruments, count: instruments.length, coverage });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.get("/api/market/countries", requireAuthenticated, async (_req, res) => {
  try {
    trackDemandSignal("market");
    return res.json(await workspaceReadCache.get("country-markets", getCountryMarketOverview));
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.get("/api/market/countries/:country", requireAuthenticated, async (req, res) => {
  try {
    trackDemandSignal("market");
    const detail = await getCountryMarketDetail(req.params.country);
    if (!detail) return res.status(404).json({ error: "Country market context is unavailable." });
    return res.json(detail);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return res.status(message.includes("ISO2") ? 400 : 500).json({ error: message });
  }
});

// Primary-source SEC filing events and company fundamentals.
app.get("/api/market/filings", requireAuthenticated, async (req, res) => {
  try {
    trackDemandSignal("market");
    const forms = typeof req.query.forms === "string" ? req.query.forms.split(/[\s,]+/).filter(Boolean) : undefined;
    const filings = await getMarketFilings({
      symbol: typeof req.query.symbol === "string" ? req.query.symbol : undefined,
      forms,
      limit: typeof req.query.limit === "string" ? Number(req.query.limit) : undefined,
    });
    return res.json({ filings, count: filings.length, attribution: "U.S. Securities and Exchange Commission" });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.get("/api/market/indicators", requireAuthenticated, async (req, res) => {
  try {
    trackDemandSignal("market");
    const indicators = await getMarketIndicators({
      category: typeof req.query.category === "string" ? req.query.category : undefined,
      symbol: typeof req.query.symbol === "string" ? req.query.symbol : undefined,
      series: typeof req.query.series === "string" ? req.query.series : undefined,
      limit: typeof req.query.limit === "string" ? Number(req.query.limit) : undefined,
    });
    return res.json({ indicators, count: indicators.length });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.get("/api/market/fx", requireAuthenticated, async (_req, res) => {
  try {
    trackDemandSignal("market");
    const rates = await getLatestFxRates();
    return res.json({ rates, count: rates.length, attribution: "European Central Bank" });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

app.get("/api/market/rates", requireAuthenticated, async (_req, res) => {
  try {
    trackDemandSignal("market");
    const rates = await getLatestPolicyRates();
    return res.json({ rates, count: rates.length, attribution: "European Central Bank" });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
});

// Bounded thumbnail proxy with DNS and redirect validation to prevent SSRF.
app.get("/api/proxy-image", requireAuthenticated, async (req, res) => {
  try {
    const url = String(req.query.url || "");
    if (!url || !/^https:\/\//i.test(url)) {
      return res.status(400).send("invalid url");
    }
    const image = await fetchPublicImage(url);
    res.setHeader("Content-Type", image.contentType);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
    res.setHeader("Cache-Control", "private, max-age=86400");
    res.status(200).send(image.body);
  } catch (error) {
    res.status(error instanceof ImageProxyError ? error.status : 502)
      .send(error instanceof ImageProxyError ? error.message : "proxy error");
  }
});

startDatabasePoolMonitoring();
if (runsBackgroundWorkers) {
  startIngestionAutomationWorker();
  startNewsAssessmentWorker();
  startIntelligenceOverviewWorker();
  startNewsImageWorker();
  startNewsTranslationWorker();
  startDailyBriefingSchedulerWorker();
  startDailyBriefingDispatchWorker();
  startPersonalBriefingWorker();
  startImportantEventEmailWorker();
  startTransportIngestionWorkers();
  startEventBackbone();
  startRapidSourceWorker();
  startEarthObservationWorker();
  startApnsDeliveryWorker();
}

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Claritas ${runtimeRole} listening on http://0.0.0.0:${PORT}`);
});
