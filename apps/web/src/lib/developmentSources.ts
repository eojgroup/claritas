import type { IntelligenceOverview } from "./api";

export function developmentSources(entry: IntelligenceOverview["timeline"][number]) {
  const accounts = entry.posting_accounts ?? [];
  const sources = accounts.map(account => ({
    label: `Bluesky · ${account.display_name}${account.handle ? ` (@${account.handle.replace(/^@/, "")})` : ""}`,
    url: /^https:\/\/bsky\.app\//.test(account.url) ? account.url : null,
  }));
  for (const source of entry.source_refs) {
    if (source.domain === "social" && accounts.length) continue;
    let url: string | null = null;
    let host: string | null = null;
    try { const parsed = new URL(source.url || "");
      if (["https:", "http:"].includes(parsed.protocol) && !parsed.username && !parsed.password) { url = parsed.href; host = parsed.hostname.replace(/^www\./, ""); }
    } catch { /* Named observations can legitimately have no public URL. */ }
    sources.push({ label: source.source_name?.trim() || host || "Source not recorded", url });
  }
  return sources.length ? sources.filter((source, i) => sources.findIndex(other => other.label === source.label) === i) : [{ label: "Source not recorded", url: null }];
}
