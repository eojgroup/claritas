import { useEffect, useState } from "react";
import { MessageCircle, RefreshCw, Settings2 } from "lucide-react";
import { fetchSocialSignals, fetchSocialSubscriptions, saveSocialSubscriptions, type SocialSignal, type SocialSubscriptions } from "../lib/socialApi";
import SatelliteImage from "./SatelliteImage";
import ModalSurface from "./ModalSurface";

const button = "min-h-11 rounded-full border border-[var(--shell-border)] px-4 py-2 text-sm disabled:opacity-50";

export function SocialSubscriptionsPanel({ onSaved }: { onSaved?: () => void }) {
  const [preferences, setPreferences] = useState<SocialSubscriptions | null>(null);
  const [draft, setDraft] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    setError(null);
    void fetchSocialSubscriptions().then(value => {
      if (active) { setPreferences(value); setDraft(value.accounts.filter(a => a.subscribed).map(a => a.account_id)); }
    }).catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [revision]);
  const unchanged = preferences?.accounts.every(a => a.subscribed === draft.includes(a.account_id));
  const save = async () => {
    setBusy(true); setError(null); setSaved(false);
    try { setPreferences(await saveSocialSubscriptions(draft)); setSaved(true); onSaved?.(); }
    catch (e) { setError(e instanceof Error ? e.message : "Unable to save subscriptions"); }
    finally { setBusy(false); }
  };
  return <section id="profile-social" className="space-y-4 rounded-2xl border border-[var(--shell-border)] bg-[var(--shell-surface)] p-5">
    <h2 className="text-lg font-semibold">Bluesky subscriptions</h2>
    <p className="text-sm text-[var(--shell-muted)]">Choose the publisher accounts in your overview feed. Saved choices sync across your devices.</p>
    {error && <p role="alert" className="text-sm">{error} {!preferences && <button className={button} onClick={() => setRevision(v => v + 1)}>Retry</button>}</p>}
    {!preferences && !error && <p role="status">Loading accounts…</p>}
    {preferences?.accounts.map(account => <label key={account.account_id} className="flex min-h-14 cursor-pointer items-center gap-3">
      <input type="checkbox" className="h-5 w-5 shrink-0" checked={draft.includes(account.account_id)} disabled={busy}
        onChange={event => { setSaved(false); setDraft(ids => event.target.checked ? [...ids, account.account_id] : ids.filter(id => id !== account.account_id)); }} />
      <span className="min-w-0"><strong className="block text-sm">{account.display_name}</strong><span className="break-all text-sm text-[var(--shell-muted)]">@{account.handle}</span></span>
    </label>)}
    <p className="text-sm text-[var(--shell-muted)]">These choices filter your Bluesky feed. Developments still include reporting from all sources.</p>
    {preferences && <button className={button} disabled={busy || unchanged} onClick={() => void save()}>{busy ? "Saving…" : "Save subscriptions"}</button>}
    {saved && <p role="status" className="text-sm">Subscriptions saved</p>}
  </section>;
}

export default function BlueskyFeed({ country, hours, query, compact = false, onOpen }: {
  country: string | null; hours: number; query?: string; compact?: boolean; onOpen?: () => void;
}) {
  const [posts, setPosts] = useState<SocialSignal[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [settings, setSettings] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setPosts([]); setError(null);
    void fetchSocialSignals({ platform: "bluesky", following: true, country: country || undefined, hours, q: query, limit: compact ? 3 : 50 }, controller.signal)
      .then(value => { if (!controller.signal.aborted) setPosts(value.items); })
      .catch(e => { if (!controller.signal.aborted) setError(e.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [country, hours, query, compact, revision]);
  return <section className="space-y-4 rounded-2xl border border-[var(--shell-border)] bg-[var(--shell-surface)] p-4" aria-label="Bluesky posts">
    <header className="flex flex-wrap items-center justify-between gap-2"><h2 className="flex items-center gap-2 text-lg font-semibold"><MessageCircle size={18} />Bluesky · Following</h2><div className="flex"><button className="grid h-11 w-11 place-items-center rounded-full disabled:opacity-50" aria-label="Refresh Bluesky posts" disabled={loading} onClick={() => setRevision(v => v + 1)}><RefreshCw size={18} /></button><button className="grid h-11 w-11 place-items-center rounded-full" aria-label="Choose Bluesky accounts" onClick={() => setSettings(true)}><Settings2 size={18} /></button></div></header>
    <p className="text-sm text-[var(--shell-muted)]">Latest publisher posts · Past {hours === 24 ? "24 hours" : hours === 72 ? "3 days" : "7 days"}{country ? ` · ${country}` : ""}</p>
    {loading ? <p role="status">Loading Bluesky posts…</p> : error ? <div role="alert"><p>{error}</p><button className={button} onClick={() => setRevision(v => v + 1)}>Retry posts</button></div> : !posts.length ? <p className="text-sm text-[var(--shell-muted)]">No posts from your subscribed accounts in this scope. Choose accounts or broaden the country and time selection.</p> : <>
      <div className="divide-y divide-[var(--shell-border)]">{posts.map(post => <article key={post.id} className="space-y-3 py-4 first:pt-0">
        <header className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><h3 className="font-semibold">{post.posted_by.display_name || post.responsible_party.name}</h3><p className="break-all text-sm text-[var(--shell-muted)]">{post.posted_by.handle ? `@${post.posted_by.handle.replace(/^@/, "")}` : post.posted_by.account_id}</p></div><time dateTime={post.posted_at} className="text-sm text-[var(--shell-muted)]">{new Date(post.posted_at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</time></header>
        <p className={`whitespace-pre-wrap break-words text-sm leading-6 ${compact ? "line-clamp-4" : ""}`}>{post.text}</p>
        {post.images?.[0] && <SatelliteImage sources={[post.images[0].preview_url]} alt={post.images[0].alt_text || `Image posted by ${post.posted_by.display_name || post.responsible_party.name}`} className="max-h-60 w-full rounded-xl object-cover" />}
        <footer className="flex items-center justify-between gap-3 text-sm"><span className="text-[var(--shell-muted)]">Publisher reporting</span><a className="inline-flex min-h-11 items-center underline" href={post.url} target="_blank" rel="noreferrer">Open post</a></footer>
      </article>)}</div><p className="text-sm text-[var(--shell-muted)]">Attributed reporting; not independent confirmation.</p>
    </>}
    {compact && onOpen && <button className={button} onClick={onOpen}>More on Bluesky</button>}
    {settings && <ModalSurface label="Bluesky subscriptions" className="situation-map-overlay" surfaceClassName="bluesky-settings" onClose={() => setSettings(false)}><div className="p-4"><div className="mb-3 flex justify-end"><button className={button} onClick={() => setSettings(false)}>Done</button></div><SocialSubscriptionsPanel onSaved={() => setRevision(v => v + 1)} /></div></ModalSurface>}
  </section>;
}
