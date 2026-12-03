import assert from "node:assert/strict";
import test from "node:test";
import { BLUESKY_PUBLISHERS, socialImageMedia, socialPublisher } from "./social-publishers";
test("publisher identity requires a reviewed immutable account, not a handle or badge", () => {
  assert.equal(socialPublisher("bluesky", BLUESKY_PUBLISHERS[0].did)?.name, "Reuters");
  assert.equal(socialPublisher("bluesky", "reuters.com"), null);
  assert.equal(socialPublisher("x", BLUESKY_PUBLISHERS[0].did), null);
});
test("social images use retained platform media and reject unsafe embed targets", () => {
  const images = socialImageMedia([
    {type:"image",url:"https://cdn.bsky.app/img/feed_fullsize/photo",alt_text:"Port photo"},
    {type:"external",url:"https://publisher.example/article",preview_url:"https://cdn.bsky.app/img/feed_thumbnail/article"},
    {type:"image",url:"http://cdn.bsky.app/unsafe"}, {type:"image",url:"https://evil.example/photo"},
    {type:"image",url:"https://secret@cdn.bsky.app/photo"}, {type:"video",url:"https://cdn.bsky.app/video"},
    {type:"image",url:"https://cdn.bsky.app:8443/photo"}, {type:"image",url:"https://cdn.bsky.app/photo#fragment"},
  ]);
  assert.equal(images.length,2);
  assert.equal(images[0].alt_text,"Port photo");
  assert.ok(images.every(image=>image.url.startsWith("https://cdn.bsky.app/")));
});
