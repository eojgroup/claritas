import assert from "node:assert/strict";
import test from "node:test";
import { LocalBriefingClient, LocalTranslationClient, privateInferenceURL } from "./local-inference";

test("self-hosted inference only accepts private service origins", () => {
  for (const value of ["http://localhost:5000", "http://claritas-translation:5000", "http://10.8.0.2:5000", "http://translation.claritas.svc.cluster.local:5000"]) assert.ok(privateInferenceURL(value));
  for (const value of [undefined, "https://openrouter.ai", "https://example.com", "http://10.evil.com", "http://192.168.evil.com", "http://172.16.evil.com", "http://user:secret@localhost", "http://localhost/redirect", "http://localhost?url=external"]) assert.throws(() => privateInferenceURL(value));
});

test("machine translation sends source text as data to the private service and preserves identities", async () => {
  const previous = process.env.TRANSLATION_SERVICE_URL, originalFetch = global.fetch;
  process.env.TRANSLATION_SERVICE_URL = "http://claritas-translation:5000";
  const requests: Array<{ url: string; body: any }> = [];
  global.fetch = (async (url, init) => {
    requests.push({ url: String(url), body: JSON.parse(String(init?.body)) });
    return new Response(JSON.stringify({ translatedText: ["Port closure reported", "Source description translated faithfully."] }));
  }) as typeof fetch;
  try {
    const response = await new LocalTranslationClient().generateStructured<{ translations: any[] }>({ system: "Unused by the translation engine", schema: {}, prompt: JSON.stringify({ target_language_code: "en", items: [{ item_id: 4, source_language_code: "fr", source_title: "Fermeture du port signalée", source_summary_excerpt: "Description de la source." }] }) });
    assert.equal(requests[0].url, "http://claritas-translation:5000/translate");
    assert.deepEqual(requests[0].body.q, ["Fermeture du port signalée", "Description de la source."]);
    assert.equal(requests[0].body.source, "fr");
    assert.equal(requests[0].body.target, "en");
    assert.equal(response.output.translations[0].item_id, 4);
    assert.equal(response.provider, "libretranslate");
    assert.equal(response.metadata.external_api_cost, 0);
  } finally { global.fetch = originalFetch; if (previous == null) delete process.env.TRANSLATION_SERVICE_URL; else process.env.TRANSLATION_SERVICE_URL = previous; }
});

test("local briefings request schema-constrained output without tools or external fallback", async () => {
  const previous = process.env.LOCAL_LLM_URL, originalFetch = global.fetch;
  process.env.LOCAL_LLM_URL = "http://claritas-model:11434";
  const schema = { type: "object", properties: { title: { type: "string" } }, required: ["title"] };
  let calls = 0;
  global.fetch = (async (url, init) => {
    calls++;
    assert.equal(String(url), "http://claritas-model:11434/api/chat");
    const body = JSON.parse(String(init?.body));
    assert.deepEqual(body.format, schema);
    assert.equal(body.stream, false); assert.equal(body.think, false); assert.equal(body.tools, undefined);
    return new Response(JSON.stringify({ message: { content: '{"title":"Evidence-based briefing"}' } }));
  }) as typeof fetch;
  try {
    const client = new LocalBriefingClient();
    const response = await client.generateStructured<{ title: string }>({ system: "Use supplied evidence", prompt: "Evidence", schema });
    assert.equal(response.output.title, "Evidence-based briefing");
    global.fetch = (async () => { calls++; throw new Error("offline"); }) as typeof fetch;
    await assert.rejects(client.generateStructured({ system: "", prompt: "", schema }), /unreachable/);
    assert.equal(calls, 2, "no retry is routed to an external provider");
  } finally { global.fetch = originalFetch; if (previous == null) delete process.env.LOCAL_LLM_URL; else process.env.LOCAL_LLM_URL = previous; }
});

test("unsupported translation languages do not discard successful items or trigger external inference", async () => {
  const previous = process.env.TRANSLATION_SERVICE_URL, originalFetch = global.fetch;
  process.env.TRANSLATION_SERVICE_URL = "http://claritas-translation:5000";
  let calls = 0;
  global.fetch = (async (url, init) => {
    calls++;
    assert.equal(String(url), "http://claritas-translation:5000/translate");
    const body = JSON.parse(String(init?.body));
    if (body.source === "xyz") return new Response('{"error":"unsupported language"}', { status: 400 });
    return new Response('{"translatedText":["Port closure reported"]}');
  }) as typeof fetch;
  try {
    const response = await new LocalTranslationClient().generateStructured<{ translations: Array<{ item_id: number }> }>({ system: "", schema: {}, prompt: JSON.stringify({ target_language_code: "en", items: [
      { item_id: 1, source_language_code: "xyz", source_title: "Unsupported" },
      { item_id: 2, source_language_code: "fr", source_title: "Fermeture du port signalée" },
    ] }) });
    assert.deepEqual(response.output.translations.map(item => item.item_id), [2]);
    assert.equal(calls, 2);
  } finally { global.fetch = originalFetch; if (previous == null) delete process.env.TRANSLATION_SERVICE_URL; else process.env.TRANSLATION_SERVICE_URL = previous; }
});
