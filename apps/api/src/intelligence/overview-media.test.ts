import assert from "node:assert/strict";
import test from "node:test";
import {readOverviewImageBytes} from "./overview-media";
const image=new Uint8Array([137,80,78,71]);
const readers={publisher:async()=>image,satellite:async()=>image,social:async()=>image};
test("overview byte checks accept publisher, satellite and retained social image routes",async()=>{
 for(const source of [{preview_url:"/api/news-images/photo/preview",source_kind:"publisher"},{preview_url:"/api/earth-observation/assets/scene?v=hash",source_kind:"satellite"},{preview_url:"/api/proxy-image?url="+encodeURIComponent("https://cdn.bsky.app/img/feed_thumbnail/plain/photo@jpeg"),source_kind:"social"}])assert.equal(await readOverviewImageBytes(source,readers),image);
});
test("social verification preserves source and SSRF boundaries and rejects missing bytes",async()=>{
 for(const url of ["http://cdn.bsky.app/image","https://cdn.bsky.app.evil.test/image","https://user@cdn.bsky.app/image","https://127.0.0.1/image","https://cdn.bsky.app:8443/image"])
  await assert.rejects(readOverviewImageBytes({preview_url:"/api/proxy-image?url="+encodeURIComponent(url),source_kind:"social"},readers),/Unapproved/);
 await assert.rejects(readOverviewImageBytes({preview_url:"https://evil.test/api/news-images/photo/preview"},readers),/unavailable/);
 await assert.rejects(readOverviewImageBytes({preview_url:"/api/news-images/gone/preview"},{...readers,publisher:async()=>null}),/unavailable/);
});
