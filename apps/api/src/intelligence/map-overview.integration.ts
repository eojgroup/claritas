import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after } from "node:test";
import { pool } from "../db";
import { weeklySatelliteQuery } from "./map-overview";
after(() => pool.end());

test("weekly map captures include unlinked retained scenes and exclude stale, future and expired images", async () => {
  const client = await pool.connect();
  await client.query("BEGIN");
  const now = new Date();
  const observations: string[] = [];
  try {
    for (const [age, expiry] of [[6, 1], [8, 1], [-1, 1], [2, -1]]) {
      const scene = randomUUID(), observation = randomUUID(); observations.push(observation);
      const captured = new Date(now.getTime() - age * 86400_000);
      await client.query(`INSERT INTO earth_scene(id,provider,mission,collection,provider_scene_id,capture_start,geometry,bbox,source_url,license,attribution,raw_metadata)
        VALUES($1::uuid,'fixture','Sentinel-2','fixture',$1::text,$2,ST_MakeEnvelope(12,50,14,52,4326),ARRAY[12,50,14,52],'https://example.test/scene','Public','ESA','{}')`, [scene, captured]);
      await client.query(`INSERT INTO earth_observation(id,scene_id,product_type,status,captured_at,attribution,license)
        VALUES($1,$2,'true_color','available',$3,'ESA','Public')`, [observation, scene, captured]);
      await client.query(`INSERT INTO earth_observation_asset(observation_id,asset_type,mime_type,width,height,gcs_object,content_hash,size_bytes,expires_at)
        VALUES($1::uuid,'preview','image/png',100,100,$1::text,$1::text,100,$2)`, [observation, new Date(now.getTime() + expiry * 86400_000)]);
    }
    const statement = weeklySatelliteQuery(now);
    const rows = (await client.query(statement.sql, statement.params)).rows.filter(row => observations.includes(row.id));
    assert.deepEqual(rows.map(row => row.id), [observations[0]]);
    assert.equal(rows[0].event_id, null, "capture visibility does not require an active event");
    assert.ok(rows[0].latitude >= 50 && rows[0].latitude <= 52);
    assert.ok(rows[0].longitude >= 12 && rows[0].longitude <= 14);
    assert.match(rows[0].preview_url, /^\/api\/earth-observation\/assets\//);
    const eventId = randomUUID(), locationId = randomUUID();
    await client.query(`INSERT INTO intelligence_location(id,slug,location_type,canonical_name,country_iso2,latitude,longitude)
      VALUES($1::uuid,$1::text,'region','Regional reference','DE',52.52,13.405)`, [locationId]);
    await client.query(`INSERT INTO intelligence_event(id,dedupe_key,event_type,title,summary,start_time,last_activity_time,primary_location_id,primary_country_iso2,geography,metadata)
      VALUES($1::uuid,$1::text,'earthquake','Source-located event','Fixture',now(),now(),$2::uuid,'DE',ST_SetSRID(ST_MakePoint(13.2,51.3),4326),'{"exact_geography":true}')`, [eventId,locationId]);
    await client.query("UPDATE earth_observation SET event_id=$2,location_id=$3 WHERE id=$1",[observations[0],eventId,locationId]);
    const linked = (await client.query(statement.sql,statement.params)).rows.find(row=>row.id===observations[0]);
    assert.equal(linked.latitude,51.3,"an event-focused preview uses its actual source geography rather than the regional reference point");
    assert.equal(linked.longitude,13.2);
    assert.equal(linked.country_iso2,"DE");
    await client.query(`UPDATE earth_observation SET methodology='{"render_context":{"aoi_bbox":[12.9,50.9,13.1,51.1]}}' WHERE id=$1`,[observations[0]]);
    await client.query("UPDATE intelligence_event SET geography=ST_SetSRID(ST_MakePoint(13.5,51.5),4326) WHERE id=$1",[eventId]);
    const retained = (await client.query(statement.sql,statement.params)).rows.find(row=>row.id===observations[0]);
    assert.equal(retained.latitude,51,"the immutable rendered footprint wins if an event location later changes");
    assert.equal(retained.longitude,13);

  } finally { await client.query("ROLLBACK"); client.release(); }
});
