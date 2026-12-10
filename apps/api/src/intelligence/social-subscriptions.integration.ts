import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after } from "node:test";
import { pool, query } from "../db";
import { BLUESKY_PUBLISHERS } from "../connectors/social-publishers";
import { listSocialSignals } from "../connectors/social-media";
import { getSocialSubscriptions, saveSocialSubscriptions } from "../social-subscriptions";

after(() => pool.end());

test("subscriptions persist per user, support no accounts, and filter before pagination", async () => {
  const fixture = randomUUID();
  const users: number[] = [];
  let source: number | undefined;
  try {
    for (let i = 0; i < 2; i++) users.push(Number((await query(`INSERT INTO app_user(email) VALUES($1) RETURNING id`, [`${fixture}-${i}@example.test`])).rows[0].id));
    source = Number((await query(`INSERT INTO source(name,api_base_url,auth_type) VALUES($1,'https://bsky.app','none') RETURNING id`, [fixture])).rows[0].id);
    const [reuters, bloomberg] = BLUESKY_PUBLISHERS;
    for (const [index, account] of [reuters, bloomberg, reuters].entries()) {
      await query(`INSERT INTO social_signal(source_id,external_id,platform,content_text,url,posted_at,author_account_id,responsible_party_name,responsible_party_account_id,expires_at)
        VALUES($1,$2,'bluesky',$3,'https://bsky.app/profile/fixture/post/1',now()-make_interval(hours => $6),$4,$5,$4,now()+interval '1 day')`,
      [source, `${fixture}-${index}`, fixture, account.did, account.name, index === 2 ? 48 : index]);
    }
    assert.ok((await getSocialSubscriptions(users[0])).accounts.every(a => a.subscribed));
    await saveSocialSubscriptions(users[0], [reuters.did]);
    assert.deepEqual((await getSocialSubscriptions(users[0])).accounts.filter(a => a.subscribed).map(a => a.account_id), [reuters.did]);
    assert.ok((await getSocialSubscriptions(users[1])).accounts.every(a => a.subscribed), "another user's defaults are unchanged");
    const result = await listSocialSignals({ accountIds: [reuters.did], hours: 24, q: fixture, limit: 1 });
    assert.equal(result.items.length, 1);
    assert.equal(result.page.total, 1);
    assert.equal(result.items[0].posted_by.account_id, reuters.did);
    await saveSocialSubscriptions(users[0], []);
    const ids = (await getSocialSubscriptions(users[0])).accounts.filter(a => a.subscribed).map(a => a.account_id);
    assert.deepEqual(ids, []);
    assert.deepEqual((await listSocialSignals({ accountIds: ids, q: fixture })).items, []);
    assert.equal((await listSocialSignals({ q: fixture })).items.length, 3, "unfiltered discovery is unchanged");
    await assert.rejects(saveSocialSubscriptions(users[0], ["reuters.com"]), /registered/);
    const custom = "did:plc:abcdefghijklmnopqrstuvwx";
    await query(`INSERT INTO user_social_source(user_id,account_id,display_name,handle) VALUES($1,$2,'Fixture account','fixture.bsky.social')`, [users[0], custom]);
    assert.deepEqual((await saveSocialSubscriptions(users[0], [custom])).accounts.filter(account => account.subscribed).map(account => account.account_id), [custom]);
    await assert.rejects(saveSocialSubscriptions(users[1], [custom]), /registered/, "one user's custom sources cannot be selected by another account");
  } finally {
    if (source) await query(`DELETE FROM source WHERE id=$1`, [source]);
    await query(`DELETE FROM app_user WHERE id=ANY($1::bigint[])`, [users]);
  }
});
