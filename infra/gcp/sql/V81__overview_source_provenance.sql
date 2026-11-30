-- Reproject recent non-news investigations that predate explicit origin
-- metadata. Use their first actual evidence source, not their topic or title.
-- This queues bounded background projection repairs through existing triggers.
WITH origins AS (
  SELECT event.id,(SELECT CASE
      WHEN evidence.domain='disaster' THEN 'earth_observation'
      WHEN evidence.domain='earth_observation'
        AND evidence.source_record_type IN ('earth_observation','earth_scene') THEN 'imagery'
      ELSE evidence.domain END
    FROM intelligence_event_evidence evidence
    WHERE evidence.event_id=event.id AND evidence.relationship<>'assessment'
    ORDER BY evidence.created_at,evidence.id LIMIT 1) AS origin
  FROM intelligence_event event
  WHERE event.last_activity_time>=now()-interval '14 days'
    AND NULLIF(event.metadata->>'origin_domain','') IS NULL
    AND split_part(event.metadata->>'canonical_evidence_key',':',1)
      IN ('weather','disaster','earth_observation','transport','market')
)
UPDATE intelligence_event event
SET metadata=event.metadata||jsonb_build_object('origin_domain',origins.origin),updated_at=now()
FROM origins WHERE event.id=origins.id AND origins.origin IS NOT NULL;
