import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after } from "node:test";
import { pool } from "../db";
import { upsertIntelligenceSignalTx } from "./service";
import { weatherAlertPresentationGroup } from "./consumer";
import { buildOverviewProjectionQuery } from "./overview";
import { normalizeOverviewOptions } from "./overview-model";
import { buildSavedIntelligenceOverview, saveOverviewProjectionBatch, type OverviewQuery } from "./overview-snapshot";
import type { IntelligenceSignalInput } from "./types";

after(() => pool.end());

test("official warnings keep provider expiry and source identity, group updates, and retain chart history", async () => {
  const client = await pool.connect();
  await client.query("BEGIN");
  try {
    const now = new Date();
    const end = new Date(now.getTime() + 86400_000);
    const base: IntelligenceSignalInput = {
      dedupeKey: randomUUID(), eventType: "severe_storm", title: "Winter Storm Watch issued at 08:00", summary: "Official warning for Sheep Range.",
      severity: "high", confidence: .95, startTime: now, lastActivityTime: now, endTime: end,
      relevanceScore: .8, urgencyScore: .8, materialityScore: .7, scoreComponents: {},
      metadata: { weather_alert_group: weatherAlertPresentationGroup({ sourceId: 1, country: "US", event: "Winter Storm Watch", area: "Sheep Range", endsAt: end }) },
      evidence: { domain: "weather", evidenceType: "official_alert", sourceRecordType: "weather_alert", sourceRecordId: randomUUID(),
        observedAt: now, confidence: .95, relationship: "observed", provenance: {} },
    };
    const first = await upsertIntelligenceSignalTx(client, base, { suppressAlertCandidate: true, suppressEarthObservation: true });
    assert.equal(new Date(first.end_time!).toISOString(), end.toISOString());
    assert.equal(first.metadata.origin_domain, "weather");
    const newer = await upsertIntelligenceSignalTx(client, { ...base, dedupeKey: randomUUID(), title: "Winter Storm Watch issued at 09:00",
      evidence: { ...base.evidence, sourceRecordId: randomUUID() } }, { suppressAlertCandidate: true, suppressEarthObservation: true });
    const separate = await upsertIntelligenceSignalTx(client, { ...base, dedupeKey: randomUUID(), title: "Winter Storm Watch for Spring Mountains",
      metadata: { weather_alert_group: weatherAlertPresentationGroup({ sourceId: 1, country: "US", event: "Winter Storm Watch", area: "Spring Mountains", endsAt: end }) },
      evidence: { ...base.evidence, sourceRecordId: randomUUID() } }, { suppressAlertCandidate: true, suppressEarthObservation: true });
    const expiredEnd = new Date(now.getTime() - 1800_000);
    const expired = await upsertIntelligenceSignalTx(client, { ...base, dedupeKey: randomUUID(), title: "Ended storm warning",
      startTime: new Date(now.getTime() - 7200_000), lastActivityTime: new Date(now.getTime() - 3600_000), endTime: expiredEnd,
      metadata: { weather_alert_group: weatherAlertPresentationGroup({ sourceId: 1, country: "US", event: "Winter Storm Watch", area: "Sheep Range", endsAt: expiredEnd }) },
      evidence: { ...base.evidence, sourceRecordId: randomUUID() } }, { suppressAlertCandidate: true, suppressEarthObservation: true });
    const ids = [first.id, newer.id, separate.id, expired.id];
    // Exercise pre-fix records that have evidence but no persisted origin.
    await client.query("UPDATE intelligence_event SET metadata=metadata-'origin_domain' WHERE id=ANY($1::uuid[])", [ids]);
    const query = buildOverviewProjectionQuery(new Date(now.getTime() + 1000));
    const rows = (await client.query(query.sql, query.params)).rows.filter(row => ids.includes(row.id));
    assert.equal(rows.length, 4);
    assert.ok(rows.every(row => row.origin_domain === "weather"));
    const generation = randomUUID();
    const read: OverviewQuery = async (sql, params) => ({ rows: (await client.query(sql, params)).rows });
    await saveOverviewProjectionBatch(rows, generation, read);
    const overview = await buildSavedIntelligenceOverview({ generation_id: generation, generated_at: new Date() }, normalizeOverviewOptions({ hours: 24 }), read);
    assert.equal(overview.summary.event_count, 4, "all source updates, including ended warnings, remain in historical totals");
    assert.equal(overview.events.length, 2, "same-area warning updates share one card; separate areas remain distinct");
    assert.ok(overview.events.every(event => event.origin_domain === "weather"));
    assert.ok(!overview.events.some(event => event.id === expired.id), "ended warnings do not occupy the current reading list");
    const historical = await buildSavedIntelligenceOverview({ generation_id: generation, generated_at: new Date() }, normalizeOverviewOptions({ hours: 24, bucket: 11 }), read);
    assert.ok(historical.events.some(event => event.id === expired.id), "explicit timeline intervals can still inspect ended warnings");
    const extended = new Date(end.getTime() + 86400_000);
    const updated = await upsertIntelligenceSignalTx(client, { ...base, endTime: extended }, { suppressAlertCandidate: true, suppressEarthObservation: true });
    assert.equal(new Date(updated.end_time!).toISOString(), extended.toISOString(), "provider extensions update the same warning");
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
});
