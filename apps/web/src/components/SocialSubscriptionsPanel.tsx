import { useEffect, useState } from "react";
import { fetchSocialSubscriptions, saveSocialSubscriptions, type SocialSubscriptions } from "../lib/socialApi";

const button = "min-h-11 rounded-full border border-[var(--shell-border)] px-4 py-2 text-sm disabled:opacity-50";

export default function SocialSubscriptionsPanel({ onSaved }: { onSaved?: () => void }) {
  const [preferences, setPreferences] = useState<SocialSubscriptions | null>(null);
  const [draft, setDraft] = useState<string[]>([]);
  const [handle, setHandle] = useState("");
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
  const addAccount = async () => {
    setBusy(true); setError(null);
    try {
      const response = await fetch("/api/me/social/sources", { method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({handle}) });
      const value = await response.json();
      if (!response.ok) throw new Error(value.error || "Unable to add account");
      setPreferences(value); setDraft(value.accounts.filter((account: SocialSubscriptions["accounts"][number]) => account.subscribed).map((account: SocialSubscriptions["accounts"][number]) => account.account_id));
      setHandle(""); onSaved?.();
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(false); }
  };
  return <section id="profile-social" className="space-y-4 rounded-2xl border border-[var(--shell-border)] bg-[var(--shell-surface)] p-5">
    <h2 className="text-lg font-semibold">Bluesky subscriptions</h2>
    <p className="text-sm text-[var(--shell-muted)]">Choose the publisher accounts in your developments. Saved choices sync across your devices.</p>
    {error && <p role="alert" className="text-sm">{error} {!preferences && <button className={button} onClick={() => setRevision(v => v + 1)}>Retry</button>}</p>}
    {!preferences && !error && <p role="status">Loading accounts…</p>}
    {preferences?.accounts.map(account => <label key={account.account_id} className="flex min-h-14 cursor-pointer items-center gap-3">
      <input type="checkbox" className="h-5 w-5 shrink-0" checked={draft.includes(account.account_id)} disabled={busy}
        onChange={event => { setSaved(false); setDraft(ids => event.target.checked ? [...ids, account.account_id] : ids.filter(id => id !== account.account_id)); }} />
      <span className="min-w-0"><strong className="block text-sm">{account.display_name}</strong><span className="break-all text-sm text-[var(--shell-muted)]">@{account.handle}</span></span>
    </label>)}
    <p className="text-sm text-[var(--shell-muted)]">Posts from these accounts appear within developments. Other reporting and observations remain included.</p>
    {preferences && <button className={button} disabled={busy || unchanged} onClick={() => void save()}>{busy ? "Saving…" : "Save subscriptions"}</button>}
    <form className="flex flex-wrap gap-2" onSubmit={event => {event.preventDefault();void addAccount();}}>
      <label className="min-w-0 flex-1 text-sm">Follow another Bluesky account<input value={handle} onChange={event => setHandle(event.target.value)} placeholder="account.bsky.social" autoCapitalize="none" autoCorrect="off" required disabled={busy} className="mt-2 block w-full rounded-lg border border-[var(--shell-border)] bg-[var(--shell-bg)] p-3" /></label>
      <button className={button} disabled={busy || !handle.trim()}>Add account</button>
    </form>
    {saved && <p role="status" className="text-sm">Subscriptions saved</p>}
  </section>;
}
