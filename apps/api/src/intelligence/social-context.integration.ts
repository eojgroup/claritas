import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { pool, query } from "../db";
import { BLUESKY_PUBLISHERS } from "../connectors/social-publishers";
import { getIntelligenceEvent } from "./service";
import { listSocialSignals } from "../connectors/social-media";
import { getSocialEventContexts, refreshSocialEventContext } from "./social-context";

test("retained social claims share event/country context without changing canonical confidence", async () => {
  const id = randomUUID();
  let sourceId: number | undefined;
  try {
    await query(`INSERT INTO country(iso2,iso3,name) VALUES('SE','SWE','Sweden') ON CONFLICT DO NOTHING`);
    sourceId = (await query<{ id: number }>(`INSERT INTO source(name,api_base_url,auth_type)
      VALUES($1,'https://bsky.app','none') RETURNING id`, [`social-test-${id}`])).rows[0].id;
    await query(`INSERT INTO intelligence_event(id,dedupe_key,event_type,title,summary,start_time,last_activity_time,primary_country_iso2,relevance_score,confidence)
      VALUES($1,$2,'transport_disruption','Sweden refinery outage disrupts regional fuel supply','Fixture',now(),now(),'SE',1,0.7)`, [id, id]);
    const signalId = (await query<{ id: number }>(`INSERT INTO social_signal
      (source_id,external_id,platform,content_text,url,posted_at,author_account_id,responsible_party_name,responsible_party_account_id,expires_at)
      VALUES($1,$2,'bluesky','Sweden refinery outage disrupts regional fuel supply','https://bsky.app/profile/fixture/post/1',now(),'fixture','Fixture account','fixture',now()+interval '1 day') RETURNING id`, [sourceId, id])).rows[0].id;
    await refreshSocialEventContext();
    const context = await getSocialEventContexts([id]);
    assert.equal(context.length, 1);
    assert.equal(context[0].classification, "unverified_social_claim");
    assert.equal(context[0].author, "Fixture account");
    const scoped = await listSocialSignals({ country: "SE", eventId: id });
    assert.equal(scoped.items.length, 1);
    assert.equal(scoped.items[0].linked_events[0].id, id);
    assert.equal(scoped.items[0].linked_events[0].country_iso2, "SE");
    assert.equal(scoped.items[0].country_iso2, null, "event geography must not rewrite post location");
    assert.equal((await listSocialSignals({ country: "NO", eventId: id })).items.length, 0);
    assert.equal(Number((await query(`SELECT confidence FROM intelligence_event WHERE id=$1`, [id])).rows[0].confidence), 0.7);
    await query(`UPDATE social_signal SET author_account_id=$2,media=$3::jsonb WHERE id=$1`,
      [signalId, BLUESKY_PUBLISHERS[0].did, JSON.stringify([{type:"image",url:"https://cdn.bsky.app/img/fullsize/port",alt_text:"Refinery port"}])]);
    const publisherContext=await getSocialEventContexts([id]);
    assert.equal(publisherContext[0].classification,"publisher_report");
    assert.equal(publisherContext[0].author,"Reuters");
    assert.equal(publisherContext[0].media.length,1);
    const publisherList=await listSocialSignals({eventId:id});
    assert.equal(publisherList.items[0].signal_nature,"publisher_report");
    assert.equal(publisherList.items[0].responsible_party.name,"Reuters");
    await query(`INSERT INTO intelligence_event_evidence(event_id,domain,evidence_type,source_record_type,source_record_id,source_id,observed_at,confidence,relationship,provenance)
      VALUES($1,'social','publisher_report','social_signal',$2,$3,now(),.72,'reported','{}'::jsonb)`,[id,String(signalId),sourceId]);
    const detail=await getIntelligenceEvent(id);
    assert.equal(detail?.event_images[0].time_label,"Posted");
    assert.equal(detail?.event_images[0].source_name,"Reuters · bluesky");
    await query(`UPDATE social_signal SET expires_at=now()-interval '1 second' WHERE id=$1`, [signalId]);
    assert.deepEqual(await getSocialEventContexts([id]), []);
    assert.equal((await listSocialSignals({ eventId: id })).items.length, 0);
    await query(`DELETE FROM social_signal WHERE id=$1`, [signalId]);
    assert.equal((await query(`SELECT * FROM social_event_context WHERE event_id=$1`, [id])).rows.length, 0);
  } finally {
    await query(`DELETE FROM intelligence_event WHERE id=$1`, [id]);
    if (sourceId) await query(`DELETE FROM source WHERE id=$1`, [sourceId]);
  }
});

test.after(async () => { await pool.end(); });

