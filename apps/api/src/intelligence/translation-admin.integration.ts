import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after } from "node:test";
import { pool } from "../db";
import { getTranslationAdminStatus, retryAdminTranslations } from "../translation-admin";
import { invalidateTranslationServiceStatus } from "../local-translation";
after(() => pool.end());

test("translation administration uses current-source cache and retries without resetting budgets or editing publisher text", async t => {
  const client = await pool.connect();
  await client.query("BEGIN");
  t.mock.method(pool, "connect", async () => ({ query: client.query.bind(client), release() {} }) as never);
  const names = ["NEWS_TRANSLATION_PROVIDER", "NEWS_TRANSLATION_ENABLED", "TRANSLATION_SERVICE_URL"];
  const saved = names.map(name => process.env[name]);
  process.env.NEWS_TRANSLATION_PROVIDER = "libretranslate";
  process.env.NEWS_TRANSLATION_ENABLED = "true";
  process.env.TRANSLATION_SERVICE_URL = "http://claritas-translation:5000";
  invalidateTranslationServiceStatus();
  t.mock.method(globalThis, "fetch", async (url: RequestInfo | URL) => {
    assert.equal(String(url), "http://claritas-translation:5000/languages");
    return new Response(JSON.stringify([{ code: "fr", name: "French", targets: ["en"] }, { code: "en", name: "English", targets: ["fr"] }]));
  });
  try {
    const source = (await client.query("INSERT INTO source(name,api_base_url) VALUES($1,'https://example.test') RETURNING id", [`admin-translation-${randomUUID()}`])).rows[0].id;
    const createItem = async (title: string, language: string) => Number((await client.query(`INSERT INTO item(source_id,kind,title,url,language_code,event_time,payload)
      VALUES($1,'news_article',$2,$3,$4,now(),'{}') RETURNING id`, [source, title, `https://example.test/${randomUUID()}`, language])).rows[0].id);
    const original = "Le port ferme après un séisme de magnitude 6";
    const current = await createItem(original, "fr");
    const unsupported = await createItem("Original unsupported headline", "xyz");
    const cached = await createItem("Le port ouvre après inspection", "fr");
    await client.query(`INSERT INTO item_translation(item_id,target_language_code,translated_title,source_title_hash,provider,model)
      SELECT id,'en','Port opens after inspection',md5(title),'libretranslate','argos-translate' FROM item WHERE id=$1`, [cached]);
    await client.query(`INSERT INTO news_translation_retry(item_id,target_language_code,source_title_hash,attempts,next_attempt_at,last_error)
      SELECT id,'en',md5(title),3,now()+interval '1 hour','[numeric_evidence_lost] Original retained.' FROM item WHERE id=$1`, [current]);
    await client.query(`INSERT INTO news_translation_retry(item_id,target_language_code,source_title_hash,attempts,next_attempt_at,last_error)
      VALUES($1,'en',md5('stale previous text'),8,now()+interval '1 hour','[timeout] Original retained.')`, [unsupported]);
    const budgetBefore = (await client.query(`SELECT * FROM news_translation_usage WHERE usage_date=(now() AT TIME ZONE 'UTC')::date`)).rows;
    const overview = await getTranslationAdminStatus();
    assert.equal(overview.queue.find(row => row.item_id === current)?.reason_code, "numeric_evidence_lost");
    assert.equal(overview.queue.find(row => row.item_id === unsupported)?.attempts, 0, "stale source retry metadata must not describe a new source version");
    assert.equal(overview.queue.find(row => row.item_id === unsupported)?.status, "unsupported");
    assert.ok(!overview.queue.some(row => row.item_id === cached));
    const retry = await retryAdminTranslations({ item_ids: [current, unsupported, cached], target_language: "en" });
    assert.equal(retry.reset_count, 1);
    assert.equal((await client.query("SELECT title FROM item WHERE id=$1", [current])).rows[0].title, original);
    assert.equal((await client.query("SELECT count(*)::int AS count FROM item_translation WHERE item_id=$1", [cached])).rows[0].count, 1);
    assert.equal((await client.query("SELECT count(*)::int AS count FROM news_translation_retry WHERE item_id=$1", [current])).rows[0].count, 0);
    assert.deepEqual((await client.query(`SELECT * FROM news_translation_usage WHERE usage_date=(now() AT TIME ZONE 'UTC')::date`)).rows, budgetBefore);
  } finally {
    await client.query("ROLLBACK"); client.release(); invalidateTranslationServiceStatus();
    names.forEach((name, i) => { if (saved[i] == null) delete process.env[name]; else process.env[name] = saved[i]; });
  }
});
