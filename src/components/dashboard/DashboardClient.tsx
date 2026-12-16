'use client';

import { useCallback, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  Code2,
  ExternalLink,
  FileText,
  Inbox,
  Layers,
  Loader2,
  Pencil,
  Plus,
  Terminal,
  Trash2,
} from 'lucide-react';
import type { FormWithCount } from '@/lib/types';
import { SubmissionsDrawer } from './SubmissionsDrawer';

interface DashboardClientProps {
  initialForms: FormWithCount[];
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

export function DashboardClient({ initialForms }: DashboardClientProps) {
  const router = useRouter();
  const [forms, setForms] = useState<FormWithCount[]>(initialForms);
  const [creating, setCreating] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [activeDrawerFormId, setActiveDrawerFormId] = useState<string | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);

  const activeDrawerForm =
    forms.find((f) => f.id === activeDrawerFormId) ?? null;

  const handleCreateForm = async () => {
    if (creating) return;
    setCreating(true);
    setError(null);
    try {
      const res = await fetch('/api/forms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok || !data?.form?.id) {
        throw new Error(data?.error || 'Failed to create form');
      }
      router.push(`/builder/${data.form.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create form');
      setCreating(false);
    }
  };

  const handleDeleteForm = async (formId: string) => {
    if (deletingId) return;
    setDeletingId(formId);
    setError(null);
    try {
      const res = await fetch(`/api/forms/${formId}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to delete form');
      }
      setForms((prev) => prev.filter((item) => item.id !== formId));
      setConfirmDeleteId(null);
      if (activeDrawerFormId === formId) {
        setActiveDrawerFormId(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete form');
    } finally {
      setDeletingId(null);
    }
  };

  const handleSubmissionsLoaded = useCallback(
    (formId: string, count: number) => {
      setForms((prev) => {
        const target = prev.find((item) => item.id === formId);
        if (!target || target.submissionCount === count) {
          return prev;
        }
        return prev.map((item) =>
          item.id === formId ? { ...item, submissionCount: count } : item
        );
      });
    },
    []
  );

  const totalSubmissions = forms.reduce((acc, f) => acc + f.submissionCount, 0);

  return (
    <div className="min-h-screen bg-[var(--bg-page)]">
      {/* Top Header */}
      <header className="border-b border-[var(--border-subtle)] bg-[var(--bg-page)]">
        <div className="mx-auto flex max-w-5xl flex-col gap-4 px-6 py-7 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3.5">
            {/* Minimal ScriptForm Logo Mark */}
            <div
              className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] shadow-xs"
              aria-hidden="true"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                className="h-5 w-5"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <polyline points="8 8 4 12 8 16" />
                <line x1="12" y1="9" x2="19" y2="9" />
                <line x1="12" y1="15" x2="16" y2="15" />
              </svg>
            </div>
            <div>
              <h1 className="text-xl font-semibold tracking-tight text-[var(--fg-primary)]">
                ScriptForm
              </h1>
              <p className="mt-0.5 text-sm text-[var(--fg-secondary)]">
                Tally-style visual forms with reactive JS scripting
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCreateForm}
            disabled={creating}
            className="inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 text-sm font-medium text-[var(--accent-fg)] shadow-xs transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {creating ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Creating…</span>
              </>
            ) : (
              <>
                <Plus className="h-4 w-4" />
                <span>New Form</span>
              </>
            )}
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-5xl px-6 py-9">
        {error && (
          <div className="mb-6 flex items-center justify-between gap-3 rounded-xl border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-3 text-sm text-[var(--danger)]">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => setError(null)}
              className="text-xs font-medium underline underline-offset-2 hover:opacity-80"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Section Header */}
        <div className="mb-5 flex items-center justify-between">
          <div className="flex items-baseline gap-2.5">
            <h2 className="text-sm font-semibold tracking-tight text-[var(--fg-primary)]">
              Your Forms
            </h2>
            <span className="text-xs text-[var(--fg-muted)]">
              {forms.length} {forms.length === 1 ? 'form' : 'forms'} ·{' '}
              {totalSubmissions}{' '}
              {totalSubmissions === 1 ? 'submission' : 'submissions'}
            </span>
          </div>
        </div>

        {/* Empty State */}
        {forms.length === 0 ? (
          <section className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)] px-6 py-20 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)]">
              <FileText className="h-5 w-5 text-[var(--fg-muted)]" />
            </div>
            <h3 className="mt-4 text-base font-semibold tracking-tight text-[var(--fg-primary)]">
              No forms yet
            </h3>
            <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-[var(--fg-secondary)]">
              Create a form with visual blocks, live expressions, client hooks,
              and sandboxed server submission scripts.
            </p>
            <button
              type="button"
              onClick={handleCreateForm}
              disabled={creating}
              className="mt-6 inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg bg-[var(--accent)] px-4 text-sm font-medium text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-60"
            >
              {creating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Creating…</span>
                </>
              ) : (
                <>
                  <Plus className="h-4 w-4" />
                  <span>Create a new form</span>
                </>
              )}
            </button>
          </section>
        ) : (
          /* Forms List */
          <div className="space-y-3.5">
            {forms.map((form) => {
              const isConfirmingDelete = confirmDeleteId === form.id;
              const isDeleting = deletingId === form.id;
              const hasClientScript = form.clientScript.trim().length > 0;
              const hasServerScript = form.serverScript.trim().length > 0;

              return (
                <article
                  key={form.id}
                  className="group rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)] p-5 transition-colors hover:border-[var(--border-strong)]"
                >
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    {/* Left: Title, Slug, Description */}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <Link
                          href={`/builder/${form.id}`}
                          className="truncate text-base font-semibold tracking-tight text-[var(--fg-primary)] hover:underline hover:underline-offset-4"
                        >
                          {form.title}
                        </Link>
                        <Link
                          href={`/f/${form.slug}`}
                          className="inline-flex items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-xs text-[var(--fg-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)]"
                          title={`Open /f/${form.slug}`}
                        >
                          /f/{form.slug}
                        </Link>
                      </div>

                      {form.description ? (
                        <p className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-[var(--fg-secondary)]">
                          {form.description}
                        </p>
                      ) : (
                        <p className="mt-1.5 text-sm italic text-[var(--fg-muted)]">
                          No description
                        </p>
                      )}

                      {/* Metadata Badges */}
                      <div className="mt-3.5 flex flex-wrap items-center gap-2 text-xs text-[var(--fg-secondary)]">
                        <span className="inline-flex items-center gap-1.5 rounded-md bg-[var(--bg-subtle)] px-2 py-1 text-[var(--fg-secondary)]">
                          <Layers className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                          <span>
                            {form.blocks.length}{' '}
                            {form.blocks.length === 1 ? 'block' : 'blocks'}
                          </span>
                        </span>

                        <button
                          type="button"
                          onClick={() => setActiveDrawerFormId(form.id)}
                          className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2.5 py-1 font-medium text-[var(--fg-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]"
                          title="Inspect submissions"
                        >
                          <Inbox className="h-3.5 w-3.5 text-[var(--fg-secondary)]" />
                          <span>
                            {form.submissionCount}{' '}
                            {form.submissionCount === 1
                              ? 'submission'
                              : 'submissions'}
                          </span>
                        </button>

                        {(hasClientScript || hasServerScript) && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-subtle)] px-2 py-1 font-mono text-[11px] text-[var(--fg-muted)]">
                            <Code2 className="h-3 w-3" />
                            <span>
                              {[
                                hasClientScript ? 'client' : null,
                                hasServerScript ? 'server' : null,
                              ]
                                .filter(Boolean)
                                .join(' + ')}
                            </span>
                          </span>
                        )}

                        <span className="ml-auto hidden text-[11px] text-[var(--fg-muted)] sm:inline">
                          Updated {formatDate(form.updatedAt)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Action Bar */}
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/builder/${form.id}`}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 text-xs font-medium text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-hover)]"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        <span>Edit</span>
                      </Link>

                      <Link
                        href={`/f/${form.slug}`}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-page)] px-3 text-xs font-medium text-[var(--fg-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]"
                      >
                        <ExternalLink className="h-3.5 w-3.5 text-[var(--fg-secondary)]" />
                        <span>Open</span>
                      </Link>

                      <Link
                        href={`/f/${form.slug}?debug=1`}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-page)] px-3 text-xs font-medium text-[var(--fg-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]"
                      >
                        <Terminal className="h-3.5 w-3.5 text-[var(--fg-secondary)]" />
                        <span>DevTools Preview</span>
                      </Link>
                    </div>

                    {/* Inline Delete Confirmation */}
                    <div className="flex items-center gap-1.5">
                      {isConfirmingDelete ? (
                        <div className="flex items-center gap-1.5 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-2.5 py-1">
                          <span className="text-xs font-medium text-[var(--danger)]">
                            Delete form?
                          </span>
                          <button
                            type="button"
                            onClick={() => handleDeleteForm(form.id)}
                            disabled={isDeleting}
                            className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md bg-[var(--danger)] px-2 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-60"
                          >
                            {isDeleting ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              'Confirm'
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            disabled={isDeleting}
                            className="inline-flex h-6 cursor-pointer items-center rounded-md px-2 text-xs font-medium text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-page)] hover:text-[var(--fg-primary)]"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(form.id)}
                          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-[var(--fg-muted)] transition-colors hover:bg-[var(--danger-bg)] hover:text-[var(--danger)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Delete</span>
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>

      {/* Submissions Drawer */}
      <SubmissionsDrawer
        form={activeDrawerForm}
        onClose={() => setActiveDrawerFormId(null)}
        onSubmissionsLoaded={handleSubmissionsLoaded}
      />
    </div>
  );
}
