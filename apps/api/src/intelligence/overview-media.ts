import {fetchPublicImage} from "../image-proxy";

type ImageReaders = {
  publisher: (id:string)=>Promise<Uint8Array|null>;
  satellite: (id:string)=>Promise<Uint8Array|null>;
  social: (url:string)=>Promise<Uint8Array>;
};
const defaults:ImageReaders = {
 publisher:async id=>(await (await import("../image-analysis/news-image-store")).getNewsImagePreview(id))?.preview??null,
 satellite:async id=>(await (await import("../earth-observation/service")).getEarthAssetBuffer(id))?.bytes??null,
 social:async url=>(await fetchPublicImage(url)).body,
};
/** The release check uses the same bounded, SSRF-protected image reader as
 * the authenticated proxy. It never makes that proxy publicly accessible. */
export async function readOverviewImageBytes(image:{preview_url:string;source_kind?:string},readers:ImageReaders=defaults) {
 const preview=new URL(image.preview_url,"https://app.claritas.info");
 let bytes:Uint8Array|null=null;
 if(preview.origin==="https://app.claritas.info") {
  const publisher=preview.pathname.match(/^\/api\/news-images\/([^/]+)\/preview$/);
  const satellite=preview.pathname.match(/^\/api\/earth-observation\/assets\/([^/]+)$/);
  if(publisher)bytes=await readers.publisher(publisher[1]);
  else if(satellite)bytes=await readers.satellite(satellite[1]);
  else if(preview.pathname==="/api/proxy-image"&&image.source_kind==="social") {
   const target=new URL(preview.searchParams.get("url")||"");
   if(target.protocol!=="https:"||target.hostname!=="cdn.bsky.app"||target.username||target.password||target.port)throw Error("Unapproved social image source");
   bytes=await readers.social(target.toString());
  }
 }
 if(!bytes?.byteLength)throw Error("Retained overview image bytes are unavailable");
 return bytes;
}
