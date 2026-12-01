import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after } from "node:test";
import { pool } from "../db";
import { normalizeOverviewOptions } from "./overview-model";
import { buildSavedIntelligenceOverview, type OverviewQuery } from "./overview-snapshot";

after(() => pool.end());

test("sensor bursts cannot displace material reporting from the first reading cohort", async () => {
  const client = await pool.connect();
  await client.query("BEGIN");
  try {
    const generation = randomUUID();
    const now = new Date();
    const rows = [
      { title: "Critical earthquake", origin: "earth_observation", type: "earthquake", topic: "disasters", severity: "critical" },
      ...Array.from({ length: 8 }, (_, i) => ({ title: `Observed quake ${i}`, origin: "earth_observation", type: "earthquake", topic: "disasters", severity: "high" })),
      ...Array.from({ length: 8 }, (_, i) => ({ title: `Weather warning ${i}`, origin: "weather", type: i % 2 ? "flood" : "severe_storm", topic: i % 2 ? "disasters" : "weather", severity: "high" })),
      ...Array.from({ length: 8 }, (_, i) => ({ title: `Transport anomaly ${i}`, origin: "transport", type: "transport_activity_change", topic: "transport", severity: "high" })),
      { title: "Central bank policy announcement", origin: "news", type: "reported_development", topic: "markets", severity: "medium" },
      { title: "Government announces fiscal measures", origin: "news", type: "reported_development", topic: "security", severity: "medium" },
    ];
    for (const row of rows) {
      const id = randomUUID();
      const news = row.origin === "news";
      const sample = { id, event_type: row.type, severity: row.severity, status: "active", last_activity_time: now,
        relevance_score: news ? .3 : .9, urgency_score: news ? .3 : .9, materiality_score: news ? .3 : .9,
        news_priority: news ? .39 : 0, source_diversity: 1, domain_count: 1, primary_country_iso2: null, primary_location_id: null,
        location_name: null, country_name: null, metadata: { origin_domain: row.origin } };
      const event = { ...sample, title: row.title, summary: "Attributed fixture", origin_domain: row.origin, confidence: .8,
        start_time: now, expires_at: new Date(now.getTime() + 86400_000), evidence_count: 1, source_refs: [], imagery: null,
        earth_observation_available: false, latitude: null, longitude: null };
      await client.query(`INSERT INTO intelligence_overview_projection(generation_id,id,last_activity_time,topic,severity,priority_base,priority_cap,sample,event)
        VALUES($1,$2,$3,$4,$5,$6,1,$7::jsonb,$8::jsonb)`, [generation,id,now,row.topic,row.severity,news ? .3 : .85,JSON.stringify(sample),JSON.stringify(event)]);
    }
    const read: OverviewQuery = async (sql, params) => ({ rows: (await client.query(sql, params)).rows });
    const overview = await buildSavedIntelligenceOverview({ generation_id: generation, generated_at: now }, normalizeOverviewOptions({ priority: "high" }), read);
    assert.equal(overview.events[0].title, "Critical earthquake");
    assert.ok(overview.events.slice(1,3).every(event => event.origin_domain === "news"), "important reporting follows critical alerts before repeated sensor families");
    assert.equal(overview.events.slice(0,5).filter(event => event.origin_domain === "news").length, 2,
      "independent material reporting must be visible before repeated sensor updates");
    assert.equal(overview.summary.event_count, rows.length);
    assert.equal(overview.buckets.reduce((sum,bucket)=>sum+bucket.event_count,0), rows.length);
  } finally { await client.query("ROLLBACK"); client.release(); }
});
