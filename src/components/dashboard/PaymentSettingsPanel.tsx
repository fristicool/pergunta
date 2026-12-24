'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  Check,
  Copy,
  CreditCard,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import type { WorkspacePaymentKeyStatus, WorkspaceRecord } from '@/lib/types';

interface PaymentSettingsPanelProps {
  initialWorkspaces: WorkspaceRecord[];
}

function StatusPill({
  configured,
  mode,
  envFallback,
}: {
  configured: boolean;
  mode: 'live' | 'test' | 'unknown' | null;
  envFallback: boolean;
}) {
  if (configured) {
    const modeLabel =
      mode === 'live' ? ' · Live' : mode === 'test' ? ' · Test' : '';
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-[#B7E0D2] bg-[#EDF7F3] px-2.5 py-0.5 text-[11px] font-medium text-[#0F766E]">
        <Check className="h-3 w-3" />
        Connected{modeLabel}
      </span>
    );
  }
  if (envFallback) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-[#DFDFDE] bg-[#F5F5F4] px-2.5 py-0.5 text-[11px] font-medium text-[#57554E]">
        Server env fallback
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full border border-[#EBE9E4] bg-[#FAF9F7] px-2.5 py-0.5 text-[11px] font-medium text-[#787774]">
      Not connected
    </span>
  );
}

export function PaymentSettingsPanel({
  initialWorkspaces,
}: PaymentSettingsPanelProps) {
  const [selectedId, setSelectedId] = useState<string>(
    initialWorkspaces[0]?.id ?? ''
  );
  const [status, setStatus] = useState<WorkspacePaymentKeyStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [mollieKeyInput, setMollieKeyInput] = useState('');
  const [showMollieKey, setShowMollieKey] = useState(false);
  const [savingMollie, setSavingMollie] = useState(false);

  const [stripeKeyInput, setStripeKeyInput] = useState('');
  const [showStripeKey, setShowStripeKey] = useState(false);
  const [stripeWebhookInput, setStripeWebhookInput] = useState('');
  const [showStripeWebhook, setShowStripeWebhook] = useState(false);
  const [savingStripe, setSavingStripe] = useState(false);

  const [webhookOrigin, setWebhookOrigin] = useState('https://pergunta.eu');
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location?.origin) {
      setWebhookOrigin(window.location.origin);
    }
  }, []);

  const stripeWebhookUrl = `${webhookOrigin}/api/payments/webhook/stripe`;

  const activeWorkspace =
    initialWorkspaces.find((w) => w.id === selectedId) ??
    initialWorkspaces[0] ??
    null;

  const loadStatus = useCallback(async (workspaceId: string) => {
    if (!workspaceId) return;
    setLoading(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(`/api/workspaces/${workspaceId}/payments`, {
        cache: 'no-store',
      });
      const data = (await res.json().catch(() => ({}))) as Partial<
        WorkspacePaymentKeyStatus & { error: string }
      >;
      if (!res.ok) {
        setError(
          data.error || `Failed to load payment settings (HTTP ${res.status})`
        );
        setStatus(null);
      } else {
        setStatus(data as WorkspacePaymentKeyStatus);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeWorkspace?.id) {
      void loadStatus(activeWorkspace.id);
    }
  }, [activeWorkspace?.id, loadStatus]);

  const updateKeys = async (
    payload: {
      mollieApiKey?: string | null;
      stripeSecretKey?: string | null;
      stripeWebhookSecret?: string | null;
    },
    successLabel: string
  ): Promise<boolean> => {
    if (!activeWorkspace) return false;
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(
        `/api/workspaces/${activeWorkspace.id}/payments`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }
      );
      const data = (await res.json().catch(() => ({}))) as Partial<
        WorkspacePaymentKeyStatus & { error: string }
      >;
      if (!res.ok) {
        setError(data.error || `Failed to save payment keys (HTTP ${res.status})`);
        return false;
      }
      setStatus(data as WorkspacePaymentKeyStatus);
      setSuccessMsg(successLabel);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error');
      return false;
    }
  };

  const handleSaveMollie = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = mollieKeyInput.trim();
    if (!trimmed || savingMollie) return;
    setSavingMollie(true);
    try {
      const ok = await updateKeys(
        { mollieApiKey: trimmed },
        'Mollie API key saved and encrypted.'
      );
      if (ok) {
        setMollieKeyInput('');
        setShowMollieKey(false);
      }
    } finally {
      setSavingMollie(false);
    }
  };

  const handleDisconnectMollie = async () => {
    if (savingMollie) return;
    setSavingMollie(true);
    try {
      await updateKeys(
        { mollieApiKey: null },
        'Mollie API key removed from this workspace.'
      );
    } finally {
      setSavingMollie(false);
    }
  };

  const handleSaveStripe = async (e: React.FormEvent) => {
    e.preventDefault();
    const keyTrimmed = stripeKeyInput.trim();
    const hookTrimmed = stripeWebhookInput.trim();
    if ((!keyTrimmed && !hookTrimmed) || savingStripe) return;
    setSavingStripe(true);
    try {
      const payload: {
        stripeSecretKey?: string;
        stripeWebhookSecret?: string;
      } = {};
      if (keyTrimmed) payload.stripeSecretKey = keyTrimmed;
      if (hookTrimmed) payload.stripeWebhookSecret = hookTrimmed;
      const ok = await updateKeys(
        payload,
        'Stripe keys saved and encrypted.'
      );
      if (ok) {
        setStripeKeyInput('');
        setStripeWebhookInput('');
        setShowStripeKey(false);
        setShowStripeWebhook(false);
      }
    } finally {
      setSavingStripe(false);
    }
  };

  const handleDisconnectStripe = async () => {
    if (savingStripe) return;
    setSavingStripe(true);
    try {
      await updateKeys(
        { stripeSecretKey: null, stripeWebhookSecret: null },
        'Stripe keys removed from this workspace.'
      );
    } finally {
      setSavingStripe(false);
    }
  };

  const handleCopyWebhook = async () => {
    try {
      await navigator.clipboard.writeText(stripeWebhookUrl);
      setCopiedWebhook(true);
      setTimeout(() => setCopiedWebhook(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const canManage = status?.canManage ?? false;

  return (
    <div className="mx-auto max-w-[880px] px-6 py-10 sm:px-8">
      <header className="flex flex-wrap items-baseline justify-between gap-4 border-b border-[#EFEFEE] pb-5">
        <div>
          <h1 className="text-[24px] font-bold leading-tight tracking-[-0.025em] text-[#37352F]">
            Payments
          </h1>
          <p className="mt-1 text-[13px] text-[#787774]">
            Connect your own Mollie or Stripe account once. Every payment form in
            this workspace inherits these keys (0% extra fee from Pergunta).
          </p>
        </div>

        {initialWorkspaces.length > 1 && (
          <div className="flex items-center gap-2">
            <label
              htmlFor="payments-workspace-select"
              className="text-[12px] text-[#787774]"
            >
              Workspace
            </label>
            <select
              id="payments-workspace-select"
              value={activeWorkspace?.id ?? ''}
              onChange={(e) => setSelectedId(e.target.value)}
              className="rounded-md border border-[#DFDFDE] bg-white px-2.5 py-1.5 text-[12.5px] font-medium text-[#37352F] focus:border-[#37352F] focus:outline-none"
            >
              {initialWorkspaces.map((ws) => (
                <option key={ws.id} value={ws.id}>
                  {ws.name} ({ws.role})
                </option>
              ))}
            </select>
          </div>
        )}
      </header>

      {error && (
        <div className="mt-5 flex items-center gap-2 rounded-md border border-[#F5C2C2] bg-[#FDF2F2] px-3.5 py-2.5 text-[13px] text-[#D44C47]">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {successMsg && (
        <div className="mt-5 flex items-center gap-2 rounded-md border border-[#B7E0D2] bg-[#EDF7F3] px-3.5 py-2.5 text-[13px] text-[#0F766E]">
          <Check className="h-4 w-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {!activeWorkspace ? (
        <div className="mt-8 rounded-lg border border-dashed border-[#DFDFDE] bg-[#FAF9F7] px-6 py-12 text-center">
          <CreditCard className="mx-auto h-6 w-6 text-[#9B9A97]" />
          <p className="mt-2 text-[13px] text-[#787774]">
            No workspace found yet. Create a workspace in Team settings to store
            payment keys.
          </p>
        </div>
      ) : loading ? (
        <div className="mt-10 flex items-center justify-center gap-2 py-12 text-[13px] text-[#787774]">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>Loading payment settings…</span>
        </div>
      ) : (
        <div className="mt-6 space-y-5">
          {!canManage && status && (
            <div className="flex items-center gap-2.5 rounded-lg border border-[#EBE9E4] bg-[#FAF9F7] px-4 py-3 text-[12.5px] text-[#6F6D66]">
              <Lock className="h-4 w-4 shrink-0 text-[#9B9A97]" />
              <span>
                You have the <strong>Editor</strong> role in{' '}
                <strong>{status.workspaceName}</strong>. Only Admins or
                Developers can view or update payment API keys.
              </span>
            </div>
          )}

          {/* Security callout */}
          <div className="flex items-start gap-2.5 rounded-lg border border-[#EBEBEA] bg-[#FBFBFB] px-4 py-3 text-[12.5px] text-[#57554E]">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#0F766E]" />
            <div>
              Keys are encrypted at rest with AES-256-GCM, never sent to browsers
              or JSON exports, and can still be overridden per form inside{' '}
              <span className="font-mono text-[11.5px] text-[#37352F]">
                &lt;/&gt; Scripts → Secrets &amp; Domains
              </span>
              .
            </div>
          </div>

          {status?.multiTenant && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#F9CFC4] bg-[#FEF3F0] px-4 py-3 text-[12.5px] text-[#7A271A]">
              <div>
                <strong>Test checkouts are free on Free Cloud.</strong> Connect
                a Mollie test key (
                <code className="font-mono text-[11.5px]">test_...</code>) or
                Stripe test key (
                <code className="font-mono text-[11.5px]">sk_test_...</code>)
                to run full test checkouts and download EU VAT PDF invoices at
                €0. Live keys (
                <code className="font-mono text-[11.5px]">live_...</code> /{' '}
                <code className="font-mono text-[11.5px]">sk_live_...</code>)
                unlock automatically on Pro (€29/mo).
              </div>
              <Link
                href="/dashboard?view=billing&plan=pro"
                className="shrink-0 font-medium text-[#E04826] hover:underline"
              >
                Upgrade to Pro →
              </Link>
            </div>
          )}

          {/* Mollie Card */}
          <section className="rounded-xl border border-[#EBEBEA] bg-white p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-[15px] font-semibold text-[#37352F]">
                    Mollie
                  </h2>
                  <span className="rounded bg-[#FEF3F0] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#E04826]">
                    EU
                  </span>
                </div>
                <p className="mt-0.5 text-[12.5px] text-[#787774]">
                  iDEAL, Bancontact, SEPA, and cards. Checkout webhook URLs are
                  attached automatically per payment.
                </p>
              </div>
              {status && (
                <StatusPill
                  configured={status.mollie.configured}
                  mode={status.mollie.mode}
                  envFallback={status.envFallback.mollie}
                />
              )}
            </div>

            {status?.mollie.configured && status.mollie.hint && (
              <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#EBEBEA] bg-[#FBFBFB] px-3 py-2 text-[12px]">
                <span className="text-[#787774]">
                  Stored key:{' '}
                  <code className="font-mono text-[#37352F]">
                    {status.mollie.hint}
                  </code>
                </span>
                {canManage && (
                  <button
                    type="button"
                    onClick={handleDisconnectMollie}
                    disabled={savingMollie}
                    className="cursor-pointer text-[12px] font-medium text-[#D44C47] hover:underline disabled:opacity-50"
                  >
                    Disconnect
                  </button>
                )}
              </div>
            )}

            {canManage && (
              <form
                onSubmit={handleSaveMollie}
                className="mt-4 flex flex-col gap-2.5 sm:flex-row sm:items-end"
              >
                <div className="min-w-0 flex-1">
                  <label
                    htmlFor="workspace-mollie-key"
                    className="block text-[12px] font-medium text-[#37352F]"
                  >
                    {status?.mollie.configured
                      ? 'Replace Mollie API key'
                      : 'Mollie API key'}
                  </label>
                  <div className="relative mt-1">
                    <input
                      id="workspace-mollie-key"
                      type={showMollieKey ? 'text' : 'password'}
                      autoComplete="off"
                      value={mollieKeyInput}
                      onChange={(e) => setMollieKeyInput(e.target.value)}
                      placeholder="live_... or test_..."
                      className="w-full rounded-md border border-[#DFDFDE] bg-white py-2 pl-3 pr-9 font-mono text-[12.5px] text-[#37352F] placeholder:text-[#9B9A97] focus:border-[#37352F] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowMollieKey((prev) => !prev)}
                      aria-label={
                        showMollieKey
                          ? 'Hide Mollie API key'
                          : 'Show Mollie API key'
                      }
                      className="absolute inset-y-0 right-0 flex w-9 cursor-pointer items-center justify-center text-[#9B9A97] hover:text-[#37352F]"
                    >
                      {showMollieKey ? (
                        <EyeOff className="h-3.5 w-3.5" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={!mollieKeyInput.trim() || savingMollie}
                  className="inline-flex h-[38px] shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-md bg-[#191919] px-4 text-[12.5px] font-medium text-white transition-colors hover:bg-[#2F2F2F] disabled:opacity-50"
                >
                  {savingMollie && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  Save Mollie key
                </button>
              </form>
            )}
          </section>

          {/* Stripe Card */}
          <section className="rounded-xl border border-[#EBEBEA] bg-white p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-semibold text-[#37352F]">
                  Stripe Checkout
                </h2>
                <p className="mt-0.5 text-[12.5px] text-[#787774]">
                  Hosted Stripe Checkout sessions with verified webhook
                  confirmation.
                </p>
              </div>
              {status && (
                <StatusPill
                  configured={status.stripe.configured}
                  mode={status.stripe.mode}
                  envFallback={status.envFallback.stripe}
                />
              )}
            </div>

            {status &&
              (status.stripe.configured || status.stripe.webhookConfigured) && (
                <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#EBEBEA] bg-[#FBFBFB] px-3 py-2 text-[12px]">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[#787774]">
                    {status.stripe.hint && (
                      <span>
                        Secret:{' '}
                        <code className="font-mono text-[#37352F]">
                          {status.stripe.hint}
                        </code>
                      </span>
                    )}
                    {status.stripe.webhookHint && (
                      <span>
                        Webhook:{' '}
                        <code className="font-mono text-[#37352F]">
                          {status.stripe.webhookHint}
                        </code>
                      </span>
                    )}
                  </div>
                  {canManage && (
                    <button
                      type="button"
                      onClick={handleDisconnectStripe}
                      disabled={savingStripe}
                      className="cursor-pointer text-[12px] font-medium text-[#D44C47] hover:underline disabled:opacity-50"
                    >
                      Disconnect
                    </button>
                  )}
                </div>
              )}

            <div className="mt-3.5 rounded-md border border-[#EBE9E4] bg-[#FAF9F7] px-3 py-2">
              <div className="text-[11px] font-medium uppercase tracking-[0.04em] text-[#787774]">
                Stripe Webhook URL
              </div>
              <div className="mt-1 flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate font-mono text-[12px] text-[#37352F]">
                  {stripeWebhookUrl}
                </code>
                <button
                  type="button"
                  onClick={handleCopyWebhook}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded border border-[#DFDFDE] bg-white px-2 py-1 text-[11px] font-medium text-[#37352F] hover:bg-[#F5F5F4]"
                >
                  {copiedWebhook ? (
                    <>
                      <Check className="h-3 w-3 text-[#0F766E]" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      Copy
                    </>
                  )}
                </button>
              </div>
            </div>

            {canManage && (
              <form onSubmit={handleSaveStripe} className="mt-4 space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="workspace-stripe-key"
                      className="block text-[12px] font-medium text-[#37352F]"
                    >
                      Stripe Secret Key
                    </label>
                    <div className="relative mt-1">
                      <input
                        id="workspace-stripe-key"
                        type={showStripeKey ? 'text' : 'password'}
                        autoComplete="off"
                        value={stripeKeyInput}
                        onChange={(e) => setStripeKeyInput(e.target.value)}
                        placeholder="sk_live_... or sk_test_..."
                        className="w-full rounded-md border border-[#DFDFDE] bg-white py-2 pl-3 pr-9 font-mono text-[12.5px] text-[#37352F] placeholder:text-[#9B9A97] focus:border-[#37352F] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowStripeKey((prev) => !prev)}
                        aria-label={
                          showStripeKey
                            ? 'Hide Stripe secret key'
                            : 'Show Stripe secret key'
                        }
                        className="absolute inset-y-0 right-0 flex w-9 cursor-pointer items-center justify-center text-[#9B9A97] hover:text-[#37352F]"
                      >
                        {showStripeKey ? (
                          <EyeOff className="h-3.5 w-3.5" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label
                      htmlFor="workspace-stripe-webhook"
                      className="block text-[12px] font-medium text-[#37352F]"
                    >
                      Webhook Signing Secret
                    </label>
                    <div className="relative mt-1">
                      <input
                        id="workspace-stripe-webhook"
                        type={showStripeWebhook ? 'text' : 'password'}
                        autoComplete="off"
                        value={stripeWebhookInput}
                        onChange={(e) => setStripeWebhookInput(e.target.value)}
                        placeholder="whsec_..."
                        className="w-full rounded-md border border-[#DFDFDE] bg-white py-2 pl-3 pr-9 font-mono text-[12.5px] text-[#37352F] placeholder:text-[#9B9A97] focus:border-[#37352F] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowStripeWebhook((prev) => !prev)}
                        aria-label={
                          showStripeWebhook
                            ? 'Hide Stripe webhook secret'
                            : 'Show Stripe webhook secret'
                        }
                        className="absolute inset-y-0 right-0 flex w-9 cursor-pointer items-center justify-center text-[#9B9A97] hover:text-[#37352F]"
                      >
                        {showStripeWebhook ? (
                          <EyeOff className="h-3.5 w-3.5" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={
                      (!stripeKeyInput.trim() && !stripeWebhookInput.trim()) ||
                      savingStripe
                    }
                    className="inline-flex h-[36px] cursor-pointer items-center justify-center gap-1.5 rounded-md bg-[#191919] px-4 text-[12.5px] font-medium text-white transition-colors hover:bg-[#2F2F2F] disabled:opacity-50"
                  >
                    {savingStripe && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    )}
                    Save Stripe keys
                  </button>
                </div>
              </form>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
