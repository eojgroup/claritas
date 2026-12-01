-- Public, free AppView acquisition; keep paid/unconfigured providers disabled.
INSERT INTO ingestion_automation_rule(pipeline,enabled,schedule_enabled,schedule_interval_minutes,min_spacing_minutes,default_payload,next_scheduled_at)
VALUES('social',true,true,15,15,'{"providers":{"bluesky":true,"x":false,"reddit":false,"youtube":false},"maxResultsPerQuery":25,"lookbackHours":24}'::jsonb,now())
ON CONFLICT(pipeline) DO UPDATE
SET enabled=true,schedule_enabled=true,schedule_interval_minutes=15,min_spacing_minutes=15,
    default_payload=jsonb_set(COALESCE(ingestion_automation_rule.default_payload,'{}'::jsonb),'{providers}',
      '{"bluesky":true,"x":false,"reddit":false,"youtube":false}'::jsonb),
    next_scheduled_at=now(),updated_at=now();
