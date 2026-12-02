import assert from "node:assert/strict";
import test,{after} from "node:test";
import express from "express";
import {once} from "node:events";
import authRouter from "../auth";
import {pool} from "../db";
after(()=>pool.end());
test("browser-scoped state survives broker logout and resume on web and native flows",async()=>{
 const broker=express(),app=express();app.use(express.json());app.use('/api/auth',authRouter);
 let issuer='';
 broker.get(/.*/, (req,res)=>{
  if(req.path.includes('openid-configuration'))return res.json({issuer,authorization_endpoint:issuer+'/authorize',token_endpoint:issuer+'/token',jwks_uri:issuer+'/keys',response_types_supported:['code'],subject_types_supported:['public'],id_token_signing_alg_values_supported:['RS256']});
  if(req.path.endsWith('/logout'))return res.redirect(302,String(req.query.post_logout_redirect_uri));
  return res.status(404).end();
 });
 const upstream=broker.listen(0,'127.0.0.1');await once(upstream,'listening');
 const upstreamAddress=upstream.address();assert.ok(upstreamAddress&&typeof upstreamAddress!=='string');issuer=`http://127.0.0.1:${upstreamAddress.port}/realms/claritas`;
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');const address=server.address();assert.ok(address&&typeof address!=='string');const base=`http://127.0.0.1:${address.port}`;
 Object.assign(process.env,{AUTH_ISSUER_URL:issuer,AUTH_BASE_URL:base,AUTH_KEYCLOAK_CLIENT_ID:'claritas-api',AUTH_KEYCLOAK_CLIENT_SECRET:'fixture-secret',AUTH_PROVIDERS:'google,apple',AUTH_COOKIE_SECURE:'false',AUTH_ALLOWED_REDIRECTS:'https://app.claritas.info,claritas://auth/callback',AUTH_SUCCESS_REDIRECT_URL:'https://app.claritas.info/'});
 const states:string[]=[];
 try {
  for(const provider of ['google','apple'])for(const native of [false,true]) {
   const params=new URLSearchParams(native?{redirect:'claritas://auth/callback',native_code_challenge:'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',native_code_challenge_method:'S256'}:{});
   const start=await fetch(`${base}/api/auth/${provider}/start?${params}`,{redirect:'manual'});assert.equal(start.status,303);
   const cookie=start.headers.get('set-cookie');assert.ok(cookie);assert.match(cookie,/HttpOnly/i);assert.match(cookie,/SameSite=Lax/i);
   const cookiePath=cookie.match(/Path=([^;]+)/i)?.[1];assert.ok(cookiePath);
   const logoutURL=new URL(start.headers.get('location')!);
   const resumeURL=new URL(logoutURL.searchParams.get('post_logout_redirect_uri')!);
   states.push(resumeURL.searchParams.get('login_request')!);
   const logout=await fetch(logoutURL,{redirect:'manual'});assert.equal(logout.status,302);assert.equal(logout.headers.get('location'),resumeURL.toString());
   // Apply actual browser cookie path matching, rather than always sending it.
   const matches=(path:string)=>path===cookiePath||(path.startsWith(cookiePath)&&(cookiePath.endsWith('/')||path[cookiePath.length]==='/'));
   assert.ok(matches(resumeURL.pathname),'state binding must reach the resume endpoint');
   assert.ok(matches(`/api/auth/${provider}/callback`),'the same state binding must reach the OAuth callback');
   assert.equal(matches('/api/auth/unrelated/resume'),false);
   const resumed=await fetch(resumeURL,{redirect:'manual',headers:matches(resumeURL.pathname)?{Cookie:cookie.split(';')[0]}:{}});assert.equal(resumed.status,303);
   const authorize=new URL(resumed.headers.get('location')!);assert.equal(authorize.pathname,'/realms/claritas/authorize');assert.equal(authorize.searchParams.get('kc_idp_hint'),provider);
   assert.equal(authorize.searchParams.get('code_challenge_method'),'S256');assert.equal(authorize.searchParams.get('state'),states.at(-1));
   const unbound=await fetch(resumeURL,{redirect:'manual'});assert.equal(unbound.status,303);assert.ok(new URL(unbound.headers.get('location')!).searchParams.has('auth_error'));
  }
 }finally{
  if(states.length)await pool.query('DELETE FROM auth_state WHERE state=ANY($1::text[])',[states]);
  server.closeAllConnections();upstream.closeAllConnections();await Promise.all([new Promise<void>(resolve=>server.close(()=>resolve())),new Promise<void>(resolve=>upstream.close(()=>resolve()))]);
 }
});
