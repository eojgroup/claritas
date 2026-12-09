import { query } from "./db";

export type BriefingRelationship = { event_id: string; title: string; relationship: string; rationale: string; link_score: number; boundary: string };
type Edge = { from_event_id: string; to_event_id: string; relationship: string; rationale: string; confidence: number | string };
const clip = (value: unknown, length: number) => typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, length) : "";

/** Only connect events already selected for this briefing; never infer a new edge. */
export function attachBriefingRelationships<T extends { id: string; title: string }>(events: T[], edges: Edge[]): Array<T & { related_events: BriefingRelationship[] }> {
  const selected = new Map(events.map(event => [event.id,event]));
  return events.map(event => {
    const seen = new Set<string>();
    const related_events = edges.filter(edge => edge.from_event_id === event.id && edge.to_event_id !== event.id && selected.has(edge.to_event_id))
      .sort((a,b) => Number(b.confidence) - Number(a.confidence)).flatMap(edge => {
        if (seen.has(edge.to_event_id) || !Number.isFinite(Number(edge.confidence))) return [];
        seen.add(edge.to_event_id);
        return [{ event_id: edge.to_event_id, title: clip(selected.get(edge.to_event_id)!.title, 220), relationship: clip(edge.relationship, 60), rationale: clip(edge.rationale, 400), link_score: Math.max(0,Math.min(1,Number(edge.confidence))), boundary: "Recorded contextual link; not proof of cause and effect or independent corroboration." }];
      }).slice(0,4);
    return { ...event, related_events };
  });
}

export async function collectBriefingRelationships<T extends { id: string; title: string }>(events: T[]) {
  if (events.length < 2) return attachBriefingRelationships(events, []);
  const ids = events.map(event => event.id);
  const { rows } = await query<Edge>(`SELECT from_event_id,to_event_id,relationship,rationale,confidence
    FROM (SELECT edge.*,row_number() OVER (PARTITION BY from_event_id ORDER BY confidence DESC,to_event_id) AS position
      FROM intelligence_event_relationship edge
      WHERE from_event_id=ANY($1::uuid[]) AND to_event_id=ANY($1::uuid[])) selected
    WHERE position<=4`, [ids]);
  return attachBriefingRelationships(events, rows);
}
