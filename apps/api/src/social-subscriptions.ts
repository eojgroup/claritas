import { customSocialSources } from "./custom-social-sources";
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
    const accounts = (entry.posting_accounts ?? []).filter(account =>
      account.platform === "bluesky");
    return accounts.some(account => selected.has(account.account_id));
  }) };
}

export function parseSocialSubscriptions(value: unknown, allowed: string[] = BLUESKY_PUBLISHERS.map(p => p.did)): string[] {
  if (!Array.isArray(value) || value.length > allowed.length
    || value.some(id => typeof id !== "string" || !allowed.includes(id))) {
    throw Object.assign(new Error("account_ids must contain registered Bluesky account IDs."), { status: 400 });
  }
  return [...new Set(value)] as string[];
}

export async function getSocialSubscriptions(userId: number) {
  const { rows } = await query<{ bluesky_account_ids: string[] }>(
    `SELECT bluesky_account_ids FROM user_social_preferences WHERE user_id=$1`, [userId]);
  const custom = await customSocialSources(userId);
  const catalogue = [...BLUESKY_PUBLISHERS, ...custom.filter(item => !BLUESKY_PUBLISHERS.some(p => p.did === item.account_id)).map(item => ({ did: item.account_id, name: item.display_name, handle: item.handle }))];
  const selected = rows[0]?.bluesky_account_ids ?? BLUESKY_PUBLISHERS.map(p => p.did);
  return { accounts: catalogue.map(p => ({
    account_id: p.did, platform: "bluesky", display_name: p.name, handle: p.handle,
    profile_url: `https://bsky.app/profile/${p.did}`, subscribed: selected.includes(p.did),
  })) };
}

export async function saveSocialSubscriptions(userId: number, value: unknown) {
  const ids = parseSocialSubscriptions(value, [...BLUESKY_PUBLISHERS.map(p => p.did), ...(await customSocialSources(userId)).map(p => p.account_id)]);
  await query(`INSERT INTO user_social_preferences(user_id,bluesky_account_ids) VALUES($1,$2::text[])
    ON CONFLICT(user_id) DO UPDATE SET bluesky_account_ids=EXCLUDED.bluesky_account_ids,updated_at=now()`, [userId, ids]);
  return getSocialSubscriptions(userId);
}
