-- Older official alerts never copied their provider end time to the event.
-- Repair only recent warning-owned investigations, preserving every warning
-- and its evidence; chart history is retained. New writes store this directly.
WITH warnings AS MATERIALIZED (
  SELECT id,CASE WHEN metadata->>'canonical_evidence_key' ~ '^weather:weather_alert:[0-9]{1,19}$'
    AND (length(split_part(metadata->>'canonical_evidence_key',':',3))<19
      OR split_part(metadata->>'canonical_evidence_key',':',3) COLLATE "C"<='9223372036854775807' COLLATE "C")
    THEN split_part(metadata->>'canonical_evidence_key',':',3)::bigint END AS alert_id
  FROM intelligence_event
  WHERE last_activity_time>=now()-interval '14 days'
    AND metadata->>'canonical_evidence_key' LIKE 'weather:weather_alert:%'
)
UPDATE intelligence_event event
SET end_time=alert.ends_at,
    metadata=event.metadata || jsonb_build_object(
      'origin_domain','weather',
      'weather_alert_group',CASE WHEN btrim(COALESCE(alert.area,''))<>'' AND alert.ends_at IS NOT NULL
        THEN jsonb_build_array(alert.source_id::text,alert.country_iso2,
          lower(btrim(alert.event)),btrim(regexp_replace(lower(alert.area),'\s+',' ','g')),
          floor(extract(epoch FROM alert.ends_at))::bigint::text) ELSE NULL END),
    updated_at=now()
FROM warnings JOIN weather_alert alert ON alert.id=warnings.alert_id
WHERE event.id=warnings.id
  AND (event.end_time IS DISTINCT FROM alert.ends_at
    OR NOT event.metadata ? 'weather_alert_group');
