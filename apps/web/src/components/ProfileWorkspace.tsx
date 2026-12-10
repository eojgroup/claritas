import { useCallback, useEffect, useState, type ReactNode } from "react";
import SocialSubscriptionsPanel from "./SocialSubscriptionsPanel";
import { Apple, Check, ChevronRight, Link2, LogOut, ShieldCheck } from "lucide-react";
import { beginAccountConnection, fetchAccountConnections, updateAccountConnection, type AccountConnections, type AuthProvider, type AuthUser } from "../lib/api";

type Props = { user: AuthUser; providers: AuthProvider[]; onSignOut: () => void; signingOut: boolean; onRefresh: () => void; refreshing: boolean; onPolicies: () => void; onSubscriptionsSaved?: () => void; children?: ReactNode };
const label = (id: string) => id === "apple" ? "Apple" : id === "google" ? "Google" : "Microsoft";
const button = "inline-flex items-center justify-center gap-2 rounded-full border border-[var(--shell-border)] px-4 py-2 text-sm font-medium disabled:opacity-50";
const card = "rounded-2xl border border-[var(--shell-border)] bg-[var(--shell-surface)] p-5 sm:p-6";

export default function ProfileWorkspace({user, providers, onSignOut, signingOut, onRefresh, refreshing, onPolicies, onSubscriptionsSaved, children}: Props) {
  const [connections,setConnections] = useState<AccountConnections | null>(null);
  const [error,setError] = useState<string | null>(new URLSearchParams(location.search).get("auth_error"));
  const [notice,setNotice] = useState<string | null>(null);
  const [busy,setBusy] = useState<string | null>(null);
  const [removing,setRemoving] = useState<AccountConnections["identities"][number] | null>(null);
  const [section,setSection] = useState<"account" | "preferences">("account");
  const load = useCallback(async () => {try {setConnections(await fetchAccountConnections());} catch(e) {setError(e instanceof Error ? e.message : "Unable to load connected sign-ins.");}},[]);
  useEffect(() => {void load();},[load,user.id]);
  const act = async (id:string | number,action:"confirm" | "disconnect") => {
    setBusy(String(id)); setError(null); setNotice(null);
    try {await updateAccountConnection(id,action);setRemoving(null);await load();setNotice(action === "confirm" ? "Sign-in connected. You can now use either method for this account." : "Sign-in disconnected. Other device sessions have been signed out.");}
    catch(e) {setError(e instanceof Error ? e.message : "Unable to update account.");} finally {setBusy(null);}
  };
  const connect = async (provider:AuthProvider["id"]) => {
    setBusy(provider);setError(null);
    try {const response=await beginAccountConnection(provider);const url=new URL(response.start_url,location.origin);if(url.origin!==location.origin || !url.pathname.startsWith("/api/auth/"))throw Error("Unexpected verification address.");location.assign(url.toString());}
    catch(e) {setError(e instanceof Error ? e.message : "Unable to start verification.");setBusy(null);}
  };
  return <div className="mx-auto max-w-5xl space-y-5 pb-12">
    <header className="rounded-3xl bg-gradient-to-br from-[#2b2927] to-[#172B40] p-6 text-[#f1e8d7] sm:p-8">
      <div className="flex flex-wrap items-start justify-between gap-5"><div><p className="text-xs font-semibold uppercase tracking-[.22em] text-[#A6B9CB]">Your Claritas</p><h1 className="mt-3 text-3xl font-semibold">{user.display_name || "Your account"}</h1><p className="mt-2 break-all text-sm text-[#d3d5c7]">{user.email || "Email not shared"}</p></div><ShieldCheck className="h-9 w-9 text-[#dca16a]" aria-hidden="true" /></div>
      <div className="mt-6 flex flex-wrap items-center gap-3 text-sm"><span className="rounded-full border border-white/20 px-3 py-1">{user.billing?.has_access ? "Access active" : "Account ready · access pending"}</span><span className="text-[#d3d5c7]">One account, across your devices</span></div>
    </header>
    <nav aria-label="Profile sections" className="flex gap-2">{([['account','Account & sign-in'],['preferences','Briefing & preferences']] as const).map(([id,title])=><button type="button" key={id} onClick={()=>setSection(id)} aria-pressed={section===id} className={`${button} ${section===id ? 'bg-[var(--shell-strong)] text-[var(--shell-on-strong)]' : ''}`}>{title}</button>)}</nav>
    {error && <div role="alert" className={`${card} text-sm`}>{error} <button type="button" className="ml-2 underline" onClick={()=>{setError(null);void load();}}>Retry</button></div>}
    {notice && <p role="status" className={`${card} text-sm`}>{notice}</p>}
    {section === "account" ? <>
      <section className={card} id="profile-identity"><div className="flex items-center gap-2"><Link2 className="h-5 w-5"/><h2 className="text-lg font-semibold">Connected sign-ins</h2></div><p className="mt-2 text-sm text-[var(--shell-muted)]">Use Google or Apple to open this same account. Connecting requires fresh verification and your confirmation.</p>
        {!connections ? <p className="mt-5 text-sm" role="status">Loading your sign-ins…</p> : <div className="mt-5 divide-y divide-[var(--shell-border)]">{[...providers, ...connections.identities.filter(i=>!providers.some(p=>p.id===i.provider)).map(i=>({id:i.provider,enabled:false}))].filter(p=>p.enabled || connections.identities.some(i=>i.provider===p.id)).map(provider=>{
          const identities=connections.identities.filter(i=>i.provider===provider.id);
          return <div key={provider.id} className="flex flex-wrap items-center justify-between gap-3 py-4"><div className="flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-xl bg-[var(--shell-bg)]">{provider.id==='apple'?<Apple className="h-5 w-5"/>:<span className="text-lg font-semibold">{label(provider.id).slice(0,1)}</span>}</span><div><h3 className="font-semibold">{label(provider.id)}</h3>{identities.length ? identities.map(identity=><p key={identity.id} className="mt-1 break-all text-sm text-[var(--shell-muted)]">{identity.email || identity.name || "Connected account"}{identity.email?.endsWith('@privaterelay.appleid.com') ? ' · Hide My Email' : ''}</p>) : <p className="mt-1 text-sm text-[var(--shell-muted)]">Not connected to this account</p>}</div></div><div className="flex flex-wrap items-center gap-2">{identities.length ? <><span className="flex items-center gap-1 text-sm"><Check className="h-4 w-4"/>Connected</span>{identities.map(identity=><button type="button" key={identity.id} className={button} disabled={!!busy || connections.identities.length<2} onClick={()=>setRemoving(identity)} aria-label={`Disconnect ${label(provider.id)}`}>Disconnect</button>)}</> : <button type="button" className={button} disabled={!!busy} onClick={()=>void connect(provider.id)}>{busy===provider.id?'Opening…':'Connect'}<ChevronRight className="h-4 w-4"/></button>}</div></div>;
        })}</div>}
        <p className="mt-3 text-xs text-[var(--shell-muted)]">Keep at least one sign-in connected. Apple may share a private relay address; your license stays with your Claritas account.</p>
      </section>
      {connections?.reviews.map(review=><section key={review.id} className={`${card} border-[var(--shell-strong)]`} aria-label="Review sign-in connection"><h2 className="text-lg font-semibold">Connect {label(review.provider)}?</h2><p className="mt-2 break-all text-sm">{review.email || 'Verified provider account'}</p><p className="mt-3 text-sm text-[var(--shell-muted)]">{review.message}</p>{review.can_connect && <button type="button" className={`${button} mt-4 bg-[var(--shell-strong)] text-[var(--shell-on-strong)]`} disabled={!!busy} onClick={()=>void act(review.id,'confirm')}>{busy===review.id?'Connecting…':'Confirm connection'}</button>}</section>)}
      {removing && <section className={card} role="alert"><h2 className="font-semibold">Disconnect {label(removing.provider)}?</h2><p className="mt-2 text-sm text-[var(--shell-muted)]">You will use your remaining method to sign in. Other device sessions will be signed out.</p><div className="mt-4 flex gap-2"><button className={button} disabled={!!busy} onClick={()=>void act(removing.id,'disconnect')}>Confirm disconnect</button><button className={button} onClick={()=>setRemoving(null)}>Cancel</button></div></section>}
      <div className="grid gap-5 md:grid-cols-2"><section className={card}><h2 className="text-lg font-semibold">Access & license</h2><p className="mt-2 text-sm text-[var(--shell-muted)]">{user.billing?.has_access ? 'Your current access is available whichever connected method you use.' : 'Your account is ready. Ask your administrator to assign a license to this account.'}</p><button className={`${button} mt-4`} disabled={refreshing} onClick={onRefresh}>{refreshing?'Checking…':'Refresh access'}</button></section><section className={card}><h2 className="text-lg font-semibold">Session & privacy</h2><p className="mt-2 text-sm text-[var(--shell-muted)]">To use a different Claritas account, sign out here first.</p><div className="mt-4 flex flex-wrap gap-2"><button className={button} disabled={signingOut} onClick={onSignOut}><LogOut className="h-4 w-4"/>{signingOut?'Signing out…':'Sign out / switch account'}</button><button className={button} onClick={onPolicies}>Privacy & policies</button></div></section></div>
    </> : <><SocialSubscriptionsPanel key={user.id} onSaved={onSubscriptionsSaved} />{children}</>}
  </div>;
}
