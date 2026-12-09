// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import AdminTranslationPanel from "./AdminTranslationPanel";
import type { TranslationAdminStatus } from "../lib/translationAdmin";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const snapshot: TranslationAdminStatus = {
  runtime: { provider: "libretranslate", model: "argos-translate", enabled: true, available: true, reason: null, self_hosted: true, external_inference_fallback: false, limits: { daily_request_limit: 500, automatic_daily_request_limit: 450, daily_character_limit: 2_000_000, daily_token_unit_limit: 3_000_000 } },
  service: { status: "ready", checked_at: "2026-12-09T10:00:00Z", latency_ms: 20, supported_languages: [{ code: "ar", name: "Arabic", targets: ["en"] }], reason: null },
  totals: { eligible: 10, cached: 7, pending: 3, retrying: 2, unsupported: 1 },
  languages: [{ source_language: "ar", eligible: 9, cached: 7, pending: 2, retrying: 2, supported: true }, { source_language: "xx", eligible: 1, cached: 0, pending: 1, retrying: 0, supported: false }],
  queue: [{ item_id: 14, title: "Original Arabic headline", source_language: "ar", target_language: "en", status: "retrying", reason_code: "numeric_evidence_lost", reason: "A source quantity was missing from the result. Original retained.", attempts: 2, next_attempt_at: null, provider_status: null }, { item_id: 15, title: "Unsupported source headline", source_language: "xx", target_language: "en", status: "unsupported", reason_code: "unsupported_language", reason: "No installed model supports this language pair.", attempts: 0, next_attempt_at: null, provider_status: null }],
  usage: { request_count: 15, automatic_request_count: 15, input_characters: 3000, token_units_reserved: 4000, usage_date: "2026-12-09" }, dispatch: [],
};
function respond(body: unknown, status = 200) { return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }); }

it("shows actionable failure reasons, source coverage and bounded work budgets", async () => {
  const fetcher = vi.fn(async () => respond(snapshot)); vi.stubGlobal("fetch", fetcher);
  render(<AdminTranslationPanel />);
  expect(await screen.findByText(/A source quantity was missing/)).toBeTruthy();
  expect(screen.getByText(/No installed model supports/)).toBeTruthy();
  expect(screen.getByRole("progressbar", { name: "Daily processing batches" }).getAttribute("aria-valuenow")).toBe("15");
  expect(screen.getAllByRole("button", { name: "Retry" })[1].hasAttribute("disabled")).toBe(true);
  fireEvent.change(screen.getByRole("combobox", { name: "Filter translation source language" }), { target: { value: "ar" } });
  expect(screen.queryByText("Unsupported source headline")).toBeNull();
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it("retries only the selected source item and refreshes the admin snapshot", async () => {
  const requests: Array<{ url: string; body: unknown }> = [];
  vi.stubGlobal("fetch", vi.fn(async (url, init) => { requests.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : null }); return respond(String(url).endsWith("/retry") ? { queued: true, reset_count: 1, target_language: "en" } : snapshot); }));
  render(<AdminTranslationPanel />);
  await screen.findByText("Original Arabic headline");
  fireEvent.click(screen.getAllByRole("button", { name: "Retry" })[0]);
  expect(await screen.findByRole("status")).toBeTruthy();
  await waitFor(() => expect(requests).toHaveLength(3));
  expect(requests[1]).toEqual({ url: "/api/admin/translations/retry", body: { item_ids: [14], target_language: "en" } });
});

it("shows an unavailable admin response without inventing health or cache numbers", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => respond({ error: "Admin role required" }, 403)));
  render(<AdminTranslationPanel />);
  expect((await screen.findByRole("alert")).textContent).toContain("Admin role required");
  expect(screen.queryByRole("progressbar")).toBeNull();
});
