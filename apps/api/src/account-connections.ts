import {randomBytes,createHash} from "node:crypto";
import type {PoolClient} from "pg";
import {query,withTransaction} from "./db";
export type ConnectionOwner={userId:number;sessionId:number};
export type ConnectionIntent={id:string;user_id:string|number;session_id:string|number;provider:string;redirect_url:string;native_code_challenge:string|null;claims:Record<string,unknown>|null;candidate_user_id:string|number|null};
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
export const accountConnectionError=(status:number,message:string)=>Object.assign(Error(message),{status});
const uuid=(value:string)=>/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);

export async function issueConnectionIntent(owner:ConnectionOwner,provider:string,redirect:string,challenge?:string) {
  await query(`DELETE FROM auth_connect_intent WHERE expires_at<now()-interval '1 day'`);
  const ticket=randomBytes(32).toString('base64url');
  const {rows}=await query(`INSERT INTO auth_connect_intent(user_id,session_id,provider,ticket_hash,redirect_url,native_code_challenge)
    SELECT $1,$2,$3,$4,$5,$6 WHERE EXISTS(SELECT 1 FROM auth_session WHERE id=$2 AND user_id=$1 AND revoked_at IS NULL AND expires_at>now()) RETURNING id`,
    [owner.userId,owner.sessionId,provider,hash(ticket),redirect,challenge||null]);
  if(!rows.length)throw accountConnectionError(401,'Sign in again before connecting an account.');
  return {id:rows[0].id,ticket};
}
export async function consumeConnectionIntent(ticket:string,provider:string):Promise<ConnectionIntent|null> {
  if(!/^[A-Za-z0-9_-]{43}$/.test(ticket))return null;
  const {rows}=await query<ConnectionIntent>(`UPDATE auth_connect_intent intent SET started_at=now()
    WHERE ticket_hash=$1 AND provider=$2 AND started_at IS NULL AND expires_at>now()
      AND EXISTS(SELECT 1 FROM auth_session session WHERE session.id=intent.session_id AND session.user_id=intent.user_id AND session.revoked_at IS NULL AND session.expires_at>now()) RETURNING intent.*`,[hash(ticket),provider]);
  return rows[0]||null;
}
export async function recordConnectionProof(id:string,provider:string,claims:Record<string,unknown>,browserOwner?:ConnectionOwner) {
  if(!uuid(id)||typeof claims.sub!=='string'||!claims.sub||claims.iss!==process.env.AUTH_ISSUER_URL)throw accountConnectionError(400,'Invalid account verification.');
  const {rows}=await query<ConnectionIntent>(`UPDATE auth_connect_intent intent SET claims=$3::jsonb,verified_at=now(),
      candidate_user_id=(SELECT user_id FROM auth_identity WHERE provider=$2 AND provider_subject=$4),
      client_verified_at=CASE WHEN native_code_challenge IS NULL THEN now() ELSE NULL END
    WHERE intent.id=$1 AND intent.provider=$2 AND intent.started_at IS NOT NULL AND intent.verified_at IS NULL AND intent.expires_at>now()
      AND (intent.native_code_challenge IS NOT NULL OR (intent.user_id=$5 AND intent.session_id=$6))
      AND EXISTS(SELECT 1 FROM auth_session session WHERE session.id=intent.session_id AND session.revoked_at IS NULL AND session.expires_at>now()) RETURNING intent.*`,
    [id,provider,JSON.stringify(claims),claims.sub,browserOwner?.userId||null,browserOwner?.sessionId||null]);
  if(!rows.length)throw accountConnectionError(401,'Account verification expired. Start again from your signed-in Profile.');
  return rows[0];
}

