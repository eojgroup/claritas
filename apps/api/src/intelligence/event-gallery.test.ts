import assert from "node:assert/strict";
import test from "node:test";
import { buildEventGallery } from "./event-gallery";
test("event gallery mixes timely sources, deduplicates images and distinguishes social post time from capture time", () => {
  const now="2026-12-01T10:00:00Z";
  const event={id:"event",title:"Port interruption",location_name:"Rotterdam",last_activity_time:now};
  const photo={id:"photo",preview_url:"/api/news-images/photo/preview",caption:"Port entrance",article_title:"Port interruption",publisher:"Reuters",article_url:"https://reuters.com/story",article_published_at:now};
  const social={event_id:"event",signal_id:1,platform:"bluesky",text:"Port interruption",url:"https://bsky.app/profile/reuters.com/post/one",author:"Reuters",posted_at:now,matched_terms:[],classification:"publisher_report" as const,assessment_boundary:"Attributed reporting",media:[{url:"https://cdn.bsky.app/photo",preview_url:"https://cdn.bsky.app/photo",alt_text:"Ships"}]};
  const images=buildEventGallery({event,news:[photo,{...photo,id:"duplicate"},{...photo,id:"old",preview_url:"/old",article_published_at:"2020-01-01"}],
    observations:[{id:"scene",status:"available",product_type:"true_color",capture_start:now,mission:"Sentinel-2",assets:[{asset_type:"preview",url:"/api/earth-observation/assets/scene"}]}],social:[social,{...social,signal_id:2,posted_at:"2020-01-01"}],context:[]});
  assert.deepEqual(images.map(image=>image.kind),["publisher","satellite","social"]);
  assert.equal(images[2].time_label,"Posted");
  assert.match(images[2].notice,/capture time and location are unverified/);
  assert.equal(images[2].source_name,"Reuters · bluesky");
  assert.ok(images.every(image=>image.location_label==="Event area: Rotterdam"));
});
