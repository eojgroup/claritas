import assert from "node:assert/strict";
import test from "node:test";
process.env.DB_HOST ||= "127.0.0.1";
process.env.DB_NAME ||= "claritas_test";
process.env.DB_USER ||= "claritas_test";
process.env.DB_PASSWORD ||= "claritas_test";
const db = require("./db") as typeof import("./db");
const subject = require("./translation-admin") as typeof import("./translation-admin");
const local = require("./local-translation") as typeof import("./local-translation");
const inventory = [{ code: "fr", name: "French", targets: ["en"] }, { code: "en", name: "English", targets: ["fr"] }];

async function configured<T>(run: (statements: Array<{ sql: string; args: unknown[] }>) => Promise<T>, handler: (sql: string, args: unknown[]) => unknown[]) {
  const env = ["NEWS_TRANSLATION_PROVIDER", "NEWS_TRANSLATION_ENABLED", "TRANSLATION_SERVICE_URL", "OPENROUTER_API_KEY"];
  const saved = env.map(name => process.env[name]), originalFetch = global.fetch, connect = db.pool.connect;
  const statements: Array<{ sql: string; args: unknown[] }> = [];
  process.env.NEWS_TRANSLATION_PROVIDER = "libretranslate";
  process.env.NEWS_TRANSLATION_ENABLED = "true";
  process.env.TRANSLATION_SERVICE_URL = "http://claritas-translation:5000";
  delete process.env.OPENROUTER_API_KEY;
  local.invalidateTranslationServiceStatus();
  global.fetch = (async url => { assert.equal(String(url), "http://claritas-translation:5000/languages"); return new Response(JSON.stringify(inventory)); }) as typeof fetch;
  db.pool.connect = (async () => ({ query: async (sql: string, args: unknown[] = []) => { statements.push({ sql, args }); return { rows: handler(sql, args) }; }, release() {} })) as any;
  try { return await run(statements); } finally {
    db.pool.connect = connect; global.fetch = originalFetch; local.invalidateTranslationServiceStatus();
    env.forEach((name, i) => { if (saved[i] == null) delete process.env[name]; else process.env[name] = saved[i]; });
  }
}

test("admin translation overview separates fresh cache, retry subsets, unsupported routes and sanitized reasons", async () => {
  await configured(async statements => {
    const result = await subject.getTranslationAdminStatus();
    assert.deepEqual(result.totals, { eligible: 7, cached: 3, pending: 4, retrying: 2, unsupported: 1 });
    assert.equal(result.runtime.self_hosted, true);
    assert.equal(result.runtime.external_inference_fallback, false);
    assert.equal(result.service.status, "ready");
    assert.equal(result.queue[0].reason_code, "numeric_evidence_lost");
    assert.equal(result.queue[1].status, "unsupported");
    assert.equal(result.queue[1].reason_code, "unsupported_language");
    assert.equal(result.queue[2].reason_code, "model_available");
    assert.equal(result.usage.request_count, 0);
    assert.ok(!JSON.stringify(result).includes("sk-secret"));
    const grouped = statements.find(row => row.sql.includes("GROUP BY 1"))!.sql;
    assert.match(grouped, /retry\.source_title_hash=md5/);
    assert.match(grouped, /translation\.source_summary_hash IS NOT DISTINCT FROM md5/);
    assert.match(grouped, /interval '48 hours'/);
    assert.match(statements.find(row => row.sql.includes("LIMIT 100"))!.sql, /translation\.item_id IS NULL/);
  }, sql => {
    if (sql.includes("GROUP BY 1")) return [{ source_language: "fr", eligible: 6, cached: 3, retrying: 1 }, { source_language: "xyz", eligible: 1, cached: 0, retrying: 1 }];
    if (sql.includes("LIMIT 100")) return [{ item_id: "1", title: "Séisme", source_language: "fr", attempts: 2, last_error: "[numeric_evidence_lost] private sk-secret", provider_status: null }, { item_id: "2", title: "Unsupported", source_language: "xyz", attempts: 1, last_error: "private source and sk-secret" }, { item_id: "3", title: "Legacy ISO code", source_language: "fra", attempts: 1, last_error: "[unsupported_language] Old model route missing." }];
    return [];
  });
});

test("admin retry is bounded, excludes unsupported/already-cached items and leaves processing budgets untouched", async () => {
  await configured(async statements => {
    await assert.rejects(subject.retryAdminTranslations({ item_ids: Array.from({ length: 21 }, (_, i) => i + 1) }), /one and twenty/);
    await assert.rejects(subject.retryAdminTranslations({ item_ids: ["1; DROP TABLE item"] }), /valid item IDs/);
    assert.equal(statements.length, 0);
    const result = await subject.retryAdminTranslations({ item_ids: [1, 2, 1], target_language: "en" });
    assert.deepEqual(result, { queued: true, reset_count: 1, target_language: "en" });
    assert.deepEqual(statements.find(row => row.sql.startsWith("DELETE"))!.args, ["en", [1]]);
    assert.ok(statements.every(row => !/UPDATE news_translation_usage|DELETE FROM item_translation/.test(row.sql)));
    assert.match(statements[0].sql, /translation\.item_id IS NULL/);
  }, sql => sql.startsWith("SELECT i.id") ? [{ id: "1", source_language: "fr" }, { id: "2", source_language: "xyz" }] : []);
});

test("production cannot route translation to OpenRouter even when a free key is configured", async () => {
  const names = ["NODE_ENV", "NEWS_TRANSLATION_PROVIDER", "OPENROUTER_API_KEY", "NEWS_TRANSLATION_ENABLED"];
  const saved = names.map(name => process.env[name]);
  try {
    process.env.NODE_ENV = "production"; process.env.NEWS_TRANSLATION_PROVIDER = "openrouter";
    process.env.OPENROUTER_API_KEY = "free-key"; process.env.NEWS_TRANSLATION_ENABLED = "true";
    const config = require("./news-translation").getNewsTranslationRuntimeConfig();
    assert.equal(config.available, false);
    assert.match(config.reason, /OpenRouter is reserved for analysis/);
  } finally { names.forEach((name, i) => { if (saved[i] == null) delete process.env[name]; else process.env[name] = saved[i]; }); }
});
