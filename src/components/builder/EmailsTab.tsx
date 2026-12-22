'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  Mail,
  RefreshCw,
  RotateCcw,
  Save,
  XCircle,
} from 'lucide-react';
import type {
  Block,
  EmailDeliveryRecord,
  EmailProviderName,
  EmailRuleConfig,
  FormEmailConfig,
} from '@/lib/types';

interface EmailsTabProps {
  formId: string;
  title: string;
  blocks: Block[];
  emailConfig: FormEmailConfig;
  onEmailConfigChange: (next: FormEmailConfig) => void;
  onSave: () => Promise<unknown>;
  isSaving?: boolean;
}

const DEFAULT_OWNER_RULE: EmailRuleConfig = {
  enabled: false,
  to: '',
  subject: 'New submission: {{ form.title }}',
  body: 'A new response was submitted for {{ form.title }}.\n\nReference: {{ result.referenceCode }}\nEmail: {{ values.email }}',
  replyTo: '{{ values.email }}',
};

const DEFAULT_RECEIPT_RULE: EmailRuleConfig = {
  enabled: false,
  to: '{{ values.email }}',
  subject: 'Confirmation — {{ form.title }}',
  body: 'Thanks for your submission!\n\nReference code: {{ result.referenceCode }}\nTotal: {{ result.total }}\n\nWe will follow up shortly.',
};

function formatShortDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function EmailDeliveriesPanel({ formId }: { formId: string }) {
  const [deliveries, setDeliveries] = useState<EmailDeliveryRecord[]>([]);
  const [configuredProvider, setConfiguredProvider] = useState<string>('none');
  const [loading, setLoading] = useState(true);
  const [replayingId, setReplayingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadDeliveries = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/forms/${formId}/emails`, {
        cache: 'no-store',
      });
      const data = (await res.json().catch(() => ({}))) as {
        deliveries?: EmailDeliveryRecord[];
        configuredProvider?: string;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || `Failed to load email logs (HTTP ${res.status})`);
      } else {
        setDeliveries(Array.isArray(data.deliveries) ? data.deliveries : []);
        setConfiguredProvider(data.configuredProvider ?? 'none');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setLoading(false);
    }
  }, [formId]);

  useEffect(() => {
    void loadDeliveries();
  }, [loadDeliveries]);

  const handleRetry = async (deliveryId: string) => {
    setReplayingId(deliveryId);
    setError(null);
    try {
      const res = await fetch(
        `/api/forms/${formId}/emails/${deliveryId}/replay`,
        { method: 'POST' }
      );
      const data = (await res.json().catch(() => ({}))) as {
        delivery?: EmailDeliveryRecord;
        error?: string;
      };
      if (!res.ok || !data.delivery) {
        setError(data.error || `Retry failed (HTTP ${res.status})`);
      } else {
        setDeliveries((prev) => [data.delivery!, ...prev]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setReplayingId(null);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[12px] text-[#6F6D66]">
          <span>Active provider:</span>
          <span
            className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-medium ${
              configuredProvider === 'none'
                ? 'bg-amber-50 text-amber-700'
                : 'bg-emerald-50 text-emerald-700'
            }`}
          >
            {configuredProvider === 'none'
              ? 'Not configured'
              : configuredProvider}
          </span>
        </div>
        <button
          type="button"
          onClick={() => void loadDeliveries()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-md border border-[#EBE9E4] bg-white px-2.5 py-1 text-[12px] font-medium text-[#191919] hover:bg-[#FAF9F7] disabled:opacity-50"
        >
          <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-700">
          {error}
        </div>
      )}

      {loading && deliveries.length === 0 ? (
        <div className="flex items-center justify-center rounded-xl border border-[#EBE9E4] bg-white py-10 text-[13px] text-[#6F6D66]">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          Loading email deliveries...
        </div>
      ) : deliveries.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#D3D0C8] bg-white px-6 py-10 text-center text-[13px] text-[#6F6D66]">
          No emails sent yet. Enable a notification rule above and submit the
          form to see delivery logs here.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#EBE9E4] bg-white">
          <table className="w-full min-w-[600px] border-collapse text-left text-[12.5px]">
            <thead>
              <tr className="border-b border-[#EBE9E4] bg-[#FAF9F7] text-[11.5px] font-medium text-[#6F6D66]">
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Kind</th>
                <th className="px-4 py-2.5">Recipient</th>
                <th className="px-4 py-2.5">Subject</th>
                <th className="px-4 py-2.5">Time</th>
                <th className="px-4 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EBE9E4]">
              {deliveries.map((d) => (
                <tr key={d.id} className="hover:bg-[#FAF9F7]/60">
                  <td className="whitespace-nowrap px-4 py-3">
                    {d.ok ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                        <CheckCircle2 className="h-3 w-3" />
                        Sent
                      </span>
                    ) : (
                      <span
                        title={d.error ?? 'Failed'}
                        className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-medium text-red-700"
                      >
                        <XCircle className="h-3 w-3" />
                        Failed
                      </span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 font-mono text-[11.5px] text-[#6F6D66]">
                    {d.kind === 'owner_notification' ? 'owner' : 'receipt'}
                    <span className="ml-1.5 text-[#9B9A97]">#{d.attempts}</span>
                  </td>
                  <td className="max-w-[180px] truncate px-4 py-3 text-[#191919]">
                    {d.to}
                  </td>
                  <td className="max-w-[240px] px-4 py-3">
                    <div className="truncate font-medium text-[#191919]">
                      {d.subject}
                    </div>
                    {d.error && (
                      <div className="truncate text-[11px] text-red-600">
                        {d.error}
                      </div>
                    )}
                  </td>
                  <td
                    suppressHydrationWarning
                    className="whitespace-nowrap px-4 py-3 tabular-nums text-[#6F6D66]"
                  >
                    {formatShortDate(d.createdAt)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    <button
                      type="button"
                      disabled={replayingId === d.id}
                      onClick={() => void handleRetry(d.id)}
                      className="inline-flex items-center gap-1 rounded-md border border-[#EBE9E4] bg-white px-2 py-1 text-[11.5px] font-medium text-[#191919] hover:border-[#E04826] hover:text-[#E04826] disabled:opacity-50"
                    >
                      {replayingId === d.id ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <RotateCcw className="h-3 w-3" />
                      )}
                      Retry
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function EmailsTab({
  formId,
  title,
  blocks,
  emailConfig,
  onEmailConfigChange,
  onSave,
  isSaving = false,
}: EmailsTabProps) {
  const owner = emailConfig.ownerNotification ?? DEFAULT_OWNER_RULE;
  const receipt = emailConfig.respondentReceipt ?? DEFAULT_RECEIPT_RULE;

  const variableChips = useMemo(() => {
    const flat: typeof blocks = [];
    const walk = (list: typeof blocks) => {
      for (const b of list) {
        if (b.type === 'section' && Array.isArray(b.children)) {
          walk(b.children);
          continue;
        }
        flat.push(b);
      }
    };
    walk(blocks);
    const keys = flat
      .filter((b) => b.key && !['heading', 'paragraph', 'divider', 'page_break', 'section'].includes(b.type))
      .slice(0, 6)
      .map((b) => `{{ values.${b.key} }}`);
    return [...keys, '{{ result.referenceCode }}', '{{ result.total }}', '{{ form.title }}'];
  }, [blocks]);

  const updateOwner = (patch: Partial<EmailRuleConfig>) => {
    onEmailConfigChange({
      ...emailConfig,
      ownerNotification: { ...owner, ...patch },
    });
  };

  const updateReceipt = (patch: Partial<EmailRuleConfig>) => {
    onEmailConfigChange({
      ...emailConfig,
      respondentReceipt: { ...receipt, ...patch },
    });
  };

  return (
    <div className="h-full overflow-y-auto bg-[#FAF9F7]">
      <div className="mx-auto max-w-[820px] space-y-8 px-6 py-10 sm:px-8">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h1 className="inline-flex items-center gap-2 text-[22px] font-bold tracking-[-0.02em] text-[#191919]">
              <Mail className="h-5 w-5 text-[#E04826]" />
              Emails
            </h1>
            <p className="max-w-[540px] text-[13.5px] leading-relaxed text-[#6F6D66]">
              Send owner alerts and respondent confirmation receipts using{' '}
              <code className="rounded bg-[#EBE9E4] px-1 font-mono text-[12px]">
                {'{{ values.* }}'}
              </code>{' '}
              and{' '}
              <code className="rounded bg-[#EBE9E4] px-1 font-mono text-[12px]">
                {'{{ result.* }}'}
              </code>{' '}
              variables. Supports Resend, Postmark, and SMTP.
            </p>
          </div>
          <button
            type="button"
            disabled={isSaving}
            onClick={() => void onSave()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#E04826] px-3.5 py-2 text-[13px] font-semibold text-white hover:bg-[#C53B1B] disabled:opacity-50"
          >
            {isSaving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            Save settings
          </button>
        </header>

        {/* Transport Config */}
        <section className="grid gap-4 rounded-xl border border-[#EBE9E4] bg-white p-5 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label
              htmlFor="email-provider"
              className="block text-[12px] font-semibold text-[#191919]"
            >
              Email provider
            </label>
            <select
              id="email-provider"
              value={emailConfig.provider ?? 'auto'}
              onChange={(e) =>
                onEmailConfigChange({
                  ...emailConfig,
                  provider: e.target.value as EmailProviderName,
                })
              }
              className="w-full rounded-lg border border-[#EBE9E4] bg-white px-3 py-2 text-[13px] text-[#191919] focus:border-[#E04826] focus:outline-none"
            >
              <option value="auto">Auto-detect (Resend → Postmark → SMTP)</option>
              <option value="resend">Resend (RESEND_API_KEY)</option>
              <option value="postmark">Postmark (POSTMARK_SERVER_TOKEN)</option>
              <option value="smtp">SMTP (SMTP_HOST / PORT / USER / PASS)</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <label
              htmlFor="email-from"
              className="block text-[12px] font-semibold text-[#191919]"
            >
              From address
            </label>
            <input
              id="email-from"
              type="text"
              value={emailConfig.from ?? ''}
              onChange={(e) =>
                onEmailConfigChange({
                  ...emailConfig,
                  from: e.target.value || undefined,
                })
              }
              placeholder={`${title || 'Pergunta'} <noreply@pergunta.eu>`}
              className="w-full rounded-lg border border-[#EBE9E4] bg-white px-3 py-2 text-[13px] text-[#191919] focus:border-[#E04826] focus:outline-none"
            />
          </div>
          <div className="sm:col-span-2 flex flex-wrap gap-1.5 pt-1">
            <span className="self-center pr-1 text-[11px] font-medium uppercase tracking-[0.04em] text-[#9B9A97]">
              Variables:
            </span>
            {variableChips.map((chip) => (
              <code
                key={chip}
                className="rounded border border-[#EBE9E4] bg-[#FAF9F7] px-1.5 py-0.5 font-mono text-[11px] text-[#6F6D66]"
              >
                {chip}
              </code>
            ))}
          </div>
        </section>

        {/* Owner Notification Card */}
        <section className="space-y-4 rounded-xl border border-[#EBE9E4] bg-white p-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="text-[15px] font-semibold text-[#191919]">
                Owner notification
              </h2>
              <p className="text-[12.5px] text-[#6F6D66]">
                Notify your team immediately when a form is submitted or paid.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={owner.enabled}
              onClick={() => updateOwner({ enabled: !owner.enabled })}
              className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
                owner.enabled ? 'bg-[#E04826]' : 'bg-[#D3D0C8]'
              }`}
            >
              <span
                className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${
                  owner.enabled ? 'left-[18px]' : 'left-0.5'
                }`}
              />
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-[12px] font-medium text-[#191919]">
                To (comma-separated)
              </label>
              <input
                type="text"
                value={owner.to}
                onChange={(e) => updateOwner({ to: e.target.value })}
                placeholder="ops@company.eu"
                className="mt-1 w-full rounded-lg border border-[#EBE9E4] px-3 py-1.5 text-[13px] focus:border-[#E04826] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#191919]">
                Reply-To
              </label>
              <input
                type="text"
                value={owner.replyTo ?? ''}
                onChange={(e) => updateOwner({ replyTo: e.target.value })}
                placeholder="{{ values.email }}"
                className="mt-1 w-full rounded-lg border border-[#EBE9E4] px-3 py-1.5 font-mono text-[12px] focus:border-[#E04826] focus:outline-none"
              />
            </div>
          </div>
          <div>
            <label className="block text-[12px] font-medium text-[#191919]">
              Subject
            </label>
            <input
              type="text"
              value={owner.subject}
              onChange={(e) => updateOwner({ subject: e.target.value })}
              className="mt-1 w-full rounded-lg border border-[#EBE9E4] px-3 py-1.5 text-[13px] focus:border-[#E04826] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-[12px] font-medium text-[#191919]">
              Body
            </label>
            <textarea
              rows={4}
              value={owner.body}
              onChange={(e) => updateOwner({ body: e.target.value })}
              className="mt-1 w-full rounded-lg border border-[#EBE9E4] px-3 py-2 font-mono text-[12px] leading-relaxed focus:border-[#E04826] focus:outline-none"
            />
          </div>
        </section>

        {/* Respondent Receipt Card */}
        <section className="space-y-4 rounded-xl border border-[#EBE9E4] bg-white p-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="text-[15px] font-semibold text-[#191919]">
                Respondent receipt
              </h2>
              <p className="text-[12.5px] text-[#6F6D66]">
                Send an automatic confirmation email with dynamic reference
                codes or totals.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={receipt.enabled}
              onClick={() => updateReceipt({ enabled: !receipt.enabled })}
              className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
                receipt.enabled ? 'bg-[#E04826]' : 'bg-[#D3D0C8]'
              }`}
            >
              <span
                className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${
                  receipt.enabled ? 'left-[18px]' : 'left-0.5'
                }`}
              />
            </button>
          </div>
          <div>
            <label className="block text-[12px] font-medium text-[#191919]">
              To
            </label>
            <input
              type="text"
              value={receipt.to}
              onChange={(e) => updateReceipt({ to: e.target.value })}
              placeholder="{{ values.email }}"
              className="mt-1 w-full rounded-lg border border-[#EBE9E4] px-3 py-1.5 font-mono text-[12px] focus:border-[#E04826] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-[12px] font-medium text-[#191919]">
              Subject
            </label>
            <input
              type="text"
              value={receipt.subject}
              onChange={(e) => updateReceipt({ subject: e.target.value })}
              className="mt-1 w-full rounded-lg border border-[#EBE9E4] px-3 py-1.5 text-[13px] focus:border-[#E04826] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-[12px] font-medium text-[#191919]">
              Body
            </label>
            <textarea
              rows={4}
              value={receipt.body}
              onChange={(e) => updateReceipt({ body: e.target.value })}
              className="mt-1 w-full rounded-lg border border-[#EBE9E4] px-3 py-2 font-mono text-[12px] leading-relaxed focus:border-[#E04826] focus:outline-none"
            />
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 text-[12.5px] text-[#191919]">
            <input
              type="checkbox"
              checked={Boolean(receipt.attachPdfReceipt)}
              onChange={(e) =>
                updateReceipt({ attachPdfReceipt: e.target.checked })
              }
              className="h-4 w-4 rounded border-[#D3D0C8] accent-[#E04826]"
            />
            <span>Attach generated PDF invoice / receipt (EU reverse-charge aware)</span>
          </label>
        </section>

        {/* Delivery Log */}
        <section className="space-y-3">
          <h2 className="text-[15px] font-semibold text-[#191919]">
            Delivery log
          </h2>
          <EmailDeliveriesPanel formId={formId} />
        </section>
      </div>
    </div>
  );
}
