// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import DevelopmentConnections from "./DevelopmentConnections";
import { fetchDevelopmentConnections, type DevelopmentConnections as Connections } from "../lib/developmentRelations";
import type { IntelligenceEventDetail } from "../lib/api";
vi.mock("../lib/developmentRelations", () => ({ fetchDevelopmentConnections: vi.fn() }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });
const detail = { event: { id: "event-1", title: "Port closure", severity: "high", source_diversity: 2, last_activity_time: "2026-12-09T10:00:00Z" }, evidence: [{ id: "source-1", domain: "news", relationship: "reported", source_name: "Authority", source_title: "Port closes", source_record_type: "item", correlation_factors: { rationale: "Publisher identifies the same port and time." } }], related_events: [{ id: "related-1", title: "Road disruption", relationship: "related", confidence: .7, rationale: "Shared corridor and reporting window." }] } as unknown as IntelligenceEventDetail;
const context = { sources: [{ id: "source-1", label: "Authority" }], related: [{ id: "related-1", title: "Road disruption" }], generation: { eligible: true, available: true, status: "not_requested", daily_limit: 5 }, interpretation: null } as Connections;
it("visualizes source roles and qualified links without automatically spending inference", async () => {
  vi.mocked(fetchDevelopmentConnections).mockResolvedValue(context);
  const open = vi.fn(), select = vi.fn();
  render(<DevelopmentConnections detail={detail} onOpenEvent={open} onSelectFamily={select} />);
  fireEvent.click(screen.getByText("Explore connections"));
  expect(screen.getByRole("group", { name: "Evidence and development relationship map" })).toBeTruthy();
  expect(screen.getByText(/link score 70%/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /News.*1 record/ }));
  expect(select).toHaveBeenCalledWith("news");
  expect(screen.getByText("Publisher identifies the same port and time.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /related.*link score 70%/ }));
  fireEvent.click(screen.getByRole("button", { name: "Open related development" }));
  expect(open).toHaveBeenCalledWith("related-1");
  fireEvent.click(screen.getByText("Context"));
  await screen.findByRole("button", { name: "Explain this priority development" });
  expect(fetchDevelopmentConnections).toHaveBeenCalledExactlyOnceWith("event-1");
});
it("requests intelligent context only on demand and labels it as cited interpretation", async () => {
  vi.mocked(fetchDevelopmentConnections).mockResolvedValueOnce(context).mockResolvedValueOnce({ ...context, generation: { ...context.generation, provider: "openrouter", status: "generated" }, interpretation: { summary: "The reports describe overlapping transport exposure.", source_ids: ["source-1"], connections: [], uncertainties: ["Direct impact is not established."] } });
  render(<DevelopmentConnections detail={detail} onOpenEvent={vi.fn()} />);
  fireEvent.click(screen.getByText("Context"));
  fireEvent.click(await screen.findByRole("button", { name: "Explain this priority development" }));
  await waitFor(() => expect(fetchDevelopmentConnections).toHaveBeenLastCalledWith("event-1", true));
  expect(await screen.findByText("The reports describe overlapping transport exposure.")).toBeTruthy();
  expect(screen.getByText(/Model interpretation · openrouter/)).toBeTruthy();
  expect(screen.getByText("Sources: Authority")).toBeTruthy();
  expect(screen.getByText("Direct impact is not established.")).toBeTruthy();
});
