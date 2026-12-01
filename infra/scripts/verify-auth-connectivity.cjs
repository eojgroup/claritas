// Run inside an API pod, without creating sessions or exposing credentials.
const {Issuer}=require('openid-client');
(async()=>{
  const start=Date.now();
  const issuer=await Issuer.discover(process.env.AUTH_ISSUER_URL);
  const matches=issuer.issuer===process.env.AUTH_ISSUER_URL;
  console.log(JSON.stringify({api_oidc_discovery:matches,elapsed_ms:Date.now()-start}));
  if(!matches)process.exitCode=1;
})().catch(error=>{console.error(JSON.stringify({api_oidc_discovery:false,error:error.message.slice(0,200)}));process.exitCode=1;});
