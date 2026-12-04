// Execute in each deployed application container, with its real environment.
const assert = require('node:assert/strict');
const { getNewsTranslationRuntimeConfig, newsTranslationQualityIssue } = require(process.cwd() + '/dist/news-translation.js');
const { LocalTranslationClient } = require(process.cwd() + '/dist/local-translation.js');
(async () => {
  const config = getNewsTranslationRuntimeConfig();
  assert.equal(process.env.NEWS_TRANSLATION_PROVIDER, 'libretranslate');
  assert.equal(config.available, true, 'Private translator settings must reach the application');
  assert.equal(config.model, 'argos-translate');
  assert.equal(process.env.ACCESS_MODE, 'license', 'Access must use account licenses');
  const title = 'أُغلق الميناء بعد زلزال بقوة 6 درجات.';
  const started = Date.now();
  const response = await new LocalTranslationClient().generateStructured({ system: '', schema: {}, prompt: JSON.stringify({
    target_language_code: 'en', items: [{ item_id: 1, source_language_code: 'ar', source_title: title }],
  }) });
  const item = response.output.translations[0];
  assert.equal(item?.item_id, 1);
  assert.ok(item.translated_title?.trim());
  assert.equal(newsTranslationQualityIssue({ id: 1, title, summary: null, language_code: 'ar' }, item.translated_title, 'en'), null);
  assert.equal(response.provider, 'libretranslate');
  assert.equal(response.metadata.external_api_cost, 0);
  console.log(JSON.stringify({ role: process.env.CLARITAS_RUNTIME_ROLE, provider: response.provider, milliseconds: Date.now() - started, translation_check: 'passed', license_mode: 'account' }));
})().catch(error => { console.error(error.message); process.exitCode = 1; });
