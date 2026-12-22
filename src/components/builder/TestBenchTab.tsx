'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDownToLine,
  Check,
  CheckCircle2,
  Database,
  FlaskConical,
  Globe,
  Loader2,
  Navigation,
  Play,
  Plus,
  Save,
  Server,
  ShieldCheck,
  Sparkles,
  Trash2,
  Webhook,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  computeDerivedValues,
  runClientHookAsync,
  type ClientCallActionResponse,
} from '@/lib/engine';
import { extractServerActionNames } from '@/lib/script-intellisense';
import {
  normalizeOptions,
  type ActionCallLog,
  type BeforeLoadResult,
  type Block,
  type ClientUiCommand,
  type FieldUiOverride,
  type KvChangeLog,
  type ScriptConfig,
  type ScriptFixture,
  type ScriptLogEntry,
  type ScriptToast,
  type SelectOption,
  type ServerActionResult,
  type ServerScriptResult,
  type SubmissionRecord,
  type WebhookDeliveryRecord,
} from '@/lib/types';

export interface TestBenchTabProps {
  formId: string;
  blocks: Block[];
  clientScript: string;
  serverScript: string;
  scriptConfig: ScriptConfig;
  fixtures: ScriptFixture[];
  submissions: SubmissionRecord[];
  onFixturesChange: (next: ScriptFixture[]) => void;
}

interface ClientPipelineResult {
  values: Record<string, unknown>;
  errors: Record<string, string | null>;
  optionsOverrides: Record<string, SelectOption[]>;
  fieldOverrides: Record<string, FieldUiOverride>;
  toasts: ScriptToast[];
  uiCommands: ClientUiCommand[];
  logs: ScriptLogEntry[];
  actionCalls: ActionCallLog[];
  durationMs: number;
  blocked: boolean;
  error?: string;
}

type TestBenchCallActionFn = (
  actionName: string,
  params: Record<string, unknown> | undefined,
  currentValues: Record<string, unknown>
) => Promise<ClientCallActionResponse>;

interface FixtureRunResult {
  fixtureId: string;
  passed: boolean;
  failures: string[];
  clientBlocked: boolean;
  clientDurationMs: number;
  serverDurationMs?: number;
  serverOk?: boolean;
}

const DISPLAY_ONLY = new Set([
  'heading',
  'paragraph',
  'divider',
  'page_break',
  'section',
  'callout',
  'markdown',
  'image',
  'embed',
  'payment',
]);

function generateMockValueForBlock(block: Block): unknown {
  const keyLower = (block.key || '').toLowerCase();
  const labelLower = (block.label || '').toLowerCase();

  switch (block.type) {
    case 'email':
      return 'ada.lovelace@example.com';
    case 'text': {
      if (keyLower.includes('vat')) return 'BE0123456789';
      if (keyLower.includes('coupon') || keyLower.includes('promo')) {
        return 'EARLYBIRD20';
      }
      if (keyLower.includes('company') || labelLower.includes('company')) {
        return 'Acme Labs';
      }
      if (keyLower.includes('name') || labelLower.includes('name')) {
        return 'Ada Lovelace';
      }
      if (keyLower.includes('phone')) return '+32 2 555 0199';
      return block.defaultValue || `Sample ${block.label || block.key}`;
    }
    case 'textarea':
      return (
        block.defaultValue || 'Looking forward to collaborating with your team.'
      );
    case 'number': {
      if (
        keyLower.includes('seat') ||
        keyLower.includes('qty') ||
        keyLower.includes('quantity')
      ) {
        return 3;
      }
      if (
        keyLower.includes('price') ||
        keyLower.includes('amount') ||
        keyLower.includes('budget')
      ) {
        return 250;
      }
      return 1;
    }
    case 'rating':
      return 5;
    case 'scale': {
      const min = typeof block.min === 'number' ? block.min : 0;
      const max = typeof block.max === 'number' ? block.max : 10;
      return Math.round((min + max) / 2);
    }
    case 'slider': {
      const min = typeof block.min === 'number' ? block.min : 0;
      const max = typeof block.max === 'number' ? block.max : 100;
      return Math.round((min + max) / 2);
    }
    case 'checkbox':
      return true;
    case 'date':
      return '2026-06-15';
    case 'hidden':
      return block.defaultValue || 'direct';
    case 'select':
    case 'radio':
    case 'combobox': {
      const opts = normalizeOptions(block.options);
      return opts[0]?.value ?? 'Option 1';
    }
    case 'multiselect': {
      const opts = normalizeOptions(block.options);
      return opts.length > 0 ? [opts[0].value] : ['Option 1'];
    }
    case 'file':
      return {
        name: 'sample.pdf',
        type: 'application/pdf',
        size: 1024,
        dataUrl: 'data:application/pdf;base64,JVBERi0x',
      };
    case 'signature':
      return 'data:image/png;base64,iVBORw0KGgo=';
    case 'repeater': {
      const children = (block.children ?? []).filter(
        (c) => !DISPLAY_ONLY.has(c.type) && c.type !== 'computed' && c.key
      );
      if (children.length === 0) return [];
      const row: Record<string, unknown> = {};
      for (const child of children) {
        row[child.key] = generateMockValueForBlock(child);
      }
      return [row];
    }
    default:
      return '';
  }
}

function buildMockPayload(blocks: Block[]): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  const walk = (list: Block[]) => {
    for (const block of list) {
      if (!block) continue;
      if (block.type === 'section' && Array.isArray(block.children)) {
        walk(block.children);
        continue;
      }
      if (
        !block.key ||
        DISPLAY_ONLY.has(block.type) ||
        block.type === 'computed'
      ) {
        continue;
      }
      payload[block.key] = generateMockValueForBlock(block);
    }
  };
  walk(blocks);
  return payload;
}

function formatSignaturePreview(signature: string): string {
  const trimmed = (signature || '').trim();
  if (!trimmed) return 'unsigned';
  const normalized = trimmed.startsWith('sha256=')
    ? trimmed
    : `sha256=${trimmed}`;
  return normalized.length > 19
    ? `${normalized.slice(0, 19)}…`
    : normalized;
}

function formatUiCommand(cmd: ClientUiCommand): string {
  if (cmd.type === 'goToPage') {
    return `goToPage(${cmd.page})`;
  }
  return `${cmd.type}('${cmd.key}')`;
}

