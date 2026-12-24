'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CreditCard,
  ExternalLink,
  Loader2,
  Server,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type {
  WorkspaceBillingSnapshot,
  WorkspacePlan,
  WorkspaceRecord,
} from '@/lib/types';

interface BillingPanelProps {
  initialWorkspaces: WorkspaceRecord[];
  initialWorkspaceId?: string;
  billingNotice?: 'success' | 'canceled' | null;
  highlightedPlan?: WorkspacePlan | null;
}

interface BillingResponse extends WorkspaceBillingSnapshot {
  missingEnvVars?: string[];
  error?: string;
}

const PLAN_CARDS: Array<{
  id: WorkspacePlan;
  name: string;
  price: string;
  subtitle: string;
  features: string[];
}> = [
  {
    id: 'free',
    name: 'Free',
    price: '€0',
    subtitle: '250 submissions / month',
    features: [
      'Unlimited forms & 28 block types',
      'Test-mode Mollie & Stripe checkouts + PDF invoices',
      'QuickJS WASM server scripts & ctx.kv',
      'Embed SDK (/embed.js) & @pergunta/cli',
      '"Made with Pergunta" badge',
    ],
  },
  {
    id: 'pro',
    name: 'Pro',
    price: '€29',
    subtitle: '5,000 submissions / month',
    features: [
      'Live Mollie (iDEAL/Bancontact) & Stripe payments (0% fee)',
      'Auto-emailed EU VAT PDF invoices & delivery logs',
      'Remove "Made with Pergunta" badge',
      'Staging snapshots, funnel analytics & 3 workspaces',
    ],
  },
  {
    id: 'team',
    name: 'Team',
    price: '€79',
    subtitle: '25,000 submissions / month',
    features: [
      'Everything in Pro',
      'Unlimited workspaces & Ops/Dev RBAC',
      'Broken script-key warnings for editors',
      'GDPR DPA & priority support',
    ],
  },
];

