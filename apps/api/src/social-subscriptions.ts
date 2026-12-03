import { query } from "./db";
import { BLUESKY_PUBLISHERS } from "./connectors/social-publishers";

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
