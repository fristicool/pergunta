'use client';

import { useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Braces,
  Check,
  ChevronRight,
  Copy,
  CornerDownLeft,
  Database,
  Globe,
  Loader2,
  RotateCcw,
  Server,
  Terminal,
  Trash2,
  Webhook,
  X,
} from 'lucide-react';
import type {
  FieldUiOverride,
  KvChangeLog,
  OutboundRequestLog,
  ScriptLogEntry,
  SelectOption,
  ServerScriptResult,
  WebhookDeliveryRecord,
} from '@/lib/types';
import type { ScriptRunRecord } from './types';

type DevToolsTab = 'state' | 'logs' | 'server';

interface DevToolsDrawerProps {
  open: boolean;
  onClose: () => void;
  values: Record<string, unknown>;
  errors: Record<string, string | null>;
  optionsOverrides: Record<string, SelectOption[]>;
  fieldOverrides?: Record<string, FieldUiOverride>;
  computedErrors: Record<string, string>;
  scriptRuns: ScriptRunRecord[];
  serverResult: ServerScriptResult | null;
  onClearLogs: () => void;
  onRewind?: (snapshot: Record<string, unknown>) => void;
  onRunRepl?: (expression: string) => Promise<void> | void;
  activeTab?: DevToolsTab;
  onTabChange?: (tab: DevToolsTab) => void;
}

function formatDuration(ms: number): string {
  if (!Number.isFinite(ms)) return '0ms';
  if (ms < 0.01 && ms > 0) return '<0.01ms';
  return `${ms.toFixed(2)}ms`;
}

function formatCompactDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0ms';
  if (ms < 1) return '<1ms';
  return `${Math.round(ms)}ms`;
}

function formatTime(ts: number): string {
  try {
    const d = new Date(ts);
    const pad = (n: number, len = 2) => String(n).padStart(len, '0');
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
  } catch {
    return '';
  }
}

function formatLogArg(arg: unknown): string {
  if (typeof arg === 'string') return arg;
  if (
    typeof arg === 'number' ||
    typeof arg === 'boolean' ||
    arg === null ||
    arg === undefined
  ) {
    return String(arg);
  }
  try {
    return JSON.stringify(arg);
  } catch {
    return String(arg);
  }
}

function formatJson(data: unknown): string {
  try {
    return JSON.stringify(data, null, 2);
  } catch {
    return String(data);
  }
}

function formatCompactValue(value: unknown): string {
  if (typeof value === 'number') {
    return Number.isInteger(value) ? String(value) : value.toFixed(2);
  }
  if (typeof value === 'string') {
    return value.length > 24 ? `${value.slice(0, 21)}…` : value;
  }
  if (typeof value === 'boolean' || value === null || value === undefined) {
    return String(value);
  }
  try {
    const raw = JSON.stringify(value);
    return raw.length > 28 ? `${raw.slice(0, 25)}…` : raw;
  } catch {
    return String(value);
  }
}

function getOutboundStatusBadge(req: OutboundRequestLog): {
  label: string;
  className: string;
} {
  if (req.ok && typeof req.status === 'number') {
    return {
      label: `${req.status} OK`,
      className: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    };
  }
  if (
    req.error &&
    /(block|allow|domain|ssrf|private|forbidden|disallowed|not allowed)/i.test(
      req.error
    )
  ) {
    return {
      label: 'BLOCKED',
      className: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    };
  }
  if (typeof req.status === 'number') {
    return {
      label: `${req.status} ERR`,
      className: 'bg-red-500/15 text-red-300 border-red-500/30',
    };
  }
  return {
    label: 'ERR',
    className: 'bg-red-500/15 text-red-300 border-red-500/30',
  };
}

function getCompactOutboundStatus(req: OutboundRequestLog): {
  label: string;
  className: string;
  isBlocked: boolean;
} {
  if (req.ok && typeof req.status === 'number') {
    return {
      label: String(req.status),
      className: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
      isBlocked: false,
    };
  }
  if (
    req.error &&
    /(block|allow|domain|ssrf|private|forbidden|disallowed|not allowed)/i.test(
      req.error
    )
  ) {
    return {
      label: 'BLOCKED',
      className: 'border-amber-500/30 bg-amber-500/15 text-amber-300',
      isBlocked: true,
    };
  }
  if (typeof req.status === 'number') {
    return {
      label: String(req.status),
      className: 'border-red-500/30 bg-red-500/15 text-red-300',
      isBlocked: false,
    };
  }
  return {
    label: 'ERR',
    className: 'border-red-500/30 bg-red-500/15 text-red-300',
    isBlocked: false,
  };
}

function hookBadgeStyle(hook: ScriptRunRecord['hook']): string {
  switch (hook) {
    case 'onBeforeLoad':
      return 'bg-teal-500/15 text-teal-300 border-teal-500/30';
    case 'prefill':
      return 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30';
    case 'onLoad':
      return 'bg-sky-500/15 text-sky-300 border-sky-500/30';
    case 'onChange':
      return 'bg-violet-500/15 text-violet-300 border-violet-500/30';
    case 'onDebouncedChange':
      return 'bg-purple-500/15 text-purple-300 border-purple-500/30';
    case 'onBlur':
      return 'bg-blue-500/15 text-blue-300 border-blue-500/30';
    case 'onStepChange':
      return 'bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/30';
    case 'onBeforeSubmit':
      return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
    case 'onSubmit':
      return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
    case 'repl':
      return 'bg-lime-500/15 text-lime-300 border-lime-500/30';
  }
}

