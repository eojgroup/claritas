import worldCountries from "world-countries";
import type { IntelligenceEvent } from "../lib/api";
import { eventCoordinateContext } from "./eventPresentation";

/** Country reporting photos use a labelled country reference, never incident coordinates. */
export function eventMapAnchor(event: IntelligenceEvent) {
  if (eventCoordinateContext(event)) return { latitude: Number(event.latitude), longitude: Number(event.longitude), countryReference: false };
  if (!event.imagery || event.imagery.source_kind === "satellite") return null;
  const country = (worldCountries as Array<{ cca2: string; latlng: [number, number] }>).find(country => country.cca2 === event.primary_country_iso2?.toUpperCase());
  return country ? { latitude: country.latlng[0], longitude: country.latlng[1], countryReference: true } : null;
}

