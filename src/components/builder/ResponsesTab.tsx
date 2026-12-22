'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  BarChart3,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Inbox,
  Loader2,
  Mail,
  RefreshCw,
  RotateCcw,
  Share2,
  ShieldCheck,
  Trash2,
  Webhook,
  X,
} from 'lucide-react';
import type {
  Block,
  SubmissionRecord,
  WebhookDeliveryRecord,
  WorkspaceRole,
} from '@/lib/types';
import { AnalyticsPanel } from './AnalyticsPanel';
import { EmailDeliveriesPanel } from './EmailsTab';

interface ResponsesTabProps {
  formId: string;
  slug: string;
  blocks: Block[];
  submissions: SubmissionRecord[];
  userRole?: WorkspaceRole;
  onSubmissionsChange: (next: SubmissionRecord[]) => void;
  onGoToShare: () => void;
}

type ResponsesSubTab = 'submissions' | 'analytics' | 'deliveries' | 'emails';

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

function formatRelativeTime(iso: string): string {
  const date = new Date(iso);
  const ts = date.getTime();
  if (Number.isNaN(ts)) return iso;
  const diffSec = Math.round((Date.now() - ts) / 1000);
  if (diffSec < 10) return 'just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return formatShortDate(iso);
}

function formatSignatureBadge(signature: string): string {
  const trimmed = (signature || '').trim();
  if (!trimmed) return 'unsigned';
  const normalized = trimmed.startsWith('sha256=')
    ? trimmed
    : `sha256=${trimmed}`;
  return normalized.length > 19
    ? `${normalized.slice(0, 19)}…`
    : normalized;
}

function formatFullSignature(signature: string): string {
  const trimmed = (signature || '').trim();
  if (!trimmed) return '(unsigned)';
  return trimmed.startsWith('sha256=') ? trimmed : `sha256=${trimmed}`;
}

function parseR2FileValue(
  value: unknown
): { name: string; key: string; size?: number; type?: string } | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  const rec = value as Record<string, unknown>;
  if (typeof rec.name === 'string' && typeof rec.key === 'string' && rec.key) {
    return {
      name: rec.name,
      key: rec.key,
      size: typeof rec.size === 'number' ? rec.size : undefined,
      type: typeof rec.type === 'string' ? rec.type : undefined,
    };
  }
  return null;
}

function formatCellValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) {
    if (value.length === 0) return '—';
    if (value.every((v) => typeof v === 'string' || typeof v === 'number')) {
      return value.join(', ');
    }
    return `${value.length} ${value.length === 1 ? 'item' : 'items'}`;
  }
  if (typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    if (
      typeof rec.name === 'string' &&
      (typeof rec.dataUrl === 'string' || typeof rec.key === 'string')
    ) {
      return rec.name;
    }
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
  'combobox',
  'radio',
  'multiselect',
  'checkbox',
  'date',
  'rating',
  'scale',
  'slider',
  'file',
  'signature',
  'repeater',
  'computed',
  'hidden',
]);

function flattenDataBlocks(blocks: Block[]): Block[] {
  const result: Block[] = [];
  for (const block of blocks) {
    if (!block) continue;
    if (block.type === 'section' && Array.isArray(block.children)) {
      result.push(...flattenDataBlocks(block.children));
      continue;
    }
    if (block.key && DATA_BLOCK_TYPES.has(block.type)) {
      result.push(block);
    }
  }
  return result;
}

