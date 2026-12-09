import assert from "node:assert/strict";
import test from "node:test";
process.env.DB_HOST ||= "127.0.0.1"; process.env.DB_NAME ||= "claritas_test";
process.env.DB_USER ||= "claritas_test"; process.env.DB_PASSWORD ||= "claritas_test";
const subject = require("./event-connections") as typeof import("./event-connections");
const db = require("../db") as typeof import("../db");
const fixture = { event: { id: "211b7592-4848-4c61-9777-7c9c4624038d", title: "Port disruption", summary: "Reported closure", priority_score: .9, severity: "high", relevance_score: .9, status: "active", last_activity_time: "2026-12-09T12:00:00Z", priority_reasons: ["Material publisher reporting"], location_name: "Port A" }, evidence: [{ id: "source-1", domain: "news", relationship: "reported", source_name: "Port authority", source_title: "Port closed", source_summary: "Closure reported at Port A", observed_at: "2026-12-09T12:00:00Z" }], related_events: [{ id: "related-1", title: "Road disruption", relationship: "related", rationale: "Shared transport corridor and time window", confidence: .72, last_activity_time: "2026-12-09T12:00:00Z" }] } as any;
const good = { summary: "The port authority reports a closure; retained coverage is limited.", source_ids: ["source-1"], connections: [{ related_event_id: "related-1", explanation: "The records share a transport corridor and time window; direct impact is unverified.", source_ids: ["source-1", "related:related-1"] }], uncertainties: ["No independent observation establishes transport impact."] };

test("deterministic context preserves evidence roles and stable cache identity despite priority decay", () => {
  const context = subject.buildDevelopmentContext(fixture);
  assert.equal(context.eligible, true);
  assert.equal(context.sources[0].relationship, "reported");
  assert.equal(context.related[0].link_score, .72);
  assert.equal(subject.buildDevelopmentContext({ ...fixture, event: { ...fixture.event, priority_score: .8999 } }).fingerprint, context.fingerprint);
  assert.notEqual(subject.buildDevelopmentContext({ ...fixture, evidence: [{ ...fixture.evidence[0], source_title: "Reopened port" }] }).fingerprint, context.fingerprint);
  assert.equal(subject.buildDevelopmentContext({ ...fixture, event: { ...fixture.event, priority_score: .4 } }).eligible, false);
  assert.equal(subject.buildDevelopmentContext({ ...fixture, event: { ...fixture.event, expires_at: "2020-01-01T00:00:00Z" } }).eligible, false);
});
test("synthesis rejects invented citations, new event links and unsupported causal assertions", () => {
  const context = subject.buildDevelopmentContext(fixture);
  assert.deepEqual(subject.validateDevelopmentExplanation(good, context), good);
  for (const bad of [
    { ...good, source_ids: ["missing-source"] }, { ...good, source_ids: ["related:related-1"] },
    { ...good, summary: "The earthquake caused the road closure." },
    { ...good, connections: [{ ...good.connections[0], related_event_id: "invented-event" }] },
    { ...good, connections: [{ ...good.connections[0], source_ids: ["source-1"] }] },
  ]) assert.throws(() => subject.validateDevelopmentExplanation(bad, context));
});
test("cached reads make no inference call and bounded generation persists only validated interpretation", async t => {
  const loadDetail = async () => fixture;
  let cache: any = null, calls = 0, reservations = 0;
  t.mock.method(db.pool, "connect", async () => ({ release() {}, async query(sql: string, values: any[] = []) {
    if (sql.includes("SELECT status,explanation")) return { rows: cache ? [cache] : [] };
    if (sql.includes("INSERT INTO background_worker_lease")) return { rows: [{ acquired: true }] };
    if (sql.includes("INSERT INTO intelligence_explanation_usage")) { reservations++; return { rows: [{ request_count: 1 }] }; }
    if (sql.includes("INSERT INTO intelligence_event_explanation") && sql.includes("'generated'")) cache = { status: "generated", explanation: JSON.parse(values[2]), provider: values[3], model: values[4], generated_at: new Date().toISOString() };
    return { rows: [] };
  } }) as never);
  const read = await subject.getEventConnections(fixture.event.id, loadDetail);
  assert.equal(read?.interpretation, null); assert.equal(reservations, 0);
  const model = { async generateStructured<T>() { calls++; return { output: good as T, provider: "openrouter", model: "model:free", metadata: { cost: 0 } }; } };
  const result = await subject.generateEventExplanation(fixture.event.id, model, loadDetail);
  assert.equal(result?.interpretation?.summary, good.summary);
  assert.equal(calls, 1); assert.equal(reservations, 1);
  await subject.generateEventExplanation(fixture.event.id, model, loadDetail);
  assert.equal(calls, 1, "same retained evidence must reuse persistent synthesis");
});
test("low-priority events and an exhausted budget never reach inference", async t => {
  let low = true, calls = 0;
  const loadDetail = async () => low ? { ...fixture, event: { ...fixture.event, priority_score: .2 } } : fixture;
  t.mock.method(db.pool, "connect", async () => ({ release() {}, async query(sql: string) {
    return { rows: sql.includes("INSERT INTO background_worker_lease") ? [{ acquired: true }] : [] };
  } }) as never);
  const model = { async generateStructured<T>(): Promise<any> { calls++; throw new Error("must not run"); } };
  assert.equal((await subject.generateEventExplanation(fixture.event.id, model, loadDetail))?.generation.status, "ineligible");
  low = false;
  assert.equal((await subject.generateEventExplanation(fixture.event.id, model, loadDetail))?.generation.status, "quota_limited");
  assert.equal(calls, 0);
});
