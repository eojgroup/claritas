import assert from "node:assert/strict";
import test from "node:test";
import {spawnSync} from "node:child_process";

// This file has its own test process. Set the role before constructing the
// real pool, proving the PostgreSQL startup option rather than a SQL mock.
process.env.CLARITAS_RUNTIME_ROLE = "api";
const { pool } = require("../db") as typeof import("../db");

test("reader connections disable JIT before their first planned query", async () => {
  assert.equal(pool.options.options, "-c jit=off");
  const client = await pool.connect();
  try {
    const setting = await client.query<{ jit: string }>("SHOW jit");
    assert.equal(setting.rows[0].jit, "off");
    const plan = await client.query("EXPLAIN (FORMAT JSON) SELECT 1");
    assert.ok(plan.rows[0]["QUERY PLAN"]);
  } finally {
    client.release();
  }
});

test("worker startup connections also avoid LLVM compilation before their first query",()=>{
 const result=spawnSync(process.execPath,["--import","tsx","-e",`const {pool}=require("./src/db.ts");(async()=>{console.log(JSON.stringify((await pool.query("SHOW jit")).rows[0]));})().catch(()=>process.exitCode=1).finally(()=>pool.end());`],
  {env:{...process.env,CLARITAS_RUNTIME_ROLE:"worker"},encoding:"utf8",timeout:10000});
 assert.equal(result.status,0,result.stderr);
 assert.equal(JSON.parse(result.stdout.trim()).jit,"off");
});
test.after(async () => { await pool.end(); });
