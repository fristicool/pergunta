'use client';

import React, { useMemo, useState } from 'react';
import { Check, Clock, History, RotateCcw } from 'lucide-react';
import type { ScriptRevision } from '@/lib/types';

export interface HistoryTabProps {
  revisions: ScriptRevision[];
  currentClientScript: string;
  currentServerScript: string;
  onRestoreRevision: (revision: ScriptRevision) => void;
}

interface DiffLine {
  kind: 'same' | 'add' | 'remove';
  text: string;
}

function computeLineDiff(beforeText: string, afterText: string): {
  lines: DiffLine[];
  added: number;
  removed: number;
} {
  if (beforeText === afterText) {
    return { lines: [], added: 0, removed: 0 };
  }

  const a = beforeText ? beforeText.split('\n') : [];
  const b = afterText ? afterText.split('\n') : [];

  // Guard LCS matrix size on very large files
  if (a.length * b.length > 100_000) {
    const lines: DiffLine[] = [
      ...a.map((text) => ({ kind: 'remove' as const, text })),
      ...b.map((text) => ({ kind: 'add' as const, text })),
    ];
    return { lines, added: b.length, removed: a.length };
  }

  const m = a.length;
  const n = b.length;
  const dp: Uint32Array[] = Array.from(
    { length: m + 1 },
    () => new Uint32Array(n + 1)
  );

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  let added = 0;
  let removed = 0;

  while (i < m && j < n) {
    if (a[i] === b[j]) {
      lines.push({ kind: 'same', text: a[i] });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      lines.push({ kind: 'remove', text: a[i] });
      removed += 1;
      i += 1;
    } else {
      lines.push({ kind: 'add', text: b[j] });
      added += 1;
      j += 1;
    }
  }

  while (i < m) {
    lines.push({ kind: 'remove', text: a[i] });
    removed += 1;
    i += 1;
  }

  while (j < n) {
    lines.push({ kind: 'add', text: b[j] });
    added += 1;
    j += 1;
  }

  return { lines, added, removed };
}

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function DiffSection({
  title,
  revisionCode,
  currentCode,
}: {
  title: string;
  revisionCode: string;
  currentCode: string;
}) {
  const diff = useMemo(
    () => computeLineDiff(revisionCode, currentCode),
    [revisionCode, currentCode]
  );

  const isIdentical = revisionCode === currentCode;

  return (
    <div className="rounded-lg border border-[#EBEBEA] bg-white">
      <div className="flex items-center justify-between border-b border-[#EBEBEA] bg-[#FBFBFB] px-3 py-1.5">
        <span className="font-mono text-[11.5px] font-medium text-[#37352F]">
          {title}
        </span>
        {isIdentical ? (
          <span className="text-[11px] text-[#9B9A97]">No changes</span>
        ) : (
          <span className="flex items-center gap-2 font-mono text-[11px]">
            <span className="text-[#0F766E]">+{diff.added}</span>
            <span className="text-[#D44C47]">-{diff.removed}</span>
          </span>
        )}
      </div>

      {!isIdentical && (
        <div className="max-h-56 overflow-auto font-mono text-[11.5px] leading-relaxed">
          {diff.lines.map((line, idx) => (
            <div
              key={idx}
              className={`flex px-2.5 py-0.5 whitespace-pre ${
                line.kind === 'add'
                  ? 'bg-[#ECFDF5] text-[#065F46]'
                  : line.kind === 'remove'
                    ? 'bg-[#FDF2F2] text-[#991B1B]'
                    : 'bg-white text-[#787774]'
              }`}
            >
              <span className="mr-2 w-3 shrink-0 select-none opacity-70">
                {line.kind === 'add' ? '+' : line.kind === 'remove' ? '-' : ' '}
              </span>
              <span className="min-w-0 flex-1">{line.text || ' '}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function HistoryTab({
  revisions,
  currentClientScript,
  currentServerScript,
  onRestoreRevision,
}: HistoryTabProps) {
  const [selectedId, setSelectedId] = useState<string | null>(
    revisions[0]?.id ?? null
  );
  const [restoredId, setRestoredId] = useState<string | null>(null);

  const selectedRevision = useMemo(() => {
    if (revisions.length === 0) return null;
    return revisions.find((r) => r.id === selectedId) ?? revisions[0];
  }, [revisions, selectedId]);

  const handleRestore = (revision: ScriptRevision) => {
    onRestoreRevision(revision);
    setRestoredId(revision.id);
    setTimeout(() => setRestoredId(null), 1800);
  };

  if (revisions.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center bg-white px-6 text-center">
        <History className="mb-2 h-6 w-6 text-[#C4C3BF]" />
        <p className="text-[13px] font-medium text-[#37352F]">
          No script revisions yet
        </p>
        <p className="mt-1 max-w-[260px] text-[12px] text-[#9B9A97]">
          Save your form after editing <code className="font-mono">client.js</code> or{' '}
          <code className="font-mono">onSubmit.js</code> to record a snapshot here.
        </p>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-hidden bg-white">
      {/* Revision List */}
      <div className="max-h-[38%] shrink-0 overflow-y-auto border-b border-[#EBEBEA]">
        <div className="sticky top-0 z-10 border-b border-[#EBEBEA] bg-[#FBFBFB] px-3 py-1.5 text-[11px] font-medium text-[#787774]">
          Saved Snapshots ({revisions.length})
        </div>
        <div className="divide-y divide-[#EBEBEA]">
          {revisions.map((rev, idx) => {
            const isSelected = selectedRevision?.id === rev.id;
            const matchesCurrent =
              rev.clientScript === currentClientScript &&
              rev.serverScript === currentServerScript;
            return (
              <button
                key={rev.id}
                type="button"
                onClick={() => setSelectedId(rev.id)}
                className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition-colors ${
                  isSelected ? 'bg-[#F5F5F4]' : 'bg-white hover:bg-[#FBFBFB]'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-[12px] font-medium text-[#37352F]">
                      {rev.note || 'Script snapshot'}
                    </span>
                    {idx === 0 && (
                      <span className="shrink-0 rounded bg-[#EBEBEA] px-1.5 py-0.5 text-[10px] font-medium text-[#37352F]">
                        Latest
                      </span>
                    )}
                    {matchesCurrent && (
                      <span className="shrink-0 rounded bg-[#ECFDF5] px-1.5 py-0.5 text-[10px] font-medium text-[#0F766E]">
                        Current
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1 text-[11px] text-[#9B9A97]">
                    <Clock className="h-3 w-3" />
                    <span>{formatTimestamp(rev.createdAt)}</span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Inline Diff Viewer */}
      {selectedRevision && (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-3">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[12px] font-medium text-[#37352F]">
                Snapshot vs. Current Draft
              </div>
              <div className="text-[11px] text-[#9B9A97]">
                <span className="font-mono text-[#991B1B]">-</span> snapshot ·{' '}
                <span className="font-mono text-[#065F46]">+</span> current draft
              </div>
            </div>

            <button
              type="button"
              onClick={() => handleRestore(selectedRevision)}
              disabled={
                selectedRevision.clientScript === currentClientScript &&
                selectedRevision.serverScript === currentServerScript
              }
              className="inline-flex h-7 items-center gap-1.5 rounded-md bg-[#191919] px-2.5 text-[11.5px] font-medium text-white transition-colors hover:bg-[#2F2F2E] disabled:opacity-40"
            >
              {restoredId === selectedRevision.id ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  Restored to draft
                </>
              ) : (
                <>
                  <RotateCcw className="h-3 w-3" />
                  Restore revision
                </>
              )}
            </button>
          </div>

          <div className="space-y-3">
            <DiffSection
              title="client.js"
              revisionCode={selectedRevision.clientScript}
              currentCode={currentClientScript}
            />
            <DiffSection
              title="onSubmit.js"
              revisionCode={selectedRevision.serverScript}
              currentCode={currentServerScript}
            />
          </div>
        </div>
      )}
    </div>
  );
}
