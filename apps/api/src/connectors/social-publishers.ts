/** Reviewed official domain handles, resolved to immutable DIDs on 2026-12-01.
 * Neither a display name nor a platform badge alone makes an account a publisher.
 */
export const BLUESKY_PUBLISHERS = [
  { name: "Reuters", handle: "reuters.com", did: "did:plc:jbvnehrrdqoulco4rf5gxg5r" },
  { name: "Bloomberg", handle: "bloomberg.com", did: "did:plc:uewxgchsjy4kmtu7dcxa77us" },
  { name: "Financial Times", handle: "financialtimes.com", did: "did:plc:5u54z2qgkq43dh2nzwzdbbhb" },
] as const;

export function socialPublisher(platform: string, accountId: string) {
  return platform === "bluesky" ? BLUESKY_PUBLISHERS.find((publisher) => publisher.did === accountId) ?? null : null;
}

/** Display actual retained platform images, never arbitrary external embed URLs. */
export function socialImageMedia(media: unknown): Array<{ url: string; preview_url: string; alt_text: string | null }> {
  if (!Array.isArray(media)) return [];
  const safe = (value: unknown) => {
    try { const url = new URL(String(value)); return url.protocol === "https:" && !url.username && !url.password
      && url.hostname === "cdn.bsky.app" && !url.port && !url.hash ? url.href : null; } catch { return null; }
  };
  return media.flatMap((image) => {
    if (!image || !["image", "thumbnail", "external"].includes(image.type)) return [];
    const url = image.type === "external" ? safe(image.preview_url) : safe(image.url);
    if (!url) return [];
    return [{ url, preview_url: safe(image.preview_url) ?? url, alt_text: typeof image.alt_text === "string" ? image.alt_text.slice(0, 1000) : null }];
  }).slice(0, 6);
}