export function ResponsesTab({
  formId,
  slug,
  blocks,
  submissions,
  userRole = 'admin',
  onSubmissionsChange,
  onGoToShare,
}: ResponsesTabProps) {
  const canReplayWebhooks = userRole !== 'editor';
  const [subTab, setSubTab] = useState<ResponsesSubTab>('submissions');

  // Submissions state
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Escape key closes response inspector slide-over
  useEffect(() => {
    if (!selectedId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedId]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Webhook deliveries state
  const [deliveries, setDeliveries] = useState<WebhookDeliveryRecord[]>([]);
  const [deliveriesLoaded, setDeliveriesLoaded] = useState(false);
  const [isLoadingDeliveries, setIsLoadingDeliveries] = useState(false);
  const [deliveryError, setDeliveryError] = useState<string | null>(null);
  const [expandedDeliveryId, setExpandedDeliveryId] = useState<string | null>(
    null
  );
  const [replayingId, setReplayingId] = useState<string | null>(null);
  const [copiedDeliveryField, setCopiedDeliveryField] = useState<string | null>(
    null
  );
  const fetchedDeliveriesForFormRef = useRef<string | null>(null);

  const fetchDeliveries = useCallback(async () => {
    setIsLoadingDeliveries(true);
    setDeliveryError(null);
    try {
      const res = await fetch(`/api/forms/${formId}/deliveries`, {
        cache: 'no-store',
      });
      const data = (await res.json().catch(() => ({}))) as {
        deliveries?: WebhookDeliveryRecord[];
        error?: string;
      };
      if (!res.ok || !Array.isArray(data.deliveries)) {
        setDeliveryError(data.error || 'Failed to load webhook deliveries');
        return;
      }
      setDeliveries(data.deliveries);
      setDeliveriesLoaded(true);
      fetchedDeliveriesForFormRef.current = formId;
    } catch (err) {
      setDeliveryError(
        err instanceof Error
          ? err.message
          : 'Network error while loading deliveries'
      );
    } finally {
      setIsLoadingDeliveries(false);
    }
  }, [formId]);

  useEffect(() => {
    if (subTab !== 'deliveries') return;
    if (fetchedDeliveriesForFormRef.current === formId) return;
    void fetchDeliveries();
  }, [subTab, formId, fetchDeliveries]);

  const handleReplayDelivery = async (delivery: WebhookDeliveryRecord) => {
    setReplayingId(delivery.id);
    setDeliveryError(null);
    try {
      const res = await fetch(
        `/api/forms/${formId}/deliveries/${delivery.id}/replay`,
        { method: 'POST' }
      );
      const data = (await res.json().catch(() => ({}))) as {
        delivery?: WebhookDeliveryRecord;
        error?: string;
      };
      if (!res.ok || !data.delivery) {
        setDeliveryError(
          data.error || `Replay failed (HTTP ${res.status})`
        );
        return;
      }
      const replayed = data.delivery;
      setDeliveries((prev) => [replayed, ...prev]);
      setExpandedDeliveryId(replayed.id);
      if (!replayed.ok && replayed.error) {
        setDeliveryError(`Replayed delivery failed: ${replayed.error}`);
      }
    } catch (err) {
      setDeliveryError(
        err instanceof Error
          ? err.message
          : 'Network error while replaying webhook'
      );
    } finally {
      setReplayingId(null);
    }
  };

  const handleCopyDeliveryText = async (token: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedDeliveryField(token);
      setTimeout(() => setCopiedDeliveryField(null), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  const dataBlocks = useMemo(() => flattenDataBlocks(blocks), [blocks]);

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

  const hasPayments = useMemo(
    () => submissions.some((sub) => Boolean(sub.paymentStatus)),
    [submissions]
  );

  const selectedSubmission = useMemo(
    () => submissions.find((s) => s.id === selectedId) ?? null,
    [submissions, selectedId]
  );

  const latestTimestamp = submissions[0]?.createdAt ?? null;
  const latestDeliveryTimestamp = deliveries[0]?.createdAt ?? null;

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

    const hasAnyPayment = submissions.some((s) => Boolean(s.paymentStatus));

    const headers = [
      'submission_id',
      'submitted_at',
      ...(hasAnyPayment
        ? ['payment_status', 'payment_provider', 'payment_amount_cents', 'payment_currency']
        : []),
      ...allKeys,
      'server_output',
    ];
    const rows = submissions.map((sub) => [
      escapeCsvCell(sub.id),
      escapeCsvCell(sub.createdAt),
      ...(hasAnyPayment
        ? [
            escapeCsvCell(sub.paymentStatus ?? ''),
            escapeCsvCell(sub.paymentProvider ?? ''),
            escapeCsvCell(sub.paymentAmountCents ?? ''),
            escapeCsvCell(sub.paymentCurrency ?? ''),
          ]
        : []),
      ...allKeys.map((k) => escapeCsvCell(sub.values?.[k])),
      escapeCsvCell(sub.serverOutput ? JSON.stringify(sub.serverOutput) : ''),
    ]);

    const csv = [
      headers.map(escapeCsvCell).join(','),
      ...rows.map((r) => r.join(',')),
    ].join('\r\n');

    triggerDownload(
      `${slug || 'form'}-responses.csv`,
      csv,
      'text/csv;charset=utf-8;'
    );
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
        {/* Top Summary Strip + Segmented Sub-Tab Switcher */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#EBEBEA] pb-5">
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[#37352F]">
                Responses
              </h1>

              {/* Tally-style Segmented Sub-Tab Bar */}
              <div
                role="tablist"
                aria-label="Responses views"
                className="inline-flex rounded-md border border-[#DFDFDE] bg-[#FBFBFB] p-0.5 text-[12px]"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={subTab === 'submissions'}
                  onClick={() => setSubTab('submissions')}
                  className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 font-medium transition-colors ${
                    subTab === 'submissions'
                      ? 'bg-[#191919] text-white'
                      : 'text-[#787774] hover:text-[#37352F]'
                  }`}
                >
                  <span>Submissions</span>
                  <span
                    className={`font-mono text-[10.5px] tabular-nums ${
                      subTab === 'submissions'
                        ? 'text-white/75'
                        : 'text-[#9B9A97]'
                    }`}
                  >
                    {submissions.length}
                  </span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={subTab === 'analytics'}
                  onClick={() => setSubTab('analytics')}
                  className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 font-medium transition-colors ${
                    subTab === 'analytics'
                      ? 'bg-[#191919] text-white'
                      : 'text-[#787774] hover:text-[#37352F]'
                  }`}
                >
                  <BarChart3 className="h-3 w-3" />
                  <span>Analytics</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={subTab === 'deliveries'}
                  onClick={() => setSubTab('deliveries')}
                  className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 font-medium transition-colors ${
                    subTab === 'deliveries'
                      ? 'bg-[#191919] text-white'
                      : 'text-[#787774] hover:text-[#37352F]'
                  }`}
                >
                  <Webhook className="h-3 w-3" />
                  <span>Deliveries</span>
                  {deliveriesLoaded && (
                    <span
                      className={`font-mono text-[10.5px] tabular-nums ${
                        subTab === 'deliveries'
                          ? 'text-white/75'
                          : 'text-[#9B9A97]'
                      }`}
                    >
                      {deliveries.length}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={subTab === 'emails'}
                  onClick={() => setSubTab('emails')}
                  className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 font-medium transition-colors ${
                    subTab === 'emails'
                      ? 'bg-[#191919] text-white'
                      : 'text-[#787774] hover:text-[#37352F]'
                  }`}
                >
                  <Mail className="h-3 w-3" />
                  <span>Emails</span>
                </button>
              </div>
            </div>

            {subTab === 'submissions' ? (
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-[#787774]">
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
            ) : subTab === 'deliveries' ? (
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-[#787774]">
                <span className="tabular-nums">
                  <strong className="font-semibold text-[#37352F]">
                    {deliveries.length}
                  </strong>{' '}
                  {deliveries.length === 1
                    ? 'webhook delivery'
                    : 'webhook deliveries'}
                </span>
                {latestDeliveryTimestamp && (
                  <>
                    <span className="text-[#DFDFDE]">·</span>
                    <span suppressHydrationWarning>
                      Latest {formatRelativeTime(latestDeliveryTimestamp)}
                    </span>
                  </>
                )}
              </div>
            ) : null}
          </div>

          {subTab === 'submissions' ? (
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
          ) : subTab === 'deliveries' ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void fetchDeliveries()}
                disabled={isLoadingDeliveries}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#EBEBEA] bg-white px-2.5 text-[12.5px] font-medium text-[#787774] transition-colors hover:bg-[#F5F5F4] hover:text-[#37352F] disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${
                    isLoadingDeliveries ? 'animate-spin' : ''
                  }`}
                />
                Refresh
              </button>
            </div>
          ) : null}
        </div>

        {/* SUB-TAB 1: SUBMISSIONS */}
        {subTab === 'analytics' && (
          <div className="mt-6">
            <AnalyticsPanel formId={formId} />
          </div>
        )}

        {subTab === 'emails' && (
          <div className="mt-6">
            <EmailDeliveriesPanel formId={formId} />
          </div>
        )}

        {subTab === 'submissions' && (
          <>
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
                      {hasPayments && (
                        <th className="whitespace-nowrap py-2.5 pr-4 font-medium">
                          Payment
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
                          {hasPayments && (
                            <td className="whitespace-nowrap py-3 pr-4">
                              {sub.paymentStatus ? (
                                <span
                                  className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium capitalize ${
                                    sub.paymentStatus === 'paid'
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : sub.paymentStatus === 'pending'
                                        ? 'bg-amber-50 text-amber-700'
                                        : 'bg-red-50 text-red-700'
                                  }`}
                                >
                                  <span>{sub.paymentStatus}</span>
                                  {typeof sub.paymentAmountCents === 'number' && (
                                    <span className="font-mono tabular-nums">
                                      {(sub.paymentAmountCents / 100).toFixed(2)}{' '}
                                      {(sub.paymentCurrency ?? 'EUR').toUpperCase()}
                                    </span>
                                  )}
                                </span>
                              ) : (
                                <span className="text-[#9B9A97]">—</span>
                              )}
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
          </>
        )}

        {/* SUB-TAB 2: WEBHOOK DELIVERIES */}
        {subTab === 'deliveries' && (
          <>
            {deliveryError && (
              <div
                role="alert"
                className="mt-4 flex items-start justify-between gap-2 rounded-md border border-[#F5C2C2] bg-[#FDF2F2] px-3 py-2 text-[12.5px] text-[#D44C47]"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span className="whitespace-pre-wrap break-words">
                    {deliveryError}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setDeliveryError(null)}
                  aria-label="Dismiss error"
                  className="shrink-0 rounded p-0.5 text-[#D44C47]/70 hover:text-[#D44C47]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {isLoadingDeliveries && !deliveriesLoaded ? (
              <div className="flex items-center justify-center gap-2 py-20 text-[13px] text-[#787774]">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading webhook deliveries...
              </div>
            ) : deliveries.length === 0 ? (
              <div className="py-20 text-center">
                <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full border border-[#EBEBEA] bg-[#FBFBFB] text-[#9B9A97]">
                  <Webhook className="h-4 w-4" />
                </div>
                <h2 className="mt-3 text-[15px] font-medium text-[#37352F]">
                  No webhook deliveries yet
                </h2>
                <p className="mx-auto mt-1 max-w-md text-[13px] text-[#787774]">
                  Send HMAC-SHA256 signed webhooks with automatic retries from{' '}
                  <code className="rounded bg-[#F5F5F4] px-1 py-0.5 font-mono text-[12px] text-[#37352F]">
                    onSubmit.js
                  </code>{' '}
                  using{' '}
                  <code className="rounded bg-[#F5F5F4] px-1 py-0.5 font-mono text-[12px] text-[#37352F]">
                    await ctx.webhook(url, payload)
                  </code>
                  .
                </p>
                <pre className="mx-auto mt-5 max-w-md overflow-x-auto rounded-md border border-[#EBEBEA] bg-[#FBFBFB] p-3 text-left font-mono text-[11.5px] leading-relaxed text-[#37352F]">
{`await ctx.webhook('https://hooks.example.com/events', {
  event: 'form.submitted',
  values,
}, { secret: ctx.secrets.WEBHOOK_SECRET });`}
                </pre>
              </div>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <div className="divide-y divide-[#EBEBEA] border-y border-[#EBEBEA]">
                  {deliveries.map((delivery) => {
                    const isExpanded = expandedDeliveryId === delivery.id;
                    const isReplaying = replayingId === delivery.id;
                    const statusLabel = delivery.ok
                      ? `${delivery.statusCode ?? 200} OK`
                      : delivery.statusCode
                        ? String(delivery.statusCode)
                        : 'ERR';
                    const fullSignature = formatFullSignature(
                      delivery.signature
                    );

                    return (
                      <div key={delivery.id} className="bg-white">
                        {/* Delivery Row */}
                        <div
                          role="button"
                          tabIndex={0}
                          aria-expanded={isExpanded}
                          onClick={() =>
                            setExpandedDeliveryId((prev) =>
                              prev === delivery.id ? null : delivery.id
                            )
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setExpandedDeliveryId((prev) =>
                                prev === delivery.id ? null : delivery.id
                              );
                            }
                          }}
                          className={`group flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-2 px-2 py-3 text-[12.5px] transition-colors ${
                            isExpanded ? 'bg-[#F5F5F4]/80' : 'hover:bg-[#FBFBFB]'
                          }`}
                        >
                          {/* Expand Chevron */}
                          <span className="shrink-0 text-[#9B9A97]">
                            {isExpanded ? (
                              <ChevronDown className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5" />
                            )}
                          </span>

                          {/* Status Pill */}
                          <span
                            className={`inline-flex shrink-0 items-center rounded px-1.5 py-0.5 font-mono text-[11px] font-medium ${
                              delivery.ok
                                ? 'bg-[#ECFDF5] text-[#0F766E]'
                                : 'bg-[#FDF2F2] text-[#D44C47]'
                            }`}
                          >
                            {statusLabel}
                          </span>

                          {/* Target URL */}
                          <span
                            className="min-w-[160px] flex-1 truncate font-mono text-[12px] text-[#37352F]"
                            title={delivery.url}
                          >
                            {delivery.url}
                          </span>

                          {/* Attempts Badge */}
                          <span className="shrink-0 rounded border border-[#EBEBEA] bg-[#FBFBFB] px-1.5 py-0.5 font-mono text-[11px] text-[#787774]">
                            {delivery.attempts}{' '}
                            {delivery.attempts === 1 ? 'attempt' : 'attempts'}
                          </span>

                          {/* Duration */}
                          <span className="shrink-0 font-mono text-[11.5px] tabular-nums text-[#787774]">
                            {delivery.durationMs}ms
                          </span>

                          {/* Truncated HMAC-SHA256 Signature Badge */}
                          <span
                            title={fullSignature}
                            className="hidden shrink-0 items-center gap-1 rounded border border-[#EBEBEA] bg-white px-1.5 py-0.5 font-mono text-[10.5px] text-[#787774] sm:inline-flex"
                          >
                            <ShieldCheck className="h-3 w-3 text-[#9B9A97]" />
                            {formatSignatureBadge(delivery.signature)}
                          </span>

                          {/* Relative Timestamp */}
                          <span
                            suppressHydrationWarning
                            title={formatShortDate(delivery.createdAt)}
                            className="shrink-0 text-[12px] tabular-nums text-[#9B9A97]"
                          >
                            {formatRelativeTime(delivery.createdAt)}
                          </span>

                          {/* 1-Click Replay Button (Developers & Admins only) */}
                          {canReplayWebhooks && (
                            <button
                              type="button"
                              disabled={isReplaying}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleReplayDelivery(delivery);
                              }}
                              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-[#DFDFDE] bg-white px-2 text-[11.5px] font-medium text-[#37352F] transition-colors hover:bg-[#F5F5F4] disabled:opacity-50"
                            >
                              {isReplaying ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <RotateCcw className="h-3 w-3 text-[#787774]" />
                              )}
                              Replay
                            </button>
                          )}
                        </div>

                        {/* Expanded Inspector */}
                        {isExpanded && (
                          <div className="space-y-4 border-t border-[#EBEBEA] bg-[#FBFBFB] px-4 py-4 text-[12px]">
                            {/* Metadata Strip */}
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-[#787774]">
                              <span>
                                ID:{' '}
                                <code className="font-mono text-[#37352F]">
                                  {delivery.id}
                                </code>
                              </span>
                              {delivery.submissionId && (
                                <span>
                                  Submission:{' '}
                                  <code className="font-mono text-[#37352F]">
                                    {delivery.submissionId}
                                  </code>
                                </span>
                              )}
                              <span suppressHydrationWarning>
                                Sent {formatShortDate(delivery.createdAt)}
                              </span>
                            </div>

                            {/* Target URL */}
                            <div>
                              <div className="text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#9B9A97]">
                                Target URL
                              </div>
                              <div className="mt-1 whitespace-pre-wrap break-words rounded border border-[#EBEBEA] bg-white px-2.5 py-1.5 font-mono text-[11.5px] text-[#37352F]">
                                {delivery.url}
                              </div>
                            </div>

                            {/* Full X-Pergunta-Signature */}
                            <div>
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#9B9A97]">
                                  X-Pergunta-Signature
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleCopyDeliveryText(
                                      `sig:${delivery.id}`,
                                      fullSignature
                                    )
                                  }
                                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-[#787774] hover:bg-white hover:text-[#37352F]"
                                >
                                  {copiedDeliveryField ===
                                  `sig:${delivery.id}` ? (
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
                              <div className="mt-1 whitespace-pre-wrap break-words rounded border border-[#EBEBEA] bg-white px-2.5 py-1.5 font-mono text-[11.5px] text-[#37352F]">
                                {fullSignature}
                              </div>
                            </div>

                            {/* Error (if any) */}
                            {delivery.error && (
                              <div>
                                <div className="text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#D44C47]">
                                  Error
                                </div>
                                <pre className="mt-1 whitespace-pre-wrap break-words rounded border border-[#F5C2C2] bg-[#FDF2F2] p-2.5 font-mono text-[11.5px] text-[#D44C47]">
                                  {delivery.error}
                                </pre>
                              </div>
                            )}

                            {/* Response Preview */}
                            {delivery.responsePreview !== null &&
                              delivery.responsePreview !== '' && (
                                <div>
                                  <div className="text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#9B9A97]">
                                    Response Preview
                                  </div>
                                  <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded border border-[#EBEBEA] bg-white p-2.5 font-mono text-[11.5px] leading-relaxed text-[#37352F]">
                                    {delivery.responsePreview}
                                  </pre>
                                </div>
                              )}

                            {/* Full JSON Payload */}
                            <div>
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[10.5px] font-medium uppercase tracking-[0.06em] text-[#9B9A97]">
                                  JSON Payload
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleCopyDeliveryText(
                                      `payload:${delivery.id}`,
                                      JSON.stringify(delivery.payload, null, 2)
                                    )
                                  }
                                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-[#787774] hover:bg-white hover:text-[#37352F]"
                                >
                                  {copiedDeliveryField ===
                                  `payload:${delivery.id}` ? (
                                    <>
                                      <Check className="h-3 w-3 text-[#0F766E]" />
                                      Copied
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="h-3 w-3" />
                                      Copy JSON
                                    </>
                                  )}
                                </button>
                              </div>
                              <pre className="mt-1 max-h-56 overflow-auto whitespace-pre-wrap break-words rounded border border-[#EBEBEA] bg-white p-2.5 font-mono text-[11.5px] leading-relaxed text-[#37352F]">
                                {JSON.stringify(delivery.payload, null, 2)}
                              </pre>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Slide-Over Response Inspector */}
      {subTab === 'submissions' && selectedSubmission && (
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
                <a
                  href={`/api/forms/${formId}/submissions/${selectedSubmission.id}/invoice.pdf`}
                  title="Download PDF invoice / receipt"
                  aria-label="Download PDF invoice"
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[12px] text-[#787774] hover:bg-[#F5F5F4] hover:text-[#37352F]"
                >
                  <Download className="h-3.5 w-3.5" />
                  PDF
                </a>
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
              {/* Payment Summary (when applicable) */}
              {selectedSubmission.paymentStatus && (
                <div className="rounded-md border border-[#EBEBEA] bg-[#FAF9F7] px-3.5 py-2.5 text-[12.5px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#9B9A97]">
                      Payment ({selectedSubmission.paymentProvider || 'provider'})
                    </span>
                    <span className="rounded-full bg-[#EFEFEE] px-2 py-0.5 text-[11px] font-semibold uppercase text-[#37352F]">
                      {selectedSubmission.paymentStatus}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2 font-mono text-[12px] text-[#37352F]">
                    <span>
                      {selectedSubmission.paymentAmountCents !== null &&
                      selectedSubmission.paymentAmountCents !== undefined
                        ? `${selectedSubmission.paymentCurrency || 'EUR'} ${(selectedSubmission.paymentAmountCents / 100).toFixed(2)}`
                        : '—'}
                    </span>
                    {selectedSubmission.paymentExternalId && (
                      <span className="truncate text-[#787774]">
                        {selectedSubmission.paymentExternalId}
                      </span>
                    )}
                  </div>
                </div>
              )}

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
                        const r2File = parseR2FileValue(val);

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
                              {r2File ? (
                                <div className="flex items-center justify-between gap-2 rounded border border-[#EBEBEA] bg-[#FBFBFB] px-2.5 py-1.5 text-[12.5px]">
                                  <span className="truncate font-medium text-[#37352F]">
                                    {r2File.name}
                                  </span>
                                  <a
                                    href={`/api/forms/${formId}/uploads/sign?key=${encodeURIComponent(
                                      r2File.key
                                    )}&filename=${encodeURIComponent(
                                      r2File.name
                                    )}&redirect=1`}
                                    className="inline-flex shrink-0 items-center gap-1 rounded border border-[#DFDFDE] bg-white px-2 py-0.5 text-[11.5px] font-medium text-[#37352F] transition-colors hover:bg-[#F5F5F4]"
                                  >
                                    <Download className="h-3 w-3 text-[#787774]" />
                                    Download
                                  </a>
                                </div>
                              ) : typeof val === 'string' &&
                                val.startsWith('data:image/') ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={val}
                                  alt={label}
                                  className="max-h-32 rounded border border-[#EBEBEA] bg-white p-1"
                                />
                              ) : Array.isArray(val) ? (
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
