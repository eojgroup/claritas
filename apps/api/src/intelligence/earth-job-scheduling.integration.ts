import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after } from "node:test";
import { pool, withTransaction } from "../db";
import { renderPlanForBudget } from "../earth-observation/image-quality";
import { claimEarthJob, claimPendingImageryRefresh } from "../earth-observation/service";

after(() => pool.end());

test("current true-colour coverage wins over the historical backlog without raising provider budgets", async () => {
  const client = await pool.connect();
  await client.query("BEGIN");
  const transaction: typeof withTransaction = callback => callback(client);
  const previous = [process.env.EO_MAX_DAILY_PROCESSING_UNITS, process.env.EO_MAX_MONTHLY_PROCESSING_UNITS];
  process.env.EO_MAX_DAILY_PROCESSING_UNITS = "100";
  process.env.EO_MAX_MONTHLY_PROCESSING_UNITS = "3000";
  try {
    // These deletions are isolated inside this rollback-only fixture.
    await client.query("DELETE FROM earth_processing_job");
    await client.query("DELETE FROM earth_observation_asset");
    await client.query("DELETE FROM earth_provider_usage WHERE provider='copernicus'");
    const fixture = randomUUID();
    const locations = new Map<string, string>();
    for (const country of ["SE", "AU", ""]) {
      const result = await client.query(`INSERT INTO intelligence_location(slug,location_type,canonical_name,country_iso2)
        VALUES($1,'point',$1,$2) RETURNING id`, [`${fixture}-${country || "unlocated"}`, country || null]);
      locations.set(country, result.rows[0].id);
    }
    const enqueue = async (country: string, age: number, product: string, priority: number) => {
      const scene = (await client.query(`INSERT INTO earth_scene(provider,mission,collection,provider_scene_id,capture_start,bbox,source_url,license,attribution,raw_metadata)
        VALUES('copernicus','Sentinel','fixture',$1,now()-make_interval(days=>$2),ARRAY[1,1,2,2],'https://example.test/scene','Fixture','Fixture','{}') RETURNING id`, [randomUUID(), age])).rows[0].id;
      const observation = (await client.query(`INSERT INTO earth_observation(scene_id,location_id,product_type,captured_at,attribution,license)
        VALUES($1,$2,$3,now()-make_interval(days=>$4),'Fixture','Fixture') RETURNING id`, [scene, locations.get(country), product, age])).rows[0].id;
      const job = (await client.query(`INSERT INTO earth_processing_job(dedupe_key,job_type,provider,scene_id,location_id,observation_id,priority)
        VALUES($1,'render','copernicus',$2,$3,$4,$5) RETURNING id`, [randomUUID(), scene, locations.get(country), observation, priority])).rows[0].id;
      return {job, observation};
    };
    const previousOcean = await enqueue("", 1, "true_color", 1);
    await client.query("UPDATE earth_processing_job SET status='success' WHERE id=$1",[previousOcean.job]);
    await client.query("UPDATE earth_observation SET status='available' WHERE id=$1",[previousOcean.observation]);
    await client.query(`INSERT INTO earth_observation_asset(observation_id,asset_type,mime_type,width,height,gcs_object,content_hash,size_bytes,expires_at)
      VALUES($1,'preview','image/png',100,100,'ocean-fixture','ocean-fixture',10,now()+interval '1 day')`,[previousOcean.observation]);
    await enqueue("",1,"true_color",1);
    const old = await enqueue("SE", 10, "true_color", 1);
    await enqueue("SE", 1, "sar", 1);
    const first = await enqueue("SE", 2, "true_color", 80);
    const repeatedCountry = await enqueue("SE", 1, "true_color", 85);
    const otherCountry = await enqueue("AU", 1, "true_color", 90);
    assert.equal((await claimEarthJob(transaction))?.id, first.job, "fresh uncovered-country imagery precedes historical/analytical jobs and repeated unlocated coverage");
    await client.query("UPDATE earth_processing_job SET status='success' WHERE id=$1", [first.job]);
    await client.query("UPDATE earth_observation SET status='available' WHERE id=$1", [first.observation]);
    await client.query(`INSERT INTO earth_observation_asset(observation_id,asset_type,mime_type,width,height,gcs_object,content_hash,size_bytes,expires_at)
      VALUES($1,'preview','image/png',100,100,'fixture','fixture',10,now()+interval '1 day')`, [first.observation]);
    assert.equal((await claimEarthJob(transaction))?.id, otherCountry.job, "a country without a current image precedes another image from an already covered country");

    const discovery = (await client.query(`INSERT INTO earth_processing_job(dedupe_key,job_type,provider,priority)
      VALUES($1,'scene_discovery','copernicus',1) RETURNING id`, [randomUUID()])).rows[0].id;
    await client.query(`INSERT INTO earth_provider_usage(provider,usage_date,processing_units)
      VALUES('copernicus',(now() AT TIME ZONE 'UTC')::date,96)`);
    assert.equal((await claimEarthJob(transaction))?.id,repeatedCountry.job,"remaining quota may fund a smaller current preview");
    const preview = renderPlanForBudget([10,0,10.1,.1],1024,1024,4,4)!;
    await client.query("UPDATE earth_provider_usage SET processing_units=processing_units+$1 WHERE provider='copernicus'",[preview.estimatedUnits]);
    assert.equal((await claimEarthJob(transaction))?.id, discovery, "free discovery remains available when the rendering budget is exhausted");
    assert.equal(await claimEarthJob(transaction), null, "budget-blocked renders stay queued instead of consuming worker cycles");
    assert.deepEqual((await client.query("SELECT status,attempts FROM earth_processing_job WHERE id=$1", [old.job])).rows[0], {status:"queued",attempts:0});
    await client.query("UPDATE earth_provider_usage SET processing_units=3000 WHERE provider='copernicus'");
    process.env.EO_MAX_DAILY_PROCESSING_UNITS = "10000";
    assert.equal(await claimEarthJob(transaction), null, "the monthly ceiling also blocks rendering");

    await client.query("UPDATE earth_processing_job SET status='success' WHERE id=$1", [old.job]);
    await client.query(`UPDATE earth_observation SET status='available',methodology='{"refresh_pending":{"policy":"event_focused_v3"}}' WHERE id=$1`, [old.observation]);
    assert.equal(await claimPendingImageryRefresh(transaction), null, "historical quality upgrades cannot take quota ahead of the current rolling week");
  } finally {
    for (const [index, key] of ["EO_MAX_DAILY_PROCESSING_UNITS", "EO_MAX_MONTHLY_PROCESSING_UNITS"].entries()) {
      if (previous[index] == null) delete process.env[key]; else process.env[key] = previous[index];
    }
    await client.query("ROLLBACK");
    client.release();
  }
});
