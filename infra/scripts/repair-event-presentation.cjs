// Explicit, idempotent post-upgrade maintenance. Preserves every event/source
// and changes only official warning presentation and background invalidations.
const { Client } = require('pg');
const { canonicalSourceRecordBigintSql } = require('./dist/intelligence/source-record');
const { weatherAlertEventType, weatherAlertPresentationGroup } = require('./dist/intelligence/consumer');
const e=process.env;
const client=new Client({host:e.DB_HOST,port:Number(e.DB_PORT||5432),database:e.DB_NAME,user:e.DB_USER,password:e.DB_PASSWORD,
  ssl:false,statement_timeout:120000,query_timeout:125000,options:'-c jit=off',application_name:'claritas-presentation-repair'});
(async()=>{
  if(typeof weatherAlertEventType!=='function')throw Error('Upgrade the API before repairing presentation.');
  await client.connect();
  const rows=(await client.query(`WITH warnings AS MATERIALIZED (
    SELECT id,metadata FROM intelligence_event_feed WHERE last_activity_time>=now()-interval '14 days'
      AND metadata->>'canonical_evidence_key' LIKE 'weather:weather_alert:%'
  ) SELECT event.id,event.event_type,event.end_time,event.metadata->>'origin_domain' AS origin,
    event.metadata->'weather_alert_group' AS presentation_group,alert.source_id,alert.country_iso2,alert.event,alert.area,alert.ends_at
    FROM warnings JOIN weather_alert alert ON alert.id=${canonicalSourceRecordBigintSql('warnings','weather','weather_alert')}
    JOIN intelligence_event event ON event.id=warnings.id`)).rows;
  const repairs=rows.flatMap(row=>{
    const group=weatherAlertPresentationGroup({sourceId:row.source_id,country:row.country_iso2,event:row.event,area:row.area,endsAt:row.ends_at});
    const type=weatherAlertEventType(row.event);const origin=row.origin||'weather';
    if(row.event_type===type && Number(row.end_time)===Number(row.ends_at) && row.origin===origin && JSON.stringify(group)===JSON.stringify(row.presentation_group))return [];
    return [{id:row.id,event_type:type,end_time:row.ends_at,metadata:{origin_domain:origin,weather_alert_group:group}}];
  });
  for(let offset=0;offset<repairs.length;offset+=100){
    await client.query(`UPDATE intelligence_event event SET event_type=repair.event_type,end_time=repair.end_time,
      metadata=event.metadata||repair.metadata,updated_at=now()
      FROM jsonb_to_recordset($1::jsonb) repair(id uuid,event_type text,end_time timestamptz,metadata jsonb)
      WHERE event.id=repair.id`,[JSON.stringify(repairs.slice(offset,offset+100))]);
  }
  const queued=await client.query(`INSERT INTO intelligence_overview_dirty(id)
    SELECT feed.id FROM intelligence_event_feed feed
    JOIN intelligence_overview_state state ON state.singleton
    JOIN intelligence_overview_projection projection ON projection.generation_id=state.generation_id AND projection.id=feed.id
    WHERE feed.last_activity_time>=now()-interval '7 days'
      AND (split_part(feed.metadata->>'canonical_evidence_key',':',1) IN ('weather','disaster','earth_observation','transport','market'))
      AND (projection.event->>'origin_domain' IS DISTINCT FROM COALESCE(NULLIF(feed.metadata->>'origin_domain',''),
        CASE split_part(feed.metadata->>'canonical_evidence_key',':',1) WHEN 'disaster' THEN 'earth_observation'
          WHEN 'earth_observation' THEN CASE WHEN split_part(feed.metadata->>'canonical_evidence_key',':',2) IN ('earth_scene','earth_observation') THEN 'imagery' ELSE 'earth_observation' END
          ELSE split_part(feed.metadata->>'canonical_evidence_key',':',1) END)
        OR (feed.metadata->>'canonical_evidence_key' LIKE 'weather:weather_alert:%'
          AND projection.sample->'metadata'->'weather_alert_group' IS NULL))
    ON CONFLICT(id) DO UPDATE SET queued_at=clock_timestamp()`);
  let editorialQueued=0;
  try {
    const {editorialReportingSql}=require('./dist/intelligence/editorial-quality');
    const result=await client.query(`INSERT INTO intelligence_overview_dirty(id)
      SELECT feed.id FROM intelligence_event_feed feed JOIN intelligence_event event ON event.id=feed.id
      WHERE feed.last_activity_time>=now()-interval '7 days'
        AND (feed.metadata->>'origin_domain'='news' OR feed.metadata->>'canonical_evidence_key' LIKE 'news:%')
        AND NOT ${editorialReportingSql('event')}
      ON CONFLICT(id) DO UPDATE SET queued_at=clock_timestamp()`);
    editorialQueued=result.rowCount;
  } catch(error) { if(error.code!=='MODULE_NOT_FOUND')throw error; }
  const publishers=await client.query(`INSERT INTO intelligence_overview_dirty(id)
    SELECT id FROM intelligence_event_feed WHERE last_activity_time>=now()-interval '7 days'
      AND metadata->>'epistemic_class'='publisher_report'
    ON CONFLICT(id) DO UPDATE SET queued_at=clock_timestamp()`);
  console.log(JSON.stringify({warning_records_repaired:repairs.length,projection_repairs_queued:queued.rowCount,editorial_repairs_queued:editorialQueued,publisher_repairs_queued:publishers.rowCount}));
})().catch(error=>{console.error(error.message);process.exitCode=1}).finally(()=>client.end());
