import { query, withTransaction } from "../db";
import { matchSocialEvent, socialTopicWords } from "./social-matching";
import { socialPublisher, socialImageMedia } from "../connectors/social-publishers";
import { sourceRecordBigintSql } from "./source-record";

export type SocialEventContext = {
  event_id: string; signal_id: number; platform: string; text: string; url: string;
  author: string; posted_at: string; matched_terms: string[];
  classification: "unverified_social_claim" | "publisher_report"; assessment_boundary: string;
  media: ReturnType<typeof socialImageMedia>;
};

const NOTICE = "Attributed social claim, not independent corroboration. Topic and time alignment does not establish truth, causation, or the author's location. Do not raise event confidence from this post.";

async function recentEvents() {
  return (await query<{ id: string; title: string; start_time: string; last_activity_time: string; country_name: string | null; location_name: string | null }>(
    `SELECT event.id,event.title,event.start_time,event.last_activity_time,country.name AS country_name,location.canonical_name AS location_name
     FROM intelligence_event event LEFT JOIN country ON country.iso2=event.primary_country_iso2
     LEFT JOIN intelligence_location location ON location.id=event.primary_location_id
     WHERE event.status IN ('active','emerging','monitoring') AND event.last_activity_time > now()-interval '7 days'
     ORDER BY event.relevance_score DESC,event.last_activity_time DESC LIMIT 100`,
  )).rows;
}

export async function socialEventDiscoveryQueries(): Promise<string[]> {
  return [...new Set((await recentEvents()).slice(0, 8)
    .map((event) => socialTopicWords(event.title).slice(0, 5).join(" "))
    .filter((value) => value.split(" ").length >= 3))];
}

export async function refreshSocialEventContext(): Promise<number> {
  const [events, posts] = await Promise.all([
    recentEvents(),
    query<{ id: string; content_text: string; posted_at: string }>(
      `SELECT id,content_text,posted_at FROM social_signal
       WHERE expires_at > now() AND posted_at > now()-interval '7 days'
       ORDER BY posted_at DESC LIMIT 5000`,
    ),
  ]);
  const links = events.flatMap((event) => posts.rows.flatMap((post) => {
    const terms = matchSocialEvent({ text: post.content_text, postedAt: post.posted_at }, {
      title: event.title, startTime: event.start_time, lastActivityTime: event.last_activity_time,
      countryName: event.country_name, locationName: event.location_name,
    });
    return terms.length ? [{ event_id: event.id, signal_id: post.id, matched_terms: terms }] : [];
  }));
  await withTransaction(async (client) => {
    // Replace the evaluated set so edited posts/titles cannot retain stale links.
    await client.query(`DELETE FROM social_event_context WHERE event_id=ANY($1::uuid[])`, [events.map((event) => event.id)]);
    await client.query(`INSERT INTO social_event_context(event_id,signal_id,matched_terms)
      SELECT event_id,signal_id,matched_terms FROM jsonb_to_recordset($1::jsonb)
      AS link(event_id uuid,signal_id bigint,matched_terms jsonb)
      ON CONFLICT (event_id,signal_id) DO UPDATE SET matched_terms=EXCLUDED.matched_terms`, [JSON.stringify(links)]);
  });
  return links.length;
}

export async function getSocialEventContexts(eventIds: string[]): Promise<SocialEventContext[]> {
  if (!eventIds.length) return [];
  const { rows } = await query<Omit<SocialEventContext, "classification" | "assessment_boundary"> & { author_account_id: string }>(
    `WITH links AS (
       SELECT event_id,signal_id,matched_terms FROM social_event_context WHERE event_id=ANY($1::uuid[])
       UNION
       SELECT evidence.event_id,${sourceRecordBigintSql("evidence", "social_signal")},'[]'::jsonb
       FROM intelligence_event_evidence evidence WHERE evidence.event_id=ANY($1::uuid[])
         AND evidence.domain='social' AND evidence.source_record_type='social_signal'
     ), unique_links AS (
       SELECT DISTINCT ON(event_id,signal_id) * FROM links
       ORDER BY event_id,signal_id,jsonb_array_length(matched_terms) DESC
     ) SELECT event_id,signal_id,platform,content_text AS text,url,
            responsible_party_name AS author,posted_at,matched_terms,author_account_id,media
     FROM (SELECT link.*,ss.platform,ss.content_text,ss.url,ss.responsible_party_name,ss.posted_at,ss.author_account_id,ss.media,
             row_number() OVER (PARTITION BY link.event_id ORDER BY ss.posted_at DESC,ss.id DESC) AS rank
           FROM unique_links link JOIN social_signal ss ON ss.id=link.signal_id
           WHERE ss.expires_at > now()) ranked
     WHERE rank <= 5 ORDER BY event_id,posted_at DESC`, [eventIds],
  );
  return rows.map(({author_account_id, ...row}) => {
    const publisher = socialPublisher(row.platform, author_account_id);
    return { ...row, author: publisher?.name ?? row.author, text: row.text.slice(0, 1200), media: socialImageMedia(row.media),
      classification: publisher ? "publisher_report" : "unverified_social_claim",
      assessment_boundary: publisher ? "Reporting from the reviewed official publisher account via Bluesky. Shared topic and timing do not establish independent corroboration or the image's capture location." : NOTICE };
  });
}

/** Feed rows need a count, not the full post bodies/author metadata. */
export async function getSocialEventContextCounts(eventIds: string[]): Promise<Map<string, number>> {
  if (!eventIds.length) return new Map();
  const { rows } = await query<{ event_id: string; count: number }>(
    `SELECT link.event_id,LEAST(count(*),5)::int AS count
     FROM social_event_context link JOIN social_signal retained ON retained.id=link.signal_id
     WHERE link.event_id=ANY($1::uuid[]) AND retained.expires_at>now()
     GROUP BY link.event_id`, [eventIds],
  );
  return new Map(rows.map((row) => [row.event_id, row.count]));
}
