// Run on stdin in the worker pod. Replays existing canonical changes only;
// never invents events, drops work, or marks an incomplete snapshot ready.
process.env.DB_STATEMENT_TIMEOUT_MS='45000';
process.env.DB_POOL_MAX='2';
const {pool,query,withTransaction,withWorkerLease}=require(`${process.cwd()}/dist/db.js`);
const {applyOverviewDirtyBatch,purgeExpiredOverviewSocialLeads,publishOverviewSnapshots}=require(`${process.cwd()}/dist/intelligence/overview-snapshot.js`);
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const deadline=Date.now()+600000;
async function transaction(task) {
 return withTransaction(async client=>{
  await client.query("SET LOCAL jit=off");await client.query("SET LOCAL statement_timeout='45s'");
  const read=async(text,values)=>({rows:(await client.query({text,values,query_timeout:50000})).rows});
  return task(read);
 });
}
(async()=>{
 let acquired=false;
 while(!acquired&&Date.now()<deadline) {
  acquired=await withWorkerLease('intelligence-overview',600,async()=>{
   const state=(await query('SELECT generation_id FROM intelligence_overview_state WHERE singleton=true')).rows[0];
   if(!state)throw Error('Existing overview generation required; use the normal backfill worker.');
   let cutoff=new Date(),drained=0;
   while(Date.now()<deadline) {
    const processed=await transaction(read=>applyOverviewDirtyBatch(state.generation_id,read,250,cutoff));
    drained+=processed;
    console.log(JSON.stringify({event:'overview_repair_progress',drained,processed}));
    if(processed===250)continue;
    // Long replay must catch up to a recent watermark before publication.
    if(Date.now()-cutoff.getTime()>45000){cutoff=new Date();continue;}
    const pending=await transaction(async read=>{
     await read(`DELETE FROM intelligence_overview_projection WHERE generation_id=$1 AND last_activity_time<now()-interval '336 hours'`,[state.generation_id]);
     await purgeExpiredOverviewSocialLeads(state.generation_id,read);
     return publishOverviewSnapshots({...state,generated_at:cutoff},read);
    });
    console.log(JSON.stringify({event:'overview_repair_published',drained,pending,generated_at:cutoff.toISOString()}));
    if(pending===0){await require(`${process.cwd()}/dist/intelligence/feed-snapshot.js`).refreshPreparedIntelligenceFeed();return;}
    cutoff=new Date();
   }
   throw Error('Overview replay budget exhausted; committed progress remains available to the regular worker.');
  });
  if(!acquired)await sleep(1000);
 }
 if(!acquired)throw Error('Another overview worker kept the lease; no repair was applied.');
})().catch(error=>{console.error(JSON.stringify({overview_repair_error:error.code||error.name}));process.exitCode=1;}).finally(()=>pool.end());