function kvOpBadge(op: KvChangeLog['op']): { label: string; className: string } {
  switch (op) {
    case 'set':
      return {
        label: 'SET',
        className: 'border-sky-500/30 bg-sky-500/15 text-sky-300',
      };
    case 'incr':
      return {
        label: 'INCR',
        className: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
      };
    case 'delete':
      return {
        label: 'DEL',
        className: 'border-red-500/30 bg-red-500/15 text-red-300',
      };
  }
}

function formatHmacPreview(sig: string): string {
  if (!sig) return '—';
  if (sig.length <= 22) return sig;
  return `${sig.slice(0, 18)}…${sig.slice(-4)}`;
}

function webhookStatusBadge(delivery: WebhookDeliveryRecord): {
  label: string;
  className: string;
} {
  if (delivery.ok && typeof delivery.statusCode === 'number') {
    return {
      label: `${delivery.statusCode} OK`,
      className: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
    };
  }
  if (
    delivery.error &&
    /(block|allow|domain|ssrf|private|forbidden|disallowed|not allowed)/i.test(
      delivery.error
    )
  ) {
    return {
      label: 'BLOCKED',
      className: 'border-amber-500/30 bg-amber-500/15 text-amber-300',
    };
  }
  if (typeof delivery.statusCode === 'number') {
    return {
      label: `${delivery.statusCode} ERR`,
      className: 'border-red-500/30 bg-red-500/15 text-red-300',
    };
  }
  return {
    label: 'FAILED',
    className: 'border-red-500/30 bg-red-500/15 text-red-300',
  };
}

function LogLine({ entry }: { entry: ScriptLogEntry }) {
  const isError = entry.level === 'error';
  const isWarn = entry.level === 'warn';
  return (
    <div
      className={`flex items-start gap-2 rounded px-2 py-1 font-mono text-[11.5px] leading-relaxed ${
        isError
          ? 'bg-red-500/10 text-red-300'
          : isWarn
            ? 'bg-amber-500/10 text-amber-200'
            : 'text-zinc-300'
      }`}
    >
      <span
        className={`mt-0.5 shrink-0 text-[10px] font-semibold uppercase tracking-wider ${
          isError
            ? 'text-red-400'
            : isWarn
              ? 'text-amber-400'
              : 'text-zinc-500'
        }`}
      >
        {entry.level}
      </span>
      <span className="min-w-0 break-words whitespace-pre-wrap">
        {entry.args.map(formatLogArg).join(' ')}
      </span>
    </div>
  );
}