function formatDate(iso: string | null): string | null {
  if (!iso) return null;
  try {
    return new Intl.DateTimeFormat('en-IE', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

export function BillingPanel({
  initialWorkspaces,
  initialWorkspaceId,
  billingNotice = null,
  highlightedPlan = null,
}: BillingPanelProps) {
  const [selectedId, setSelectedId] = useState<string>(
    (initialWorkspaceId &&
    initialWorkspaces.some((w) => w.id === initialWorkspaceId)
      ? initialWorkspaceId
      : initialWorkspaces[0]?.id) ?? ''
  );
  const [billing, setBilling] = useState<BillingResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyPlan, setBusyPlan] = useState<'pro' | 'team' | null>(null);
  const [openingPortal, setOpeningPortal] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeWorkspace =
    initialWorkspaces.find((w) => w.id === selectedId) ??
    initialWorkspaces[0] ??
    null;

  const loadBilling = useCallback(async (wsId: string) => {
    if (!wsId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/workspaces/${wsId}/billing`, {
        cache: 'no-store',
      });
      const data = (await res.json().catch(() => ({}))) as BillingResponse;
      if (!res.ok) {
        setError(data.error || `Failed to load billing (HTTP ${res.status})`);
      } else {
        setBilling(data);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeWorkspace?.id) {
      void loadBilling(activeWorkspace.id);
    }
  }, [activeWorkspace?.id, loadBilling]);

  const handleCheckout = async (plan: 'pro' | 'team') => {
    if (!activeWorkspace || busyPlan) return;
    setBusyPlan(plan);
    setError(null);
    try {
      const res = await fetch(
        `/api/workspaces/${activeWorkspace.id}/billing/checkout`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ plan }),
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        url?: string;
        error?: string;
      };
      if (!res.ok || !data.url) {
        setError(data.error || 'Failed to start Stripe Checkout');
        return;
      }
      window.location.assign(data.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setBusyPlan(null);
    }
  };

  const handleOpenPortal = async () => {
    if (!activeWorkspace || openingPortal) return;
    setOpeningPortal(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/workspaces/${activeWorkspace.id}/billing/portal`,
        { method: 'POST' }
      );
      const data = (await res.json().catch(() => ({}))) as {
        url?: string;
        error?: string;
      };
      if (!res.ok || !data.url) {
        setError(data.error || 'Failed to open Stripe Billing Portal');
        return;
      }
      window.location.assign(data.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setOpeningPortal(false);
    }
  };

  const submissionsLimit = billing?.entitlements.monthlySubmissionsLimit ?? null;
  const submissionsUsed = billing?.usage.submissionsThisMonth ?? 0;
  const usagePct =
    submissionsLimit && submissionsLimit > 0
      ? Math.min(100, Math.round((submissionsUsed / submissionsLimit) * 100))
      : 0;
  const renewalDate = formatDate(billing?.currentPeriodEnd ?? null);

  return (
    <div className="mx-auto max-w-[880px] space-y-6 px-6 py-10 sm:px-8">
      <header className="flex flex-wrap items-baseline justify-between gap-4 border-b border-[#EFEFEE] pb-5">
        <div>
          <h1 className="inline-flex items-center gap-2 text-[24px] font-bold tracking-[-0.025em] text-[#191919]">
            <Sparkles className="h-5 w-5 text-[#E04826]" />
            Billing &amp; Plan
          </h1>
          <p className="mt-1 text-[13.5px] text-[#6F6D66]">
            Manage your workspace subscription, monthly submission usage, and
            invoices via Stripe Billing.
          </p>
        </div>

        {initialWorkspaces.length > 1 && (
          <select
            aria-label="Select workspace for billing"
            value={activeWorkspace?.id ?? ''}
            onChange={(e) => setSelectedId(e.target.value)}
            className="h-9 rounded-md border border-[#EBE9E4] bg-white px-3 text-[13px] font-medium text-[#191919] focus:border-[#E04826] focus:outline-none"
          >
            {initialWorkspaces.map((ws) => (
              <option key={ws.id} value={ws.id}>
                {ws.name} ({ws.role})
              </option>
            ))}
          </select>
        )}
      </header>

      {billingNotice === 'success' && (
        <div className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-[13px] text-emerald-800">
          <Check className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <strong>Subscription checkout complete.</strong> Your workspace plan
            activates automatically as soon as Stripe confirms the webhook
            (usually within a few seconds). Refresh if the badge hasn&apos;t
            updated yet.
          </div>
        </div>
      )}

      {billingNotice === 'canceled' && (
        <div className="flex items-start gap-2.5 rounded-lg border border-[#EBE9E4] bg-[#FAF9F7] px-4 py-3 text-[13px] text-[#55534E]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#9B9A97]" />
          <span>Checkout was canceled. No charges were made.</span>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-[13px] text-red-700">
          {error}
        </div>
      )}

      {loading && !billing ? (
        <div className="flex items-center justify-center py-12 text-[13px] text-[#6F6D66]">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          Loading billing details...
        </div>
      ) : billing ? (
        <>
          {!billing.multiTenant && (
            <div className="flex items-start gap-3 rounded-xl border border-[#EBE9E4] bg-[#FAF9F7] p-4 text-[13px] text-[#55534E]">
              <Server className="mt-0.5 h-4 w-4 shrink-0 text-[#E04826]" />
              <div>
                <strong className="text-[#191919]">
                  Self-hosted MIT mode active.
                </strong>{' '}
                All Pro &amp; Team features and unlimited monthly submissions
                are unlocked with zero license keys. Set{' '}
                <code className="rounded bg-white px-1 py-0.5 font-mono text-[12px]">
                  PERGUNTA_MULTI_TENANT=true
                </code>{' '}
                to enable Cloud plan enforcement and Stripe subscriptions.
              </div>
            </div>
          )}

          {billing.multiTenant &&
            !billing.billingConfigured &&
            billing.canManage && (
              <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-[13px] text-amber-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <strong>Stripe Billing is not configured yet.</strong> To
                  accept paid subscriptions on this deployment, set:{' '}
                  <code className="font-mono text-[12px]">
                    {(
                      billing.missingEnvVars ?? [
                        'STRIPE_BILLING_SECRET_KEY',
                        'STRIPE_BILLING_WEBHOOK_SECRET',
                        'STRIPE_PRICE_PRO_MONTHLY',
                        'STRIPE_PRICE_TEAM_MONTHLY',
                      ]
                    ).join(', ')}
                  </code>
                  . Point your Stripe webhook to{' '}
                  <code className="font-mono text-[12px]">
                    /api/billing/webhook/stripe
                  </code>
                  .
                </div>
              </div>
            )}

          {billing.multiTenant && billing.subscriptionStatus === 'past_due' && (
            <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-[13px] text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Your last subscription payment failed. Please update your
                payment method in the Billing Portal to avoid losing access to
                paid features.
              </span>
            </div>
          )}

          {/* Current plan & usage summary */}
          <section className="rounded-xl border border-[#EBE9E4] bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="text-[11.5px] font-medium uppercase tracking-wider text-[#9B9A97]">
                  {billing.workspaceName}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <span className="text-[20px] font-bold capitalize text-[#191919]">
                    {billing.multiTenant
                      ? `${billing.effectivePlan} Plan`
                      : 'Self-Hosted (Unlimited)'}
                  </span>
                  {billing.multiTenant && billing.subscriptionStatus && (
                    <span className="rounded-full bg-[#FAF9F7] px-2.5 py-0.5 font-mono text-[11px] capitalize text-[#6F6D66]">
                      {billing.subscriptionStatus.replace('_', ' ')}
                    </span>
                  )}
                </div>
                {renewalDate && billing.multiTenant && (
                  <p className="mt-1 text-[12.5px] text-[#787774]">
                    Current period ends {renewalDate}
                  </p>
                )}
              </div>

              {billing.canManage && billing.hasCustomer && (
                <button
                  type="button"
                  onClick={handleOpenPortal}
                  disabled={openingPortal}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#DCDAD3] bg-white px-3.5 text-[13px] font-medium text-[#191919] hover:bg-[#FAF9F7] disabled:opacity-50"
                >
                  {openingPortal ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CreditCard className="h-3.5 w-3.5" />
                  )}
                  Manage subscription
                  <ExternalLink className="h-3 w-3 text-[#9B9A97]" />
                </button>
              )}
            </div>

            <div className="mt-5 grid grid-cols-1 gap-4 border-t border-[#EFEFEE] pt-4 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <div className="flex items-baseline justify-between text-[12.5px]">
                  <span className="font-medium text-[#37352F]">
                    Submissions this month (UTC)
                  </span>
                  <span className="tabular-nums text-[#6F6D66]">
                    {submissionsUsed.toLocaleString()} /{' '}
                    {submissionsLimit !== null
                      ? submissionsLimit.toLocaleString()
                      : 'Unlimited'}
                  </span>
                </div>
                {submissionsLimit !== null && (
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#F3F3F1]">
                    <div
                      className={`h-full rounded-full transition-all ${
                        usagePct >= 90 ? 'bg-red-500' : 'bg-[#E04826]'
                      }`}
                      style={{ width: `${usagePct}%` }}
                    />
                  </div>
                )}
              </div>

              <div className="flex gap-6 text-[12.5px] sm:justify-end">
                <div>
                  <div className="text-[#9B9A97]">Forms</div>
                  <div className="font-semibold tabular-nums text-[#191919]">
                    {billing.usage.formsCount}
                  </div>
                </div>
                <div>
                  <div className="text-[#9B9A97]">Members</div>
                  <div className="font-semibold tabular-nums text-[#191919]">
                    {billing.usage.membersCount}
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Plan cards */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {PLAN_CARDS.map((card) => {
              const isCurrent =
                billing.multiTenant && billing.effectivePlan === card.id;
              const isHighlighted =
                highlightedPlan === card.id ||
                (!highlightedPlan && card.id === 'pro');
              const canUpgrade =
                billing.multiTenant &&
                billing.canManage &&
                billing.billingConfigured &&
                card.id !== 'free' &&
                !isCurrent;

              return (
                <div
                  key={card.id}
                  className={`flex flex-col justify-between rounded-xl border p-5 ${
                    isHighlighted
                      ? 'border-[#F9CFC4] bg-[#FAF9F7]'
                      : 'border-[#EBE9E4] bg-white'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <h2 className="text-[16px] font-semibold text-[#191919]">
                        {card.name}
                      </h2>
                      {isCurrent && (
                        <span className="rounded-full bg-[#191919] px-2 py-0.5 text-[10.5px] font-medium text-white">
                          Current
                        </span>
                      )}
                    </div>
                    <div className="mt-2 flex items-baseline gap-1">
                      <span className="text-[28px] font-bold tracking-[-0.03em] text-[#191919]">
                        {card.price}
                      </span>
                      <span className="text-[12px] text-[#787774]">/month</span>
                    </div>
                    <p className="mt-1 text-[12.5px] text-[#6F6D66]">
                      {card.subtitle}
                    </p>
                    <ul className="mt-4 space-y-2 border-t border-[#EBE9E4] pt-4 text-[12.5px] text-[#37352F]">
                      {card.features.map((feat) => (
                        <li key={feat} className="flex items-start gap-2">
                          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#E04826]" />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="mt-5">
                    {isCurrent ? (
                      <div className="flex h-9 items-center justify-center rounded-lg border border-[#EBE9E4] bg-white text-[12.5px] font-medium text-[#6F6D66]">
                        Active plan
                      </div>
                    ) : card.id === 'free' ? (
                      <div className="flex h-9 items-center justify-center rounded-lg border border-[#EBE9E4] bg-[#FAF9F7] text-[12.5px] text-[#787774]">
                        {billing.multiTenant
                          ? 'Default tier'
                          : 'Included in MIT'}
                      </div>
                    ) : canUpgrade ? (
                      <button
                        type="button"
                        onClick={() => handleCheckout(card.id as 'pro' | 'team')}
                        disabled={busyPlan !== null}
                        className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-[#191919] text-[13px] font-medium text-white hover:bg-[#2F2F2F] disabled:opacity-50"
                      >
                        {busyPlan === card.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <>
                            <span>Upgrade to {card.name}</span>
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          </>
                        )}
                      </button>
                    ) : (
                      <div className="flex h-9 items-center justify-center rounded-lg border border-[#EBE9E4] bg-[#FAF9F7] px-2 text-center text-[12px] text-[#787774]">
                        {!billing.multiTenant
                          ? 'Unlocked (Self-Hosted)'
                          : !billing.canManage
                            ? 'Admin only'
                            : 'Configure Stripe Billing'}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#EBE9E4] bg-[#FAF9F7] px-4 py-3 text-[12.5px] text-[#6F6D66]">
            <span className="inline-flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 shrink-0 text-[#0F766E]" />
              Form payment blocks (Mollie &amp; Stripe) use your own API keys
              with 0% Pergunta fee.
            </span>
            <a
              href="/dpa"
              className="font-medium text-[#E04826] hover:underline"
            >
              GDPR DPA
            </a>
          </div>
        </>
      ) : null}
    </div>
  );
}
