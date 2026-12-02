import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import express from "express";
import {once} from "node:events";
import test, {after} from "node:test";
import {pool} from "../db";
import {issueConnectionIntent,consumeConnectionIntent,recordConnectionProof,listAccountConnections,confirmAccountConnection,disconnectAccountConnection} from "../account-connections";
import authRouter,{createNativeHandoff,consumeNativeHandoff,ensureUserFromClaims} from "../auth";
const issuer="https://auth.example.test/realms/claritas";
process.env.AUTH_ISSUER_URL=issuer;
process.env.AUTH_KEYCLOAK_CLIENT_ID="claritas-api";
const hash=(value:string)=>createHash("sha256").update(value).digest("hex");
after(()=>pool.end());
async function fixture() {
  const ids:number[]=[];
  async function user(provider="google") {
    const sub=randomUUID(),email=`${sub}@example.test`;
    const id=Number((await pool.query(`INSERT INTO app_user(email,display_name) VALUES($1,'Connection fixture') RETURNING id`,[email])).rows[0].id);ids.push(id);
    const identity=Number((await pool.query(`INSERT INTO auth_identity(user_id,provider,provider_subject,email,profile) VALUES($1,$2,$3,$4,$5) RETURNING id`,[id,provider,sub,email,JSON.stringify({iss:issuer,sub})])).rows[0].id);
    const token=randomUUID();
    const sessionId=Number((await pool.query(`INSERT INTO auth_session(user_id,session_token_hash,expires_at) VALUES($1,$2,now()+interval '1 hour') RETURNING id`,[id,hash(token)])).rows[0].id);
    return {userId:id,sessionId,identity,sub,email,token};
  }
  return {user,cleanup:async()=>{
    await pool.query(`DELETE FROM auth_connect_intent WHERE user_id=ANY($1::bigint[]) OR candidate_user_id=ANY($1::bigint[])`,[ids]);
    await pool.query(`DELETE FROM app_user WHERE id=ANY($1::bigint[])`,[ids]);
  }};
}
test("account links require live original-session proof, review and confirmation; retain main account access",async()=>{
  const f=await fixture();
  try {
    const owner=await f.user(),source=await f.user("apple"),other=await f.user();
    await pool.query(`INSERT INTO auth_user_role(user_id,role_id) SELECT $1,id FROM auth_role WHERE key='admin'`,[owner.userId]);
    const intent=await issueConnectionIntent(owner,"apple","https://app.example.test/?view=profile");
    assert.equal((await listAccountConnections(owner)).reviews.length,0);
    assert.ok(await consumeConnectionIntent(intent.ticket,"apple"));
    assert.equal(await consumeConnectionIntent(intent.ticket,"apple"),null);
    await assert.rejects(recordConnectionProof(intent.id,"apple",{iss:issuer,sub:source.sub},other),/expired/);
    await assert.rejects(recordConnectionProof(intent.id,"apple",{iss:"https://untrusted.test",sub:source.sub},owner),/Invalid/);
    await recordConnectionProof(intent.id,"apple",{iss:issuer,sub:source.sub,email:source.email},owner);
    const review=(await listAccountConnections(owner)).reviews[0];
    assert.equal(review.can_connect,true);assert.equal(review.retires_empty_account,true);
    assert.equal((await pool.query(`SELECT user_id FROM auth_identity WHERE id=$1`,[source.identity])).rows[0].user_id,String(source.userId));
    await assert.rejects(confirmAccountConnection(other,intent.id),/expired/);
    await confirmAccountConnection(owner,intent.id);
    assert.equal((await pool.query(`SELECT user_id FROM auth_identity WHERE id=$1`,[source.identity])).rows[0].user_id,String(owner.userId));
    assert.equal((await pool.query(`SELECT is_active FROM app_user WHERE id=$1`,[source.userId])).rows[0].is_active,false);
    assert.ok((await pool.query(`SELECT revoked_at FROM auth_session WHERE id=$1`,[source.sessionId])).rows[0].revoked_at);
    assert.equal((await pool.query(`SELECT count(*)::int AS n FROM auth_user_role ur JOIN auth_role r ON ur.role_id=r.id WHERE ur.user_id=$1 AND r.key='admin'`,[owner.userId])).rows[0].n,1);
    assert.equal(Number((await ensureUserFromClaims("apple",{iss:issuer,sub:source.sub,email:source.email})).userId),owner.userId);
    await assert.rejects(confirmAccountConnection(owner,intent.id),/expired/);
    await disconnectAccountConnection(owner,source.identity);
    await assert.rejects(disconnectAccountConnection(owner,owner.identity),/last one/);
    await assert.rejects(ensureUserFromClaims("apple",{iss:issuer,sub:source.sub,email:source.email}),/disconnected/);
    await assert.rejects(ensureUserFromClaims("apple",{iss:issuer,sub:randomUUID(),email:owner.email,email_verified:true}),/already uses this email/);
  } finally {await f.cleanup();}
});
test("an established account and a revoked verification session cannot be consolidated",async()=>{
 const f=await fixture();try {
   const owner=await f.user(),source=await f.user("apple");
   await pool.query(`UPDATE app_user SET created_at=now()-interval '30 days' WHERE id=$1`,[source.userId]);
   const intent=await issueConnectionIntent(owner,"apple","https://app.example.test/?view=profile");
   await consumeConnectionIntent(intent.ticket,"apple");
   await recordConnectionProof(intent.id,"apple",{iss:issuer,sub:source.sub},owner);
   assert.equal((await listAccountConnections(owner)).reviews[0].can_connect,false);
   await assert.rejects(confirmAccountConnection(owner,intent.id),/established account/);
   await pool.query(`UPDATE app_user SET created_at=now() WHERE id=$1`,[source.userId]);
   await pool.query(`UPDATE auth_session SET revoked_at=now() WHERE id=$1`,[owner.sessionId]);
   await assert.rejects(confirmAccountConnection(owner,intent.id),/expired/);
 }finally{await f.cleanup();}
});
test("subscriptions on either side are preserved and never consolidated",async()=>{
 const f=await fixture();let planId:number|undefined;
 try {
  const owner=await f.user(),source=await f.user("apple");
  planId=Number((await pool.query(`INSERT INTO billing_plan(code,name) VALUES($1,'Connection fixture') RETURNING id`,[randomUUID()])).rows[0].id);
  await pool.query(`INSERT INTO billing_subscription(user_id,plan_id,status) VALUES($1,$3,'active'),($2,$3,'active')`,[owner.userId,source.userId,planId]);
  const intent=await issueConnectionIntent(owner,"apple","https://app.example.test/?view=profile");await consumeConnectionIntent(intent.ticket,"apple");
  await recordConnectionProof(intent.id,"apple",{iss:issuer,sub:source.sub},owner);
  assert.equal((await listAccountConnections(owner)).reviews[0].can_connect,false);
  await assert.rejects(confirmAccountConnection(owner,intent.id),/established account/);
  assert.equal((await pool.query(`SELECT count(*)::int AS n FROM billing_subscription WHERE user_id=ANY($1::bigint[]) AND status='active'`,[[owner.userId,source.userId]])).rows[0].n,2);
  await pool.query(`DELETE FROM billing_subscription WHERE user_id=$1`,[source.userId]);
  await confirmAccountConnection(owner,intent.id);
  assert.equal((await pool.query(`SELECT user_id,status FROM billing_subscription WHERE plan_id=$1`,[planId])).rows[0].user_id,String(owner.userId));
 }finally{await f.cleanup();if(planId)await pool.query(`DELETE FROM billing_plan WHERE id=$1`,[planId]);}
});
test("native connection handoff is one-use, PKCE-bound and cannot mint a sign-in session",async()=>{
 const f=await fixture();const app=express();app.use(express.json());app.use('/api/auth',authRouter);const server=app.listen(0,'127.0.0.1');await once(server,'listening');
 const address=server.address();assert.ok(address&&typeof address!=='string');const url=`http://127.0.0.1:${address.port}/api/auth/me/connections/handoff`;
 try {
  const owner=await f.user(),source=await f.user("apple"),other=await f.user();
  const verifier='a'.repeat(43),challenge=createHash('sha256').update(verifier).digest('base64url');
  const intent=await issueConnectionIntent(owner,"apple","claritas://auth/callback",challenge);await consumeConnectionIntent(intent.ticket,"apple");
  await recordConnectionProof(intent.id,"apple",{iss:issuer,sub:source.sub,email:source.email});
  assert.equal((await listAccountConnections(owner)).reviews.length,0);
  await assert.rejects(confirmAccountConnection(owner,intent.id),/expired/);
  const handoff=await createNativeHandoff(owner.userId,challenge,'linked-id-token-fixture',intent.id);
  assert.equal(await consumeNativeHandoff(handoff.code,verifier),null);
  const exchange=(token:string,codeVerifier:string)=>fetch(url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify({code:handoff.code,code_verifier:codeVerifier})});
  assert.equal((await exchange(other.token,verifier)).status,400);
  assert.equal((await exchange(owner.token,'b'.repeat(43))).status,400);
  assert.equal((await exchange(owner.token,verifier)).status,200);
  assert.equal((await exchange(owner.token,verifier)).status,400);
  assert.equal((await listAccountConnections(owner)).reviews.length,1);
  assert.equal((await pool.query(`SELECT oidc_id_token FROM auth_session WHERE id=$1`,[owner.sessionId])).rows[0].oidc_id_token,'linked-id-token-fixture');
  await confirmAccountConnection(owner,intent.id);
  const normal=await createNativeHandoff(owner.userId,challenge,'id-token-fixture');
  assert.deepEqual(await consumeNativeHandoff(normal.code,verifier),{userId:owner.userId,oidcIdToken:'id-token-fixture'});
  assert.equal(await consumeNativeHandoff(normal.code,verifier),null);
 }finally{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));await f.cleanup();}
});
