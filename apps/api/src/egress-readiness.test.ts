import assert from "node:assert/strict";
import test from "node:test";
const { verifyEgress } = require("../../../infra/scripts/verify-api-egress.cjs");
const pod = (role: string, extra = {}) => ({ metadata: { name: `${role}-fixture`, labels: { app: role }, ...extra }, status: { phase: "Running", conditions: [{ type: "Ready", status: "True" }] } });

test("egress verification tolerates an empty rollout inventory but still checks both serving roles", async () => {
  let reads = 0; let waits = 0;
  const checked: string[] = [];
  const result = await verifyEgress({ expected: "192.0.2.1", attempts: 3,
    readPods: () => ({ items: reads++ === 0 ? [] : [pod("claritas-api"), pod("claritas-worker"), pod("claritas-api", { deletionTimestamp: "2026-01-01" })] }),
    readAddress: (item: any) => { checked.push(item.metadata.name); return "192.0.2.1"; }, wait: () => { waits++; } });
  assert.equal(waits, 1);
  assert.equal(result.length, 2);
  assert.deepEqual(checked, ["claritas-api-fixture", "claritas-worker-fixture"]);
});

test("egress verification rejects missing workers and any wrong outbound address", async () => {
  await assert.rejects(verifyEgress({ expected: "192.0.2.1", attempts: 2, readPods: () => ({ items: [pod("claritas-api")] }), readAddress: () => "192.0.2.1", wait: () => {} }), /not both available/);
  await assert.rejects(verifyEgress({ expected: "192.0.2.1", readPods: () => ({ items: [pod("claritas-api"), pod("claritas-worker")] }), readAddress: () => "192.0.2.2", wait: () => {} }), /expected reserved egress/);
});