function KvChangesSection({ changes }: { changes?: KvChangeLog[] }) {
  if (!changes || changes.length === 0) return null;
  return (
    <div>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1 text-[10.5px] font-medium uppercase tracking-wide text-[#9B9A97]">
          <Database className="h-3 w-3" />
          KV Changes (simulated) ({changes.length})
        </span>
        <span className="text-[10px] text-[#9B9A97]">
          Real PostgreSQL/PGlite KV was not mutated
        </span>
      </div>
      <div className="space-y-1">
        {changes.map((change, idx) => (
          <div
            key={`${change.op}:${change.key}:${idx}`}
            className="flex flex-wrap items-center gap-2 rounded border border-[#EBEBEA] bg-[#FBFBFB] px-2 py-1 font-mono text-[11px]"
          >
            <span
              className={`shrink-0 rounded px-1.5 py-0.5 text-[9.5px] font-semibold uppercase ${
                change.op === 'delete'
                  ? 'bg-[#FDF2F2] text-[#D44C47]'
                  : 'bg-[#EBEBEA] text-[#37352F]'
              }`}
            >
              {change.op === 'delete'
                ? 'DEL'
                : change.op === 'incr'
                  ? 'INCR'
                  : 'SET'}
            </span>
            <span className="font-medium text-[#37352F]">{change.key}</span>
            {change.op === 'set' && (
              <span className="min-w-0 break-all text-[#787774]">
                = {formatLogArg(change.value)}
              </span>
            )}
            {change.op === 'incr' && (
              <span className="min-w-0 break-all text-[#0F766E]">
                -&gt; {formatLogArg(change.value)}
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function WebhookDeliveriesSection({
  deliveries,
}: {
  deliveries?: WebhookDeliveryRecord[];
}) {
  if (!deliveries || deliveries.length === 0) return null;
  return (
    <div>
      <div className="mb-1 flex items-center gap-1 text-[10.5px] font-medium uppercase tracking-wide text-[#9B9A97]">
        <Webhook className="h-3 w-3" />
        <span>Webhook Deliveries (dry-run) ({deliveries.length})</span>
      </div>
      <div className="space-y-1.5">
        {deliveries.map((d, idx) => {
          const statusLabel = d.ok
            ? `${d.statusCode ?? 200} OK`
            : d.statusCode
              ? String(d.statusCode)
              : 'ERR';
          return (
            <div
              key={d.id || `${d.url}:${idx}`}
              className="rounded border border-[#EBEBEA] bg-[#FBFBFB] px-2 py-1.5 font-mono text-[11px]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex min-w-0 items-center gap-1.5 truncate text-[#37352F]">
                  <span
                    className={`shrink-0 rounded px-1 py-0.5 text-[9.5px] font-semibold ${
                      d.ok
                        ? 'bg-[#ECFDF5] text-[#0F766E]'
                        : 'bg-[#FDF2F2] text-[#D44C47]'
                    }`}
                  >
                    {statusLabel}
                  </span>
                  <span className="truncate" title={d.url}>
                    {d.url}
                  </span>
                </span>
                <span className="shrink-0 text-[10.5px] text-[#787774]">
                  {d.attempts} {d.attempts === 1 ? 'attempt' : 'attempts'} ·{' '}
                  {d.durationMs}ms
                </span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-[10px] text-[#787774]">
                <span
                  title={d.signature}
                  className="inline-flex items-center gap-1 rounded border border-[#EBEBEA] bg-white px-1.5 py-0.5"
                >
                  <ShieldCheck className="h-2.5 w-2.5 text-[#9B9A97]" />
                  {formatSignaturePreview(d.signature)}
                </span>
              </div>
              {d.error && (
                <div className="mt-1 whitespace-pre-wrap break-words text-[#D44C47]">
                  {d.error}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function formatLogArg(arg: unknown): string {
  if (typeof arg === 'string') return arg;
  try {
    return JSON.stringify(arg);
  } catch {
    return String(arg);
  }
}

async function executeClientPipeline(
  script: string,
  blocks: Block[],
  initialPayload: Record<string, unknown>,
  callActionFn?: TestBenchCallActionFn
): Promise<ClientPipelineResult> {
  const logs: ScriptLogEntry[] = [];
  const toasts: ScriptToast[] = [];
  const uiCommands: ClientUiCommand[] = [];
  const actionCalls: ActionCallLog[] = [];
  let totalDuration = 0;
  let runtimeError: string | undefined;

  let currentValues: Record<string, unknown> = { ...initialPayload };
  let currentErrors: Record<string, string | null> = {};
  let currentOptionsOverrides: Record<string, SelectOption[]> = {};
  let currentFieldOverrides: Record<string, FieldUiOverride> = {};

  const makeActionBridge = () => {
    let liveValues = currentValues;
    return {
      onProgress: (partial: { values: Record<string, unknown> }) => {
        liveValues = partial.values;
      },
      callAction: callActionFn
        ? (actionName: string, params?: Record<string, unknown>) =>
            callActionFn(actionName, params, liveValues)
        : undefined,
    };
  };

  // 1. onLoad
  const loadBridge = makeActionBridge();
  const loadRes = await runClientHookAsync(script, 'onLoad', {
    values: currentValues,
    errors: currentErrors,
    optionsOverrides: currentOptionsOverrides,
    fieldOverrides: currentFieldOverrides,
    callAction: loadBridge.callAction,
    onProgress: loadBridge.onProgress,
  });
  currentValues = loadRes.values;
  currentErrors = loadRes.errors;
  currentOptionsOverrides = loadRes.optionsOverrides;
  currentFieldOverrides = loadRes.fieldOverrides;
  toasts.push(...loadRes.toasts);
  if (loadRes.uiCommands?.length) uiCommands.push(...loadRes.uiCommands);
  logs.push(...loadRes.logs);
  if (loadRes.actionCalls?.length) actionCalls.push(...loadRes.actionCalls);
  totalDuration += loadRes.durationMs;
  if (loadRes.error) runtimeError = loadRes.error;

  // 2. computeDerivedValues
  const derived1 = computeDerivedValues(blocks, currentValues);
  currentValues = derived1.values;

  // 3. onChange for each populated key in initial payload
  const populatedKeys = Object.keys(initialPayload).filter((key) => {
    const val = currentValues[key];
    return val !== undefined && val !== null && val !== '';
  });

  for (const key of populatedKeys) {
    const changeBridge = makeActionBridge();
    const changeRes = await runClientHookAsync(script, 'onChange', {
      values: currentValues,
      errors: currentErrors,
      optionsOverrides: currentOptionsOverrides,
      fieldOverrides: currentFieldOverrides,
      fieldKey: key,
      fieldValue: currentValues[key],
      callAction: changeBridge.callAction,
      onProgress: changeBridge.onProgress,
    });
    currentValues = changeRes.values;
    currentErrors = changeRes.errors;
    currentOptionsOverrides = changeRes.optionsOverrides;
    currentFieldOverrides = changeRes.fieldOverrides;
    toasts.push(...changeRes.toasts);
    if (changeRes.uiCommands?.length) uiCommands.push(...changeRes.uiCommands);
    logs.push(...changeRes.logs);
    if (changeRes.actionCalls?.length) {
      actionCalls.push(...changeRes.actionCalls);
    }
    totalDuration += changeRes.durationMs;
    if (changeRes.error && !runtimeError) {
      runtimeError = changeRes.error;
    }
  }

  // Recompute derived values after onChange mutations
  const derived2 = computeDerivedValues(blocks, currentValues);
  currentValues = derived2.values;

  // 4. onBeforeSubmit
  const submitBridge = makeActionBridge();
  const submitRes = await runClientHookAsync(script, 'onBeforeSubmit', {
    values: currentValues,
    errors: currentErrors,
    optionsOverrides: currentOptionsOverrides,
    fieldOverrides: currentFieldOverrides,
    callAction: submitBridge.callAction,
    onProgress: submitBridge.onProgress,
  });
  currentValues = submitRes.values;
  currentErrors = submitRes.errors;
  currentOptionsOverrides = submitRes.optionsOverrides;
  currentFieldOverrides = submitRes.fieldOverrides;
  toasts.push(...submitRes.toasts);
  if (submitRes.uiCommands?.length) uiCommands.push(...submitRes.uiCommands);
  logs.push(...submitRes.logs);
  if (submitRes.actionCalls?.length) {
    actionCalls.push(...submitRes.actionCalls);
  }
  totalDuration += submitRes.durationMs;
  if (submitRes.error && !runtimeError) {
    runtimeError = submitRes.error;
  }

  const derivedFinal = computeDerivedValues(blocks, currentValues);
  currentValues = derivedFinal.values;

  const hasActiveFieldErrors = Object.values(currentErrors).some(
    (msg) => typeof msg === 'string' && msg.trim().length > 0
  );

  return {
    values: currentValues,
    errors: currentErrors,
    optionsOverrides: currentOptionsOverrides,
    fieldOverrides: currentFieldOverrides,
    toasts,
    uiCommands,
    logs,
    actionCalls,
    durationMs: Math.round(totalDuration * 100) / 100,
    blocked: Boolean(submitRes.blocked || hasActiveFieldErrors || runtimeError),
    error: runtimeError,
  };
}

export function TestBenchTab({
  formId,
  blocks,
  clientScript,
  serverScript,
  scriptConfig,
  fixtures,
  submissions,
  onFixturesChange,
}: TestBenchTabProps) {
  const [payloadText, setPayloadText] = useState<string>(() => {
    const initial =
      fixtures.length > 0 ? fixtures[0].values : buildMockPayload(blocks);
    return JSON.stringify(initial, null, 2);
  });

  const [selectedFixtureId, setSelectedFixtureId] = useState<string>(
    fixtures[0]?.id ?? ''
  );
  const [selectedSubmissionId, setSelectedSubmissionId] = useState<string>('');

  const [isRunningClient, setIsRunningClient] = useState(false);
  const [clientResult, setClientResult] = useState<ClientPipelineResult | null>(
    null
  );

  const [isRunningServer, setIsRunningServer] = useState(false);
  const [serverResult, setServerResult] = useState<ServerScriptResult | null>(
    null
  );
  const [serverFetchError, setServerFetchError] = useState<string | null>(null);

  const [isRunningBeforeLoad, setIsRunningBeforeLoad] = useState(false);
  const [beforeLoadResult, setBeforeLoadResult] =
    useState<BeforeLoadResult | null>(null);
  const [beforeLoadFetchError, setBeforeLoadFetchError] = useState<
    string | null
  >(null);

  // Run Server Action card state
  const detectedActions = useMemo(
    () => extractServerActionNames(serverScript),
    [serverScript]
  );
  const [selectedActionName, setSelectedActionName] = useState<string>(
    () => detectedActions[0] ?? ''
  );
  const [actionParamsText, setActionParamsText] = useState<string>('{}');
  const [isRunningAction, setIsRunningAction] = useState(false);
  const [actionResult, setActionResult] = useState<ServerActionResult | null>(
    null
  );
  const [actionFetchError, setActionFetchError] = useState<string | null>(null);

  const effectiveActionName = useMemo(() => {
    if (detectedActions.length > 0) {
      return detectedActions.includes(selectedActionName)
        ? selectedActionName
        : detectedActions[0];
    }
    return selectedActionName;
  }, [detectedActions, selectedActionName]);

  const parsedActionParams = useMemo<{
    ok: boolean;
    data?: Record<string, unknown>;
    error?: string;
  }>(() => {
    const trimmed = actionParamsText.trim();
    if (!trimmed) {
      return { ok: true, data: {} };
    }
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { ok: false, error: 'Params must be a JSON object' };
      }
      return { ok: true, data: parsed as Record<string, unknown> };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Invalid JSON',
      };
    }
  }, [actionParamsText]);

  // Save fixture form
  const [fixtureName, setFixtureName] = useState('');
  const [expectBlocked, setExpectBlocked] = useState<'any' | 'true' | 'false'>(
    'any'
  );
  const [expectErrorKeysText, setExpectErrorKeysText] = useState('');
  const [expectOutputKeysText, setExpectOutputKeysText] = useState('');
  const [showFixtureAssertions, setShowFixtureAssertions] = useState(false);
  const [savedFixtureFeedback, setSavedFixtureFeedback] = useState(false);

  // Batch fixture runner
  const [isRunningAllFixtures, setIsRunningAllFixtures] = useState(false);
  const [fixtureResults, setFixtureResults] = useState<
    Record<string, FixtureRunResult>
  >({});

  const parsedPayload = useMemo<{
    ok: boolean;
    data?: Record<string, unknown>;
    error?: string;
  }>(() => {
    try {
      const parsed: unknown = JSON.parse(payloadText);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { ok: false, error: 'Payload must be a JSON object' };
      }
      return { ok: true, data: parsed as Record<string, unknown> };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Invalid JSON',
      };
    }
  }, [payloadText]);

  const handleLoadFixture = (id: string) => {
    setSelectedFixtureId(id);
    setSelectedSubmissionId('');
    const target = fixtures.find((f) => f.id === id);
    if (!target) return;
    setPayloadText(JSON.stringify(target.values, null, 2));
    setFixtureName(target.name);
    setExpectBlocked(
      target.expectBlocked === true
        ? 'true'
        : target.expectBlocked === false
          ? 'false'
          : 'any'
    );
    setExpectErrorKeysText((target.expectErrorKeys ?? []).join(', '));
    setExpectOutputKeysText((target.expectOutputKeys ?? []).join(', '));
  };

  const handleLoadSubmission = (id: string) => {
    setSelectedSubmissionId(id);
    setSelectedFixtureId('');
    const target = submissions.find((s) => s.id === id);
    if (!target) return;
    setPayloadText(JSON.stringify(target.values, null, 2));
  };

  const handleGenerateMock = () => {
    setSelectedFixtureId('');
    setSelectedSubmissionId('');
    const mock = buildMockPayload(blocks);
    setPayloadText(JSON.stringify(mock, null, 2));
  };

  const invokeServerActionDryRun = async (
    action: string,
    params: Record<string, unknown> | undefined,
    values: Record<string, unknown>
  ): Promise<{ result: ServerActionResult | null; error: string | null }> => {
    try {
      const response = await fetch(`/api/forms/${formId}/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          params: params ?? {},
          values,
          dryRun: true,
          serverScript,
          scriptConfig,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        actionResult?: ServerActionResult;
        error?: string;
      };
      if (data.actionResult) {
        return {
          result: data.actionResult,
          error: data.actionResult.ok
            ? null
            : data.actionResult.error ||
              data.error ||
              `Action failed (HTTP ${response.status})`,
        };
      }
      return {
        result: null,
        error: data.error || `Server action failed (HTTP ${response.status})`,
      };
    } catch (err) {
      return {
        result: null,
        error:
          err instanceof Error
            ? err.message
            : 'Network error during server action',
      };
    }
  };

  const callActionBridge: TestBenchCallActionFn = async (
    actionName,
    params,
    currentValues
  ) => {
    const { result, error } = await invokeServerActionDryRun(
      actionName,
      params,
      currentValues
    );
    if (!result) {
      return {
        ok: false,
        data: null,
        durationMs: 0,
        error: error || 'Server action failed',
        outboundRequests: [],
      };
    }
    return {
      ok: result.ok,
      data: result.data,
      durationMs: result.durationMs,
      error: result.error,
      outboundRequests: result.outboundRequests,
    };
  };

  const handleRunClient = async () => {
    if (!parsedPayload.ok || !parsedPayload.data) return;
    setIsRunningClient(true);
    try {
      const res = await executeClientPipeline(
        clientScript,
        blocks,
        parsedPayload.data,
        callActionBridge
      );
      setClientResult(res);
    } finally {
      setIsRunningClient(false);
    }
  };

  const handleRunServerAction = async () => {
    const name = effectiveActionName.trim();
    if (!name || !parsedActionParams.ok) return;
    setIsRunningAction(true);
    setActionFetchError(null);
    try {
      const currentValues =
        parsedPayload.ok && parsedPayload.data ? parsedPayload.data : {};
      const { result, error } = await invokeServerActionDryRun(
        name,
        parsedActionParams.data ?? {},
        currentValues
      );
      setActionResult(result);
      setActionFetchError(error);
    } finally {
      setIsRunningAction(false);
    }
  };

  const invokeServerDryRun = async (
    values: Record<string, unknown>
  ): Promise<{ result: ServerScriptResult | null; error: string | null }> => {
    try {
      const response = await fetch(`/api/forms/${formId}/dry-run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          values,
          serverScript,
          scriptConfig,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        serverResult?: ServerScriptResult;
        error?: string;
      };
      if (!response.ok || !data.serverResult) {
        return {
          result: null,
          error: data.error || `Dry-run failed (HTTP ${response.status})`,
        };
      }
      return { result: data.serverResult, error: null };
    } catch (err) {
      return {
        result: null,
        error: err instanceof Error ? err.message : 'Network error during dry-run',
      };
    }
  };

  const handleDryRunServer = async () => {
    if (!parsedPayload.ok || !parsedPayload.data) return;
    setIsRunningServer(true);
    setServerFetchError(null);
    try {
      const { result, error } = await invokeServerDryRun(parsedPayload.data);
      setServerResult(result);
      setServerFetchError(error);
    } finally {
      setIsRunningServer(false);
    }
  };

  const handleDryRunBeforeLoad = async () => {
    setIsRunningBeforeLoad(true);
    setBeforeLoadFetchError(null);
    try {
      const currentValues =
        parsedPayload.ok && parsedPayload.data ? parsedPayload.data : {};
      const urlParams: Record<string, string> = {};
      for (const [k, v] of Object.entries(currentValues)) {
        if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
          urlParams[k] = String(v);
        }
      }
      const response = await fetch(`/api/forms/${formId}/dry-run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'onBeforeLoad',
          serverScript,
          scriptConfig,
          urlParams,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        beforeLoadResult?: BeforeLoadResult;
        error?: string;
      };
      if (!response.ok || !data.beforeLoadResult) {
        setBeforeLoadResult(null);
        setBeforeLoadFetchError(
          data.error || `onBeforeLoad dry-run failed (HTTP ${response.status})`
        );
        return;
      }
      setBeforeLoadResult(data.beforeLoadResult);
    } catch (err) {
      setBeforeLoadResult(null);
      setBeforeLoadFetchError(
        err instanceof Error
          ? err.message
          : 'Network error during onBeforeLoad dry-run'
      );
    } finally {
      setIsRunningBeforeLoad(false);
    }
  };

  const handleSaveFixture = () => {
    if (!parsedPayload.ok || !parsedPayload.data) return;
    const trimmedName = fixtureName.trim() || `Fixture ${fixtures.length + 1}`;
    const errorKeys = expectErrorKeysText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const outputKeys = expectOutputKeysText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const existing = fixtures.find(
      (f) => f.name.toLowerCase() === trimmedName.toLowerCase()
    );
    const nextFixture: ScriptFixture = {
      id:
        existing?.id ??
        (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `fix_${Date.now()}`),
      name: trimmedName,
      values: parsedPayload.data,
      ...(expectBlocked !== 'any'
        ? { expectBlocked: expectBlocked === 'true' }
        : {}),
      ...(errorKeys.length > 0 ? { expectErrorKeys: errorKeys } : {}),
      ...(outputKeys.length > 0 ? { expectOutputKeys: outputKeys } : {}),
    };

    const nextFixtures = existing
      ? fixtures.map((f) => (f.id === existing.id ? nextFixture : f))
      : [...fixtures, nextFixture];

    onFixturesChange(nextFixtures);
    setSelectedFixtureId(nextFixture.id);
    setFixtureName(nextFixture.name);
    setSavedFixtureFeedback(true);
    setTimeout(() => setSavedFixtureFeedback(false), 1600);
  };

  const handleDeleteFixture = (id: string) => {
    onFixturesChange(fixtures.filter((f) => f.id !== id));
    if (selectedFixtureId === id) {
      setSelectedFixtureId('');
    }
    setFixtureResults((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const handleRunAllFixtures = async () => {
    if (fixtures.length === 0) return;
    setIsRunningAllFixtures(true);
    const results: Record<string, FixtureRunResult> = {};

    try {
      for (const fixture of fixtures) {
        const failures: string[] = [];
        const clientRes = await executeClientPipeline(
          clientScript,
          blocks,
          fixture.values,
          callActionBridge
        );

        if (clientRes.error && fixture.expectBlocked !== true) {
          failures.push(`Client script error: ${clientRes.error}`);
        }

        if (
          typeof fixture.expectBlocked === 'boolean' &&
          clientRes.blocked !== fixture.expectBlocked
        ) {
          failures.push(
            `Expected blocked=${String(fixture.expectBlocked)}, got ${String(clientRes.blocked)}`
          );
        }

        if (fixture.expectErrorKeys && fixture.expectErrorKeys.length > 0) {
          for (const expectedKey of fixture.expectErrorKeys) {
            const errMsg = clientRes.errors[expectedKey];
            if (typeof errMsg !== 'string' || errMsg.trim().length === 0) {
              failures.push(`Expected error on "${expectedKey}"`);
            }
          }
        }

        let serverDurationMs: number | undefined;
        let serverOk: boolean | undefined;

        const shouldRunServer =
          !clientRes.blocked ||
          (fixture.expectOutputKeys && fixture.expectOutputKeys.length > 0);

        if (shouldRunServer) {
          const { result: dryRes, error: dryErr } = await invokeServerDryRun(
            clientRes.values
          );
          if (dryErr || !dryRes) {
            serverOk = false;
            failures.push(dryErr || 'Server dry-run failed');
          } else {
            serverDurationMs = dryRes.durationMs;
            serverOk = dryRes.ok;
            if (!dryRes.ok) {
              failures.push(
                `onSubmit.js error: ${dryRes.error || 'returned ok=false'}`
              );
            }
            if (fixture.expectOutputKeys && fixture.expectOutputKeys.length > 0) {
              const outObj = dryRes.output ?? {};
              for (const key of fixture.expectOutputKeys) {
                if (!(key in outObj)) {
                  failures.push(`Missing output key "${key}"`);
                }
              }
            }
          }
        }

        results[fixture.id] = {
          fixtureId: fixture.id,
          passed: failures.length === 0,
          failures,
          clientBlocked: clientRes.blocked,
          clientDurationMs: clientRes.durationMs,
          serverDurationMs,
          serverOk,
        };
      }
      setFixtureResults(results);
    } finally {
      setIsRunningAllFixtures(false);
    }
  };

  const activeClientErrors = useMemo(() => {
    if (!clientResult) return [];
    return Object.entries(clientResult.errors).filter(
      ([, msg]) => typeof msg === 'string' && msg.trim().length > 0
    );
  }, [clientResult]);

  const activeFieldOverrides = useMemo(() => {
    if (!clientResult) return [];
    return Object.entries(clientResult.fieldOverrides).filter(
      ([, ov]) => ov && Object.keys(ov).length > 0
    );
  }, [clientResult]);

  const fixtureSummary = useMemo(() => {
    const entries = Object.values(fixtureResults);
    if (entries.length === 0) return null;
    const passed = entries.filter((r) => r.passed).length;
    return { passed, total: entries.length };
  }, [fixtureResults]);

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-white">
      {/* Payload Source Toolbar */}
      <div className="space-y-2 border-b border-[#EBEBEA] bg-[#FBFBFB] px-3 py-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <select
            aria-label="Load from saved fixtures"
            value={selectedFixtureId}
            onChange={(e) => handleLoadFixture(e.target.value)}
            className="h-7 min-w-0 max-w-[165px] rounded-md border border-[#DFDFDE] bg-white px-2 text-[11.5px] text-[#37352F] focus:border-[#37352F] focus:outline-none"
          >
            <option value="">
              {fixtures.length > 0
                ? `Fixtures (${fixtures.length})`
                : 'No fixtures'}
            </option>
            {fixtures.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Load from past submissions"
            value={selectedSubmissionId}
            onChange={(e) => handleLoadSubmission(e.target.value)}
            disabled={submissions.length === 0}
            className="h-7 min-w-0 max-w-[165px] rounded-md border border-[#DFDFDE] bg-white px-2 text-[11.5px] text-[#37352F] focus:border-[#37352F] focus:outline-none disabled:opacity-50"
          >
            <option value="">
              {submissions.length > 0
                ? `Submissions (${submissions.length})`
                : 'No submissions'}
            </option>
            {submissions.slice(0, 20).map((s, idx) => (
              <option key={s.id} value={s.id}>
                #{submissions.length - idx} ·{' '}
                {new Date(s.createdAt).toLocaleDateString()}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleGenerateMock}
            className="ml-auto inline-flex h-7 items-center gap-1 rounded-md border border-[#DFDFDE] bg-white px-2 text-[11.5px] font-medium text-[#37352F] transition-colors hover:bg-[#F5F5F4]"
          >
            <Sparkles className="h-3 w-3 text-[#787774]" />
            Generate Mock
          </button>
        </div>

        {/* Editable JSON Payload */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px] text-[#787774]">
            <span className="font-medium text-[#37352F]">Test Payload (JSON)</span>
            {parsedPayload.ok ? (
              <span className="font-mono text-[#0F766E]">Valid JSON</span>
            ) : (
              <span className="truncate font-mono text-[#D44C47]">
                {parsedPayload.error}
              </span>
            )}
          </div>
          <textarea
            aria-label="Test payload JSON"
            value={payloadText}
            onChange={(e) => setPayloadText(e.target.value)}
            rows={7}
            spellCheck={false}
            className="w-full resize-y rounded-md border border-[#DFDFDE] bg-[#1F2227] p-2.5 font-mono text-[12px] leading-relaxed text-[#E5E7EB] focus:border-[#37352F] focus:outline-none"
          />
        </div>

        {/* Execution Buttons */}
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <button
            type="button"
            disabled={!parsedPayload.ok || isRunningClient}
            onClick={() => void handleRunClient()}
            className="inline-flex h-7 items-center gap-1.5 rounded-md bg-[#191919] px-2.5 text-[12px] font-medium text-white transition-colors hover:bg-[#2F2F2E] disabled:opacity-40"
          >
            {isRunningClient ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Play className="h-3 w-3" />
            )}
            Run Client Hooks
          </button>

          <button
            type="button"
            disabled={!parsedPayload.ok || isRunningServer}
            onClick={() => void handleDryRunServer()}
            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-[#191919] bg-white px-2.5 text-[12px] font-medium text-[#191919] transition-colors hover:bg-[#F5F5F4] disabled:opacity-40"
          >
            {isRunningServer ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Server className="h-3 w-3" />
            )}
            Dry-Run onSubmit.js
          </button>

          <button
            type="button"
            disabled={isRunningBeforeLoad}
            onClick={() => void handleDryRunBeforeLoad()}
            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-[#DFDFDE] bg-white px-2.5 text-[12px] font-medium text-[#37352F] transition-colors hover:bg-[#F5F5F4] disabled:opacity-40"
          >
            {isRunningBeforeLoad ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ArrowDownToLine className="h-3 w-3 text-[#787774]" />
            )}
            Dry-Run onBeforeLoad
          </button>

          <span className="ml-auto text-[10.5px] text-[#9B9A97]">
            Zero DB/KV writes
          </span>
        </div>
      </div>

      {/* Results Area */}
      <div className="space-y-3 p-3">
        {/* Client Hook Results */}
        {clientResult && (
          <div className="rounded-lg border border-[#EBEBEA] bg-white">
            <div className="flex items-center justify-between border-b border-[#EBEBEA] bg-[#FBFBFB] px-3 py-1.5">
              <div className="flex items-center gap-2 text-[12px] font-medium text-[#37352F]">
                <span>Client Hooks</span>
                <span
                  className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-medium ${
                    clientResult.blocked
                      ? 'bg-[#FDF2F2] text-[#D44C47]'
                      : 'bg-[#ECFDF5] text-[#0F766E]'
                  }`}
                >
                  {clientResult.blocked ? 'Blocked' : 'Allowed'}
                </span>
              </div>
              <span className="font-mono text-[11px] text-[#9B9A97]">
                {clientResult.durationMs}ms
              </span>
            </div>

            <div className="space-y-2.5 p-3 text-[11.5px]">
              {clientResult.error && (
                <div className="flex items-start gap-1.5 rounded border border-[#F5C2C2] bg-[#FDF2F2] px-2.5 py-1.5 font-mono text-[11px] text-[#D44C47]">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span className="break-words">{clientResult.error}</span>
                </div>
              )}

              {/* Field Errors */}
              {activeClientErrors.length > 0 && (
                <div>
                  <div className="mb-1 text-[10.5px] font-medium uppercase tracking-wide text-[#9B9A97]">
                    Field Errors
                  </div>
                  <div className="space-y-1">
                    {activeClientErrors.map(([key, msg]) => (
                      <div
                        key={key}
                        className="flex items-baseline gap-2 rounded bg-[#FDF2F2] px-2 py-1 text-[11px]"
                      >
                        <span className="font-mono font-medium text-[#D44C47]">
                          {key}
                        </span>
                        <span className="text-[#37352F]">{msg}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Toasts */}
              {clientResult.toasts.length > 0 && (
                <div>
                  <div className="mb-1 text-[10.5px] font-medium uppercase tracking-wide text-[#9B9A97]">
                    Toasts ({clientResult.toasts.length})
                  </div>
                  <div className="space-y-1">
                    {clientResult.toasts.map((toast) => (
                      <div
                        key={toast.id}
                        className="flex items-center gap-2 rounded border border-[#EBEBEA] bg-[#FBFBFB] px-2 py-1 text-[11px]"
                      >
                        <span className="rounded bg-[#EBEBEA] px-1.5 py-0.5 font-mono text-[10px] uppercase text-[#37352F]">
                          {toast.tone}
                        </span>
                        <span className="text-[#37352F]">{toast.message}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* UI Commands */}
              {clientResult.uiCommands.length > 0 && (
                <div>
                  <div className="mb-1 flex items-center gap-1 text-[10.5px] font-medium uppercase tracking-wide text-[#9B9A97]">
                    <Navigation className="h-3 w-3" />
                    <span>UI Commands ({clientResult.uiCommands.length})</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {clientResult.uiCommands.map((cmd, idx) => (
                      <span
                        key={`${cmd.type}:${idx}`}
                        className="inline-flex items-center rounded border border-[#DFDFDE] bg-[#FBFBFB] px-2 py-0.5 font-mono text-[11px] text-[#37352F]"
                      >
                        {formatUiCommand(cmd)}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Field UI Overrides */}
              {activeFieldOverrides.length > 0 && (
                <div>
                  <div className="mb-1 text-[10.5px] font-medium uppercase tracking-wide text-[#9B9A97]">
                    Field UI Overrides
                  </div>
                  <pre className="max-h-32 overflow-auto rounded border border-[#EBEBEA] bg-[#FBFBFB] p-2 font-mono text-[11px] text-[#37352F]">
                    {JSON.stringify(
                      Object.fromEntries(activeFieldOverrides),
                      null,
                      2
                    )}
                  </pre>
                </div>
              )}

              {/* Mutated Values */}
              <div>
                <div className="mb-1 text-[10.5px] font-medium uppercase tracking-wide text-[#9B9A97]">
                  Mutated Values
                </div>
                <pre className="max-h-36 overflow-auto rounded border border-[#EBEBEA] bg-[#FBFBFB] p-2 font-mono text-[11px] text-[#37352F]">
                  {JSON.stringify(clientResult.values, null, 2)}
                </pre>
              </div>

              {/* Server Action Calls */}
              {clientResult.actionCalls.length > 0 && (
                <div>
                  <div className="mb-1 text-[10.5px] font-medium uppercase tracking-wide text-[#9B9A97]">
                    Server Action Calls ({clientResult.actionCalls.length})
                  </div>
                  <div className="space-y-1.5">
                    {clientResult.actionCalls.map((call, idx) => (
                      <div
                        key={`${call.action}:${idx}`}
                        className="rounded border border-[#EBEBEA] bg-[#FBFBFB] px-2 py-1.5 font-mono text-[11px]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex min-w-0 items-center gap-1.5 truncate text-[#37352F]">
                            <Zap className="h-3 w-3 shrink-0 text-[#787774]" />
                            <span className="truncate font-semibold">
                              {call.action}
                            </span>
                            <span
                              className={`shrink-0 rounded px-1 py-0.5 text-[9.5px] font-medium ${
                                call.ok
                                  ? 'bg-[#ECFDF5] text-[#0F766E]'
                                  : 'bg-[#FDF2F2] text-[#D44C47]'
                              }`}
                            >
                              {call.ok ? 'OK' : 'ERR'}
                            </span>
                          </span>
                          <span className="shrink-0 text-[#9B9A97]">
                            {call.durationMs}ms
                          </span>
                        </div>

                        {call.error && (
                          <div className="mt-1 whitespace-pre-wrap break-words text-[#D44C47]">
                            {call.error}
                          </div>
                        )}

                        {call.outboundRequests &&
                          call.outboundRequests.length > 0 && (
                            <div className="mt-1.5 space-y-1 border-t border-[#EBEBEA] pt-1.5">
                              {call.outboundRequests.map((req, reqIdx) => (
                                <div
                                  key={reqIdx}
                                  className="text-[10.5px]"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="inline-flex min-w-0 items-center gap-1 truncate text-[#37352F]">
                                      <Globe className="h-3 w-3 shrink-0 text-[#787774]" />
                                      <span className="font-semibold">
                                        {req.method}
                                      </span>
                                      <span className="truncate">{req.url}</span>
                                    </span>
                                    <span
                                      className={`shrink-0 ${
                                        req.ok
                                          ? 'text-[#0F766E]'
                                          : 'text-[#D44C47]'
                                      }`}
                                    >
                                      {req.status ?? 'ERR'} · {req.durationMs}ms
                                    </span>
                                  </div>
                                  {req.error && (
                                    <div className="mt-0.5 whitespace-pre-wrap break-words text-[#D44C47]">
                                      {req.error}
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Console Logs */}
              {clientResult.logs.length > 0 && (
                <div>
                  <div className="mb-1 text-[10.5px] font-medium uppercase tracking-wide text-[#9B9A97]">
                    Console Logs ({clientResult.logs.length})
                  </div>
                  <div className="max-h-28 space-y-0.5 overflow-auto rounded border border-[#EBEBEA] bg-[#FBFBFB] p-2 font-mono text-[11px]">
                    {clientResult.logs.map((entry, idx) => (
                      <div
                        key={idx}
                        className={
                          entry.level === 'error'
                            ? 'text-[#D44C47]'
                            : entry.level === 'warn'
                              ? 'text-amber-700'
                              : 'text-[#37352F]'
                        }
                      >
                        <span className="mr-1.5 text-[#9B9A97]">
                          [{entry.hook || entry.level}]
                        </span>
                        {entry.args.map(formatLogArg).join(' ')}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* onBeforeLoad Dry-Run Results */}
        {(beforeLoadResult || beforeLoadFetchError) && (
          <div className="rounded-lg border border-[#EBEBEA] bg-white">
            <div className="flex items-center justify-between border-b border-[#EBEBEA] bg-[#FBFBFB] px-3 py-1.5">
              <div className="flex items-center gap-2 text-[12px] font-medium text-[#37352F]">
                <span>onBeforeLoad Dry-Run</span>
                <span
                  className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-medium ${
                    beforeLoadFetchError || !beforeLoadResult?.ok
                      ? 'bg-[#FDF2F2] text-[#D44C47]'
                      : 'bg-[#ECFDF5] text-[#0F766E]'
                  }`}
                >
                  {beforeLoadFetchError || !beforeLoadResult?.ok
                    ? 'Error'
                    : 'OK'}
                </span>
              </div>
              {beforeLoadResult && (
                <span className="font-mono text-[11px] text-[#9B9A97]">
                  {beforeLoadResult.durationMs}ms
                </span>
              )}
            </div>

            <div className="space-y-2.5 p-3 text-[11.5px]">
              {(beforeLoadFetchError || beforeLoadResult?.error) && (
                <div className="flex items-start gap-1.5 rounded border border-[#F5C2C2] bg-[#FDF2F2] px-2.5 py-1.5 font-mono text-[11px] text-[#D44C47]">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span className="whitespace-pre-wrap break-words">
                    {beforeLoadFetchError || beforeLoadResult?.error}
                  </span>
                </div>
              )}

              {beforeLoadResult?.initialValues &&
                Object.keys(beforeLoadResult.initialValues).length > 0 && (
                  <div>
                    <div className="mb-1 text-[10.5px] font-medium uppercase tracking-wide text-[#9B9A97]">
                      initialValues
                    </div>
                    <pre className="max-h-36 overflow-auto rounded border border-[#EBEBEA] bg-[#FBFBFB] p-2 font-mono text-[11px] text-[#37352F]">
                      {JSON.stringify(beforeLoadResult.initialValues, null, 2)}
                    </pre>
                  </div>
                )}

              {beforeLoadResult?.optionsOverrides &&
                Object.keys(beforeLoadResult.optionsOverrides).length > 0 && (
                  <div>
                    <div className="mb-1 text-[10.5px] font-medium uppercase tracking-wide text-[#9B9A97]">
                      optionsOverrides
                    </div>
                    <pre className="max-h-36 overflow-auto rounded border border-[#EBEBEA] bg-[#FBFBFB] p-2 font-mono text-[11px] text-[#37352F]">
                      {JSON.stringify(
                        beforeLoadResult.optionsOverrides,
                        null,
                        2
                      )}
                    </pre>
                  </div>
                )}

              {beforeLoadResult?.fieldOverrides &&
                Object.keys(beforeLoadResult.fieldOverrides).length > 0 && (
                  <div>
                    <div className="mb-1 text-[10.5px] font-medium uppercase tracking-wide text-[#9B9A97]">
                      fieldOverrides
                    </div>
                    <pre className="max-h-36 overflow-auto rounded border border-[#EBEBEA] bg-[#FBFBFB] p-2 font-mono text-[11px] text-[#37352F]">
                      {JSON.stringify(beforeLoadResult.fieldOverrides, null, 2)}
                    </pre>
                  </div>
                )}

              {beforeLoadResult?.meta &&
                Object.keys(beforeLoadResult.meta).length > 0 && (
                  <div>
                    <div className="mb-1 text-[10.5px] font-medium uppercase tracking-wide text-[#9B9A97]">
                      meta
                    </div>
                    <pre className="max-h-32 overflow-auto rounded border border-[#EBEBEA] bg-[#FBFBFB] p-2 font-mono text-[11px] text-[#37352F]">
                      {JSON.stringify(beforeLoadResult.meta, null, 2)}
                    </pre>
                  </div>
                )}

              {beforeLoadResult &&
                beforeLoadResult.ok &&
                (!beforeLoadResult.initialValues ||
                  Object.keys(beforeLoadResult.initialValues).length === 0) &&
                (!beforeLoadResult.optionsOverrides ||
                  Object.keys(beforeLoadResult.optionsOverrides).length ===
                    0) &&
                (!beforeLoadResult.fieldOverrides ||
                  Object.keys(beforeLoadResult.fieldOverrides).length === 0) &&
                (!beforeLoadResult.meta ||
                  Object.keys(beforeLoadResult.meta).length === 0) && (
                  <p className="text-[11px] text-[#9B9A97]">
                    No overrides returned (onBeforeLoad returned empty or is not
                    defined).
                  </p>
                )}

              <KvChangesSection changes={beforeLoadResult?.kvChanges} />

              {beforeLoadResult?.outboundRequests &&
                beforeLoadResult.outboundRequests.length > 0 && (
                  <div>
                    <div className="mb-1 text-[10.5px] font-medium uppercase tracking-wide text-[#9B9A97]">
                      Outbound Requests (
                      {beforeLoadResult.outboundRequests.length})
                    </div>
                    <div className="space-y-1">
                      {beforeLoadResult.outboundRequests.map((req, idx) => (
                        <div
                          key={idx}
                          className="rounded border border-[#EBEBEA] bg-[#FBFBFB] px-2 py-1.5 font-mono text-[11px]"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex min-w-0 items-center gap-1.5 truncate text-[#37352F]">
                              <Globe className="h-3 w-3 shrink-0 text-[#787774]" />
                              <span className="font-semibold">
                                {req.method}
                              </span>
                              <span className="truncate">{req.url}</span>
                            </span>
                            <span
                              className={`shrink-0 ${
                                req.ok ? 'text-[#0F766E]' : 'text-[#D44C47]'
                              }`}
                            >
                              {req.status ?? 'ERR'} · {req.durationMs}ms
                            </span>
                          </div>
                          {req.error && (
                            <div className="mt-1 whitespace-pre-wrap break-words text-[#D44C47]">
                              {req.error}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

              {beforeLoadResult && beforeLoadResult.logs.length > 0 && (
                <div>
                  <div className="mb-1 text-[10.5px] font-medium uppercase tracking-wide text-[#9B9A97]">
                    Logs ({beforeLoadResult.logs.length})
                  </div>
                  <div className="max-h-28 space-y-0.5 overflow-auto rounded border border-[#EBEBEA] bg-[#FBFBFB] p-2 font-mono text-[11px]">
                    {beforeLoadResult.logs.map((entry, idx) => (
                      <div
                        key={idx}
                        className={
                          entry.level === 'error'
                            ? 'text-[#D44C47]'
                            : entry.level === 'warn'
                              ? 'text-amber-700'
                              : 'text-[#37352F]'
                        }
                      >
                        <span className="mr-1.5 text-[#9B9A97]">
                          [{entry.hook || entry.level}]
                        </span>
                        {entry.args.map(formatLogArg).join(' ')}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Server Dry-Run Results */}
        {(serverResult || serverFetchError) && (
          <div className="rounded-lg border border-[#EBEBEA] bg-white">
            <div className="flex items-center justify-between border-b border-[#EBEBEA] bg-[#FBFBFB] px-3 py-1.5">
              <div className="flex items-center gap-2 text-[12px] font-medium text-[#37352F]">
                <span>onSubmit.js Dry-Run</span>
                <span
                  className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-medium ${
                    serverFetchError || !serverResult?.ok
                      ? 'bg-[#FDF2F2] text-[#D44C47]'
                      : 'bg-[#ECFDF5] text-[#0F766E]'
                  }`}
                >
                  {serverFetchError || !serverResult?.ok ? 'Error' : 'OK'}
                </span>
              </div>
              {serverResult && (
                <span className="font-mono text-[11px] text-[#9B9A97]">
                  {serverResult.durationMs}ms
                </span>
              )}
            </div>

            <div className="space-y-2.5 p-3 text-[11.5px]">
              {(serverFetchError || serverResult?.error) && (
                <div className="flex items-start gap-1.5 rounded border border-[#F5C2C2] bg-[#FDF2F2] px-2.5 py-1.5 font-mono text-[11px] text-[#D44C47]">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span className="break-words">
                    {serverFetchError || serverResult?.error}
                  </span>
                </div>
              )}

              {serverResult && (
                <div>
                  <div className="mb-1 text-[10.5px] font-medium uppercase tracking-wide text-[#9B9A97]">
                    Returned JSON Output
                  </div>
                  <pre className="max-h-40 overflow-auto rounded border border-[#EBEBEA] bg-[#FBFBFB] p-2 font-mono text-[11px] text-[#37352F]">
                    {JSON.stringify(serverResult.output, null, 2)}
                  </pre>
                </div>
              )}

              <KvChangesSection changes={serverResult?.kvChanges} />

              <WebhookDeliveriesSection
                deliveries={serverResult?.webhookDeliveries}
              />

              {serverResult?.outboundRequests &&
                serverResult.outboundRequests.length > 0 && (
                  <div>
                    <div className="mb-1 text-[10.5px] font-medium uppercase tracking-wide text-[#9B9A97]">
                      Outbound Requests ({serverResult.outboundRequests.length})
                    </div>
                    <div className="space-y-1">
                      {serverResult.outboundRequests.map((req, idx) => (
                        <div
                          key={idx}
                          className="rounded border border-[#EBEBEA] bg-[#FBFBFB] px-2 py-1.5 font-mono text-[11px]"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex min-w-0 items-center gap-1.5 truncate text-[#37352F]">
                              <Globe className="h-3 w-3 shrink-0 text-[#787774]" />
                              <span className="font-semibold">{req.method}</span>
                              <span className="truncate">{req.url}</span>
                            </span>
                            <span
                              className={`shrink-0 ${
                                req.ok ? 'text-[#0F766E]' : 'text-[#D44C47]'
                              }`}
                            >
                              {req.status ?? 'ERR'} · {req.durationMs}ms
                            </span>
                          </div>
                          {req.error && (
                            <div className="mt-1 text-[#D44C47]">
                              {req.error}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

              {serverResult && serverResult.logs.length > 0 && (
                <div>
                  <div className="mb-1 text-[10.5px] font-medium uppercase tracking-wide text-[#9B9A97]">
                    Server Logs ({serverResult.logs.length})
                  </div>
                  <div className="max-h-28 space-y-0.5 overflow-auto rounded border border-[#EBEBEA] bg-[#FBFBFB] p-2 font-mono text-[11px]">
                    {serverResult.logs.map((entry, idx) => (
                      <div
                        key={idx}
                        className={
                          entry.level === 'error'
                            ? 'text-[#D44C47]'
                            : entry.level === 'warn'
                              ? 'text-amber-700'
                              : 'text-[#37352F]'
                        }
                      >
                        <span className="mr-1.5 text-[#9B9A97]">
                          [{entry.level}]
                        </span>
                        {entry.args.map(formatLogArg).join(' ')}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Run Server Action Card */}
        <div className="rounded-lg border border-[#EBEBEA] bg-white">
          <div className="flex items-center justify-between border-b border-[#EBEBEA] bg-[#FBFBFB] px-3 py-2">
            <div className="flex items-center gap-1.5 text-[12px] font-medium text-[#37352F]">
              <Zap className="h-3.5 w-3.5 text-[#787774]" />
              <span>Run Server Action</span>
              {detectedActions.length > 0 && (
                <span className="font-mono text-[11px] font-normal text-[#9B9A97]">
                  ({detectedActions.length})
                </span>
              )}
            </div>
            <span className="text-[10.5px] text-[#9B9A97]">
              Dry-Run · Zero DB writes
            </span>
          </div>

          <div className="space-y-2 p-2.5 text-[11.5px]">
            <div className="flex items-center gap-1.5">
              {detectedActions.length > 0 ? (
                <select
                  aria-label="Server action name"
                  value={effectiveActionName}
                  onChange={(e) => setSelectedActionName(e.target.value)}
                  className="h-7 min-w-0 flex-1 rounded-md border border-[#DFDFDE] bg-white px-2 font-mono text-[11.5px] text-[#37352F] focus:border-[#37352F] focus:outline-none"
                >
                  {detectedActions.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  aria-label="Server action name"
                  value={selectedActionName}
                  onChange={(e) => setSelectedActionName(e.target.value)}
                  placeholder="Action name (e.g. lookupPostalCode)"
                  className="h-7 min-w-0 flex-1 rounded-md border border-[#DFDFDE] bg-white px-2 font-mono text-[11.5px] text-[#37352F] placeholder:text-[#9B9A97] focus:border-[#37352F] focus:outline-none"
                />
              )}

              <button
                type="button"
                disabled={
                  !effectiveActionName.trim() ||
                  !parsedActionParams.ok ||
                  isRunningAction
                }
                onClick={() => void handleRunServerAction()}
                className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-[#191919] bg-white px-2.5 text-[11.5px] font-medium text-[#191919] transition-colors hover:bg-[#F5F5F4] disabled:opacity-40"
              >
                {isRunningAction ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Play className="h-2.5 w-2.5" />
                )}
                Run Action
              </button>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10.5px] text-[#787774]">
                <span className="font-medium text-[#37352F]">
                  Params (JSON)
                </span>
                {parsedActionParams.ok ? (
                  <span className="font-mono text-[#0F766E]">Valid JSON</span>
                ) : (
                  <span className="truncate font-mono text-[#D44C47]">
                    {parsedActionParams.error}
                  </span>
                )}
              </div>
              <textarea
                aria-label="Server action params JSON"
                value={actionParamsText}
                onChange={(e) => setActionParamsText(e.target.value)}
                rows={3}
                spellCheck={false}
                placeholder='{"postalCode": "90210", "country": "US"}'
                className="w-full resize-y rounded-md border border-[#DFDFDE] bg-[#1F2227] p-2 font-mono text-[11.5px] leading-relaxed text-[#E5E7EB] placeholder:text-[#6B7280] focus:border-[#37352F] focus:outline-none"
              />
            </div>

            {(actionResult || actionFetchError) && (
              <div className="space-y-2 border-t border-[#EBEBEA] pt-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-[11px] font-medium text-[#37352F]">
                      {actionResult?.action || effectiveActionName}
                    </span>
                    <span
                      className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-medium ${
                        actionFetchError || !actionResult?.ok
                          ? 'bg-[#FDF2F2] text-[#D44C47]'
                          : 'bg-[#ECFDF5] text-[#0F766E]'
                      }`}
                    >
                      {actionFetchError || !actionResult?.ok ? 'Error' : 'OK'}
                    </span>
                  </div>
                  {actionResult && (
                    <span className="font-mono text-[11px] text-[#9B9A97]">
                      {actionResult.durationMs}ms
                    </span>
                  )}
                </div>

                {(actionFetchError || actionResult?.error) && (
                  <div className="flex items-start gap-1.5 rounded border border-[#F5C2C2] bg-[#FDF2F2] px-2.5 py-1.5 font-mono text-[11px] text-[#D44C47]">
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span className="whitespace-pre-wrap break-words">
                      {actionFetchError || actionResult?.error}
                    </span>
                  </div>
                )}

                {actionResult && (
                  <div>
                    <div className="mb-1 text-[10.5px] font-medium uppercase tracking-wide text-[#9B9A97]">
                      Returned Data (JSON)
                    </div>
                    <pre className="max-h-40 overflow-auto rounded border border-[#EBEBEA] bg-[#FBFBFB] p-2 font-mono text-[11px] text-[#37352F]">
                      {JSON.stringify(actionResult.data, null, 2)}
                    </pre>
                  </div>
                )}

                <KvChangesSection changes={actionResult?.kvChanges} />

                <WebhookDeliveriesSection
                  deliveries={actionResult?.webhookDeliveries}
                />

                {actionResult?.outboundRequests &&
                  actionResult.outboundRequests.length > 0 && (
                    <div>
                      <div className="mb-1 text-[10.5px] font-medium uppercase tracking-wide text-[#9B9A97]">
                        Outbound Requests ({actionResult.outboundRequests.length})
                      </div>
                      <div className="space-y-1">
                        {actionResult.outboundRequests.map((req, idx) => (
                          <div
                            key={idx}
                            className="rounded border border-[#EBEBEA] bg-[#FBFBFB] px-2 py-1.5 font-mono text-[11px]"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex min-w-0 items-center gap-1.5 truncate text-[#37352F]">
                                <Globe className="h-3 w-3 shrink-0 text-[#787774]" />
                                <span className="font-semibold">
                                  {req.method}
                                </span>
                                <span className="truncate">{req.url}</span>
                              </span>
                              <span
                                className={`shrink-0 ${
                                  req.ok ? 'text-[#0F766E]' : 'text-[#D44C47]'
                                }`}
                              >
                                {req.status ?? 'ERR'} · {req.durationMs}ms
                              </span>
                            </div>
                            {req.error && (
                              <div className="mt-1 whitespace-pre-wrap break-words text-[#D44C47]">
                                {req.error}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                {actionResult && actionResult.logs.length > 0 && (
                  <div>
                    <div className="mb-1 text-[10.5px] font-medium uppercase tracking-wide text-[#9B9A97]">
                      Action Logs ({actionResult.logs.length})
                    </div>
                    <div className="max-h-28 space-y-0.5 overflow-auto rounded border border-[#EBEBEA] bg-[#FBFBFB] p-2 font-mono text-[11px]">
                      {actionResult.logs.map((entry, idx) => (
                        <div
                          key={idx}
                          className={
                            entry.level === 'error'
                              ? 'text-[#D44C47]'
                              : entry.level === 'warn'
                                ? 'text-amber-700'
                                : 'text-[#37352F]'
                          }
                        >
                          <span className="mr-1.5 text-[#9B9A97]">
                            [{entry.hook || entry.level}]
                          </span>
                          {entry.args.map(formatLogArg).join(' ')}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Saved Fixtures & Assertions */}
        <div className="rounded-lg border border-[#EBEBEA] bg-white">
          <div className="flex items-center justify-between border-b border-[#EBEBEA] bg-[#FBFBFB] px-3 py-2">
            <div className="flex items-center gap-1.5 text-[12px] font-medium text-[#37352F]">
              <FlaskConical className="h-3.5 w-3.5 text-[#787774]" />
              <span>Saved Fixtures</span>
              <span className="font-mono text-[11px] font-normal text-[#9B9A97]">
                ({fixtures.length})
              </span>
              {fixtureSummary && (
                <span
                  className={`ml-1 rounded px-1.5 py-0.5 font-mono text-[10.5px] ${
                    fixtureSummary.passed === fixtureSummary.total
                      ? 'bg-[#ECFDF5] text-[#0F766E]'
                      : 'bg-[#FDF2F2] text-[#D44C47]'
                  }`}
                >
                  {fixtureSummary.passed}/{fixtureSummary.total} passed
                </span>
              )}
            </div>

            <button
              type="button"
              disabled={fixtures.length === 0 || isRunningAllFixtures}
              onClick={() => void handleRunAllFixtures()}
              className="inline-flex h-6 items-center gap-1 rounded border border-[#DFDFDE] bg-white px-2 text-[11px] font-medium text-[#37352F] transition-colors hover:bg-[#F5F5F4] disabled:opacity-40"
            >
              {isRunningAllFixtures ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Play className="h-2.5 w-2.5" />
              )}
              Run All Fixtures
            </button>
          </div>

          {/* Save Current Payload as Fixture */}
          <div className="space-y-2 border-b border-[#EBEBEA] p-2.5">
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                aria-label="Fixture name"
                value={fixtureName}
                onChange={(e) => setFixtureName(e.target.value)}
                placeholder="Fixture name (e.g. Valid EU VAT)"
                className="h-7 min-w-0 flex-1 rounded-md border border-[#DFDFDE] bg-white px-2 text-[12px] text-[#37352F] placeholder:text-[#9B9A97] focus:border-[#37352F] focus:outline-none"
              />
              <button
                type="button"
                disabled={!parsedPayload.ok}
                onClick={handleSaveFixture}
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-[#DFDFDE] bg-white px-2.5 text-[11.5px] font-medium text-[#37352F] transition-colors hover:bg-[#F5F5F4] disabled:opacity-40"
              >
                {savedFixtureFeedback ? (
                  <>
                    <Check className="h-3 w-3 text-[#0F766E]" />
                    Saved
                  </>
                ) : (
                  <>
                    <Save className="h-3 w-3 text-[#787774]" />
                    Save Fixture
                  </>
                )}
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowFixtureAssertions((prev) => !prev)}
              className="inline-flex items-center gap-1 text-[11px] text-[#787774] hover:text-[#37352F]"
            >
              <Plus className="h-3 w-3" />
              {showFixtureAssertions
                ? 'Hide assertions'
                : 'Configure assertions (optional)'}
            </button>

            {showFixtureAssertions && (
              <div className="grid grid-cols-1 gap-2 rounded-md border border-[#EBEBEA] bg-[#FBFBFB] p-2 text-[11px] sm:grid-cols-3">
                <label className="space-y-1">
                  <span className="block font-medium text-[#787774]">
                    Expect blocked
                  </span>
                  <select
                    value={expectBlocked}
                    onChange={(e) =>
                      setExpectBlocked(
                        e.target.value as 'any' | 'true' | 'false'
                      )
                    }
                    className="h-7 w-full rounded border border-[#DFDFDE] bg-white px-1.5 text-[11.5px] text-[#37352F]"
                  >
                    <option value="any">Any</option>
                    <option value="false">Allowed (false)</option>
                    <option value="true">Blocked (true)</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="block font-medium text-[#787774]">
                    Expect error keys
                  </span>
                  <input
                    type="text"
                    value={expectErrorKeysText}
                    onChange={(e) => setExpectErrorKeysText(e.target.value)}
                    placeholder="vatNumber, email"
                    className="h-7 w-full rounded border border-[#DFDFDE] bg-white px-2 font-mono text-[11px] text-[#37352F] placeholder:text-[#C4C3BF]"
                  />
                </label>

                <label className="space-y-1">
                  <span className="block font-medium text-[#787774]">
                    Expect output keys
                  </span>
                  <input
                    type="text"
                    value={expectOutputKeysText}
                    onChange={(e) => setExpectOutputKeysText(e.target.value)}
                    placeholder="referenceCode, total"
                    className="h-7 w-full rounded border border-[#DFDFDE] bg-white px-2 font-mono text-[11px] text-[#37352F] placeholder:text-[#C4C3BF]"
                  />
                </label>
              </div>
            )}
          </div>

          {/* Fixture List */}
          {fixtures.length === 0 ? (
            <p className="px-3 py-4 text-center text-[11.5px] text-[#9B9A97]">
              No fixtures saved yet. Save a test payload above to build repeatable
              regression tests.
            </p>
          ) : (
            <div className="divide-y divide-[#EBEBEA]">
              {fixtures.map((fixture) => {
                const runRes = fixtureResults[fixture.id];
                const isSelected = selectedFixtureId === fixture.id;
                return (
                  <div
                    key={fixture.id}
                    className={`px-3 py-2 text-[12px] ${
                      isSelected ? 'bg-[#FBFBFB]' : 'bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => handleLoadFixture(fixture.id)}
                        className="min-w-0 flex-1 truncate text-left font-medium text-[#37352F] hover:text-[#0070D7]"
                      >
                        {fixture.name}
                      </button>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {runRes && (
                          <span
                            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                              runRes.passed
                                ? 'bg-[#ECFDF5] text-[#0F766E]'
                                : 'bg-[#FDF2F2] text-[#D44C47]'
                            }`}
                          >
                            {runRes.passed ? (
                              <>
                                <CheckCircle2 className="h-3 w-3" />
                                PASS
                              </>
                            ) : (
                              <>
                                <XCircle className="h-3 w-3" />
                                FAIL
                              </>
                            )}
                          </span>
                        )}

                        <button
                          type="button"
                          onClick={() => handleDeleteFixture(fixture.id)}
                          title="Delete fixture"
                          aria-label={`Delete fixture ${fixture.name}`}
                          className="rounded p-1 text-[#9B9A97] transition-colors hover:bg-[#FDF2F2] hover:text-[#D44C47]"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>

                    {/* Assertion hints */}
                    {(fixture.expectBlocked !== undefined ||
                      (fixture.expectErrorKeys?.length ?? 0) > 0 ||
                      (fixture.expectOutputKeys?.length ?? 0) > 0) && (
                      <div className="mt-1 flex flex-wrap gap-1.5 font-mono text-[10.5px] text-[#9B9A97]">
                        {fixture.expectBlocked !== undefined && (
                          <span>
                            blocked={String(fixture.expectBlocked)}
                          </span>
                        )}
                        {fixture.expectErrorKeys &&
                          fixture.expectErrorKeys.length > 0 && (
                            <span>
                              errors:[{fixture.expectErrorKeys.join(',')}]
                            </span>
                          )}
                        {fixture.expectOutputKeys &&
                          fixture.expectOutputKeys.length > 0 && (
                            <span>
                              output:[{fixture.expectOutputKeys.join(',')}]
                            </span>
                          )}
                      </div>
                    )}

                    {/* Failure details */}
                    {runRes && !runRes.passed && runRes.failures.length > 0 && (
                      <ul className="mt-1.5 space-y-0.5 rounded bg-[#FDF2F2] px-2 py-1 font-mono text-[10.5px] text-[#D44C47]">
                        {runRes.failures.map((msg, i) => (
                          <li key={i}>• {msg}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
