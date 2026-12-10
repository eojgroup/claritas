import { query, withTransaction } from './db';
import { BLUESKY_PUBLISHERS } from './connectors/social-publishers';
export type CustomSocialSource = { account_id: string; display_name: string; handle: string };
export async function customSocialSources(userId?: number): Promise<CustomSocialSource[]> {
  const { rows } = await query<CustomSocialSource>(userId === undefined
    ? `SELECT DISTINCT ON (source.account_id) source.account_id,source.display_name,source.handle FROM user_social_source source
       JOIN user_social_preferences preference ON preference.user_id=source.user_id AND source.account_id=ANY(preference.bluesky_account_ids)
       ORDER BY source.account_id LIMIT 50`
    : `SELECT account_id,display_name,handle FROM user_social_source WHERE user_id=$1 ORDER BY display_name`, userId === undefined ? [] : [userId]);
  return rows.filter(row => typeof row.account_id === "string" && /^did:(?:plc:[a-z2-7]+|web:[A-Za-z0-9._:%-]+)$/.test(row.account_id));
}
export function blueskyHandle(value: unknown): string {
  let input = typeof value === 'string' ? value.trim() : '';
  if (input.startsWith('https://bsky.app/profile/')) input = input.slice(25).split(/[/?#]/)[0];
  input = input.replace(/^@/, '').toLowerCase();
  if (input.length > 253 || !/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z][a-z0-9-]*$/.test(input)) {
    throw Object.assign(new Error('Enter a Bluesky account handle, such as reuters.com.'), { status: 400 });
  }
  return input;
}
export async function addCustomSocialSource(userId: number, value: unknown) {
  const handle = blueskyHandle(value);
  const existing = await customSocialSources(userId);
  if (existing.length >= 10 && !existing.some(source => source.handle === handle)) throw Object.assign(new Error('Up to ten custom accounts can be followed.'), { status: 400 });
  const url = new URL('https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile');
  url.searchParams.set('actor', handle);
  const response = await fetch(url, { signal: AbortSignal.timeout(8_000), headers: { accept: 'application/json' } });
  if (!response.ok) throw Object.assign(new Error('That Bluesky account could not be resolved. Check the handle and try again.'), { status: 400 });
  const profile = await response.json() as { did?: string; handle?: string; displayName?: string };
  if (!profile.did || !/^did:(?:plc:[a-z2-7]+|web:[A-Za-z0-9._:%-]+)$/.test(profile.did) || profile.handle?.toLowerCase() !== handle) throw Object.assign(new Error('Bluesky returned an inconsistent account identity.'), { status: 400 });
  // Serialize the short capacity check and both writes; never hold a DB lock during profile resolution.
  await withTransaction(async client => {
    await client.query("SELECT pg_advisory_xact_lock(1437228091)");
    const { rows } = await client.query<{ owned: number; total: number; known: boolean; owned_account: boolean }>(`SELECT
      (SELECT count(*)::int FROM user_social_source WHERE user_id=$1) AS owned,
      (SELECT count(DISTINCT account_id)::int FROM user_social_source) AS total,
      EXISTS(SELECT 1 FROM user_social_source WHERE account_id=$2) AS known,
      EXISTS(SELECT 1 FROM user_social_source WHERE user_id=$1 AND account_id=$2) AS owned_account`, [userId, profile.did]);
    if (rows[0].owned >= 10 && !rows[0].owned_account) throw Object.assign(new Error('Up to ten custom accounts can be followed.'), { status: 400 });
    if (rows[0].total >= 50 && !rows[0].known) throw Object.assign(new Error('Custom source capacity is currently full.'), { status: 409 });
    await client.query(`INSERT INTO user_social_source(user_id,account_id,display_name,handle) VALUES($1,$2,$3,$4)
      ON CONFLICT(user_id,account_id) DO UPDATE SET display_name=EXCLUDED.display_name,handle=EXCLUDED.handle`, [userId, profile.did, (profile.displayName || handle).slice(0,200), handle]);
    await client.query(`INSERT INTO user_social_preferences(user_id,bluesky_account_ids) VALUES($1,$3::text[]||ARRAY[$2::text])
      ON CONFLICT(user_id) DO UPDATE SET bluesky_account_ids=ARRAY(SELECT DISTINCT unnest(user_social_preferences.bluesky_account_ids||ARRAY[$2::text])),updated_at=now()`, [userId, profile.did, BLUESKY_PUBLISHERS.map(publisher => publisher.did)]);
  });
}
