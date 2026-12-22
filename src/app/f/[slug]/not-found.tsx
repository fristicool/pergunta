import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

export default function FormNotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[var(--bg-page)] px-6 text-center text-[var(--fg-primary)]">
      <div className="max-w-md space-y-4">
        <div className="mx-auto inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] font-mono text-sm font-semibold text-[var(--fg-secondary)]">
          404
        </div>
        <h1 className="text-2xl font-semibold tracking-tight">
          Form not found
        </h1>
        <p className="text-sm text-[var(--fg-secondary)]">
          The form you&apos;re looking for doesn&apos;t exist or may have been
          removed.
        </p>
        <div className="pt-2">
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-hover)]"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
