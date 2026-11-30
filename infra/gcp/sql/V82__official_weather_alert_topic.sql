-- A provider's non-storm warning (heat, ice, fog, hazardous seas, etc.) is
-- still weather coverage. Do not file it under generic news developments.
UPDATE intelligence_event
SET event_type='weather_alert',updated_at=now()
WHERE event_type='reported_development'
  AND metadata->>'canonical_evidence_key' LIKE 'weather:weather_alert:%'
  AND last_activity_time>=now()-interval '14 days';
