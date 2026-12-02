import assert from "node:assert/strict";
import test,{after} from "node:test";
import {Client} from "pg";
import {pool} from "../db";
import {prepareOverviewRefreshQuery} from "./overview-snapshot";
after(()=>pool.end());
test("background overview preparation extends both deadlines only inside its transaction",async()=>{
 const client=new Client({...pool.options,password:process.env.DB_PASSWORD,statement_timeout:100,query_timeout:250});await client.connect();
 try {
  await assert.rejects(client.query("SELECT pg_sleep(0.4)"),/timeout/i);
  await client.query("BEGIN");
  const read=await prepareOverviewRefreshQuery(client);
  assert.equal((await read<{value:number}>("SELECT 1 AS value FROM pg_sleep(0.4)")).rows[0].value,1);
  await client.query("COMMIT");
  await assert.rejects(client.query("SELECT pg_sleep(0.4)"),/timeout/i);
 } finally {await client.end();}
});
