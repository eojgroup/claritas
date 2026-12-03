import { query } from "./db";
import { BLUESKY_PUBLISHERS } from "./connectors/social-publishers";
import type { IntelligenceOverview } from "./intelligence/overview";

/** Personalize only the reading list, keeping the shared snapshot immutable.
 * Mixed-source investigations and full-period map/chart coverage stay intact. */
export function applyOverviewSubscriptions<T extends IntelligenceOverview>(overview: T, accountIds: string[]): T {
  const selected = new Set(accountIds);
  const byId = new Map(overview.events.map(event => [event.id, event]));
  return { ...overview, timeline: overview.timeline.filter(entry => {
    const domains = byId.get(entry.event_id)?.signal_domains ?? [];
    if (!domains.length || domains.some(domain => domain !== "social" && domain !== "model_interpretation")) return true;
    const reviewed = (entry.posting_accounts ?? []).filter(account =>
      account.platform === "bluesky" && BLUESKY_PUBLISHERS.some(p => p.did === account.account_id));
    return !reviewed.length || reviewed.some(account => selected.has(account.account_id));
  }) };
}

export function parseSocialSubscriptions(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > BLUESKY_PUBLISHERS.length
    || value.some(id => typeof id !== "string" || !BLUESKY_PUBLISHERS.some(p => p.did === id))) {
    throw Object.assign(new Error("account_ids must contain reviewed Bluesky account IDs."), { status: 400 });
  }
  return [...new Set(value)] as string[];
}

export async function getSocialSubscriptions(userId: number) {
  const { rows } = await query<{ bluesky_account_ids: string[] }>(
    `SELECT bluesky_account_ids FROM user_social_preferences WHERE user_id=$1`, [userId]);
  const selected = rows[0]?.bluesky_account_ids ?? BLUESKY_PUBLISHERS.map(p => p.did);
  return { accounts: BLUESKY_PUBLISHERS.map(p => ({
    account_id: p.did, platform: "bluesky", display_name: p.name, handle: p.handle,
    profile_url: `https://bsky.app/profile/${p.did}`, subscribed: selected.includes(p.did),
  })) };
}

export async function saveSocialSubscriptions(userId: number, value: unknown) {
  const ids = parseSocialSubscriptions(value);
  await query(`INSERT INTO user_social_preferences(user_id,bluesky_account_ids) VALUES($1,$2::text[])
    ON CONFLICT(user_id) DO UPDATE SET bluesky_account_ids=EXCLUDED.bluesky_account_ids,updated_at=now()`, [userId, ids]);
  return getSocialSubscriptions(userId);
}
