'use client';

import { useState } from 'react';
import { ArrowRight, Check, Copy, Download, RotateCcw } from 'lucide-react';
import {
  DEFAULT_ACCENT_COLOR,
  type FormRecord,
  type SubmissionRecord,
} from '@/lib/types';

interface ThankYouViewProps {
  form: FormRecord;
  submission: SubmissionRecord;
  serverOutput: Record<string, unknown> | null;
  invoiceDownloadUrl?: string | null;
  onReset: () => void;
  accentColor?: string;
  isEmbed?: boolean;
}

const CURRENCY_KEY_HINT =
  /(subtotal|total|amount|price|cost|fee|tax|vatamount|discount|unitprice)/i;

const REFERENCE_KEYS: Array<{ key: string; label: string }> = [
  { key: 'referenceCode', label: 'Reference code' },
  { key: 'invoiceNumber', label: 'Invoice number' },
  { key: 'quoteReference', label: 'Quote reference' },
  { key: 'triageId', label: 'Triage ID' },
];

function humanizeKey(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase())
    .replace(/\bVat\b/g, 'VAT')
    .replace(/\bSla\b/g, 'SLA')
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

function getSafeRedirectUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return null;
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return trimmed;
  }
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  return null;
}

export function ThankYouView({
  form,
  submission,
  serverOutput,
  invoiceDownloadUrl = null,
  onReset,
  accentColor = DEFAULT_ACCENT_COLOR,
  isEmbed = false,
}: ThankYouViewProps) {
  const [copied, setCopied] = useState(false);

  const outputObj =
    serverOutput && typeof serverOutput === 'object' ? serverOutput : null;

  const headline =
    outputObj && typeof outputObj.message === 'string' && outputObj.message.trim()
      ? outputObj.message
      : 'Thank you!';

  let referenceEntry: { key: string; label: string; value: string } | null = null;
  if (outputObj) {
    for (const candidate of REFERENCE_KEYS) {
      const val = outputObj[candidate.key];
      if (typeof val === 'string' && val.trim().length > 0) {
        referenceEntry = {
          key: candidate.key,
          label: candidate.label,
          value: val.trim(),
        };
        break;
      }
    }
  }

  const safeRedirectUrl = outputObj
    ? getSafeRedirectUrl(outputObj.redirectUrl)
    : null;
  const isExternalRedirect = Boolean(
    safeRedirectUrl &&
      (safeRedirectUrl.startsWith('https://') ||
        safeRedirectUrl.startsWith('http://'))
  );

  const summaryEntries = outputObj
    ? Object.entries(outputObj).filter(
        ([key]) =>
          key !== 'message' &&
          key !== referenceEntry?.key &&
          !(safeRedirectUrl && key === 'redirectUrl')
      )
    : [];

  const handleCopyCode = async () => {
    if (!referenceEntry) return;
    try {
      await navigator.clipboard.writeText(referenceEntry.value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API unavailable in non-secure contexts; ignore gracefully
    }
  };

  return (
    <div
      className={`mx-auto w-full max-w-[600px] px-6 ${
        isEmbed ? 'py-8' : 'pt-14 pb-24'
      }`}
    >
      <div className="space-y-8">
        {/* Minimal Tally confirmation header */}
        <div className="space-y-3">
          <div
            className="inline-flex h-10 w-10 items-center justify-center rounded-full"
            style={{
              backgroundColor: `color-mix(in srgb, ${accentColor} 12%, transparent)`,
              color: accentColor,
            }}
          >
            <Check className="h-5 w-5" strokeWidth={2.5} />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-[28px] font-bold leading-[1.2] tracking-[-0.03em] text-[var(--runner-text,#37352F)]">
              {headline}
            </h1>
            <p className="text-[15px] leading-relaxed text-[var(--runner-muted,#787774)]">
              Your response to{' '}
              <span className="font-medium text-[var(--runner-text,#37352F)]">{form.title}</span>{' '}
              has been recorded.
            </p>
          </div>
        </div>

        {/* Clean minimal reference code copy strip */}
        {referenceEntry && (
          <div className="flex items-center justify-between gap-4 rounded-md border border-[var(--runner-border,#EBEBEA)] bg-[var(--runner-surface,#FBFBFB)] px-4 py-3">
            <div className="min-w-0">
              <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--runner-subtle-text,#9B9A97)]">
                {referenceEntry.label}
              </div>
              <div className="mt-0.5 font-mono text-[18px] font-semibold tracking-tight text-[var(--runner-text,#37352F)] tabular-nums">
                {referenceEntry.value}
              </div>
            </div>
            <button
              type="button"
              onClick={handleCopyCode}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-[var(--runner-input-border,#DFDFDE)] bg-[var(--runner-input,#FFFFFF)] px-3 py-1.5 text-[12px] font-medium text-[var(--runner-text,#37352F)] transition-colors hover:bg-[var(--runner-hover,#F5F5F4)]"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#0F766E]" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-[var(--runner-muted,#787774)]" />
                  Copy
                </>
              )}
            </button>
          </div>
        )}

        {/* Hairline borderless key-value rows */}
        {summaryEntries.length > 0 && (
          <dl className="divide-y divide-[var(--runner-border,#EBEBEA)] border-y border-[var(--runner-border,#EBEBEA)]">
            {summaryEntries.map(([key, value]) => {
              const isStructured = value !== null && typeof value === 'object';
              return (
                <div
                  key={key}
                  className="flex flex-col gap-0.5 py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4"
                >
                  <dt className="text-[14px] text-[var(--runner-muted,#787774)]">
                    {humanizeKey(key)}
                  </dt>
                  <dd
                    className={`text-[14px] font-medium text-[var(--runner-text,#37352F)] sm:text-right ${
                      typeof value === 'number'
                        ? 'font-mono tabular-nums'
                        : isStructured
                          ? 'font-mono text-[12px] break-words'
                          : ''
                    }`}
                  >
                    {formatSummaryValue(key, value)}
                  </dd>
                </div>
              );
            })}
          </dl>
        )}

        {/* Safe Conditional Redirect CTA */}
        {safeRedirectUrl && (
          <div className="space-y-2 pt-1">
            <a
              href={safeRedirectUrl}
              rel={isExternalRedirect ? 'noopener noreferrer' : undefined}
              style={{ backgroundColor: accentColor }}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-md px-5 text-[14px] font-medium text-white transition-opacity hover:opacity-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--form-focus)] focus-visible:ring-offset-2"
            >
              <span>Continue</span>
              <ArrowRight className="h-4 w-4" />
            </a>
            <p className="font-mono text-[12px] text-[#9B9A97] break-all">
              {safeRedirectUrl}
            </p>
          </div>
        )}

        {/* Subtle footer & reset */}
        <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
          <div className="flex flex-wrap items-center gap-2">
            {invoiceDownloadUrl && (
              <a
                href={invoiceDownloadUrl}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--runner-input-border,#DFDFDE)] bg-[var(--runner-input,#FFFFFF)] px-3.5 py-2 text-[13px] font-medium text-[var(--runner-text,#37352F)] transition-colors hover:bg-[var(--runner-hover,#F5F5F4)]"
              >
                <Download className="h-3.5 w-3.5 text-[var(--runner-muted,#787774)]" />
                Download PDF receipt
              </a>
            )}
            <button
              type="button"
              onClick={onReset}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--runner-input-border,#DFDFDE)] bg-[var(--runner-input,#FFFFFF)] px-3.5 py-2 text-[13px] font-medium text-[var(--runner-text,#37352F)] transition-colors hover:bg-[var(--runner-hover,#F5F5F4)]"
            >
              <RotateCcw className="h-3.5 w-3.5 text-[var(--runner-muted,#787774)]" />
              Submit another response
            </button>
          </div>
          <span className="text-[12px] text-[var(--runner-subtle-text,#9B9A97)]">
            ID{' '}
            <span className="font-mono text-[var(--runner-muted,#787774)]">
              {submission.id.slice(0, 8)}
            </span>
          </span>
        </div>
      </div>
    </div>
  );
}
