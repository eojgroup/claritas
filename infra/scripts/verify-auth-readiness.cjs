// Read-only deployment verification. Never print tokens, key material or user records.
const {execFileSync,spawn}=require('node:child_process');
let forward;
const {createPrivateKey,createPublicKey,sign,verify}=require('node:crypto');
const read=(kind,name)=>JSON.parse(execFileSync('kubectl',['--request-timeout=20s','-n','claritas','get',kind,name,'-o','json'],{encoding:'utf8'}));
async function request(url,options={}) {
  const response=await fetch(url,{...options,signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw Object.assign(new Error('Authentication endpoint rejected request'),{code:`HTTP_${response.status}`});
  return response.json();
}
(async()=>{
  const stored=read('secret','claritas-auth').data;
  const get=key=>Buffer.from(stored[key]||'','base64').toString('utf8');
  const config=read('configmap','claritas-config').data;
  const key=createPrivateKey(get('KC_IDP_APPLE_PRIVATE_KEY'));
  const sample=Buffer.from('claritas-apple-readiness');
  const signature=sign('sha256',sample,key);
  const validKey=key.asymmetricKeyType==='ec' && key.asymmetricKeyDetails?.namedCurve==='prime256v1'
    && verify('sha256',sample,createPublicKey(key),signature);
  if(!validKey)throw Object.assign(new Error('Apple key is not a valid P-256 signing key'),{code:'INVALID_APPLE_KEY'});
  // Keycloak administration intentionally has no public ingress route.
  forward=spawn('kubectl',['-n','claritas','port-forward','--address=127.0.0.1','service/keycloak','18080:8080'],{stdio:['ignore','pipe','pipe']});
  await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Object.assign(new Error('Tunnel not ready'),{code:'TUNNEL_TIMEOUT'})),20000);
    const ready=chunk=>{if(String(chunk).includes('Forwarding from')){clearTimeout(timer);resolve();}};
    forward.stdout.on('data',ready);forward.stderr.on('data',ready);
    forward.once('error',()=>{clearTimeout(timer);reject(Object.assign(new Error('Tunnel failed'),{code:'TUNNEL_FAILED'}));});
    forward.once('exit',()=>{clearTimeout(timer);reject(Object.assign(new Error('Tunnel closed'),{code:'TUNNEL_CLOSED'}));});
  });
  const base='http://127.0.0.1:18080';
  const token=await request(`${base}/realms/master/protocol/openid-connect/token`,{method:'POST',
    body:new URLSearchParams({grant_type:'password',client_id:'admin-cli',username:get('KEYCLOAK_ADMIN'),password:get('KEYCLOAK_ADMIN_PASSWORD')})});
  const headers={authorization:`Bearer ${token.access_token}`};
  const realm=encodeURIComponent(config.KEYCLOAK_REALM||'claritas');
  const providers=[];
  for(const name of ['google','apple']) {
    const provider=await request(`${base}/admin/realms/${realm}/identity-provider/instances/${name}`,{headers});
    const checks={provider:name,enabled:provider.enabled===true,provider_type:provider.providerId===name,
      credentials_present:Boolean(provider.config.clientId&&provider.config.clientSecret)};
    if(name==='apple')Object.assign(checks,{client_id_matches:provider.config.clientId===get('KC_IDP_APPLE_CLIENT_ID'),
      team_id_matches:provider.config.teamId===get('KC_IDP_APPLE_TEAM_ID'),key_id_matches:provider.config.keyId===get('KC_IDP_APPLE_KEY_ID'),
      signing_key_valid:validKey});
    providers.push(checks);
  }
  const clients=await request(`${base}/admin/realms/${realm}/clients?clientId=${encodeURIComponent(config.KEYCLOAK_API_CLIENT_ID||'claritas-api')}`,{headers});
  const client=clients.find(client=>client.clientId===(config.KEYCLOAK_API_CLIENT_ID||'claritas-api'));
  const expected=(config.KEYCLOAK_API_POST_LOGOUT_REDIRECT_URIS||'').split('##').filter(Boolean);
  const actual=(client?.attributes?.['post.logout.redirect.uris']||'').split('##');
  const logout_returns_registered=expected.length===5&&expected.every(uri=>actual.includes(uri));
  console.log(JSON.stringify({providers,advertised_providers:config.AUTH_PROVIDERS,logout_returns_registered}));
  if(!logout_returns_registered)process.exitCode=1;
  if(providers.some(provider=>Object.values(provider).some(value=>value===false)))process.exitCode=1;
})().catch(error=>{console.error(JSON.stringify({auth_readiness_error:error.code||'VERIFICATION_FAILED'}));process.exitCode=1;}).finally(()=>forward?.kill());
