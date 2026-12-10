import assert from "node:assert/strict";
import test from "node:test";
import { BLUESKY_PUBLISHERS } from "./connectors/social-publishers";

process.env.DB_HOST ||= "127.0.0.1";
process.env.DB_NAME ||= "claritas_test";
process.env.DB_USER ||= "claritas_test";
process.env.DB_PASSWORD ||= "claritas_test";
const subscriptions = import("./social-subscriptions");

test("subscriptions accept reviewed identities and preserve an explicit empty selection", async () => {
  const { parseSocialSubscriptions } = await subscriptions;
  assert.deepEqual(parseSocialSubscriptions([]), []);
  const did = BLUESKY_PUBLISHERS[0].did;
  assert.deepEqual(parseSocialSubscriptions([did, did]), [did]);
  assert.deepEqual(parseSocialSubscriptions(BLUESKY_PUBLISHERS.map(p => p.did)), BLUESKY_PUBLISHERS.map(p => p.did));
  for (const invalid of [null, "all", {}, ["reuters.com"], ["did:plc:unknown"], [42], Array(4).fill(did)]) {
    assert.throws(() => parseSocialSubscriptions(invalid), /registered Bluesky account IDs/);
  }
});

test("account choices filter integrated social-only developments without changing mixed evidence, shared caches or coverage", async () => {
  const { applyOverviewSubscriptions } = await subscriptions;
  const { assembleIntelligenceOverview, normalizeOverviewOptions } = await import("./intelligence/overview");
  const overview = assembleIntelligenceOverview([], [], normalizeOverviewOptions(), new Date());
  const reuters = BLUESKY_PUBLISHERS[0];
  const account = { platform: "bluesky" as const, account_id: reuters.did, display_name: reuters.name, handle: reuters.handle, url: "https://bsky.app/profile/reuters.com/post/1" };
  // The same reviewed author can publish a social-only investigation or be
  // one contributor to an investigation with independent news evidence.
  for (const [id, domains] of [["social-only", ["social"]], ["mixed", ["news", "social"]], ["legacy", ["social"]]] as const) {
    overview.events.push({ id, signal_domains: [...domains] } as typeof overview.events[number]);
    overview.timeline.push({ event_id: id, posting_accounts: id === "legacy" ? [] : [account] } as typeof overview.timeline[number]);
  }
  const snapshot = JSON.stringify(overview);
  const none = applyOverviewSubscriptions(overview, []);
  assert.deepEqual(none.timeline.map(entry => entry.event_id), ["mixed"]);
  assert.deepEqual(applyOverviewSubscriptions(overview, [reuters.did]).timeline.map(entry => entry.event_id), ["social-only", "mixed"]);
  assert.equal(none.summary, overview.summary);
  assert.equal(none.events, overview.events);
  assert.equal(none.map_events, overview.map_events);
  assert.equal(none.buckets, overview.buckets);
  assert.equal(JSON.stringify(overview), snapshot, "one user's choices cannot mutate another user's shared overview");
});


test("custom identities can only be selected when registered to the account", async () => {
  const { parseSocialSubscriptions } = await subscriptions;
  const custom = "did:plc:abcdefghijklmnopqrstuvwx";
  assert.throws(() => parseSocialSubscriptions([custom]), /registered/);
  assert.deepEqual(parseSocialSubscriptions([custom], [...BLUESKY_PUBLISHERS.map(p => p.did), custom]), [custom]);
});
