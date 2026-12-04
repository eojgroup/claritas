import type { AuthUser, BillingAccessState } from "../lib/api";

type PaywallPageProps = {
  user: AuthUser;
  onManageAccount: () => void;
  billing?: BillingAccessState | null;
  onRefresh: () => void;
  onSignOut: () => void;
  refreshing: boolean;
  signingOut: boolean;
};

function reasonLabel(reason: BillingAccessState["reason"]): string {
  if (reason === "no_subscription") return "No active license";
  if (reason === "subscription_expired") return "License expired";
  if (reason === "subscription_inactive") return "License inactive";
  if (reason === "trialing_subscription") return "Trial access";
  if (reason === "grace_period") return "Grace period";
  if (reason === "active_subscription") return "Active license";
  if (reason === "admin_override") return "Admin override";
  return "Access managed per account";
}

export default function PaywallPage({
  user,
  onManageAccount,
  billing,
  onRefresh,
  onSignOut,
  refreshing,
  signingOut,
}: PaywallPageProps) {
  const subscription = billing?.subscription;
  const checkoutURL = secureBillingURL(billing?.checkout_url);
  const portalURL = secureBillingURL(billing?.portal_url);

  return (
    <div className="min-h-screen bg-[color:var(--shell-bg)] text-[color:var(--shell-ink)]">
      <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="rounded-3xl border border-[color:var(--shell-border)] bg-[color:var(--shell-surface)] p-6 shadow-sm sm:p-8">
          <div className="rounded-2xl bg-gradient-to-br from-[#0c1e2b] to-[#14382b] p-5 text-[#f1e8d7] sm:p-6">
          <div className="text-xs uppercase tracking-[0.22em] text-[#a9c1ad]">
            Your Claritas account
          </div>
          <h1
            className="mt-3 text-3xl font-semibold"
            style={{ fontFamily: "var(--font-display)" }}
          >
            Activate access to Claritas
          </h1>
          <p className="mt-3 text-sm leading-6 text-[#d3d5c7]">One account, across your devices. Access is assigned to your account by a Claritas administrator.</p>
          </div>
          <p className="mt-3 text-sm text-[color:var(--shell-muted)]">
            Signed in as {user.email ?? user.display_name ?? `user #${user.id}`}. A license assigned to this account gives access to developments, podcasts, transport, markets and imagery.
          </p>

          <ul className="mt-5 grid gap-3 text-sm sm:grid-cols-2">
            {["World map & country insights", "News, podcasts & daily briefings", "Transport & market context", "Event imagery & evidence"].map((feature) => (
              <li key={feature} className="rounded-xl bg-[color:var(--shell-bg)] px-4 py-3">{feature}</li>
            ))}
          </ul>

          <div className="mt-5 rounded-2xl border border-[color:var(--shell-border)] bg-[color:var(--shell-bg)] p-4 text-sm">
            <div className="font-semibold text-[color:var(--shell-ink)]">{billing ? reasonLabel(billing.reason) : "License status unavailable"}</div>
            <div className="mt-1 text-[color:var(--shell-muted)]">
              {subscription
                ? `Plan: ${subscription.plan.name} (${subscription.plan.code}) · License: ${subscription.status}`
                : billing ? "An administrator assigns a license to this account. Signing in does not activate a license." : "Refresh access to check this account’s license. Your account is still signed in."}
            </div>
            {subscription?.current_period_end && (
              <div className="mt-1 text-[color:var(--shell-muted)]">
                Period end: {new Date(subscription.current_period_end).toLocaleString()}
              </div>
            )}
          </div>

          <div className="mt-6 flex flex-wrap gap-2">
            <button type="button" onClick={onManageAccount} className="rounded-full border border-[var(--shell-border)] px-4 py-2 text-sm">Manage account & sign-ins</button>
            {checkoutURL ? (
              <a
                href={checkoutURL}
                className="inline-flex items-center rounded-full border border-[color:var(--shell-strong)] bg-[color:var(--shell-strong)] px-4 py-2 text-xs font-semibold uppercase tracking-[0.18em] text-[color:var(--shell-on-strong)]"
              >
                Subscribe now
              </a>
            ) : (
              billing && <p className="w-full text-sm text-[color:var(--shell-muted)]">Ask your Claritas administrator to assign or renew a license for this account, then refresh access.</p>
            )}
            {portalURL && (
              <a
                href={portalURL}
                className="inline-flex items-center rounded-full border border-[color:var(--shell-border)] bg-[color:var(--shell-surface)] px-4 py-2 text-xs font-semibold uppercase tracking-[0.18em] text-[color:var(--shell-ink)]"
              >
                Manage billing
              </a>
            )}
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              className="inline-flex items-center rounded-full border border-[color:var(--shell-border)] bg-[color:var(--shell-surface)] px-4 py-2 text-xs font-semibold uppercase tracking-[0.18em] text-[color:var(--shell-ink)] disabled:opacity-50"
            >
              {refreshing ? "Checking…" : "Refresh access"}
            </button>
            <button
              type="button"
              onClick={onSignOut}
              disabled={signingOut}
              className="inline-flex items-center rounded-full border border-[color:var(--shell-border)] bg-[color:var(--shell-surface)] px-4 py-2 text-xs font-semibold uppercase tracking-[0.18em] text-[color:var(--shell-muted)] disabled:opacity-50"
            >
              {signingOut ? "Signing out…" : "Sign out"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function secureBillingURL(value?: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.toString() : null;
  } catch { return null; }
}
