// Run on stdin in an API pod. Counts and public headlines only; never print
// credentials, user records or raw provider errors (which can contain URLs).
const { Client } = require('pg');
const env = process.env;
const client = new Client({ host: env.DB_HOST, port: Number(env.DB_PORT || 5432),
  database: env.DB_NAME, user: env.DB_USER, password: env.DB_PASSWORD,
  ssl: false, connectionTimeoutMillis: 10000, statement_timeout: 15000,
  query_timeout: 17000, options: '-c default_transaction_read_only=on -c jit=off',
  application_name: 'claritas-data-quality-audit' });

async function read(name, sql) {
  try { console.log(JSON.stringify({ name, rows: (await client.query(sql)).rows })); }
  catch (error) { console.log(JSON.stringify({ name, error_code: error.code || 'query_failed' })); }
}

(async () => {
  await client.connect();
  console.log(JSON.stringify({ name: 'audit', at: new Date().toISOString(),
    apple_advertised: String(env.AUTH_PROVIDERS || '').split(',').includes('apple'),
    paywall_setting: env.PAYWALL_ENABLED || 'default:true',
    checkout_configured: Boolean(env.BILLING_CHECKOUT_URL) }));
  await read('current_event_families', `SELECT event_type,metadata->>'origin_domain' AS origin,
    count(*)::int AS events,count(*) FILTER (WHERE geography IS NOT NULL)::int AS located,
    max(last_activity_time) AS latest_activity
    FROM intelligence_event WHERE last_activity_time>=now()-interval '24 hours'
      AND last_activity_time<=now()+interval '5 minutes' AND status IN ('emerging','active','monitoring')
    GROUP BY 1,2 ORDER BY events DESC LIMIT 35`);
  await read('recent_news_coverage', `WITH recent AS MATERIALIZED (
    SELECT item.id,item.event_time,source.name FROM item JOIN source ON source.id=item.source_id
    WHERE item.kind='news_article' AND item.event_time>=now()-interval '24 hours'
      AND item.event_time<=now()+interval '5 minutes'
      AND item.payload->>'canonical_alias_of_item_id' IS NULL
      AND (item.payload->>'quality_status'='accepted' OR (source.name<>'gdelt' AND item.payload->>'quality_status' IS NULL))
    ORDER BY item.event_time DESC,item.id DESC LIMIT 1000
  ) SELECT name,count(*)::int AS recent_sample,max(event_time) AS latest,
    count(*) FILTER (WHERE EXISTS(SELECT 1 FROM intelligence_event_evidence evidence
      WHERE evidence.domain='news' AND evidence.source_record_type='item' AND evidence.source_record_id=recent.id::text))::int AS linked
    FROM recent GROUP BY name ORDER BY recent_sample DESC`);
  await read('storm_examples', `SELECT title,left(summary,300) AS summary,metadata->>'origin_domain' AS origin,
    primary_country_iso2,last_activity_time,source_diversity
    FROM intelligence_event WHERE event_type='severe_storm' AND last_activity_time>=now()-interval '24 hours'
    ORDER BY relevance_score DESC,last_activity_time DESC LIMIT 12`);
  await read('weather_lifecycle', `SELECT count(*)::int AS warning_events,
    count(*) FILTER(WHERE alert.ends_at<now() AND event.end_time IS NULL)::int AS missing_expiry,
    count(*) FILTER(WHERE event.metadata ? 'weather_alert_group')::int AS presentation_grouped
    FROM intelligence_event event JOIN weather_alert alert ON alert.id=CASE
      WHEN event.metadata->>'canonical_evidence_key' ~ '^weather:weather_alert:[0-9]{1,19}$'
       AND (length(split_part(event.metadata->>'canonical_evidence_key',':',3))<19
        OR split_part(event.metadata->>'canonical_evidence_key',':',3) COLLATE "C"<='9223372036854775807' COLLATE "C")
      THEN split_part(event.metadata->>'canonical_evidence_key',':',3)::bigint END
    WHERE event.last_activity_time>=now()-interval '7 days'`);
  await read('overview_card_balance', `SELECT snapshot.priority,
    jsonb_agg(jsonb_build_object('title',entry.value->>'title','origin',entry.value->>'origin_domain',
      'event_type',entry.value->>'event_type') ORDER BY entry.ordinality) AS cards
    FROM intelligence_overview_snapshot snapshot,
      jsonb_array_elements(snapshot.payload->'events') WITH ORDINALITY entry(value,ordinality)
    WHERE snapshot.hours=24 AND entry.ordinality<=12 GROUP BY snapshot.priority`);
  await read('reviewed_publisher_posts', `SELECT author_handle,count(*)::int AS posts,
    max(posted_at) AS latest,count(*) FILTER(WHERE jsonb_array_length(media)>0)::int AS with_media
    FROM social_signal WHERE expires_at>now() AND author_account_id IN
      ('did:plc:jbvnehrrdqoulco4rf5gxg5r','did:plc:uewxgchsjy4kmtu7dcxa77us','did:plc:5u54z2qgkq43dh2nzwzdbbhb')
    GROUP BY author_handle`);
  await read('social_automation', `SELECT enabled,schedule_enabled,schedule_interval_minutes,next_scheduled_at FROM ingestion_automation_rule WHERE pipeline='social'`);
  await read('pending_outbox', `SELECT event_type,status,count(*)::int AS queued,
    min(occurred_at) AS oldest,max(occurred_at) AS newest,min(available_at) AS next_available
    FROM event_outbox WHERE status IN ('pending','failed','publishing')
    GROUP BY 1,2 ORDER BY queued DESC LIMIT 25`);
  await read('providers', `SELECT provider,enabled,last_success_at,last_event_at,consecutive_failures,
    rate_limited_until,(last_error IS NOT NULL) AS has_error FROM provider_runtime_state ORDER BY provider`);
  await read('latest_snapshot', `SELECT generated_at FROM intelligence_overview_snapshot ORDER BY generated_at DESC LIMIT 1`);
})().catch(error => { console.error(JSON.stringify({ error_code: error.code || 'connection_failed' })); process.exitCode = 1; })
  .finally(() => client.end());
