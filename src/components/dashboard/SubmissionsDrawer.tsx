'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Inbox,
  Loader2,
  RefreshCw,
  Terminal,
  X,
} from 'lucide-react';
import type { FormWithCount, SubmissionRecord } from '@/lib/types';

function extractR2Files(
  values: Record<string, unknown>
): Array<{ field: string; name: string; key: string }> {
  const result: Array<{ field: string; name: string; key: string }> = [];
  for (const [field, val] of Object.entries(values ?? {})) {
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      const rec = val as Record<string, unknown>;
      if (
        typeof rec.name === 'string' &&
        typeof rec.key === 'string' &&
        rec.key.length > 0
      ) {
        result.push({ field, name: rec.name, key: rec.key });
      }
    }
  }
  return result;
}

interface SubmissionsDrawerProps {
  form: FormWithCount | null;
  onClose: () => void;
  onSubmissionsLoaded?: (formId: string, count: number) => void;
}

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return (
    new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
      timeZone: 'UTC',
    }).format(date) + ' UTC'
  );
}

function CopyJsonButton({ value }: { value: unknown }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(value, null, 2));
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-[#787774] transition-colors hover:bg-[#F3F3F1] hover:text-[#37352F]"
      title="Copy JSON"
    >
      {copied ? (
        <>
          <Check className="h-3 w-3 text-[#0F766E]" />
          <span className="text-[#0F766E]">Copied</span>
        </>
      ) : (
        <>
          <Copy className="h-3 w-3" />
          <span>Copy</span>
        </>
      )}
    </button>
  );
}

