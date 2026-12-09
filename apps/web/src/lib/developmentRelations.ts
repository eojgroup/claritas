export type DevelopmentExplanation = {
  summary: string; source_ids: string[];
  connections: Array<{ related_event_id: string; explanation: string; source_ids: string[] }>;
  uncertainties: string[];
};
export type DevelopmentConnections = {
  event_id: string;
  sources: Array<{ id: string; label: string; domain: string; relationship: string; title: string; summary: string; time: string | null }>;
  related: Array<{ id: string; title: string; relationship: string; rationale: string; link_score: number; time: string | null }>;
  local_context: { why_prioritized: string[]; source_count: number; related_count: number; boundary: string };
  notice: string;
  generation: { eligible: boolean; available: boolean; daily_limit: number; status: string; provider: string | null; model: string | null; generated_at: string | null; retry_after: string | null };
  interpretation: DevelopmentExplanation | null;
};
export async function fetchDevelopmentConnections(id: string, explain = false): Promise<DevelopmentConnections> {
  const response = await fetch(`/api/intelligence/events/${encodeURIComponent(id)}/connections${explain ? "/explanation" : ""}`, {
    method: explain ? "POST" : "GET", credentials: "include", ...(explain ? { headers: { "Content-Type": "application/json" }, body: "{}" } : {}),
  });
  if (!response.ok) throw new Error("Development context is temporarily unavailable.");
  return response.json();
}
