import type { ContextImage } from "./context-images";
import type { SocialEventContext } from "./social-context";
import { isTimelyEventMedia } from "./event-media";
export type EventGalleryImage = {
  id: string; kind: "publisher" | "satellite" | "social" | "retained"; preview_url: string;
  title: string; source_name: string; source_url: string | null; time: string | null;
  time_label: string; location_label: string; notice: string; related_event_id: string | null;
};
type Observation = { id: string; status: string; product_type: string; capture_start: string | Date;
  mission?: string | null; attribution?: string | null; assets?: Array<{ asset_type: string; url: string }>;
  imagery?: { preferred_asset?: { url: string } | null } | null };
type PublisherImage = { id: string; preview_url: string; caption: string | null; article_title: string;
  publisher: string; article_url: string; article_published_at: string | Date | null };
const iso = (value: string | Date | null) => value && Number.isFinite(new Date(value).getTime()) ? new Date(value).toISOString() : null;
/** One event-bound gallery for every client. Post time is not capture time. */
export function buildEventGallery(input: {
  event: { id: string; title: string; location_name?: string | null; last_activity_time?: string | Date | null };
  news: PublisherImage[]; observations: Observation[]; social: SocialEventContext[]; context: ContextImage[];
}): EventGalleryImage[] {
  const { event } = input;
  const location_label = event.location_name ? `Event area: ${event.location_name}` : "Linked to this development";
  const current: EventGalleryImage[] = [];
  for (const image of input.news) if (isTimelyEventMedia(event, image.article_published_at)) current.push({
    id: `publisher:${image.id}`, kind: "publisher", preview_url: image.preview_url, title: image.caption || image.article_title,
    source_name: image.publisher, source_url: image.article_url, time: iso(image.article_published_at), time_label: "Published", location_label,
    notice: "Publisher photo · capture unverified; the article links it to this event.", related_event_id: null });
  for (const scene of input.observations) {
    const asset = scene.imagery?.preferred_asset ?? scene.assets?.find((asset) => asset.asset_type === "preview");
    if (scene.status !== "available" || scene.product_type !== "true_color" || !asset?.url || !isTimelyEventMedia(event, scene.capture_start)) continue;
    current.push({ id: `satellite:${scene.id}`, kind: "satellite", preview_url: asset.url,
      title: `Satellite view of ${event.location_name || "the event area"}`, source_name: scene.attribution || scene.mission || "Satellite provider",
      source_url: null, time: iso(scene.capture_start), time_label: "Captured", location_label,
      notice: "Event-linked satellite view · visible conditions alone do not establish cause.", related_event_id: null });
  }
  for (const post of input.social) if (isTimelyEventMedia(event, post.posted_at)) post.media.forEach((image, index) => current.push({
    id: `social:${post.signal_id}:${index}`, kind: "social", preview_url: image.url, title: image.alt_text || post.text,
    source_name: `${post.author} · ${post.platform}`, source_url: post.url, time: iso(post.posted_at), time_label: "Posted", location_label,
    notice: `${post.classification === "publisher_report" ? "Publisher post" : "Unverified social claim"} · photo capture time and location are unverified.`, related_event_id: null }));
  current.sort((a, b) => Date.parse(b.time ?? "") - Date.parse(a.time ?? ""));
  const retained: EventGalleryImage[] = input.context.map((image) => ({
    id: `retained:${image.id}`, kind: "retained", preview_url: image.preview_url, title: image.title,
    source_name: image.attribution, source_url: image.source_url, time: iso(image.captured_at || image.published_at),
    time_label: image.captured_at ? "Captured" : "Published", location_label: image.location_name || location_label,
    notice: `Retained location context · ${image.notice}`, related_event_id: image.source_event_id }));
  const seen = new Set<string>();
  return [...current, ...retained].filter((image) => {
    if (seen.has(image.preview_url)) return false;
    seen.add(image.preview_url); return true;
  }).slice(0, 24);
}
