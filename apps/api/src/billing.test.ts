import assert from "node:assert/strict";
import test from "node:test";

process.env.DB_HOST ||= "127.0.0.1";
process.env.DB_NAME ||= "claritas_test";
process.env.DB_USER ||= "claritas_test";
process.env.DB_PASSWORD ||= "claritas_test";

test("billing links require HTTPS and never accept embedded credentials or executable schemes", async () => {
  const { getBillingPublicUrls } = await import("./billing");
  const previous = { checkout: process.env.BILLING_CHECKOUT_URL, portal: process.env.BILLING_PORTAL_URL };
  try {
    for (const unsafe of ["javascript:alert(1)", "http://billing.example.test", "https://user:password@billing.example.test", "/checkout", ""]) {
      process.env.BILLING_CHECKOUT_URL = unsafe;
      process.env.BILLING_PORTAL_URL = unsafe;
      assert.deepEqual(getBillingPublicUrls(), { checkout_url: null, portal_url: null });
    }
    process.env.BILLING_CHECKOUT_URL = "https://billing.example.test/checkout";
    process.env.BILLING_PORTAL_URL = "https://billing.example.test/portal";
    assert.deepEqual(getBillingPublicUrls(), { checkout_url: "https://billing.example.test/checkout", portal_url: "https://billing.example.test/portal" });
  } finally {
    if (previous.checkout == null) delete process.env.BILLING_CHECKOUT_URL;
    else process.env.BILLING_CHECKOUT_URL = previous.checkout;
    if (previous.portal == null) delete process.env.BILLING_PORTAL_URL;
    else process.env.BILLING_PORTAL_URL = previous.portal;
  }
});

test("account licenses grant access only while active and are isolated per account", async (t) => {
  const { pool } = require("./db") as typeof import("./db");
  const { resolveBillingAccessState, getBillingPublicUrls } = require("./billing") as typeof import("./billing");
  const names = ["ACCESS_MODE", "PAYWALL_ENABLED", "BILLING_CHECKOUT_URL"];
  const saved = names.map(name => process.env[name]);
  let status = "active";
  let expires: string | null = null;
  t.mock.method(pool, "connect", async () => ({
    query: async (_sql: string, params: unknown[]) => ({ rows: params[0] === 7 ? [{
      id: 1, status, provider: "manual", started_at: new Date().toISOString(), current_period_end: expires,
      canceled_at: null, plan_id: 1, plan_code: "pro", plan_name: "Claritas", price_cents: 0, currency: "USD", interval_unit: "month",
    }] : [] }), release() {},
  }) as never);
  try {
    process.env.ACCESS_MODE = "license";
    process.env.PAYWALL_ENABLED = "true";
    process.env.BILLING_CHECKOUT_URL = "https://billing.example.test/checkout";
    assert.deepEqual(getBillingPublicUrls(), { checkout_url: null, portal_url: null });
    assert.equal((await resolveBillingAccessState({ userId: 7, roles: [] })).has_access, true);
    assert.equal((await resolveBillingAccessState({ userId: 8, roles: [] })).has_access, false);
    expires = new Date(Date.now() - 1000).toISOString();
    assert.equal((await resolveBillingAccessState({ userId: 7, roles: [] })).reason, "subscription_expired");
    expires = null;
    status = "canceled";
    assert.equal((await resolveBillingAccessState({ userId: 7, roles: [] })).has_access, false);
  } finally {
    names.forEach((name, index) => { if (saved[index] == null) delete process.env[name]; else process.env[name] = saved[index]; });
  }
});