export function DevToolsDrawer({
  open,
  onClose,
  values,
  errors,
  optionsOverrides,
  fieldOverrides = {},
  computedErrors,
  scriptRuns,
  serverResult,
  onClearLogs,
  onRewind,
  onRunRepl,
  activeTab: controlledTab,
  onTabChange,
}: DevToolsDrawerProps) {
  const [internalTab, setInternalTab] = useState<DevToolsTab>('state');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [rewoundRunId, setRewoundRunId] = useState<string | null>(null);
  const [replInput, setReplInput] = useState<string>('');
  const [replHistory, setReplHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState<number>(-1);
  const [replDraft, setReplDraft] = useState<string>('');
  const [isRunningRepl, setIsRunningRepl] = useState<boolean>(false);
  const bodyScrollRef = useRef<HTMLDivElement | null>(null);

  const tab = controlledTab ?? internalTab;
  const setTab = (next: DevToolsTab) => {
    setInternalTab(next);
    onTabChange?.(next);
  };

  if (!open) return null;

  const activeErrors = Object.fromEntries(
    Object.entries(errors).filter(
      ([, message]) => typeof message === 'string' && message.trim().length > 0
    )
  );
  const activeFieldOverrides = Object.fromEntries(
    Object.entries(fieldOverrides).filter(([, override]) => {
      if (!override || typeof override !== 'object') return false;
      return Object.values(override).some((v) => v !== undefined);
    })
  );
  const activeErrorCount = Object.keys(activeErrors).length;
  const overrideCount = Object.keys(optionsOverrides).length;
  const fieldOverrideCount = Object.keys(activeFieldOverrides).length;
  const computedErrorCount = Object.keys(computedErrors).length;
  const outboundRequests = serverResult?.outboundRequests ?? [];
  const kvChanges = serverResult?.kvChanges ?? [];
  const webhookDeliveries = serverResult?.webhookDeliveries ?? [];

  const handleSubmitRepl = async () => {
    const trimmed = replInput.trim();
    if (!trimmed || !onRunRepl || isRunningRepl) return;

    setReplHistory((prev) =>
      prev[prev.length - 1] === trimmed ? prev : [...prev.slice(-49), trimmed]
    );
    setHistoryIndex(-1);
    setReplDraft('');
    setReplInput('');
    setTab('logs');
    setIsRunningRepl(true);
    try {
      await onRunRepl(trimmed);
    } finally {
      setIsRunningRepl(false);
      window.setTimeout(() => {
        if (bodyScrollRef.current) {
          bodyScrollRef.current.scrollTop = bodyScrollRef.current.scrollHeight;
        }
      }, 20);
    }
  };

  const handleReplKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSubmitRepl();
      return;
    }
    if (e.key === 'ArrowUp') {
      if (replHistory.length === 0) return;
      e.preventDefault();
      if (historyIndex === -1) {
        setReplDraft(replInput);
        const nextIdx = replHistory.length - 1;
        setHistoryIndex(nextIdx);
        setReplInput(replHistory[nextIdx]);
      } else if (historyIndex > 0) {
        const nextIdx = historyIndex - 1;
        setHistoryIndex(nextIdx);
        setReplInput(replHistory[nextIdx]);
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      if (historyIndex === -1) return;
      e.preventDefault();
      if (historyIndex < replHistory.length - 1) {
        const nextIdx = historyIndex + 1;
        setHistoryIndex(nextIdx);
        setReplInput(replHistory[nextIdx]);
      } else {
        setHistoryIndex(-1);
        setReplInput(replDraft);
      }
    }
  };

  const totalLogCount = scriptRuns.reduce(
    (acc, run) => acc + run.logs.length + (run.error ? 1 : 0),
    0
  );
  const hasRunError = scriptRuns.some((run) => Boolean(run.error));

  const copyPayload = async (key: string, payload: unknown) => {
    try {
      await navigator.clipboard.writeText(formatJson(payload));
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleRewindClick = (
    runId: string,
    snapshot: Record<string, unknown>
  ) => {
    if (!onRewind) return;
    onRewind(snapshot);
    setRewoundRunId(runId);
    window.setTimeout(() => {
      setRewoundRunId((prev) => (prev === runId ? null : prev));
    }, 1500);
  };

  return (
    <aside
      aria-label="Form DevTools"
      className="fixed inset-x-0 bottom-0 z-40 flex h-[360px] flex-col border-t border-zinc-800 bg-[#141413] text-zinc-100 shadow-2xl lg:sticky lg:top-0 lg:inset-auto lg:h-screen lg:w-[420px] lg:shrink-0 lg:border-t-0 lg:border-l xl:w-[460px]"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-zinc-800 bg-[#191918] px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <Terminal className="h-3.5 w-3.5 text-zinc-400" />
          <span className="text-xs font-semibold tracking-wide text-zinc-100">
            DevTools
          </span>
          <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
            live
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          title="Close DevTools"
          aria-label="Close DevTools"
          className="inline-flex h-6 w-6 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Tabs */}
      <div className="flex items-center border-b border-zinc-800 bg-[#161615] px-2">
        <button
          type="button"
          onClick={() => setTab('state')}
          className={`relative inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium transition-colors ${
            tab === 'state'
              ? 'text-white'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Braces className="h-3.5 w-3.5" />
          State &amp; Errors
          {activeErrorCount > 0 && (
            <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500/20 px-1 font-mono text-[10px] text-red-300 tabular-nums">
              {activeErrorCount}
            </span>
          )}
          {tab === 'state' && (
            <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-white" />
          )}
        </button>

        <button
          type="button"
          onClick={() => setTab('logs')}
          className={`relative inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium transition-colors ${
            tab === 'logs'
              ? 'text-white'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Terminal className="h-3.5 w-3.5" />
          Script Log
          {scriptRuns.length > 0 && (
            <span
              className={`inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 font-mono text-[10px] tabular-nums ${
                hasRunError
                  ? 'bg-red-500/20 text-red-300'
                  : 'bg-zinc-800 text-zinc-300'
              }`}
            >
              {totalLogCount > 0 ? totalLogCount : scriptRuns.length}
            </span>
          )}
          {tab === 'logs' && (
            <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-white" />
          )}
        </button>

        <button
          type="button"
          onClick={() => setTab('server')}
          className={`relative inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium transition-colors ${
            tab === 'server'
              ? 'text-white'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Server className="h-3.5 w-3.5" />
          Server Output
          {serverResult && (
            <span
              className={`h-2 w-2 rounded-full ${
                serverResult.ok ? 'bg-emerald-400' : 'bg-red-400'
              }`}
            />
          )}
          {tab === 'server' && (
            <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-white" />
          )}
        </button>
      </div>

      {/* Tab Body */}
      <div
        ref={bodyScrollRef}
        className="min-h-0 flex-1 overflow-y-auto p-3.5"
      >
        {tab === 'state' && (
          <div className="space-y-4">
            {/* Active Validation Errors */}
            <section className="space-y-1.5">
              <div className="flex items-center justify-between">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  Validation Errors ({activeErrorCount})
                </h3>
              </div>
              {activeErrorCount === 0 ? (
                <div className="rounded-md border border-zinc-800/80 bg-[#1a1a18] px-3 py-2 font-mono text-xs text-zinc-500">
                  No active errors
                </div>
              ) : (
                <pre className="whitespace-pre-wrap break-words rounded-md border border-red-500/30 bg-red-950/25 p-3 font-mono text-[11.5px] leading-relaxed text-red-200">
                  {formatJson(activeErrors)}
                </pre>
              )}
            </section>

            {/* Computed / Expression Errors */}
            {computedErrorCount > 0 && (
              <section className="space-y-1.5">
                <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-amber-400">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Expression Errors ({computedErrorCount})
                </h3>
                <pre className="whitespace-pre-wrap break-words rounded-md border border-amber-500/30 bg-amber-950/25 p-3 font-mono text-[11.5px] leading-relaxed text-amber-200">
                  {formatJson(computedErrors)}
                </pre>
              </section>
            )}

            {/* Form Values */}
            <section className="space-y-1.5">
              <div className="flex items-center justify-between">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  form.values
                </h3>
                <button
                  type="button"
                  onClick={() => copyPayload('values', values)}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
                >
                  {copiedKey === 'values' ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-400" />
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
              <pre className="whitespace-pre-wrap break-words rounded-md border border-zinc-800 bg-[#1a1a18] p-3 font-mono text-[11.5px] leading-relaxed text-zinc-200">
                {formatJson(values)}
              </pre>
            </section>

            {/* Active Field UI Overrides */}
            {fieldOverrideCount > 0 && (
              <section className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    fieldOverrides ({fieldOverrideCount})
                  </h3>
                  <button
                    type="button"
                    onClick={() =>
                      copyPayload('fieldOverrides', activeFieldOverrides)
                    }
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
                  >
                    {copiedKey === 'fieldOverrides' ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-400" />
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
                <pre className="whitespace-pre-wrap break-words rounded-md border border-zinc-800 bg-[#1a1a18] p-3 font-mono text-[11.5px] leading-relaxed text-violet-200/90">
                  {formatJson(activeFieldOverrides)}
                </pre>
              </section>
            )}

            {/* Options Overrides */}
            {overrideCount > 0 && (
              <section className="space-y-1.5">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  optionsOverrides ({overrideCount})
                </h3>
                <pre className="whitespace-pre-wrap break-words rounded-md border border-zinc-800 bg-[#1a1a18] p-3 font-mono text-[11.5px] leading-relaxed text-zinc-200">
                  {formatJson(optionsOverrides)}
                </pre>
              </section>
            )}
          </div>
        )}

        {tab === 'logs' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-zinc-400">
                {scriptRuns.length}{' '}
                {scriptRuns.length === 1 ? 'execution' : 'executions'}
              </span>
              {scriptRuns.length > 0 && (
                <button
                  type="button"
                  onClick={onClearLogs}
                  className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
                >
                  <Trash2 className="h-3 w-3" />
                  Clear
                </button>
              )}
            </div>

            {scriptRuns.length === 0 ? (
              <div className="rounded-md border border-zinc-800/80 bg-[#1a1a18] px-3 py-6 text-center text-xs text-zinc-500">
                No script executions recorded yet.
              </div>
            ) : (
              <div className="space-y-2.5">
                {scriptRuns.map((run) => {
                  const actionCalls = run.actionCalls ?? [];
                  const actionCallsWithDetails = actionCalls.filter(
                    (call) =>
                      Boolean(call.error) ||
                      (call.outboundRequests &&
                        call.outboundRequests.length > 0)
                  );
                  const hasTraceChips = Boolean(
                    run.trigger ||
                      actionCalls.length > 0 ||
                      (run.revealedKeys && run.revealedKeys.length > 0) ||
                      (run.hiddenKeys && run.hiddenKeys.length > 0) ||
                      (run.computedChanges && run.computedChanges.length > 0) ||
                      (run.overrideChanges && run.overrideChanges.length > 0)
                  );
                  const traceItems: Array<{
                    key: string;
                    label: string;
                    className: string;
                  }> = [];

                  if (run.trigger) {
                    traceItems.push({
                      key: 'trigger',
                      label: run.trigger,
                      className:
                        'border-zinc-700/80 bg-zinc-800/90 text-zinc-200',
                    });
                  }
                  if (actionCalls.length > 0) {
                    actionCalls.forEach((call, callIdx) => {
                      traceItems.push({
                        key: `action-${call.action}-${callIdx}`,
                        label: call.ok
                          ? `action: ${call.action} · ${formatCompactDuration(call.durationMs)}`
                          : `action: ${call.action} · ERR`,
                        className: call.ok
                          ? 'border-indigo-500/30 bg-indigo-500/10 text-indigo-300'
                          : 'border-red-500/30 bg-red-500/10 text-red-300',
                      });
                    });
                  }
                  if (run.revealedKeys && run.revealedKeys.length > 0) {
                    traceItems.push({
                      key: 'revealed',
                      label: `revealed: ${run.revealedKeys.join(', ')}`,
                      className:
                        'border-emerald-500/25 bg-emerald-500/10 text-emerald-300',
                    });
                  }
                  if (run.hiddenKeys && run.hiddenKeys.length > 0) {
                    traceItems.push({
                      key: 'hidden',
                      label: `hidden: ${run.hiddenKeys.join(', ')}`,
                      className:
                        'border-zinc-700/80 bg-zinc-800/70 text-zinc-400',
                    });
                  }
                  if (run.computedChanges && run.computedChanges.length > 0) {
                    for (const change of run.computedChanges) {
                      traceItems.push({
                        key: `computed-${change.key}`,
                        label: `computed: ${change.key}=${formatCompactValue(change.value)}`,
                        className:
                          'border-sky-500/25 bg-sky-500/10 text-sky-300',
                      });
                    }
                  }
                  if (run.overrideChanges && run.overrideChanges.length > 0) {
                    for (const ov of run.overrideChanges) {
                      const isErrChip = ov.startsWith('error(');
                      traceItems.push({
                        key: `override-${ov}`,
                        label: isErrChip
                          ? `error: ${ov.slice(6, -1)}`
                          : ov,
                        className: isErrChip
                          ? 'border-red-500/30 bg-red-500/10 text-red-300'
                          : 'border-violet-500/25 bg-violet-500/10 text-violet-300',
                      });
                    }
                  }

                  const isJustRewound = rewoundRunId === run.id;

                  return (
                    <div
                      key={run.id}
                      className={`rounded-md border p-2.5 ${
                        run.error
                          ? 'border-red-500/40 bg-red-950/20'
                          : 'border-zinc-800 bg-[#1a1a18]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[10.5px] font-semibold ${hookBadgeStyle(run.hook)}`}
                          >
                            {run.hook}
                          </span>
                          {run.fieldKey && (
                            <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10.5px] text-zinc-300">
                              {run.fieldKey}
                            </span>
                          )}
                          {run.blocked && (
                            <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] font-medium text-amber-300">
                              blocked
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 font-mono text-[10.5px] text-zinc-500">
                          {run.valuesSnapshot && onRewind && (
                            <button
                              type="button"
                              onClick={() =>
                                handleRewindClick(run.id, run.valuesSnapshot!)
                              }
                              title="Rewind form state to this snapshot"
                              className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-sans text-[10.5px] font-medium transition-colors ${
                                isJustRewound
                                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                                  : 'border-zinc-700/80 bg-zinc-800/70 text-zinc-300 hover:border-zinc-600 hover:bg-zinc-800 hover:text-white'
                              }`}
                            >
                              {isJustRewound ? (
                                <>
                                  <Check className="h-2.5 w-2.5" />
                                  Rewound
                                </>
                              ) : (
                                <>
                                  <RotateCcw className="h-2.5 w-2.5" />
                                  Rewind
                                </>
                              )}
                            </button>
                          )}
                          <span className="rounded bg-zinc-800/80 px-1.5 py-0.5 text-zinc-300 tabular-nums">
                            {formatDuration(run.durationMs)}
                          </span>
                          <span suppressHydrationWarning className="tabular-nums">
                            {formatTime(run.timestamp)}
                          </span>
                        </div>
                      </div>

                      {run.replExpression && (
                        <div className="mt-2 space-y-1 rounded border border-zinc-800/90 bg-[#141413] px-2.5 py-1.5 font-mono text-[11.5px]">
                          <div className="flex items-start gap-1.5 text-zinc-200">
                            <span className="shrink-0 text-lime-400 select-none">
                              &gt;
                            </span>
                            <span className="min-w-0 break-words whitespace-pre-wrap">
                              {run.replExpression}
                            </span>
                          </div>
                          {!run.error && (
                            <div className="flex items-start gap-1.5 border-t border-zinc-800/70 pt-1 text-emerald-300/90">
                              <span className="shrink-0 text-zinc-500 select-none">
                                ←
                              </span>
                              <span className="min-w-0 break-words whitespace-pre-wrap">
                                {run.replResult === undefined
                                  ? 'undefined'
                                  : formatJson(run.replResult)}
                              </span>
                            </div>
                          )}
                        </div>
                      )}

                      {hasTraceChips && (
                        <div className="mt-2 flex flex-wrap items-center gap-1 font-mono text-[10.5px]">
                          {traceItems.map((chip, chipIdx) => (
                            <span
                              key={`${run.id}-${chip.key}-${chipIdx}`}
                              className="inline-flex max-w-full items-center gap-1"
                            >
                              {chipIdx > 0 && (
                                <span
                                  className="text-zinc-600 select-none"
                                  aria-hidden="true"
                                >
                                  →
                                </span>
                              )}
                              <span
                                className={`inline-flex max-w-full items-center break-words rounded border px-1.5 py-0.5 leading-tight ${chip.className}`}
                              >
                                {chip.label}
                              </span>
                            </span>
                          ))}
                        </div>
                      )}

                      {actionCallsWithDetails.length > 0 && (
                        <div className="mt-2 space-y-1.5 border-t border-zinc-800/80 pt-2">
                          {actionCallsWithDetails.map((call, callIdx) => {
                            const reqs = call.outboundRequests ?? [];
                            const reqCount = reqs.length;
                            return (
                              <details
                                key={`${run.id}-action-detail-${call.action}-${callIdx}`}
                                open
                                className="group rounded border border-zinc-800/90 bg-[#141413] px-2 py-1.5"
                              >
                                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 font-mono text-[10.5px] text-zinc-300 select-none">
                                  <span className="inline-flex min-w-0 items-center gap-1.5">
                                    <ChevronRight className="h-3 w-3 shrink-0 text-zinc-500 transition-transform group-open:rotate-90" />
                                    <Globe className="h-3 w-3 shrink-0 text-indigo-400" />
                                    <span className="truncate font-semibold text-zinc-200">
                                      {call.action}
                                    </span>
                                    {reqCount > 0 && (
                                      <span className="text-zinc-500">
                                        ({reqCount}{' '}
                                        {reqCount === 1
                                          ? 'request'
                                          : 'requests'}
                                        )
                                      </span>
                                    )}
                                  </span>
                                  <span
                                    className={`shrink-0 rounded px-1 py-0.5 text-[10px] font-semibold tabular-nums ${
                                      call.ok
                                        ? 'bg-indigo-500/15 text-indigo-300'
                                        : 'bg-red-500/15 text-red-300'
                                    }`}
                                  >
                                    {call.ok
                                      ? formatCompactDuration(call.durationMs)
                                      : 'ERR'}
                                  </span>
                                </summary>

                                <div className="mt-1.5 space-y-1.5 pl-4 font-mono text-[11px]">
                                  {call.error && (
                                    <div className="rounded border border-red-500/30 bg-red-500/10 px-2 py-1 text-red-300 whitespace-pre-wrap break-words">
                                      {call.error}
                                    </div>
                                  )}

                                  {reqs.map((req, reqIdx) => {
                                    const status =
                                      getCompactOutboundStatus(req);
                                    return (
                                      <div
                                        key={`${run.id}-action-${callIdx}-req-${reqIdx}`}
                                        className="space-y-1 rounded border border-zinc-800/80 bg-[#1a1a18] px-2 py-1.5"
                                      >
                                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[10.5px] leading-snug">
                                          <span className="font-semibold uppercase text-zinc-200">
                                            {req.method}
                                          </span>
                                          <span className="min-w-0 text-zinc-300 whitespace-pre-wrap break-words">
                                            {req.url}
                                          </span>
                                          <span
                                            className="text-zinc-600"
                                            aria-hidden="true"
                                          >
                                            ·
                                          </span>
                                          <span
                                            className={`inline-flex items-center rounded border px-1 py-0.5 text-[9.5px] font-semibold leading-none ${status.className}`}
                                          >
                                            {status.label}
                                          </span>
                                          <span
                                            className="text-zinc-600"
                                            aria-hidden="true"
                                          >
                                            ·
                                          </span>
                                          <span className="text-zinc-400 tabular-nums">
                                            {formatCompactDuration(
                                              req.durationMs
                                            )}
                                          </span>
                                        </div>
                                        {req.error && (
                                          <div
                                            className={`rounded border px-1.5 py-1 text-[10.5px] whitespace-pre-wrap break-words ${
                                              status.isBlocked
                                                ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                                                : 'border-red-500/30 bg-red-500/10 text-red-300'
                                            }`}
                                          >
                                            {req.error}
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              </details>
                            );
                          })}
                        </div>
                      )}

                      {run.outboundRequests && run.outboundRequests.length > 0 && (
                        <div className="mt-2 space-y-1 border-t border-zinc-800/80 pt-2 font-mono text-[10.5px]">
                          {run.outboundRequests.map((req, reqIdx) => {
                            const status = getCompactOutboundStatus(req);
                            return (
                              <div
                                key={`${run.id}-req-${reqIdx}`}
                                className="flex flex-wrap items-center gap-x-1.5 gap-y-1 rounded border border-zinc-800/80 bg-[#141413] px-2 py-1"
                              >
                                <Globe className="h-3 w-3 shrink-0 text-teal-400" />
                                <span className="font-semibold uppercase text-zinc-200">
                                  {req.method}
                                </span>
                                <span className="min-w-0 truncate text-zinc-300">
                                  {req.url}
                                </span>
                                <span
                                  className={`inline-flex items-center rounded border px-1 py-0.5 text-[9.5px] font-semibold leading-none ${status.className}`}
                                >
                                  {status.label}
                                </span>
                                <span className="text-zinc-400 tabular-nums">
                                  {formatCompactDuration(req.durationMs)}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {run.kvChanges && run.kvChanges.length > 0 && (
                        <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-zinc-800/80 pt-2 font-mono text-[10.5px]">
                          {run.kvChanges.map((kv, kvIdx) => {
                            const badge = kvOpBadge(kv.op);
                            return (
                              <span
                                key={`${run.id}-kv-${kvIdx}`}
                                className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-[#141413] px-1.5 py-0.5 text-zinc-300"
                              >
                                <span
                                  className={`rounded border px-1 py-0.25 text-[9.5px] font-semibold ${badge.className}`}
                                >
                                  {badge.label}
                                </span>
                                <span>{kv.key}</span>
                                {kv.value !== undefined && (
                                  <span className="text-zinc-500">
                                    ={formatCompactValue(kv.value)}
                                  </span>
                                )}
                              </span>
                            );
                          })}
                        </div>
                      )}

                      {run.error && (
                        <div className="mt-2 flex items-start gap-2 rounded border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 font-mono text-[11.5px] text-red-300">
                          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
                          <span className="min-w-0 break-words whitespace-pre-wrap">
                            {run.error}
                          </span>
                        </div>
                      )}

                      {(() => {
                        const visibleLogs = run.error
                          ? run.logs.filter(
                              (entry) =>
                                !(
                                  entry.level === 'error' &&
                                  entry.args.length === 1 &&
                                  String(entry.args[0]) === run.error
                                )
                            )
                          : run.logs;

                        if (visibleLogs.length > 0) {
                          return (
                            <div className="mt-2 space-y-1 border-t border-zinc-800/80 pt-2">
                              {visibleLogs.map((entry, idx) => (
                                <LogLine
                                  key={`${run.id}-log-${idx}`}
                                  entry={entry}
                                />
                              ))}
                            </div>
                          );
                        }

                        if (!run.error && !hasTraceChips && !run.replExpression) {
                          return (
                            <div className="mt-1.5 font-mono text-[11px] text-zinc-500">
                              No console output
                            </div>
                          );
                        }

                        return null;
                      })()}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {tab === 'server' && (
          <div className="space-y-4">
            {!serverResult ? (
              <div className="rounded-md border border-zinc-800/80 bg-[#1a1a18] px-4 py-8 text-center">
                <Server className="mx-auto mb-2 h-5 w-5 text-zinc-500" />
                <p className="text-xs font-medium text-zinc-300">
                  No server submission yet
                </p>
                <p className="mt-1 text-[11.5px] text-zinc-500">
                  Submit the form to inspect the sandboxed{' '}
                  <code className="text-zinc-300">onSubmit</code> response,
                  timing, and server logs.
                </p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between rounded-md border border-zinc-800 bg-[#1a1a18] px-3 py-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex items-center rounded px-2 py-0.5 font-mono text-[10.5px] font-semibold ${
                        serverResult.ok
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-red-500/15 text-red-300'
                      }`}
                    >
                      {serverResult.ok ? 'OK' : 'ERROR'}
                    </span>
                    <span className="text-xs text-zinc-400">serverScript</span>
                  </div>
                  <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[11px] text-zinc-200 tabular-nums">
                    {formatDuration(serverResult.durationMs)}
                  </span>
                </div>

                {serverResult.error && (
                  <div className="flex items-start gap-2 rounded-md border border-red-500/35 bg-red-950/30 p-3 font-mono text-xs text-red-200">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                    <span className="min-w-0 break-words whitespace-pre-wrap">
                      {serverResult.error}
                    </span>
                  </div>
                )}

                <section className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                      Returned Payload
                    </h3>
                    <button
                      type="button"
                      onClick={() =>
                        copyPayload('serverOutput', serverResult.output)
                      }
                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
                    >
                      {copiedKey === 'serverOutput' ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-400" />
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
                  <pre className="whitespace-pre-wrap break-words rounded-md border border-zinc-800 bg-[#1a1a18] p-3 font-mono text-[11.5px] leading-relaxed text-emerald-200/90">
                    {formatJson(serverResult.output)}
                  </pre>
                </section>

                {kvChanges.length > 0 && (
                  <section className="space-y-2">
                    <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                      <Database className="h-3.5 w-3.5 text-zinc-400" />
                      KV Store Changes ({kvChanges.length})
                    </h3>
                    <div className="space-y-1.5">
                      {kvChanges.map((change, idx) => {
                        const badge = kvOpBadge(change.op);
                        return (
                          <div
                            key={`kv-change-${idx}-${change.key}`}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-zinc-800 bg-[#1a1a18] px-2.5 py-2 font-mono text-[11.5px]"
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <span
                                className={`inline-flex shrink-0 items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold ${badge.className}`}
                              >
                                {badge.label}
                              </span>
                              <span className="truncate font-medium text-zinc-200">
                                {change.key}
                              </span>
                            </div>
                            {change.value !== undefined && (
                              <span className="max-w-full truncate text-[11px] text-zinc-400">
                                {formatCompactValue(change.value)}
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

                {webhookDeliveries.length > 0 && (
                  <section className="space-y-2">
                    <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                      <Webhook className="h-3.5 w-3.5 text-zinc-400" />
                      Webhook Deliveries ({webhookDeliveries.length})
                    </h3>
                    <div className="space-y-2">
                      {webhookDeliveries.map((delivery, idx) => {
                        const badge = webhookStatusBadge(delivery);
                        return (
                          <div
                            key={`webhook-${delivery.id || idx}`}
                            className="space-y-1.5 rounded-md border border-zinc-800 bg-[#1a1a18] p-2.5 font-mono text-[11.5px]"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold ${badge.className}`}
                                >
                                  {badge.label}
                                </span>
                                <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-300 tabular-nums">
                                  {delivery.attempts}{' '}
                                  {delivery.attempts === 1
                                    ? 'attempt'
                                    : 'attempts'}
                                </span>
                              </div>
                              <span className="rounded bg-zinc-800/80 px-1.5 py-0.5 text-[10.5px] text-zinc-300 tabular-nums">
                                {formatDuration(delivery.durationMs)}
                              </span>
                            </div>
                            <div className="break-all text-[11px] text-zinc-300">
                              {delivery.url}
                            </div>
                            {delivery.signature && (
                              <div className="flex items-center gap-1.5 text-[10.5px] text-zinc-400">
                                <span className="text-zinc-500">HMAC:</span>
                                <span
                                  className="truncate text-zinc-300"
                                  title={delivery.signature}
                                >
                                  {formatHmacPreview(delivery.signature)}
                                </span>
                              </div>
                            )}
                            {delivery.error ? (
                              <div className="rounded border border-red-500/30 bg-red-500/10 px-2 py-1 text-[11px] text-red-300 whitespace-pre-wrap break-words">
                                {delivery.error}
                              </div>
                            ) : delivery.responsePreview ? (
                              <pre className="max-h-24 overflow-y-auto rounded border border-zinc-800/90 bg-[#141413] px-2 py-1.5 text-[11px] leading-relaxed text-zinc-400 whitespace-pre-wrap break-words">
                                {delivery.responsePreview}
                              </pre>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

                {outboundRequests.length > 0 && (
                  <section className="space-y-2">
                    <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                      <Globe className="h-3.5 w-3.5 text-zinc-400" />
                      Outbound Requests (ctx.fetch) ({outboundRequests.length})
                    </h3>
                    <div className="space-y-2">
                      {outboundRequests.map((req, idx) => {
                        const badge = getOutboundStatusBadge(req);
                        return (
                          <div
                            key={`outbound-${idx}-${req.url}`}
                            className="space-y-1.5 rounded-md border border-zinc-800 bg-[#1a1a18] p-2.5 font-mono text-[11.5px]"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5">
                                <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-zinc-200">
                                  {req.method}
                                </span>
                                <span
                                  className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold ${badge.className}`}
                                >
                                  {badge.label}
                                </span>
                              </div>
                              <span className="rounded bg-zinc-800/80 px-1.5 py-0.5 text-[10.5px] text-zinc-300 tabular-nums">
                                {formatDuration(req.durationMs)}
                              </span>
                            </div>
                            <div className="break-all text-[11px] text-zinc-300">
                              {req.url}
                            </div>
                            {req.error ? (
                              <div className="rounded border border-red-500/30 bg-red-500/10 px-2 py-1 text-[11px] text-red-300 whitespace-pre-wrap break-words">
                                {req.error}
                              </div>
                            ) : req.responsePreview ? (
                              <pre className="max-h-32 overflow-y-auto rounded border border-zinc-800/90 bg-[#141413] px-2 py-1.5 text-[11px] leading-relaxed text-zinc-400 whitespace-pre-wrap break-words">
                                {req.responsePreview}
                              </pre>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

                <section className="space-y-1.5">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    Server Logs ({serverResult.logs.length})
                  </h3>
                  {serverResult.logs.length === 0 ? (
                    <div className="rounded-md border border-zinc-800/80 bg-[#1a1a18] px-3 py-2 font-mono text-xs text-zinc-500">
                      No server console output
                    </div>
                  ) : (
                    <div className="space-y-1 rounded-md border border-zinc-800 bg-[#1a1a18] p-2">
                      {serverResult.logs.map((entry, idx) => (
                        <LogLine key={`srv-log-${idx}`} entry={entry} />
                      ))}
                    </div>
                  )}
                </section>
              </>
            )}
          </div>
        )}
      </div>
      {/* Pinned Interactive Console REPL Bar */}
      {onRunRepl && (
        <div className="shrink-0 border-t border-zinc-800 bg-[#191918] px-3 py-2">
          <div className="flex items-center gap-2 rounded-md border border-zinc-700/80 bg-[#121211] px-2.5 py-1.5 focus-within:border-zinc-500">
            <span
              className="shrink-0 font-mono text-xs font-bold text-lime-400 select-none"
              aria-hidden="true"
            >
              &gt;_
            </span>
            <input
              type="text"
              value={replInput}
              disabled={isRunningRepl}
              onChange={(e) => {
                setReplInput(e.target.value);
                setHistoryIndex(-1);
              }}
              onKeyDown={handleReplKeyDown}
              placeholder="Run JS... e.g. form.setValue('needInvoice', true)"
              aria-label="DevTools JavaScript Console REPL"
              spellCheck={false}
              autoComplete="off"
              className="min-w-0 flex-1 bg-transparent font-mono text-[12px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none disabled:opacity-60"
            />
            <button
              type="button"
              disabled={isRunningRepl || replInput.trim().length === 0}
              onClick={() => void handleSubmitRepl()}
              title="Run expression (Enter)"
              aria-label="Run expression"
              className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-35"
            >
              {isRunningRepl ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CornerDownLeft className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>
      )}
    </aside>
  );
}
