import countries from "world-countries";

export function mapRegion(country: string | null, latitude: number, longitude: number) {
  const entry = countries.find(item => item.cca2 === country);
  if (entry?.region === "Americas") return entry.subregion === "South America" ? "South America" : "North America";
  if (entry?.region) return entry.region;
  if (latitude < -60) return "Antarctica";
  if (longitude < -30) return latitude < 12 ? "South America" : "North America";
  if (latitude < -10 && longitude > 110) return "Oceania";
  if (latitude < 36 && longitude < 55) return "Africa";
  return longitude < 60 ? "Europe" : "Asia";
}

export type MapSatelliteCapture = {
  id: string; event_id: string | null; latitude: number; longitude: number;
  country_iso2: string | null; location_name: string; captured_at: string; expires_at: string | null;
  preview_url: string; attribution: string; map_region: string;
};

/** Worker-only query: retained captures do not depend on the event time filter. */
export function weeklySatelliteQuery(now: Date) {
  return { sql: `SELECT observation.id,observation.event_id,observation.captured_at,asset.expires_at,
      COALESCE(CASE WHEN event.metadata->>'exact_geography'='true' THEN ST_Y(ST_PointOnSurface(event.geography)) END,
        location.latitude,ST_Y(ST_PointOnSurface(scene.geometry))) AS latitude,
      COALESCE(CASE WHEN event.metadata->>'exact_geography'='true' THEN ST_X(ST_PointOnSurface(event.geography)) END,
        location.longitude,ST_X(ST_PointOnSurface(scene.geometry))) AS longitude,
      COALESCE(event.primary_country_iso2,location.country_iso2) AS country_iso2,COALESCE(location.canonical_name,scene.mission) AS location_name,
      '/api/earth-observation/assets/'||asset.id::text||'?v='||left(asset.content_hash,16) AS preview_url,
      observation.attribution
    FROM earth_observation observation JOIN earth_scene scene ON scene.id=observation.scene_id
    JOIN earth_observation_asset asset ON asset.observation_id=observation.id AND asset.asset_type='preview'
    LEFT JOIN intelligence_location location ON location.id=observation.location_id
    LEFT JOIN intelligence_event event ON event.id=observation.event_id
    WHERE observation.status='available' AND observation.analysis_kind='rendered_observation'
      AND observation.product_type IN ('true_color','false_color','sar','gibs_layer')
      AND observation.captured_at BETWEEN $1::timestamptz-interval '7 days' AND $1::timestamptz
      AND (asset.expires_at IS NULL OR asset.expires_at>$1::timestamptz)
      AND (location.latitude IS NOT NULL OR scene.geometry IS NOT NULL
        OR (event.metadata->>'exact_geography'='true' AND event.geography IS NOT NULL))
    ORDER BY observation.captured_at DESC,observation.id LIMIT 200`, params: [now] };
}
