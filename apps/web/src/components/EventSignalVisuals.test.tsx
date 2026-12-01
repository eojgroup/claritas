// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { IntelligenceEventDetail } from "../lib/api";
import EventSignalVisuals from "./EventSignalVisuals";
import { fetchEventWeather } from "../lib/api";
vi.mock("../lib/api", async (original) => ({ ...await original<typeof import("../lib/api")>(), fetchEventWeather: vi.fn() }));
afterEach(cleanup);
it("shows observed transport against its recorded baseline without requesting more data", () => {
  const detail = { evidence: [{ domain: "transport", evidence_type: "rolling_baseline_anomaly", metadata: { current: 187, baseline: 100 } }] } as unknown as IntelligenceEventDetail;
  render(<EventSignalVisuals detail={detail} />);
  expect(screen.getByRole("img", { name: "Observed 187 arrivals and departures; rolling baseline 100" })).toBeTruthy();
  expect(screen.getByText(/does not establish disruption/)).toBeTruthy();
});
it("presents event-bound publisher, satellite and retained images in one gallery", () => {
  const onOpenEvent = vi.fn();
  const detail = { event: { id: "event" }, evidence: [], event_images: [
    { id: "photo", kind: "publisher", preview_url: "/api/news-images/photo/preview", title: "Port entrance", source_name: "Port authority", source_url: "https://example.org/report", time: "2026-11-10T10:00:00Z", time_label: "Published", location_label: "Event area: Port", notice: "Publisher photo · capture unverified", related_event_id: null },
    { id: "scene", kind: "satellite", preview_url: "/api/earth-observation/assets/scene", title: "Satellite view of Port", source_name: "Sentinel-2", source_url: null, time: "2026-11-10T10:00:00Z", time_label: "Captured", location_label: "Event area: Port", notice: "Event-linked satellite view", related_event_id: null },
    { id: "retained", kind: "retained", preview_url: "/api/earth-observation/assets/retained", title: "Earlier port view", source_name: "Copernicus", source_url: null, time: "2026-11-01T10:00:00Z", time_label: "Captured", location_label: "Port", notice: "Historical location context; not evidence of this event.", related_event_id: "earlier-event" },
  ] } as unknown as IntelligenceEventDetail;
  render(<EventSignalVisuals detail={detail} onOpenEvent={onOpenEvent} />);
  expect(screen.getByAltText("Port entrance")).toBeTruthy();
  expect(screen.getByText(/capture unverified/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Next image" }));
  expect(screen.getByAltText("Satellite view of Port")).toBeTruthy();
  expect(screen.getByText(/Event-linked satellite view/)).toBeTruthy();
  fireEvent.keyDown(screen.getByRole("region", { name: "Event image gallery" }), { key: "ArrowRight" });
  expect(screen.getByText("Retained location context")).toBeTruthy();
  expect(screen.getByText(/not evidence of this event/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Open original event" }));
  expect(onOpenEvent).toHaveBeenCalledWith("earlier-event");
});

it("loads weather only after selection and labels reference conditions and forecasts", async () => {
  vi.mocked(fetchEventWeather).mockResolvedValue({ country: "ES", location_name: "Madrid", observed_at: "2026-11-12T12:00:00Z",
    temp_c: 20, precipitation_mm: 0, wind_speed: 5, wind_direction: 90, wind_gust: 8,
    weather_desc: "Clear", source_name: "Provider", source_kind: "forecast_model", attribution: "Provider attribution",
    scope_label: "Country reference location · not the event site", notice: "Forecast is not observed history.",
    forecast: [{ forecast_time: "2026-11-12T15:00:00Z", temp_c: 21 }, { forecast_time: "2026-11-12T18:00:00Z", temp_c: 18 }],
  });
  const detail = { event: { id: "valencia", primary_country_iso2: "ES" }, evidence: [{ domain: "transport", evidence_type: "rolling_baseline_anomaly", metadata: { current: 16, baseline: 9 } }] } as unknown as IntelligenceEventDetail;
  render(<EventSignalVisuals detail={detail} />);
  expect(fetchEventWeather).not.toHaveBeenCalled();
  expect(screen.getByRole("img", { name: /Observed 16/ })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Load weather" }));
  expect(await screen.findByText("Weather · Madrid")).toBeTruthy();
  expect(screen.getByText(/not the event site/)).toBeTruthy();
  expect(screen.getByRole("img", { name: "Wind from 90 degrees" })).toBeTruthy();
  expect(screen.getByText(/Forecast, not observed history/)).toBeTruthy();
  expect(screen.queryByRole("img", { name: /Observed 16/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Transport" }));
  expect(screen.getByRole("img", { name: /Observed 16/ })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Weather" }));
  await waitFor(() => expect(fetchEventWeather).toHaveBeenCalledTimes(1));
});