export function SubmissionsDrawer({
  form,
  onClose,
  onSubmissionsLoaded,
}: SubmissionsDrawerProps) {
  const [submissions, setSubmissions] = useState<SubmissionRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const onSubmissionsLoadedRef = useRef(onSubmissionsLoaded);

  useEffect(() => {
    onSubmissionsLoadedRef.current = onSubmissionsLoaded;
  }, [onSubmissionsLoaded]);

  const formId = form?.id ?? null;
  const isOpen = formId !== null;

  const loadSubmissions = useCallback(async (targetFormId: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/forms/${targetFormId}`, {
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to load responses');
      }
      const items: SubmissionRecord[] = Array.isArray(data.submissions)
        ? data.submissions
        : [];
      setSubmissions(items);
      onSubmissionsLoadedRef.current?.(targetFormId, items.length);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to load responses'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!formId) {
      setSubmissions([]);
      setError(null);
      return;
    }
    loadSubmissions(formId);
  }, [formId, loadSubmissions]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!form) return null;

  const formIcon = form.theme?.icon?.trim();

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="submissions-drawer-title"
    >
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/15 transition-opacity"
        onClick={onClose}
      />

      {/* Drawer panel */}
      <aside className="relative z-10 flex h-full w-full max-w-xl flex-col border-l border-[#EBEBEA] bg-white shadow-[0_0_32px_rgba(0,0,0,0.08)]">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[#EBEBEA] px-6 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {formIcon ? (
                <span className="text-[16px] leading-none" aria-hidden="true">
                  {formIcon}
                </span>
              ) : (
                <Inbox className="h-4 w-4 shrink-0 text-[#9B9A97]" />
              )}
              <h2
                id="submissions-drawer-title"
                className="truncate text-[15px] font-semibold tracking-[-0.015em] text-[#37352F]"
              >
                {form.title}
              </h2>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[12px] text-[#9B9A97]">
              <span className="font-mono">/f/{form.slug}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums text-[#787774]">
                {loading
                  ? 'Loading…'
                  : `${submissions.length} ${
                      submissions.length === 1 ? 'response' : 'responses'
                    }`}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => loadSubmissions(form.id)}
              disabled={loading}
              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[#787774] transition-colors hover:bg-[#F3F3F1] hover:text-[#37352F] disabled:opacity-50"
              title="Refresh responses"
              aria-label="Refresh responses"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
              />
            </button>
            <Link
              href={`/builder/${form.id}?tab=responses`}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-[#EBEBEA] px-2 text-[12px] font-medium text-[#37352F] transition-colors hover:bg-[#F7F7F5]"
            >
              <span>Full table</span>
              <ArrowUpRight className="h-3 w-3 text-[#787774]" />
            </Link>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[#787774] transition-colors hover:bg-[#F3F3F1] hover:text-[#37352F]"
              aria-label="Close responses drawer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {loading && submissions.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-[13px] text-[#787774]">
              <Loader2 className="h-4 w-4 animate-spin text-[#9B9A97]" />
              <p className="mt-2.5">Loading responses…</p>
            </div>
          ) : error ? (
            <div className="rounded-md border border-[#F5C2C2] bg-[#FDF2F2] p-3.5 text-[13px] text-[#D44C47]">
              <div className="flex items-center gap-2 font-medium">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>Could not load responses</span>
              </div>
              <p className="mt-1 text-[12px] opacity-90">{error}</p>
            </div>
          ) : submissions.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <Inbox className="h-5 w-5 text-[#9B9A97]" />
              <h3 className="mt-3 text-[14px] font-medium text-[#37352F]">
                No responses yet
              </h3>
              <p className="mt-1 max-w-xs text-[13px] leading-relaxed text-[#787774]">
                Submit an entry on the live form to inspect stored values and
                server script output here.
              </p>
              <div className="mt-5 flex items-center gap-2">
                <Link
                  href={`/f/${form.slug}`}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#191919] px-3 text-[13px] font-medium text-white transition-colors hover:bg-[#2F2F2F]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Open form</span>
                </Link>
                <Link
                  href={`/f/${form.slug}?debug=1`}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#EBEBEA] bg-white px-3 text-[13px] font-medium text-[#37352F] transition-colors hover:bg-[#F7F7F5]"
                >
                  <Terminal className="h-3.5 w-3.5 text-[#787774]" />
                  <span>DevTools</span>
                </Link>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {submissions.map((sub, idx) => {
                const number = submissions.length - idx;
                return (
                  <article
                    key={sub.id}
                    className="overflow-hidden rounded-md border border-[#EBEBEA] bg-white"
                  >
                    {/* Submission meta header */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EBEBEA] bg-[#FBFBFB] px-3.5 py-2">
                      <div className="flex items-center gap-2 font-mono text-[11px]">
                        <span className="font-medium text-[#37352F]">
                          #{number}
                        </span>
                        <span className="text-[#9B9A97]">
                          {sub.id.slice(0, 8)}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <a
                          href={`/api/forms/${form.id}/submissions/${sub.id}/invoice.pdf`}
                          className="inline-flex items-center gap-1 rounded border border-[#EBEBEA] bg-white px-2 py-0.5 text-[11px] font-medium text-[#37352F] transition-colors hover:bg-[#F3F3F1]"
                          title="Download PDF invoice / receipt"
                        >
                          <Download className="h-3 w-3 text-[#787774]" />
                          <span>PDF</span>
                        </a>
                        <div className="flex items-center gap-1.5 text-[11px] text-[#9B9A97]">
                          <Clock className="h-3 w-3" />
                          <span>{formatTimestamp(sub.createdAt)}</span>
                        </div>
                      </div>
                    </div>

                    <div className="divide-y divide-[#EFEFEE]">
                      {extractR2Files(sub.values).length > 0 && (
                        <div className="space-y-1.5 p-3.5">
                          <span className="block text-[11px] font-medium uppercase tracking-wider text-[#9B9A97]">
                            Files
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {extractR2Files(sub.values).map((file) => (
                              <a
                                key={`${file.field}:${file.key}`}
                                href={`/api/forms/${form.id}/uploads/sign?key=${encodeURIComponent(
                                  file.key
                                )}&filename=${encodeURIComponent(
                                  file.name
                                )}&redirect=1`}
                                className="inline-flex items-center gap-1 rounded border border-[#EBEBEA] bg-[#FBFBFB] px-2 py-1 text-[11.5px] font-medium text-[#37352F] transition-colors hover:bg-[#F3F3F1]"
                              >
                                <Download className="h-3 w-3 text-[#787774]" />
                                <span className="max-w-[180px] truncate">
                                  {file.name}
                                </span>
                              </a>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Submitted Values */}
                      <div className="p-3.5">
                        <div className="mb-1.5 flex items-center justify-between">
                          <span className="text-[11px] font-medium uppercase tracking-wider text-[#9B9A97]">
                            Values
                          </span>
                          <CopyJsonButton value={sub.values} />
                        </div>
                        <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-words rounded border border-[#EFEFEE] bg-[#FBFBFB] p-2.5 font-mono text-[12px] leading-relaxed text-[#37352F]">
                          {JSON.stringify(sub.values, null, 2)}
                        </pre>
                      </div>

                      {/* Server Output */}
                      <div className="p-3.5">
                        <div className="mb-1.5 flex items-center justify-between">
                          <span className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-wider text-[#9B9A97]">
                            <span>Server output</span>
                            {sub.serverOutput !== null && (
                              <span className="font-mono text-[10px] normal-case tracking-normal text-[#787774]">
                                onSubmit()
                              </span>
                            )}
                          </span>
                          {sub.serverOutput !== null && (
                            <CopyJsonButton value={sub.serverOutput} />
                          )}
                        </div>
                        {sub.serverOutput !== null ? (
                          <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-words rounded border border-[#EFEFEE] bg-[#FBFBFB] p-2.5 font-mono text-[12px] leading-relaxed text-[#37352F]">
                            {JSON.stringify(sub.serverOutput, null, 2)}
                          </pre>
                        ) : (
                          <p className="text-[12px] text-[#9B9A97]">
                            No server output returned.
                          </p>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
