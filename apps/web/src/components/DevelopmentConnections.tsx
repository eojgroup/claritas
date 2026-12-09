import { useEffect, useId, useMemo, useState } from "react";
import { GitBranch, Link, Sparkles } from "lucide-react";
import type { IntelligenceEventDetail } from "../lib/api";
import { fetchDevelopmentConnections, type DevelopmentConnections as Connections } from "../lib/developmentRelations";
import { displayHeadline } from "../lib/headlineTranslation";
import { sourceFamilyLabel, evidenceFamily, isCoverageAssessment } from "./eventSourcePresentation";
import "./DevelopmentConnections.css";

const relationLabel = (relationship: string) => ({ reported: "Reported evidence", observed: "Observed signal", corroborates: "Supporting evidence", contradicts: "Contradictory evidence", derived: "Derived measure", context: "Context only", model_interpretation: "Model interpretation" }[relationship] || relationship.replace(/_/g, " "));
const statusMessage: Record<string, string> = {
  unavailable: "Intelligent context is temporarily unavailable. The retained evidence and local links remain available.",
  pending: "An explanation is already being prepared. Reopen this development shortly to see it.",
  quota_limited: "Today's context-generation allowance is reserved. The evidence map remains available; try again tomorrow.",
};
export default function DevelopmentConnections({ detail, onOpenEvent, onSelectFamily }: {
  detail: IntelligenceEventDetail; onOpenEvent: (id: string) => void; onSelectFamily?: (family: string) => void;
}) {
  const heading = useId();
  const [loadContext, setLoadContext] = useState(false);
  const [context, setContext] = useState<Connections | null>(null);
  const [selection, setSelection] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!loadContext) return;
    let active = true;
    setContext(null); setSelection(null); setError(null);
    // This GET reads local evidence/cache only; scrolling never invokes a model.
    void fetchDevelopmentConnections(detail.event.id).then(result => { if (active) setContext(result); }).catch(() => {});
    return () => { active = false; };
  }, [detail.event.id, detail.event.last_activity_time, loadContext]);
  const groups = useMemo(() => {
    const records = detail.evidence.filter(item => !isCoverageAssessment(item));
    const byFamily = new Map<string, typeof records>();
    for (const item of records) {
      const family = evidenceFamily(item);
      byFamily.set(family, [...(byFamily.get(family) || []), item]);
    }
    return [...byFamily].sort((a, b) => b[1].length - a[1].length).map(([family, items]) => ({
      family, label: sourceFamilyLabel(family), items,
      relationships: [...new Set(items.map(item => relationLabel(item.relationship)))],
    }));
  }, [detail.evidence]);
  const related = detail.related_events.slice(0, 4);
  const selectedGroup = groups.find(group => group.family === selection);
  const selectedEvent = related.find(event => event.id === selection);
  const generate = async () => {
    setGenerating(true); setError(null);
    try { setContext(await fetchDevelopmentConnections(detail.event.id, true)); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "Context could not be generated."); }
    finally { setGenerating(false); }
  };
  const sources = new Map(context?.sources.map(source => [source.id, source]) || []);
  const citations = (ids: string[]) => ids.map(id => sources.get(id)?.label || (id.startsWith("related:") ? context?.related.find(item => `related:${item.id}` === id)?.title : null)).filter((value): value is string => Boolean(value));
  return <section className="development-connections" aria-labelledby={heading}>
    <header className="development-connections-title"><div><GitBranch size={16} aria-hidden="true" /><h3 id={heading}>Sources & connections</h3></div></header>
    <div className="development-source-summary" aria-label="Sources grouped in this development">
      {groups.map(group => <button key={group.family} type="button" onClick={() => onSelectFamily?.(group.family)}>{group.label} <strong>{group.items.length}</strong></button>)}
      {related.length > 0 && <span>↝ {detail.related_events.length} related</span>}
    </div>
    <details className="development-connections-details"><summary>Explore connections</summary>
    <p className="development-connection-notice">Sources → this development ⇢ related developments. Dashed links show shared context, not cause.</p>
    <div className="development-graph" role="group" aria-label="Evidence and development relationship map">
      <div className="development-graph-column development-graph-sources"><h4>Sources and observations</h4>
        {groups.map(group => <button key={group.family} type="button" className={`development-graph-node ${selection === group.family ? "is-selected" : ""}`} aria-pressed={selection === group.family} onClick={() => { setSelection(group.family); onSelectFamily?.(group.family); }}><span>{group.label}</span><strong>{group.items.length} {group.items.length === 1 ? "record" : "records"}</strong><small>{group.relationships.join(" · ")}</small></button>)}
        {!groups.length && <p>No attached source records yet.</p>}
      </div>
      <div className="development-graph-focus"><span>Selected development</span><strong>{displayHeadline(detail.event, detail.event.title)}</strong><small>{detail.event.location_name || detail.event.primary_country_iso2 || "Location unresolved"}</small><span className="development-graph-priority">Reported severity: {detail.event.severity} · {detail.event.source_diversity} source identities</span></div>
      <div className="development-graph-column development-graph-related"><h4>Qualified related developments</h4>
        {related.map(event => <button key={event.id} type="button" className={`development-graph-node ${selection === event.id ? "is-selected" : ""}`} aria-pressed={selection === event.id} onClick={() => setSelection(event.id)}><span>{event.relationship.replace(/_/g, " ")} · link score {Math.round(event.confidence * 100)}%</span><strong>{displayHeadline(event, event.title)}</strong><small>{event.rationale || "Shared evidence anchors; inspect the retained sources."}</small></button>)}
        {!related.length && <p>No qualified links to another development. Nearby events are not automatically related.</p>}
      </div>
    </div>
    {(selectedGroup || selectedEvent) && <div className="development-link-inspector" role="status">
      {selectedGroup && <><strong>{selectedGroup.label}: why these records are attached</strong><ul>{selectedGroup.items.slice(0, 3).map(item => <li key={item.id}><span>{item.source_name || item.attribution || selectedGroup.label}</span> · {relationLabel(item.relationship)}<p>{typeof item.correlation_factors?.rationale === "string" ? item.correlation_factors.rationale : "Attached to the same development using the retained source and its matching policy. Inspect source provenance below for the original record."}</p></li>)}</ul></>}
      {selectedEvent && <><strong>{displayHeadline(selectedEvent, selectedEvent.title)}</strong><p>{selectedEvent.rationale || "This is a qualified context link; it does not independently confirm either development."}</p><small>Link score describes the matching rule, not certainty of the underlying claim.</small><button type="button" onClick={() => onOpenEvent(selectedEvent.id)}><Link size={13} />Open related development</button></>}
    </div>}
    </details>
    <details className="development-context-reading" onToggle={event => { if (event.currentTarget.open) setLoadContext(true); }}><summary><Sparkles size={14} aria-hidden="true" />Context</summary>
      <div className="development-context-heading"><div><Sparkles size={15} aria-hidden="true" /><strong>Intelligent context</strong></div>{context?.generation.eligible && context.generation.available && !context.interpretation && <button type="button" disabled={generating || context.generation.status === "quota_limited" || context.generation.status === "pending"} onClick={() => void generate()}>{generating ? "Connecting retained evidence…" : "Explain this priority development"}</button>}</div>
      {context?.interpretation ? <><p className="development-context-label">Model interpretation · {context.generation.provider}{context.generation.generated_at ? ` · ${new Date(context.generation.generated_at).toLocaleString()}` : ""}</p><p>{context.interpretation.summary}</p><small>Sources: {[...new Set(citations(context.interpretation.source_ids))].join(" · ")}</small>
        {context.interpretation.connections.map(connection => <article key={connection.related_event_id}><button type="button" onClick={() => onOpenEvent(connection.related_event_id)}>{context.related.find(item => item.id === connection.related_event_id)?.title || "Related development"}</button><p>{connection.explanation}</p><small>Sources: {[...new Set(citations(connection.source_ids))].join(" · ")}</small></article>)}
        {context.interpretation.uncertainties.length > 0 && <div><strong>What remains uncertain</strong><ul>{context.interpretation.uncertainties.map(item => <li key={item}>{item}</li>)}</ul></div>}
        <p className="development-connection-notice">Interpretation uses retained sources only. It adds no independent confirmation and never changes the evidence links above.</p></>
        : <p>{statusMessage[context?.generation.status || ""] || (context?.generation.eligible ? context.generation.available ? "Explain how the sources and related developments connect." : "Context is currently unavailable." : "Extra context is available for priority developments.")}</p>}
      {error && <p role="alert">{error}</p>}
    </details>
  </section>;
}