test("official publisher acquisition opens attributed reporting rather than an unverified claim", async () => {
  const { consumeDomainEvent } = await import("./consumer");
  const { buildOverviewProjectionQuery } = await import("./overview");
  const id=randomUUID();
  const sourceId=(await query(`INSERT INTO source(name,api_base_url,auth_type) VALUES($1,'https://bsky.app','none') RETURNING id`,[`publisher-${id}`])).rows[0].id;
  let signalId: string|undefined;
  const envelopeId=randomUUID();
  const generation=randomUUID();
  try {
    signalId=(await query(`INSERT INTO social_signal(source_id,external_id,platform,content_text,url,posted_at,author_account_id,responsible_party_name,responsible_party_account_id,expires_at)
      VALUES($1,$2,'bluesky','European Central Bank raises interest rates amid inflation','https://bsky.app/profile/reuters.com/post/fixture',now(),$3,'Reuters',$3,now()+interval '1 day') RETURNING id`,[sourceId,id,BLUESKY_PUBLISHERS[0].did])).rows[0].id;
    await consumeDomainEvent({id:envelopeId,type:'social.signal.ingested',aggregate_type:'social_signal',aggregate_id:String(signalId),payload:{social_signal_id:Number(signalId)},occurred_at:new Date().toISOString()},`publisher-${id}`);
    const records=await query(`SELECT evidence.event_id,evidence.evidence_type,evidence.attribution,event.title,event.metadata
      FROM intelligence_event_evidence evidence JOIN intelligence_event event ON event.id=evidence.event_id
      WHERE evidence.source_record_type='social_signal' AND evidence.source_record_id=$1`,[String(signalId)]);
    assert.equal(records.rows.length,1);
    const report=records.rows[0];
    assert.equal(report.evidence_type,'publisher_report');
    assert.equal(report.attribution,'Reuters');
    assert.ok(!report.title.startsWith('Social claim:'));
    assert.equal(report.metadata.origin_domain,'news');
    const projection=buildOverviewProjectionQuery(new Date(Date.now()+1000));
    const row=(await query(projection.sql,projection.params)).rows.find(row=>row.id===report.event_id);
    assert.ok(row?.displayable);
    assert.equal(row.news_category,'economy');
    assert.ok(Number(row.news_priority)>=.35,'important publisher posts can enter High priority');
    assert.equal(row.posting_accounts[0].account_id,BLUESKY_PUBLISHERS[0].did);
    assert.equal(row.posting_accounts[0].display_name,'Reuters');
    assert.equal(row.posting_accounts[0].url,'https://bsky.app/profile/reuters.com/post/fixture');
    const {saveOverviewProjectionBatch,refreshRetainedOverviewImages}=await import("./overview-snapshot");
    await query(`UPDATE social_signal SET media=$2::jsonb WHERE id=$1`,[signalId,JSON.stringify([{type:"image",url:"https://cdn.bsky.app/img/fullsize/central-bank"}])]);
    await saveOverviewProjectionBatch([row],generation);
    // Legacy malformed references must neither overflow the bigint lookup nor
    // suppress a valid retained photograph for this event.
    await query(`INSERT INTO intelligence_event_evidence(event_id,domain,evidence_type,source_record_type,source_record_id,observed_at,confidence,relationship,provenance)
      SELECT $1,'social','publisher_report','social_signal',bad,now(),0.5,'reported','{}' FROM unnest($2::text[]) bad`,
      [report.event_id,["9223372036854775808","not-a-number"]]);
    await refreshRetainedOverviewImages(generation);
    const saved=(await query(`SELECT event->'imagery' AS imagery,topic FROM intelligence_overview_projection WHERE generation_id=$1 AND id=$2`,[generation,report.event_id])).rows[0];
    assert.equal(saved.imagery.source_kind,'social','map images survive the retained-media refresh');
    assert.match(saved.imagery.preview_url,/^\/api\/proxy-image/);
    assert.equal(saved.topic,'markets');
    await query(`UPDATE social_signal SET expires_at=now()-interval '1 second' WHERE id=$1`,[signalId]);
    await refreshRetainedOverviewImages(generation);
    assert.equal((await query(`SELECT event->'imagery' AS imagery FROM intelligence_overview_projection WHERE generation_id=$1 AND id=$2`,[generation,report.event_id])).rows[0].imagery,null);

  } finally {
    await query(`DELETE FROM intelligence_overview_projection WHERE generation_id=$1`,[generation]);
    if(signalId) {
      await query(`DELETE FROM intelligence_event WHERE id IN (SELECT event_id FROM intelligence_event_evidence WHERE source_record_type='social_signal' AND source_record_id=$1)`,[String(signalId)]);
      await query(`DELETE FROM social_signal WHERE id=$1`,[signalId]);
    }
    await query(`DELETE FROM consumed_domain_event WHERE event_id=$1`,[envelopeId]);
    await query(`DELETE FROM source WHERE id=$1`,[sourceId]);
  }
});
