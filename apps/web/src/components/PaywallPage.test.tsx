// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { AuthUser, BillingAccessState } from "../lib/api";
import PaywallPage from "./PaywallPage";

afterEach(cleanup);
const billing: BillingAccessState = { paywall_enabled: true, has_access: false, reason: "no_subscription", checkout_url: null, portal_url: null, subscription: null };
const user = { id: 1, email: "reader@example.test", billing } as AuthUser;
const actions = { onManageAccount: vi.fn(), onRefresh: vi.fn(), onSignOut: vi.fn(), refreshing: false, signingOut: false };

it("gives a new account an access screen without a broken purchase action", () => {
  render(<PaywallPage user={user} billing={billing} {...actions} />);
  expect(screen.getByRole("heading", { name: "Activate access to Claritas" })).toBeTruthy();
  expect(screen.getByText(/Signing in does not start a paid subscription/)).toBeTruthy();
  expect(screen.queryByRole("link", { name: "Subscribe now" })).toBeNull();
  expect(screen.queryByText("Checkout URL not configured")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Refresh access" }));
  expect(actions.onRefresh).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "Manage account & sign-ins" }));
  expect(actions.onManageAccount).toHaveBeenCalledOnce();
});

it("can recover from a missing billing response and never invents entitlement", () => {
  render(<PaywallPage user={user} {...actions} />);
  expect(screen.getByText("Subscription status unavailable")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Refresh access" })).toBeTruthy();
});

it("exposes only configured secure checkout and billing links", () => {
  const { rerender } = render(<PaywallPage user={user} billing={{ ...billing, checkout_url: "https://billing.example.test/checkout", portal_url: "https://billing.example.test/portal" }} {...actions} />);
  expect(screen.getByRole("link", { name: "Subscribe now" }).getAttribute("href")).toBe("https://billing.example.test/checkout");
  expect(screen.getByRole("link", { name: "Manage billing" })).toBeTruthy();
  rerender(<PaywallPage user={user} billing={{ ...billing, checkout_url: "javascript:alert(1)", portal_url: "http://billing.example.test" }} {...actions} />);
  expect(screen.queryByRole("link")).toBeNull();
});
