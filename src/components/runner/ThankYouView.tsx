'use client';

import { useState } from 'react';
import { Check, CheckCircle2, Copy, RotateCcw } from 'lucide-react';
import type { FormRecord, SubmissionRecord } from '@/lib/types';

interface ThankYouViewProps {
  form: FormRecord;
  submission: SubmissionRecord;
  serverOutput: Record<string, unknown> | null;
  onReset: () => void;
}

const CURRENCY_KEY_HINT = /(subtotal|total|amount|price|cost|fee|tax|vatamount|discount)/i;

function humanizeKey(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase())
    .replace(/\bVat\b/g, 'VAT')
    .replace(/\bId\b/g, 'ID')
    .replace(/\bUrl\b/g, 'URL');
}

function formatSummaryValue(key: string, value: unknown): string {
  if (value === null || value === undefined || value === '') {
    return '—';
  }
  if (typeof value === 'boolean') {
    return value ? 'Yes' : 'No';
  }
  if (typeof value === 'number') {
    if (CURRENCY_KEY_HINT.test(key)) {
      return value.toLocaleString(undefined, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
    }
    return value.toLocaleString();
  }
  if (typeof value === 'string') {
    return value;
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export function ThankYouView({
  form,
  submission,
  serverOutput,
  onReset,
}: ThankYouViewProps) {
  const [copied, setCopied] = useState(false);

  const outputObj =
    serverOutput && typeof serverOutput === 'object' ? serverOutput : null;

  const headline =
    outputObj && typeof outputObj.message === 'string' && outputObj.message.trim()
      ? outputObj.message
      : 'Submission received';

  const referenceCode =
    outputObj &&
    typeof outputObj.referenceCode === 'string' &&
    outputObj.referenceCode.trim()
      ? outputObj.referenceCode
      : null;

  const summaryEntries = outputObj
    ? Object.entries(outputObj).filter(
        ([key]) => key !== 'message' && key !== 'referenceCode'
      )
    : [];

  const handleCopyCode = async () => {
    if (!referenceCode) return;
    try {
      await navigator.clipboard.writeText(referenceCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API unavailable in non-secure contexts; ignore gracefully
    }
  };

  return (
    <div className="mx-auto w-full max-w-[640px] py-10 sm:py-16">
      <div className="space-y-8">
        {/* Confirmation header */}
        <div className="space-y-3">
          <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--success-border)] bg-[var(--success-bg)] text-[var(--success)]">
            <CheckCircle2 className="h-6 w-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-2xl font-semibold tracking-tight text-[var(--fg-primary)] sm:text-3xl">
              {headline}
            </h1>
            <p className="text-sm text-[var(--fg-secondary)]">
              Thank you for completing{' '}
              <span className="font-medium text-[var(--fg-primary)]">
                {form.title}
              </span>
              . Your response has been recorded.
            </p>
          </div>
        </div>

        {/* Highlighted reference code card */}
        {referenceCode && (
          <div className="flex flex-col justify-between gap-4 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-subtle)] p-5 sm:flex-row sm:items-center">
            <div className="space-y-1">
              <div className="text-xs font-medium uppercase tracking-wider text-[var(--fg-muted)]">
                Reference Code
              </div>
              <div className="font-mono text-xl font-semibold tracking-tight text-[var(--fg-primary)] sm:text-2xl">
                {referenceCode}
              </div>
            </div>
            <button
              type="button"
              onClick={handleCopyCode}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-page)] px-3.5 py-2 text-xs font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)]"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[var(--success)]" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-[var(--fg-secondary)]" />
                  Copy code
                </>
              )}
            </button>
          </div>
        )}

        {/* Dynamic server output summary */}
        {summaryEntries.length > 0 && (
          <div className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)]">
            <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-4 py-2.5 text-xs font-medium uppercase tracking-wider text-[var(--fg-muted)]">
              Summary
            </div>
            <dl className="divide-y divide-[var(--border-subtle)]">
              {summaryEntries.map(([key, value]) => {
                const isStructured =
                  value !== null && typeof value === 'object';
                return (
                  <div
                    key={key}
                    className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4"
                  >
                    <dt className="text-sm text-[var(--fg-secondary)]">
                      {humanizeKey(key)}
                    </dt>
                    <dd
                      className={`text-sm font-medium text-[var(--fg-primary)] sm:text-right ${
                        typeof value === 'number'
                          ? 'font-mono tabular-nums'
                          : isStructured
                            ? 'font-mono text-xs break-all'
                            : ''
                      }`}
                    >
                      {formatSummaryValue(key, value)}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </div>
        )}

        {/* Footer metadata & reset action */}
        <div className="flex flex-col gap-4 border-t border-[var(--border-subtle)] pt-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-xs text-[var(--fg-muted)]">
            Submission ID:{' '}
            <span className="font-mono text-[var(--fg-secondary)]">
              {submission.id.slice(0, 8)}
            </span>
          </div>
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2.5 text-sm font-medium text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-hover)]"
          >
            <RotateCcw className="h-4 w-4" />
            Submit another response
          </button>
        </div>
      </div>
    </div>
  );
}