async function transferSafety(client:Pick<PoolClient,'query'>,sourceId:number) {
  const {rows}=await client.query(`SELECT
    (SELECT created_at>now()-interval '7 days' FROM app_user WHERE id=$1) AS recent,
    (SELECT count(*)::int FROM auth_identity WHERE user_id=$1 AND disconnected_at IS NULL) AS signins,
    EXISTS(SELECT 1 FROM auth_user_role role JOIN auth_role definition ON definition.id=role.role_id WHERE role.user_id=$1 AND definition.key<>'user') AS privileged,
    EXISTS(SELECT 1 FROM billing_subscription WHERE user_id=$1) AS subscription,
    (EXISTS(SELECT 1 FROM user_intelligence_watchlist WHERE user_id=$1) OR EXISTS(SELECT 1 FROM user_social_preferences WHERE user_id=$1)) AS saved_activity,
    (EXISTS(SELECT 1 FROM personal_daily_briefing WHERE user_id=$1) OR EXISTS(SELECT 1 FROM personal_daily_briefing_job WHERE user_id=$1)) AS briefing_history,
    EXISTS(SELECT 1 FROM briefing_email_delivery WHERE user_id=$1) AS email_history`,[sourceId]);
  const row=rows[0];
  return row?.recent===true&&row.signins===1&&!row.privileged&&!row.subscription&&!row.saved_activity&&!row.briefing_history&&!row.email_history;
}
export async function listAccountConnections(owner:ConnectionOwner) {
  const identities=(await query(`SELECT id,provider,email,name,created_at FROM auth_identity WHERE user_id=$1 AND disconnected_at IS NULL ORDER BY created_at,id`,[owner.userId])).rows;
  const pending=(await query<ConnectionIntent>(`SELECT * FROM auth_connect_intent WHERE user_id=$1 AND session_id=$2 AND client_verified_at IS NOT NULL AND completed_at IS NULL AND expires_at>now() ORDER BY created_at DESC LIMIT 3`,[owner.userId,owner.sessionId])).rows;
  const reviews=[];
  for(const intent of pending) {
    const source=Number(intent.candidate_user_id);
    const separate=source>0&&source!==owner.userId;
    const allowed=!separate||await transferSafety({query} as Pick<PoolClient,'query'>,source);
    reviews.push({id:intent.id,provider:intent.provider,email:typeof intent.claims?.email==='string'?intent.claims.email:null,
      can_connect:allowed,retires_empty_account:separate&&allowed,
      message:allowed?(separate?'Connect this sign-in to your current account and retire its new, unused account. Your current subscription and settings stay in place.':'Connect this verified sign-in to your current Claritas account.')
        :'This sign-in belongs to an established account. Switch to that account, then connect your other sign-in there. Accounts with subscriptions or saved activity are never consolidated automatically.'});
  }
  return {identities:identities.map(row=>({...row,id:Number(row.id)})),reviews};
}
export async function confirmAccountConnection(owner:ConnectionOwner,id:string) {
  if(!uuid(id))throw accountConnectionError(400,'Invalid connection request.');
  return withTransaction(async client=>{
    const {rows}=await client.query<ConnectionIntent>(`SELECT intent.* FROM auth_connect_intent intent JOIN auth_session session ON session.id=intent.session_id
      WHERE intent.id=$1 AND intent.user_id=$2 AND intent.session_id=$3 AND intent.expires_at>now() AND intent.client_verified_at IS NOT NULL AND intent.completed_at IS NULL
        AND session.revoked_at IS NULL AND session.expires_at>now() FOR UPDATE OF intent,session`,[id,owner.userId,owner.sessionId]);
    const intent=rows[0];if(!intent?.claims)throw accountConnectionError(409,'Connection verification expired or has already been used. Start again from Profile.');
    const claims=intent.claims;
    await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1,0))`,[`auth-identity:${intent.provider}:${claims.sub}`]);
    const existing=(await client.query(`SELECT * FROM auth_identity WHERE provider=$1 AND provider_subject=$2`,[intent.provider,claims.sub])).rows[0];
    if(existing&&Number(existing.user_id)!==Number(intent.candidate_user_id)&&Number(existing.user_id)!==owner.userId)throw accountConnectionError(409,'This sign-in changed accounts. Verify it again.');
    const source=existing?Number(existing.user_id):null;
    await client.query(`SELECT id FROM app_user WHERE id=ANY($1::bigint[]) ORDER BY id FOR UPDATE`,[[owner.userId,...(source?[source]:[])]]);
    const locked=(await client.query(`SELECT user_id FROM auth_identity WHERE provider=$1 AND provider_subject=$2 FOR UPDATE`,[intent.provider,claims.sub])).rows[0];
    if(locked&&Number(locked.user_id)!==source)throw accountConnectionError(409,"Connection ownership changed. Verify this sign-in again.");
    if(source&&source!==owner.userId) {
      if(!await transferSafety(client,source))throw accountConnectionError(409,'This sign-in belongs to an established account. Switch to that account and connect your other sign-in there.');
      await client.query(`UPDATE auth_session SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL`,[source]);
      await client.query(`DELETE FROM auth_native_handoff WHERE user_id=$1`,[source]);
      await client.query(`UPDATE user_daily_briefing_schedule SET enabled=false,email_enabled=false WHERE user_id=$1`,[source]);
      await client.query(`UPDATE user_push_device SET active=false,device_token='',invalidated_at=now(),invalidation_reason='account_connected' WHERE user_id=$1`,[source]);
      await client.query(`UPDATE app_user SET is_active=false WHERE id=$1`,[source]);
    }
    await client.query(`INSERT INTO auth_identity(user_id,provider,provider_subject,email,email_verified,name,picture_url,profile)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb) ON CONFLICT(provider,provider_subject) DO UPDATE SET
        user_id=EXCLUDED.user_id,email=EXCLUDED.email,email_verified=EXCLUDED.email_verified,name=EXCLUDED.name,picture_url=EXCLUDED.picture_url,profile=EXCLUDED.profile,disconnected_at=NULL,updated_at=now()`,
      [owner.userId,intent.provider,claims.sub,typeof claims.email==='string'?claims.email:null,claims.email_verified===true||claims.email_verified==='true',typeof claims.name==='string'?claims.name:null,typeof claims.picture==='string'?claims.picture:null,JSON.stringify(claims)]);
    await client.query(`UPDATE auth_connect_intent SET completed_at=now() WHERE id=$1`,[id]);
    return {ok:true};
  });
}
export async function disconnectAccountConnection(owner:ConnectionOwner,id:number) {
  return withTransaction(async client=>{
    await client.query(`SELECT id FROM app_user WHERE id=$1 FOR UPDATE`,[owner.userId]);
    const identities=(await client.query(`SELECT id FROM auth_identity WHERE user_id=$1 AND disconnected_at IS NULL FOR UPDATE`,[owner.userId])).rows;
    if(!identities.some(row=>Number(row.id)===id))throw accountConnectionError(404,'Connected sign-in not found.');
    if(identities.length<2)throw accountConnectionError(409,'Connect another sign-in before removing your last one.');
    await client.query(`UPDATE auth_identity SET disconnected_at=now() WHERE id=$1 AND user_id=$2`,[id,owner.userId]);
    await client.query(`UPDATE auth_session SET revoked_at=now() WHERE user_id=$1 AND id<>$2 AND revoked_at IS NULL`,[owner.userId,owner.sessionId]);
    return {ok:true};
  });
}
