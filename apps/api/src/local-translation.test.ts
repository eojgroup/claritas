import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { LocalTranslationClient, privateInferenceURL, invalidateTranslationServiceStatus, translationServiceLanguage } from "./local-translation";

const inventory = ["en", "fr", "ar", "ru", "zh-Hans", "pt"].map(code => ({ code, name: code, targets: ["en", "fr", "ar", "ru", "zh-Hans", "pt"] }));
beforeEach(() => invalidateTranslationServiceStatus());

test("self-hosted inference only accepts private service origins", () => {
  for (const value of ["http://localhost:5000", "http://claritas-translation:5000", "http://10.8.0.2:5000", "http://translation.claritas.svc.cluster.local:5000"]) assert.ok(privateInferenceURL(value));
  for (const value of [undefined, "https://openrouter.ai", "https://example.com", "http://10.evil.com", "http://192.168.evil.com", "http://172.16.evil.com", "http://user:secret@localhost", "http://localhost/redirect", "http://localhost?url=external"]) assert.throws(() => privateInferenceURL(value));
});

test("machine translation sends source text as data to the private service and preserves identities", async () => {
  const previous = process.env.TRANSLATION_SERVICE_URL, originalFetch = global.fetch;
  process.env.TRANSLATION_SERVICE_URL = "http://claritas-translation:5000";
  const requests: Array<{ url: string; body: any }> = [];
  global.fetch = (async (url, init) => {
    if (String(url).endsWith("/languages")) return new Response(JSON.stringify(inventory));
    requests.push({ url: String(url), body: JSON.parse(String(init?.body)) });
    return new Response(JSON.stringify({ translatedText: ["Port closure reported", "Source description translated faithfully."] }));
  }) as typeof fetch;
  try {
    const response = await new LocalTranslationClient().generateStructured<{ translations: any[] }>({ system: "Unused by the translation engine", schema: {}, prompt: JSON.stringify({ target_language_code: "en", items: [{ item_id: 4, source_language_code: "fr", source_title: "Fermeture du port après un séisme de magnitude 6,2", source_summary_excerpt: "Description de la source." }] }) });
    assert.equal(requests[0].url, "http://claritas-translation:5000/translate");
    assert.deepEqual(requests[0].body.q, ["Fermeture du port après un séisme de magnitude 6,2", "Description de la source."]);
    assert.equal(requests[0].body.source, "fr");
    assert.equal(requests[0].body.target, "en");
    assert.deepEqual(requests[0].body.glossary, { "6,2": "6,2" });
    assert.equal(response.output.translations[0].item_id, 4);
    assert.equal(response.provider, "libretranslate");
    assert.equal(response.metadata.external_api_cost, 0);
  } finally { global.fetch = originalFetch; if (previous == null) delete process.env.TRANSLATION_SERVICE_URL; else process.env.TRANSLATION_SERVICE_URL = previous; }
});

test("unsupported translation languages do not discard successful items or trigger external inference", async () => {
  const previous = process.env.TRANSLATION_SERVICE_URL, originalFetch = global.fetch;
  process.env.TRANSLATION_SERVICE_URL = "http://claritas-translation:5000";
  let calls = 0;
  global.fetch = (async (url, init) => {
    if (String(url).endsWith("/languages")) return new Response(JSON.stringify(inventory));
    calls++;
    assert.equal(String(url), "http://claritas-translation:5000/translate");
    const body = JSON.parse(String(init?.body));
    if (body.source === "xyz") return new Response('{"error":"unsupported language"}', { status: 400 });
    return new Response('{"translatedText":["Port closure reported"]}');
  }) as typeof fetch;
  try {
    const response = await new LocalTranslationClient().generateStructured<{ translations: Array<{ item_id: number }> }>({ system: "", schema: {}, prompt: JSON.stringify({ target_language_code: "en", items: [
      { item_id: 1, source_language_code: "xyz", source_title: "Unsupported" },
      { item_id: 2, source_language_code: "fr", source_title: "Fermeture du port après un séisme de magnitude 6,2" },
    ] }) });
    assert.deepEqual(response.output.translations.map(item => item.item_id), [2]);
    assert.equal(calls, 1, "unsupported languages must not consume inference work");
    assert.deepEqual(response.metadata.failed_items, [{ item_id: 1, code: "unsupported_language", status: 400 }]);
  } finally { global.fetch = originalFetch; if (previous == null) delete process.env.TRANSLATION_SERVICE_URL; else process.env.TRANSLATION_SERVICE_URL = previous; }
});

test("service language aliases preserve regional variants and legacy ISO codes", () => {
  assert.equal(translationServiceLanguage("fra"), "fr");
  assert.equal(translationServiceLanguage("zh_TW"), "zh-Hant");
  assert.equal(translationServiceLanguage("pt_BR"), "pt-BR");
  assert.equal(translationServiceLanguage("de-DE"), "de");
});

test("private service inventory is cached and per-item timeout details survive partial success", async () => {
  const previous = process.env.TRANSLATION_SERVICE_URL, originalFetch = global.fetch;
  process.env.TRANSLATION_SERVICE_URL = "http://claritas-translation:5000";
  let inventories = 0;
  global.fetch = (async (url, init) => {
    if (String(url).endsWith("/languages")) { inventories++; return new Response(JSON.stringify(inventory)); }
    const body = JSON.parse(String(init?.body));
    if (body.source === "ar") throw Object.assign(new Error("aborted secret source"), { name: "AbortError" });
    return new Response('{"translatedText":["Port closure reported"]}');
  }) as typeof fetch;
  try {
    const request = { system: "", schema: {}, prompt: JSON.stringify({ target_language_code: "en", items: [
      { item_id: 1, source_language_code: "ar", source_title: "معلومات جديدة" },
      { item_id: 2, source_language_code: "fra", source_title: "Rapport du port" },
    ] }) };
    const first = await new LocalTranslationClient().generateStructured(request);
    await new LocalTranslationClient().generateStructured(request);
    assert.equal(inventories, 1);
    assert.deepEqual(first.metadata.failed_items, [{ item_id: 1, code: "timeout", status: 503 }]);
    assert.ok(!JSON.stringify(first.metadata).includes("secret source"));
  } finally { global.fetch = originalFetch; if (previous == null) delete process.env.TRANSLATION_SERVICE_URL; else process.env.TRANSLATION_SERVICE_URL = previous; }
});
