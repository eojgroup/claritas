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
