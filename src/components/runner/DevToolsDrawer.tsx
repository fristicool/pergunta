'use client';

import { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Braces,
  Check,
  Copy,
  Server,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ScriptLogEntry,
  SelectOption,
  ServerScriptResult,
} from '@/lib/types';
import type { ScriptRunRecord } from './types';

type DevToolsTab = 'state' | 'logs' | 'server';

interface DevToolsDrawerProps {
  open: boolean;
  onClose: () => void;
  values: Record<string, unknown>;
  errors: Record<string, string | null>;
  optionsOverrides: Record<string, SelectOption[]>;
  computedErrors: Record<string, string>;
  scriptRuns: ScriptRunRecord[];
  serverResult: ServerScriptResult | null;
  onClearLogs: () => void;
  activeTab?: DevToolsTab;
  onTabChange?: (tab: DevToolsTab) => void;
}

function formatDuration(ms: number): string {
  if (!Number.isFinite(ms)) return '0ms';
  if (ms < 0.01 && ms > 0) return '<0.01ms';
  return `${ms.toFixed(2)}ms`;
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

function hookBadgeStyle(hook: ScriptRunRecord['hook']): string {
  switch (hook) {
    case 'prefill':
      return 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30';
    case 'onLoad':
      return 'bg-sky-500/15 text-sky-300 border-sky-500/30';
    case 'onChange':
      return 'bg-violet-500/15 text-violet-300 border-violet-500/30';
    case 'onBeforeSubmit':
      return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
    case 'onSubmit':
      return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
  }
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
  computedErrors,
  scriptRuns,
  serverResult,
  onClearLogs,
  activeTab: controlledTab,
  onTabChange,
}: DevToolsDrawerProps) {
  const [internalTab, setInternalTab] = useState<DevToolsTab>('state');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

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
  const activeErrorCount = Object.keys(activeErrors).length;
  const overrideCount = Object.keys(optionsOverrides).length;
  const computedErrorCount = Object.keys(computedErrors).length;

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
      <div className="min-h-0 flex-1 overflow-y-auto p-3.5">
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
                {scriptRuns.map((run) => (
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
                      <div className="flex items-center gap-2 font-mono text-[10.5px] text-zinc-500">
                        <span className="rounded bg-zinc-800/80 px-1.5 py-0.5 text-zinc-300 tabular-nums">
                          {formatDuration(run.durationMs)}
                        </span>
                        <span className="tabular-nums">
                          {formatTime(run.timestamp)}
                        </span>
                      </div>
                    </div>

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

                      if (!run.error) {
                        return (
                          <div className="mt-1.5 font-mono text-[11px] text-zinc-500">
                            No console output
                          </div>
                        );
                      }

                      return null;
                    })()}
                  </div>
                ))}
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
    </aside>
  );
}
