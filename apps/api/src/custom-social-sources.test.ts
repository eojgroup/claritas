import assert from 'node:assert/strict';
import test from 'node:test';
process.env.DB_HOST ||= "127.0.0.1";
process.env.DB_NAME ||= "claritas_test";
process.env.DB_USER ||= "claritas_test";
process.env.DB_PASSWORD ||= "claritas_test";
test('account input accepts handles and Bluesky profile links without treating arbitrary URLs as fetch targets', async () => {
 const {blueskyHandle} = await import('./custom-social-sources');
 assert.equal(blueskyHandle('@Reuters.com'),'reuters.com');
 assert.equal(blueskyHandle('https://bsky.app/profile/financialtimes.com'),'financialtimes.com');
 for (const value of ['https://evil.example/profile/test','http://127.0.0.1','did:plc:unknown','user:password@host.example','',null]) assert.throws(()=>blueskyHandle(value));
});

test('resolved custom sources are added atomically and invalid identities never reach storage', async () => {
 // Use the CommonJS database instance consumed by the API on Node 20/tsx.
 const {pool} = require('./db') as typeof import('./db');
 const {addCustomSocialSource} = await import('./custom-social-sources');
 const originalConnect=pool.connect, originalFetch=globalThis.fetch;
 const writes: Array<{sql:string;params:unknown[]}> = [];
 const did='did:plc:abcdefghijklmnopqrstuvwx';
 pool.connect=(async()=>({query:async(sql:string,params:unknown[]=[])=>{
   writes.push({sql,params});
   if(sql.includes('AS owned'))return{rows:[{owned:0,total:0,known:false,owned_account:false}]};
   return {rows:[]};
 },release(){}})) as any;
 try {
  globalThis.fetch=async(url)=>{
   const request=new URL(String(url));
   assert.equal(request.origin,'https://public.api.bsky.app');
   assert.equal(request.searchParams.get('actor'),'example.bsky.social');
   return new Response(JSON.stringify({did,handle:'example.bsky.social',displayName:'Example'}));
  };
  await addCustomSocialSource(42,'@example.bsky.social');
  assert.ok(writes.some(write=>write.sql==='COMMIT'));
  const source=writes.find(write=>write.sql.startsWith('INSERT INTO user_social_source'))!;
  assert.deepEqual(source.params,[42,did,'Example','example.bsky.social']);
  assert.ok(writes.some(write=>write.sql.includes('INSERT INTO user_social_preferences')&&write.params[0]===42));
  writes.length=0;
  globalThis.fetch=async()=>new Response(JSON.stringify({did,handle:'different.example'}));
  await assert.rejects(addCustomSocialSource(42,'example.bsky.social'),/inconsistent account identity/);
  assert.equal(writes.some(write=>write.sql.startsWith('INSERT')),false);
 } finally {pool.connect=originalConnect;globalThis.fetch=originalFetch;}
});
