'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Check,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Inbox,
  Loader2,
  RefreshCw,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import type { Block, SubmissionRecord } from '@/lib/types';

interface ResponsesTabProps {
  formId: string;
  slug: string;
  blocks: Block[];
  submissions: SubmissionRecord[];
  onSubmissionsChange: (next: SubmissionRecord[]) => void;
  onGoToShare: () => void;
}

function escapeCsvCell(value: unknown): string {
  let str: string;
  if (value === null || value === undefined) {
    str = '';
  } else if (typeof value === 'object') {
    str = JSON.stringify(value);
  } else {
    str = String(value);
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function formatCellValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) {
    if (value.length === 0) return '—';
    return `${value.length} ${value.length === 1 ? 'item' : 'items'}`;
  }
  if (typeof value === 'object') {
    return JSON.stringify(value);
  }
  return String(value);
}

function triggerDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

const DATA_BLOCK_TYPES = new Set([
  'text',
  'textarea',
  'number',
  'email',
  'select',
  'checkbox',
  'date',
  'rating',
  'repeater',
  'computed',
  'hidden',
]);

export function ResponsesTab({
  formId,
  slug,
  blocks,
  submissions,
  onSubmissionsChange,
  onGoToShare,
}: ResponsesTabProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const dataBlocks = useMemo(
    () => blocks.filter((b) => b.key && DATA_BLOCK_TYPES.has(b.type)),
    [blocks]
  );

  // Pick top 5 keys for table columns
  const tableColumns = useMemo(() => {
    const cols: { key: string; label: string }[] = [];
    const seen = new Set<string>();

    for (const block of dataBlocks) {
      if (cols.length >= 5) break;
      if (seen.has(block.key)) continue;
      seen.add(block.key);
      cols.push({
        key: block.key,
        label: block.label?.trim() || block.key,
      });
    }

    // Fallback to keys present in submissions if form has fewer than 5 data blocks
    if (cols.length < 5) {
      for (const sub of submissions) {
        for (const key of Object.keys(sub.values ?? {})) {
          if (cols.length >= 5) break;
          if (seen.has(key)) continue;
          seen.add(key);
          cols.push({ key, label: key });
        }
        if (cols.length >= 5) break;
      }
    }

    return cols;
  }, [dataBlocks, submissions]);

  const hasReferenceCode = useMemo(
    () =>
      submissions.some(
        (sub) =>
          sub.serverOutput &&
          typeof sub.serverOutput.referenceCode === 'string' &&
          sub.serverOutput.referenceCode.length > 0
      ),
    [submissions]
  );

  const selectedSubmission = useMemo(
    () => submissions.find((s) => s.id === selectedId) ?? null,
    [submissions, selectedId]
  );

  const latestTimestamp = submissions[0]?.createdAt ?? null;

  const handleRefresh = async () => {
    setIsRefreshing(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/forms/${formId}`, { cache: 'no-store' });
      const data = (await res.json().catch(() => ({}))) as {
        submissions?: SubmissionRecord[];
        error?: string;
      };
      if (!res.ok || !Array.isArray(data.submissions)) {
        setErrorMsg(data.error || 'Failed to refresh responses');
        return;
      }
      onSubmissionsChange(data.submissions);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Network error while refreshing'
      );
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleDelete = async (submissionId: string) => {
    setDeletingId(submissionId);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/forms/${formId}/submissions/${submissionId}`,
        { method: 'DELETE' }
      );
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        setErrorMsg(data.error || 'Failed to delete response');
        return;
      }
      onSubmissionsChange(submissions.filter((s) => s.id !== submissionId));
      if (selectedId === submissionId) {
        setSelectedId(null);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Network error while deleting'
      );
    } finally {
      setDeletingId(null);
    }
  };

  const handleExportCsv = () => {
    const allKeys: string[] = [];
    const seen = new Set<string>();

    for (const block of dataBlocks) {
      if (!seen.has(block.key)) {
        seen.add(block.key);
        allKeys.push(block.key);
      }
    }
    for (const sub of submissions) {
      for (const k of Object.keys(sub.values ?? {})) {
        if (!seen.has(k)) {
          seen.add(k);
          allKeys.push(k);
        }
      }
    }

    const headers = [
      'submission_id',
      'submitted_at',
      ...allKeys,
      'server_output',
    ];
    const rows = submissions.map((sub) => [
      escapeCsvCell(sub.id),
      escapeCsvCell(sub.createdAt),
      ...allKeys.map((k) => escapeCsvCell(sub.values?.[k])),
      escapeCsvCell(sub.serverOutput ? JSON.stringify(sub.serverOutput) : ''),
    ]);

    const csv = [
      headers.map(escapeCsvCell).join(','),
      ...rows.map((r) => r.join(',')),
    ].join('\r\n');

    triggerDownload(`${slug || 'form'}-responses.csv`, csv, 'text/csv;charset=utf-8;');
  };

  const handleExportJson = () => {
    const json = JSON.stringify(submissions, null, 2);
    triggerDownload(
      `${slug || 'form'}-responses.json`,
      json,
      'application/json;charset=utf-8;'
    );
  };

  const handleCopySubmission = async (sub: SubmissionRecord) => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(sub, null, 2));
      setCopiedId(sub.id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  // Block label lookup for Response Inspector
  const blockByKey = useMemo(() => {
    const map = new Map<string, Block>();
    for (const b of dataBlocks) {
      map.set(b.key, b);
    }
    return map;
  }, [dataBlocks]);

  return (
    <div className="relative h-full overflow-y-auto bg-white">
      <div className="mx-auto max-w-[960px] px-6 py-8 sm:px-8">
        {/* Top Summary Strip */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#EBEBEA] pb-5">
          <div>
            <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[#37352F]">
              Responses
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-[#787774]">
              <span className="tabular-nums">
                <strong className="font-semibold text-[#37352F]">
                  {submissions.length}
                </strong>{' '}
                {submissions.length === 1 ? 'response' : 'responses'}
              </span>
              {latestTimestamp && (
                <>
                  <span className="text-[#DFDFDE]">·</span>
                  <span suppressHydrationWarning>
                    Latest {formatShortDate(latestTimestamp)}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleRefresh()}
              disabled={isRefreshing}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#EBEBEA] bg-white px-2.5 text-[12.5px] font-medium text-[#787774] transition-colors hover:bg-[#F5F5F4] hover:text-[#37352F] disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
              />
              Refresh
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={submissions.length === 0}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#EBEBEA] bg-white px-2.5 text-[12.5px] font-medium text-[#37352F] transition-colors hover:bg-[#F5F5F4] disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5 text-[#787774]" />
              Export CSV
            </button>

            <button
              type="button"
              onClick={handleExportJson}
              disabled={submissions.length === 0}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#EBEBEA] bg-white px-2.5 text-[12.5px] font-medium text-[#37352F] transition-colors hover:bg-[#F5F5F4] disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5 text-[#787774]" />
              Export JSON
            </button>
          </div>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="mt-4 rounded-md border border-[#F5C2C2] bg-[#FDF2F2] px-3 py-2 text-[12.5px] text-[#D44C47]"
          >
            {errorMsg}
          </div>
        )}

        {/* Empty State */}
        {submissions.length === 0 ? (
          <div className="py-20 text-center">
            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full border border-[#EBEBEA] bg-[#FBFBFB] text-[#9B9A97]">
              <Inbox className="h-4 w-4" />
            </div>
            <h2 className="mt-3 text-[15px] font-medium text-[#37352F]">
              No responses yet
            </h2>
            <p className="mt-1 text-[13px] text-[#787774]">
              Share your form or submit a test entry to see responses appear
              here.
            </p>
            <div className="mt-5 flex items-center justify-center gap-2.5">
              <Link
                href={`/f/${encodeURIComponent(slug)}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#191919] px-3 text-[13px] font-medium text-white transition-colors hover:bg-[#2F2F2E]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Open live form
              </Link>
              <button
                type="button"
                onClick={onGoToShare}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#EBEBEA] bg-white px-3 text-[13px] font-medium text-[#37352F] transition-colors hover:bg-[#F5F5F4]"
              >
                <Share2 className="h-3.5 w-3.5 text-[#787774]" />
                Share link
              </button>
            </div>
          </div>
        ) : (
          /* Hairline Spreadsheet Table */
          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-left text-[13px]">
              <thead>
                <tr className="border-b border-[#EBEBEA] text-[11.5px] font-medium text-[#9B9A97]">
                  <th className="whitespace-nowrap py-2.5 pr-4 font-medium">
                    Submitted at
                  </th>
                  {tableColumns.map((col) => (
                    <th
                      key={col.key}
                      className="max-w-[180px] truncate py-2.5 pr-4 font-medium"
                      title={`${col.label} (${col.key})`}
                    >
                      {col.label}
                    </th>
                  ))}
                  {hasReferenceCode && (
                    <th className="whitespace-nowrap py-2.5 pr-4 font-medium">
                      Reference
                    </th>
                  )}
                  <th className="w-16 py-2.5 text-right font-medium">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EBEBEA]">
                {submissions.map((sub) => {
                  const isSelected = sub.id === selectedId;
                  const refCode =
                    sub.serverOutput &&
                    typeof sub.serverOutput.referenceCode === 'string'
                      ? sub.serverOutput.referenceCode
                      : null;

                  return (
                    <tr
                      key={sub.id}
                      onClick={() => setSelectedId(sub.id)}
                      className={`group cursor-pointer transition-colors ${
                        isSelected ? 'bg-[#F5F5F4]' : 'hover:bg-[#FBFBFB]'
                      }`}
                    >
                      <td
                        suppressHydrationWarning
                        className="whitespace-nowrap py-3 pr-4 tabular-nums text-[#787774]"
                      >
                        {formatShortDate(sub.createdAt)}
                      </td>
                      {tableColumns.map((col) => (
                        <td
                          key={col.key}
                          className="max-w-[180px] truncate py-3 pr-4 text-[#37352F]"
                        >
                          {formatCellValue(sub.values?.[col.key])}
                        </td>
                      ))}
                      {hasReferenceCode && (
                        <td className="whitespace-nowrap py-3 pr-4 font-mono text-[12px] text-[#37352F]">
                          {refCode ?? '—'}
                        </td>
                      )}
                      <td
                        onClick={(e) => e.stopPropagation()}
                        className="whitespace-nowrap py-3 text-right"
                      >
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void handleDelete(sub.id)}
                            disabled={deletingId === sub.id}
                            title="Delete response"
                            aria-label="Delete response"
                            className="rounded p-1 text-[#9B9A97] opacity-0 transition-opacity hover:bg-[#FDF2F2] hover:text-[#D44C47] group-hover:opacity-100 focus:opacity-100 disabled:opacity-50"
                          >
                            {deletingId === sub.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="h-3.5 w-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedId(sub.id)}
                            aria-label="Inspect response"
                            className="rounded p-1 text-[#9B9A97] hover:text-[#37352F]"
                          >
                            <ChevronRight className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Slide-Over Response Inspector */}
      {selectedSubmission && (
        <div
          className="fixed inset-0 top-12 z-40 flex justify-end bg-black/15"
          onClick={() => setSelectedId(null)}
        >
          <aside
            aria-label="Response inspector"
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-[440px] flex-col border-l border-[#EBEBEA] bg-white shadow-xl"
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-[#EBEBEA] px-5 py-3.5">
              <div className="min-w-0">
                <div
                  suppressHydrationWarning
                  className="text-[13.5px] font-semibold text-[#37352F]"
                >
                  {formatShortDate(selectedSubmission.createdAt)}
                </div>
                <div className="truncate font-mono text-[11px] text-[#9B9A97]">
                  {selectedSubmission.id}
                </div>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => void handleCopySubmission(selectedSubmission)}
                  title="Copy JSON"
                  aria-label="Copy response JSON"
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[12px] text-[#787774] hover:bg-[#F5F5F4] hover:text-[#37352F]"
                >
                  {copiedId === selectedSubmission.id ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#0F766E]" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete(selectedSubmission.id)}
                  disabled={deletingId === selectedSubmission.id}
                  title="Delete response"
                  aria-label="Delete response"
                  className="rounded-md p-1.5 text-[#9B9A97] hover:bg-[#FDF2F2] hover:text-[#D44C47] disabled:opacity-40"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedId(null)}
                  aria-label="Close response inspector"
                  className="rounded-md p-1.5 text-[#9B9A97] hover:bg-[#F5F5F4] hover:text-[#37352F]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5">
              {/* Formatted Field Values */}
              <div>
                <h3 className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#9B9A97]">
                  Submitted values
                </h3>
                <div className="mt-2 divide-y divide-[#EBEBEA] border-y border-[#EBEBEA]">
                  {Object.entries(selectedSubmission.values ?? {}).length ===
                  0 ? (
                    <div className="py-3 text-[13px] text-[#9B9A97]">
                      No field values recorded.
                    </div>
                  ) : (
                    Object.entries(selectedSubmission.values ?? {}).map(
                      ([key, val]) => {
                        const block = blockByKey.get(key);
                        const label = block?.label?.trim() || key;

                        return (
                          <div key={key} className="py-2.5">
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="text-[12px] font-medium text-[#787774]">
                                {label}
                              </span>
                              <span className="font-mono text-[10.5px] text-[#9B9A97]">
                                {key}
                              </span>
                            </div>
                            <div className="mt-1 text-[13.5px] text-[#37352F]">
                              {Array.isArray(val) ? (
                                <div className="space-y-1.5 pt-0.5">
                                  {val.map((item, idx) => (
                                    <div
                                      key={idx}
                                      className="rounded border border-[#EBEBEA] bg-[#FBFBFB] px-2.5 py-1.5 text-[12px]"
                                    >
                                      {typeof item === 'object' &&
                                      item !== null ? (
                                        <div className="space-y-0.5">
                                          {Object.entries(
                                            item as Record<string, unknown>
                                          ).map(([k, v]) => (
                                            <div
                                              key={k}
                                              className="flex justify-between gap-2"
                                            >
                                              <span className="font-mono text-[11px] text-[#9B9A97]">
                                                {k}
                                              </span>
                                              <span className="text-[#37352F]">
                                                {formatCellValue(v)}
                                              </span>
                                            </div>
                                          ))}
                                        </div>
                                      ) : (
                                        formatCellValue(item)
                                      )}
                                    </div>
                                  ))}
                                </div>
                              ) : block?.type === 'rating' &&
                                typeof val === 'number' ? (
                                <span className="tabular-nums">
                                  {val} / 5 ★
                                </span>
                              ) : (
                                <span className="whitespace-pre-wrap break-words">
                                  {formatCellValue(val)}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      }
                    )
                  )}
                </div>
              </div>

              {/* Server Output JSON */}
              {selectedSubmission.serverOutput && (
                <div>
                  <h3 className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#9B9A97]">
                    Server output (onSubmit.js)
                  </h3>
                  <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-words rounded-md border border-[#EBEBEA] bg-[#FBFBFB] p-3 font-mono text-[11.5px] leading-relaxed text-[#37352F]">
                    {JSON.stringify(selectedSubmission.serverOutput, null, 2)}
                  </pre>
                </div>
              )}

              {/* Raw Values JSON */}
              <div>
                <h3 className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#9B9A97]">
                  Raw values JSON
                </h3>
                <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-words rounded-md border border-[#EBEBEA] bg-[#FBFBFB] p-3 font-mono text-[11.5px] leading-relaxed text-[#787774]">
                  {JSON.stringify(selectedSubmission.values, null, 2)}
                </pre>
              </div>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
