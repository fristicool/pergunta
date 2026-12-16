'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  Check,
  Clock,
  Copy,
  ExternalLink,
  Inbox,
  Loader2,
  RefreshCw,
  Terminal,
  X,
} from 'lucide-react';
import type { FormWithCount, SubmissionRecord } from '@/lib/types';

interface SubmissionsDrawerProps {
  form: FormWithCount | null;
  onClose: () => void;
  onSubmissionsLoaded?: (formId: string, count: number) => void;
}

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    timeZone: 'UTC',
  }).format(date) + ' UTC';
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
      className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
      title="Copy JSON"
    >
      {copied ? (
        <>
          <Check className="h-3 w-3 text-[var(--success)]" />
          <span className="text-[var(--success)]">Copied</span>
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
        throw new Error(data?.error || 'Failed to load submissions');
      }
      const items: SubmissionRecord[] = Array.isArray(data.submissions)
        ? data.submissions
        : [];
      setSubmissions(items);
      onSubmissionsLoadedRef.current?.(targetFormId, items.length);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to load submissions'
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

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="submissions-drawer-title"
    >
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/20 backdrop-blur-[1px] transition-opacity"
        onClick={onClose}
      />

      {/* Drawer panel */}
      <aside className="relative z-10 flex h-full w-full max-w-2xl flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-page)] shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[var(--border-subtle)] px-6 py-5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Inbox className="h-4 w-4 shrink-0 text-[var(--fg-secondary)]" />
              <h2
                id="submissions-drawer-title"
                className="truncate text-base font-semibold tracking-tight text-[var(--fg-primary)]"
              >
                {form.title}
              </h2>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-[var(--fg-secondary)]">
              <span className="rounded-md bg-[var(--bg-muted)] px-2 py-0.5 font-mono text-[11px] text-[var(--fg-secondary)]">
                /f/{form.slug}
              </span>
              <span className="text-[var(--fg-muted)]">·</span>
              <span>
                {loading
                  ? 'Loading…'
                  : `${submissions.length} ${
                      submissions.length === 1 ? 'submission' : 'submissions'
                    }`}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => loadSubmissions(form.id)}
              disabled={loading}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-subtle)] text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] disabled:opacity-50"
              title="Refresh submissions"
              aria-label="Refresh submissions"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
              />
            </button>
            <Link
              href={`/f/${form.slug}`}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] px-2.5 text-xs font-medium text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Open</span>
            </Link>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
              aria-label="Close submissions drawer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {loading && submissions.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-sm text-[var(--fg-secondary)]">
              <Loader2 className="h-5 w-5 animate-spin text-[var(--fg-muted)]" />
              <p className="mt-3">Fetching submissions…</p>
            </div>
          ) : error ? (
            <div className="rounded-xl border border-[var(--danger-border)] bg-[var(--danger-bg)] p-4 text-sm text-[var(--danger)]">
              <div className="flex items-center gap-2 font-medium">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>Could not load submissions</span>
              </div>
              <p className="mt-1 text-xs opacity-90">{error}</p>
            </div>
          ) : submissions.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)] px-6 py-16 text-center">
              <div className="flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-page)]">
                <Inbox className="h-4 w-4 text-[var(--fg-muted)]" />
              </div>
              <h3 className="mt-4 text-sm font-medium text-[var(--fg-primary)]">
                No submissions yet
              </h3>
              <p className="mt-1 max-w-xs text-xs leading-relaxed text-[var(--fg-secondary)]">
                Submit a response through the live form to inspect stored values
                and server script output here.
              </p>
              <div className="mt-5 flex items-center gap-2">
                <Link
                  href={`/f/${form.slug}`}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-2 text-xs font-medium text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-hover)]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Open Form</span>
                </Link>
                <Link
                  href={`/f/${form.slug}?debug=1`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-page)] px-3.5 py-2 text-xs font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)]"
                >
                  <Terminal className="h-3.5 w-3.5" />
                  <span>DevTools Preview</span>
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
                    className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)]"
                  >
                    {/* Submission meta header */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-4 py-2.5">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex items-center rounded-md bg-[var(--bg-page)] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[var(--fg-primary)] ring-1 ring-inset ring-[var(--border-subtle)]">
                          #{number}
                        </span>
                        <span className="font-mono text-[11px] text-[var(--fg-muted)]">
                          {sub.id.slice(0, 8)}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 text-[11px] text-[var(--fg-secondary)]">
                        <Clock className="h-3 w-3 text-[var(--fg-muted)]" />
                        <span>{formatTimestamp(sub.createdAt)}</span>
                      </div>
                    </div>

                    <div className="divide-y divide-[var(--border-subtle)]">
                      {/* Submitted Values */}
                      <div className="p-4">
                        <div className="mb-2 flex items-center justify-between">
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fg-secondary)]">
                            Submitted Values
                          </span>
                          <CopyJsonButton value={sub.values} />
                        </div>
                        <pre className="max-h-64 overflow-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3 font-mono text-xs leading-relaxed text-[var(--fg-primary)]">
                          {JSON.stringify(sub.values, null, 2)}
                        </pre>
                      </div>

                      {/* Server Output */}
                      <div className="p-4">
                        <div className="mb-2 flex items-center justify-between">
                          <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--fg-secondary)]">
                            <span>Server Output</span>
                            {sub.serverOutput !== null && (
                              <span className="rounded-full bg-[var(--success-bg)] px-1.5 py-0.5 text-[10px] font-medium normal-case tracking-normal text-[var(--success)] ring-1 ring-inset ring-[var(--success-border)]">
                                onSubmit
                              </span>
                            )}
                          </span>
                          {sub.serverOutput !== null && (
                            <CopyJsonButton value={sub.serverOutput} />
                          )}
                        </div>
                        {sub.serverOutput !== null ? (
                          <pre className="max-h-64 overflow-auto rounded-lg border border-[var(--success-border)] bg-[var(--success-bg)] p-3 font-mono text-xs leading-relaxed text-[var(--fg-primary)]">
                            {JSON.stringify(sub.serverOutput, null, 2)}
                          </pre>
                        ) : (
                          <p className="rounded-lg border border-dashed border-[var(--border-subtle)] px-3 py-2.5 text-xs text-[var(--fg-muted)]">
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
