import assert from "node:assert/strict";
import test from "node:test";
import { cachedAuthDiscovery } from "./auth-discovery";
test("a transient issuer timeout fans out once, then the next login can discover a recovered provider", async () => {
  const cache=new Map<string,Promise<{issuer:string}>>();
  let requests=0;
  const discover=async()=>{if(++requests===1)throw Error("outgoing request timed out");return {issuer:"https://auth.claritas.info/realms/claritas"};};
  const first=cachedAuthDiscovery(cache,"claritas",discover);
  const simultaneous=cachedAuthDiscovery(cache,"claritas",discover);
  const results=await Promise.allSettled([first,simultaneous]);
  assert.ok(results.every(result=>result.status==="rejected"));
  assert.equal(requests,1);
  const recovered=await cachedAuthDiscovery(cache,"claritas",discover);
  assert.equal(recovered.issuer,"https://auth.claritas.info/realms/claritas");
  assert.equal(await cachedAuthDiscovery(cache,"claritas",discover),recovered);
  assert.equal(requests,2);
});
