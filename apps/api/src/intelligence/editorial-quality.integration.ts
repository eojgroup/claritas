import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after } from "node:test";
import { pool } from "../db";
import { isEditorialReporting, editorialReportingSql } from "./editorial-quality";
import { buildOverviewProjectionQuery } from "./overview";
import { upsertIntelligenceSignalTx } from "./service";
after(() => pool.end());

test("PostgreSQL curation agrees with local classification and retains original source events", async () => {
  const client=await pool.connect();await client.query("BEGIN");
  try {
    const cases=[
      ["Prediksi Pohang Steelers vs Shanghai Port di ACL Elite 2026/2027: Tim Tamu Menang 1 Gol", ""],
      ["Link Trực Tiếp Pohang Steelers vs Shanghai Port - CakhiaTV", ""],
      ["12 O'Clock High: Bombing the Reich (PC)", ""],
      ["U.S. crude oil posts biggest monthly loss since March 2020", ""],
      ["Football match Team A vs Team B", "Police report an explosion and injuries at the venue."],
      ["Government announces Planning Commission (PC) appointments", ""],
      ["SiriusXM Holdings Inc. - Common Stock (Nasdaq:SIRI) Stock Quote", ""],
      ["Tesla stock price today surges after earnings results", ""],
    ];
    const ids:string[]=[];const now=new Date();
    for (const [title,summary] of cases) {
      const actual=(await client.query(`SELECT ${editorialReportingSql("candidate")} AS eligible FROM (SELECT $1::text AS title,$2::text AS summary) candidate`,[title,summary])).rows[0].eligible;
      assert.equal(actual,isEditorialReporting(title,summary),title);
      const row=await upsertIntelligenceSignalTx(client,{dedupeKey:randomUUID(),title,summary,eventType:"reported_development",severity:"medium",confidence:.7,
        startTime:now,lastActivityTime:now,relevanceScore:.5,urgencyScore:.4,materialityScore:.4,scoreComponents:{},
        evidence:{domain:"news",evidenceType:"publisher_report",sourceRecordType:"fixture",sourceRecordId:randomUUID(),observedAt:now,confidence:.7,relationship:"reported",provenance:{}}},
        {suppressAlertCandidate:true,suppressEarthObservation:true});ids.push(row.id);
    }
    const query=buildOverviewProjectionQuery(new Date(now.getTime()+1000));
    const rows=(await client.query(query.sql,query.params)).rows.filter(row=>ids.includes(row.id));
    assert.equal(rows.filter(row=>row.displayable).length,4,"only genuine reporting belongs in the curated overview");
    assert.equal((await client.query("SELECT count(*)::int AS count FROM intelligence_event WHERE id=ANY($1::uuid[])",[ids])).rows[0].count,8,"original sources remain available");
  }finally{await client.query("ROLLBACK");client.release();}
});
