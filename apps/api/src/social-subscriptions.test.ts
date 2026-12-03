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
    assert.throws(() => parseSocialSubscriptions(invalid), /reviewed Bluesky account IDs/);
  }
});
