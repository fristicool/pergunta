import type {
  ActionCallLog,
  CallActionOptions,
  ClientHookResult,
  ClientUiCommand,
  FieldUiOverride,
  OutboundRequestLog,
  ScriptLogEntry,
  ScriptToast,
  ScriptToastTone,
  SelectOption,
} from '@/lib/types';
import {
  canUseSandboxedIframe,
  executeClientInSandboxedIframe,
} from './client-sandbox-iframe';
import {
  FORBIDDEN_CLIENT_GLOBALS,
  detectUnsafePattern,
  formatError,
  isDangerousKey,
  nowMs,
  roundMs,
  safeClone,
  serializeLogArg,
} from './sandbox';

export type ClientHookName =
  | 'onLoad'
  | 'onChange'
  | 'onDebouncedChange'
  | 'onBlur'
  | 'onStepChange'
  | 'onBeforeSubmit';

export interface ClientCallActionResponse {
  ok: boolean;
  data: unknown;
  durationMs?: number;
  error?: string;
  outboundRequests?: OutboundRequestLog[];
}

export interface ClientProgressState {
  values: Record<string, unknown>;
  errors: Record<string, string | null>;
  optionsOverrides: Record<string, SelectOption[]>;
  fieldOverrides: Record<string, FieldUiOverride>;
  toasts: ScriptToast[];
  uiCommands?: ClientUiCommand[];
}

export interface ClientHookContext {
  values: Record<string, unknown>;
  errors?: Record<string, string | null>;
  optionsOverrides?: Record<string, SelectOption[]>;
  fieldOverrides?: Record<string, FieldUiOverride>;
  fieldKey?: string;
  fieldValue?: unknown;
  fromStep?: number;
  toStep?: number;
  callAction?: (
    actionName: string,
    params?: Record<string, unknown>,
    options?: CallActionOptions
  ) => Promise<ClientCallActionResponse>;
  onProgress?: (partial: ClientProgressState) => void;
}

export interface ClientHookOptions {
  timeoutMs?: number;
}

export interface ClientFormApi {
  readonly values: Record<string, unknown>;
  setValue: (key: string, val: unknown) => void;
  setOptions: (key: string, optionsArray: SelectOption[]) => void;
  setError: (key: string, message: string | null) => void;
  setHidden: (key: string, hidden: boolean) => void;
  setDisabled: (key: string, disabled: boolean) => void;
  setRequired: (key: string, required: boolean) => void;
  setLabel: (key: string, label: string) => void;
  setHint: (key: string, hint: string | null) => void;
  setLoading: (key: string, loading: boolean) => void;
  toast: (message: string, tone?: ScriptToastTone) => void;
  focus: (key: string) => void;
  scrollTo: (key: string) => void;
  goToPage: (page: number) => void;
  callAction: (
    actionName: string,
    params?: Record<string, unknown>,
    options?: CallActionOptions
  ) => Promise<unknown>;
}

export interface ReplExecutionResult {
  result: unknown;
  values: Record<string, unknown>;
  errors: Record<string, string | null>;
  optionsOverrides: Record<string, SelectOption[]>;
  fieldOverrides: Record<string, FieldUiOverride>;
  toasts: ScriptToast[];
  uiCommands: ClientUiCommand[];
  actionCalls: ActionCallLog[];
  logs: ScriptLogEntry[];
  durationMs: number;
  error?: string;
}

interface ExtractedHooks {
  onLoad?: (form: ClientFormApi) => unknown;
  onChange?: (
    fieldKey: string | undefined,
    value: unknown,
    form: ClientFormApi
  ) => unknown;
  onDebouncedChange?: (
    fieldKey: string | undefined,
    value: unknown,
    form: ClientFormApi
  ) => unknown;
  onBlur?: (
    fieldKey: string | undefined,
    value: unknown,
    form: ClientFormApi
  ) => unknown;
  onStepChange?: (
    fromStep: number,
    toStep: number,
    form: ClientFormApi
  ) => unknown;
  onBeforeSubmit?: (form: ClientFormApi) => unknown;
}

const UNDEFINED_GLOBAL_ARGS = FORBIDDEN_CLIENT_GLOBALS.map(() => undefined);
const DEFAULT_ASYNC_TIMEOUT_MS = 6000;
const MAX_SLEEP_MS = 2500;

let toastSequence = 0;

function hasActiveErrors(errors: Record<string, string | null>): boolean {
  return Object.values(errors).some(
    (msg) => typeof msg === 'string' && msg.trim().length > 0
  );
}

function normalizeToastTone(tone: unknown): ScriptToastTone {
  if (tone === 'success' || tone === 'warning' || tone === 'error') {
    return tone;
  }
  return 'info';
}

function sanitizeCallActionOptions(
  raw?: CallActionOptions
): CallActionOptions | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined;
  }
  const clean: CallActionOptions = {};
  if (
    typeof raw.debounceMs === 'number' &&
    Number.isFinite(raw.debounceMs) &&
    raw.debounceMs >= 0
  ) {
    clean.debounceMs = Math.min(10_000, Math.floor(raw.debounceMs));
  }
  if (
    typeof raw.cacheTtlMs === 'number' &&
    Number.isFinite(raw.cacheTtlMs) &&
    raw.cacheTtlMs >= 0
  ) {
    clean.cacheTtlMs = Math.min(300_000, Math.floor(raw.cacheTtlMs));
  }
  return Object.keys(clean).length > 0 ? clean : undefined;
}

function createClientRuntimeState(
  hookLabel: string,
  ctx: ClientHookContext,
  options?: { asyncMode?: boolean }
) {
  const asyncMode = Boolean(options?.asyncMode);
  const currentValues: Record<string, unknown> = safeClone(ctx.values ?? {});
  const currentErrors: Record<string, string | null> = {
    ...(ctx.errors ?? {}),
  };
  const currentOptionsOverrides: Record<string, SelectOption[]> = safeClone(
    ctx.optionsOverrides ?? {}
  );
  const currentFieldOverrides: Record<string, FieldUiOverride> = safeClone(
    ctx.fieldOverrides ?? {}
  );
  const toasts: ScriptToast[] = [];
  const uiCommands: ClientUiCommand[] = [];
  const logs: ScriptLogEntry[] = [];
  const actionCalls: ActionCallLog[] = [];
  let settled = false;

  const isSettled = () => settled;
  const markSettled = () => {
    settled = true;
  };

  const flushProgress = () => {
    if (settled || typeof ctx.onProgress !== 'function') return;
    try {
      ctx.onProgress({
        values: safeClone(currentValues),
        errors: { ...currentErrors },
        optionsOverrides: safeClone(currentOptionsOverrides),
        fieldOverrides: safeClone(currentFieldOverrides),
        toasts: safeClone(toasts),
        uiCommands: safeClone(uiCommands),
      });
    } catch {
      // Never let a UI progress callback interrupt hook execution
    }
  };

  const recordLog = (level: ScriptLogEntry['level'], args: unknown[]) => {
    if (settled) return;
    logs.push({
      level,
      args: args.map((arg) => serializeLogArg(arg)),
      timestamp: Date.now(),
      hook: hookLabel,
    });
  };

  const sandboxConsole = Object.freeze({
    log: (...args: unknown[]) => recordLog('log', args),
    warn: (...args: unknown[]) => recordLog('warn', args),
    error: (...args: unknown[]) => recordLog('error', args),
  });

  const patchOverride = (key: string, patch: Partial<FieldUiOverride>) => {
    if (
      settled ||
      typeof key !== 'string' ||
      key.length === 0 ||
      isDangerousKey(key)
    ) {
      return;
    }
    const prev = currentFieldOverrides[key] ?? {};
    currentFieldOverrides[key] = { ...prev, ...patch };
  };

  const formApi: ClientFormApi = {
    get values() {
      return currentValues;
    },
    setValue(key: string, val: unknown) {
      if (
        settled ||
        typeof key !== 'string' ||
        key.length === 0 ||
        isDangerousKey(key)
      ) {
        return;
      }
      currentValues[key] = safeClone(val);
    },
    setOptions(key: string, optionsArray: SelectOption[]) {
      if (
        settled ||
        typeof key !== 'string' ||
        key.length === 0 ||
        isDangerousKey(key)
      ) {
        return;
      }
      if (Array.isArray(optionsArray)) {
        currentOptionsOverrides[key] = safeClone(optionsArray);
      }
    },
    setError(key: string, message: string | null) {
      if (
        settled ||
        typeof key !== 'string' ||
        key.length === 0 ||
        isDangerousKey(key)
      ) {
        return;
      }
      if (message === null || message === undefined || message === '') {
        currentErrors[key] = null;
      } else {
        currentErrors[key] = String(message);
      }
    },
    setHidden(key: string, hidden: boolean) {
      patchOverride(key, { hidden: Boolean(hidden) });
    },
    setDisabled(key: string, disabled: boolean) {
      patchOverride(key, { disabled: Boolean(disabled) });
    },
    setRequired(key: string, required: boolean) {
      patchOverride(key, { required: Boolean(required) });
    },
    setLabel(key: string, label: string) {
      if (label === null || label === undefined) return;
      patchOverride(key, { label: String(label) });
    },
    setHint(key: string, hint: string | null) {
      if (hint === null || hint === undefined || hint === '') {
        patchOverride(key, { hint: null });
      } else {
        patchOverride(key, { hint: String(hint) });
      }
    },
    setLoading(key: string, loading: boolean) {
      patchOverride(key, { loading: Boolean(loading) });
    },
    toast(message: string, tone?: ScriptToastTone) {
      if (settled) return;
      const text = String(message ?? '').trim();
      if (text.length === 0) return;
      toastSequence += 1;
      toasts.push({
        id: `toast-${Date.now()}-${toastSequence}`,
        message: text,
        tone: normalizeToastTone(tone),
      });
    },
    focus(key: string) {
      if (
        settled ||
        typeof key !== 'string' ||
        key.trim().length === 0 ||
        isDangerousKey(key)
      ) {
        return;
      }
      uiCommands.push({ type: 'focus', key: key.trim() });
    },
    scrollTo(key: string) {
      if (
        settled ||
        typeof key !== 'string' ||
        key.trim().length === 0 ||
        isDangerousKey(key)
      ) {
        return;
      }
      uiCommands.push({ type: 'scrollTo', key: key.trim() });
    },
    goToPage(page: number) {
      if (settled) return;
      const num = Number(page);
      if (!Number.isFinite(num)) return;
      uiCommands.push({ type: 'goToPage', page: Math.max(0, Math.floor(num)) });
    },
    callAction(
      actionName: string,
      params?: Record<string, unknown>,
      callOptions?: CallActionOptions
    ) {
      if (!asyncMode) {
        throw new Error(
          'form.callAction() requires an async hook (declare async function onLoad / onChange / onDebouncedChange / onBlur / onStepChange / onBeforeSubmit)'
        );
      }

      if (typeof actionName !== 'string' || actionName.trim().length === 0) {
        return Promise.reject(
          new Error('form.callAction() requires a non-empty action name')
        );
      }

      const normalizedAction = actionName.trim();

      if (typeof ctx.callAction !== 'function') {
        return Promise.reject(
          new Error('form.callAction() is unavailable in this environment')
        );
      }

      const clonedParams =
        params !== undefined &&
        params !== null &&
        typeof params === 'object' &&
        !Array.isArray(params)
          ? safeClone(params)
          : {};

      const cleanOptions = sanitizeCallActionOptions(callOptions);

      flushProgress();

      const callStart = nowMs();
      const invokeCallAction = ctx.callAction;

      return (async () => {
        let res: ClientCallActionResponse;
        try {
          res = cleanOptions
            ? await invokeCallAction(normalizedAction, clonedParams, cleanOptions)
            : await invokeCallAction(normalizedAction, clonedParams);
        } catch (err) {
          const errMsg = formatError(err);
          if (!settled) {
            actionCalls.push({
              action: normalizedAction,
              ok: false,
              durationMs: roundMs(nowMs() - callStart),
              error: errMsg,
            });
          }
          throw new Error(errMsg);
        }

        const durationMs =
          typeof res.durationMs === 'number' && Number.isFinite(res.durationMs)
            ? roundMs(res.durationMs)
            : roundMs(nowMs() - callStart);

        if (!settled) {
          actionCalls.push({
            action: normalizedAction,
            ok: Boolean(res.ok),
            durationMs,
            ...(res.error ? { error: res.error } : {}),
            ...(res.outboundRequests
              ? { outboundRequests: safeClone(res.outboundRequests) }
              : {}),
          });
        }

        if (!res.ok) {
          throw new Error(res.error || 'Action failed');
        }

        return safeClone(res.data);
      })();
    },
  };

  return {
    currentValues,
    currentErrors,
    currentOptionsOverrides,
    currentFieldOverrides,
    toasts,
    uiCommands,
    logs,
    actionCalls,
    recordLog,
    sandboxConsole,
    formApi,
    flushProgress,
    isSettled,
    markSettled,
  };
}

function buildHookBody(script: string): string {
  // Outer non-strict wrapper shadows forbidden globals (including `eval`) as `undefined`.
  // Inner strict-mode IIFE runs the user script and extracts any defined lifecycle hooks.
  return [
    'return (function() {',
    '  "use strict";',
    script,
    '  return {',
    '    onLoad: typeof onLoad === "function" ? onLoad : undefined,',
    '    onChange: typeof onChange === "function" ? onChange : undefined,',
    '    onDebouncedChange: typeof onDebouncedChange === "function" ? onDebouncedChange : undefined,',
    '    onBlur: typeof onBlur === "function" ? onBlur : undefined,',
    '    onStepChange: typeof onStepChange === "function" ? onStepChange : undefined,',
    '    onBeforeSubmit: typeof onBeforeSubmit === "function" ? onBeforeSubmit : undefined,',
    '  };',
    '})();',
  ].join('\n');
}

function invokeExtractedHook(
  hooks: ExtractedHooks | undefined,
  hookName: ClientHookName,
  ctx: ClientHookContext,
  formApi: ClientFormApi
): unknown {
  if (hookName === 'onChange') {
    const fn = hooks?.onChange;
    if (typeof fn === 'function') {
      return fn(ctx.fieldKey, safeClone(ctx.fieldValue), formApi);
    }
    return undefined;
  }
  if (hookName === 'onDebouncedChange') {
    const fn = hooks?.onDebouncedChange;
    if (typeof fn === 'function') {
      return fn(ctx.fieldKey, safeClone(ctx.fieldValue), formApi);
    }
    return undefined;
  }
  if (hookName === 'onBlur') {
    const fn = hooks?.onBlur;
    if (typeof fn === 'function') {
      return fn(ctx.fieldKey, safeClone(ctx.fieldValue), formApi);
    }
    return undefined;
  }
  if (hookName === 'onStepChange') {
    const fn = hooks?.onStepChange;
    if (typeof fn === 'function') {
      return fn(ctx.fromStep ?? 0, ctx.toStep ?? 0, formApi);
    }
    return undefined;
  }
  if (hookName === 'onLoad') {
    const fn = hooks?.onLoad;
    if (typeof fn === 'function') {
      return fn(formApi);
    }
    return undefined;
  }
  const fn = hooks?.onBeforeSubmit;
  if (typeof fn === 'function') {
    return fn(formApi);
  }
  return undefined;
}

function isBlockingHook(hookName: ClientHookName): boolean {
  return hookName === 'onBeforeSubmit' || hookName === 'onStepChange';
}

function computeBlocked(
  hookName: ClientHookName,
  hookReturnValue: unknown,
  errors: Record<string, string | null>
): boolean {
  if (hookName === 'onBeforeSubmit') {
    return hookReturnValue === false || hasActiveErrors(errors);
  }
  if (hookName === 'onStepChange') {
    return hookReturnValue === false;
  }
  return false;
}

export function runClientHook(
  script: string,
  hookName: ClientHookName,
  ctx: ClientHookContext
): ClientHookResult {
  const state = createClientRuntimeState(hookName, ctx);

  if (typeof script !== 'string' || script.trim().length === 0) {
    return {
      values: state.currentValues,
      errors: state.currentErrors,
      optionsOverrides: state.currentOptionsOverrides,
      fieldOverrides: state.currentFieldOverrides,
      toasts: state.toasts,
      logs: [],
      durationMs: 0,
      blocked: false,
    };
  }

  const start = nowMs();

  const unsafeReason = detectUnsafePattern(script);
  if (unsafeReason) {
    const durationMs = roundMs(nowMs() - start);
    state.recordLog('error', [unsafeReason]);
    return {
      values: state.currentValues,
      errors: state.currentErrors,
      optionsOverrides: state.currentOptionsOverrides,
      fieldOverrides: state.currentFieldOverrides,
      toasts: state.toasts,
      uiCommands: state.uiCommands,
      logs: state.logs,
      durationMs,
      blocked: isBlockingHook(hookName),
      error: unsafeReason,
    };
  }

  try {
    const body = buildHookBody(script);
    const factory = new Function('console', ...FORBIDDEN_CLIENT_GLOBALS, body);

    const hooks = factory(
      state.sandboxConsole,
      ...UNDEFINED_GLOBAL_ARGS
    ) as ExtractedHooks | undefined;

    const hookReturnValue = invokeExtractedHook(
      hooks,
      hookName,
      ctx,
      state.formApi
    );

    const durationMs = roundMs(nowMs() - start);
    const blocked = computeBlocked(
      hookName,
      hookReturnValue,
      state.currentErrors
    );

    state.markSettled();

    return {
      values: state.currentValues,
      errors: state.currentErrors,
      optionsOverrides: state.currentOptionsOverrides,
      fieldOverrides: state.currentFieldOverrides,
      toasts: state.toasts,
      uiCommands: state.uiCommands,
      logs: state.logs,
      actionCalls: state.actionCalls,
      durationMs,
      blocked,
    };
  } catch (err) {
    const durationMs = roundMs(nowMs() - start);
    const errorMessage = formatError(err);
    state.recordLog('error', [errorMessage]);
    state.markSettled();

    return {
      values: state.currentValues,
      errors: state.currentErrors,
      optionsOverrides: state.currentOptionsOverrides,
      fieldOverrides: state.currentFieldOverrides,
      toasts: state.toasts,
      uiCommands: state.uiCommands,
      logs: state.logs,
      actionCalls: state.actionCalls,
      durationMs,
      blocked: isBlockingHook(hookName),
      error: errorMessage,
    };
  }
}

export async function runClientHookAsync(
  script: string,
  hookName: ClientHookName,
  ctx: ClientHookContext,
  options?: ClientHookOptions
): Promise<ClientHookResult> {
  const state = createClientRuntimeState(hookName, ctx, { asyncMode: true });

  if (typeof script !== 'string' || script.trim().length === 0) {
    return {
      values: state.currentValues,
      errors: state.currentErrors,
      optionsOverrides: state.currentOptionsOverrides,
      fieldOverrides: state.currentFieldOverrides,
      toasts: state.toasts,
      uiCommands: state.uiCommands,
      logs: [],
      actionCalls: state.actionCalls,
      durationMs: 0,
      blocked: false,
    };
  }

  const start = nowMs();
  const timeoutMs =
    typeof options?.timeoutMs === 'number' && options.timeoutMs > 0
      ? options.timeoutMs
      : DEFAULT_ASYNC_TIMEOUT_MS;

  const unsafeReason = detectUnsafePattern(script);
  if (unsafeReason) {
    const durationMs = roundMs(nowMs() - start);
    state.recordLog('error', [unsafeReason]);
    state.markSettled();
    return {
      values: state.currentValues,
      errors: state.currentErrors,
      optionsOverrides: state.currentOptionsOverrides,
      fieldOverrides: state.currentFieldOverrides,
      toasts: state.toasts,
      uiCommands: state.uiCommands,
      logs: state.logs,
      actionCalls: state.actionCalls,
      durationMs,
      blocked: isBlockingHook(hookName),
      error: unsafeReason,
    };
  }

  // Execute in an opaque-origin sandboxed iframe in browser contexts
  if (canUseSandboxedIframe()) {
    const sandboxed = await executeClientInSandboxedIframe({
      mode: 'hook',
      code: script,
      hookName,
      timeoutMs,
      values: state.currentValues,
      errors: state.currentErrors,
      optionsOverrides: state.currentOptionsOverrides,
      fieldOverrides: state.currentFieldOverrides,
      fieldKey: ctx.fieldKey,
      fieldValue: ctx.fieldValue,
      fromStep: ctx.fromStep,
      toStep: ctx.toStep,
      callAction: ctx.callAction,
      onProgress: ctx.onProgress,
    });
    state.markSettled();
    return {
      values: sandboxed.values,
      errors: sandboxed.errors,
      optionsOverrides: sandboxed.optionsOverrides,
      fieldOverrides: sandboxed.fieldOverrides,
      toasts: sandboxed.toasts,
      uiCommands: sandboxed.uiCommands,
      logs: sandboxed.logs,
      actionCalls: sandboxed.actionCalls,
      durationMs: sandboxed.durationMs,
      blocked: sandboxed.blocked,
      ...(sandboxed.error ? { error: sandboxed.error } : {}),
    };
  }

  const pendingSleepTimers = new Set<ReturnType<typeof setTimeout>>();

  const safeSleep = (ms: unknown): Promise<void> => {
    state.flushProgress();
    const numeric = Number(ms);
    const clamped = Math.min(
      MAX_SLEEP_MS,
      Math.max(0, Number.isFinite(numeric) ? numeric : 0)
    );
    return new Promise((resolve) => {
      if (state.isSettled()) {
        resolve();
        return;
      }
      const handle = setTimeout(() => {
        pendingSleepTimers.delete(handle);
        resolve();
      }, clamped);
      pendingSleepTimers.add(handle);
    });
  };

  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;

  try {
    const body = buildHookBody(script);
    const factory = new Function(
      'console',
      'sleep',
      ...FORBIDDEN_CLIENT_GLOBALS,
      body
    );

    const hooks = factory(
      state.sandboxConsole,
      safeSleep,
      ...UNDEFINED_GLOBAL_ARGS
    ) as ExtractedHooks | undefined;

    const executionPromise = Promise.resolve().then(() =>
      invokeExtractedHook(hooks, hookName, ctx, state.formApi)
    );
    // Avoid unhandled rejection if timeout fires first
    executionPromise.catch(() => {});

    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timeoutHandle = setTimeout(() => {
        reject(
          new Error(`Client hook "${hookName}" timed out after ${timeoutMs}ms`)
        );
      }, timeoutMs);
    });

    const hookReturnValue = await Promise.race([
      executionPromise,
      timeoutPromise,
    ]);

    const durationMs = roundMs(nowMs() - start);
    const blocked = computeBlocked(
      hookName,
      hookReturnValue,
      state.currentErrors
    );

    state.markSettled();

    return {
      values: state.currentValues,
      errors: state.currentErrors,
      optionsOverrides: state.currentOptionsOverrides,
      fieldOverrides: state.currentFieldOverrides,
      toasts: state.toasts,
      uiCommands: state.uiCommands,
      logs: state.logs,
      actionCalls: state.actionCalls,
      durationMs,
      blocked,
    };
  } catch (err) {
    const durationMs = roundMs(nowMs() - start);
    const errorMessage = formatError(err);
    state.recordLog('error', [errorMessage]);
    state.markSettled();

    return {
      values: state.currentValues,
      errors: state.currentErrors,
      optionsOverrides: state.currentOptionsOverrides,
      fieldOverrides: state.currentFieldOverrides,
      toasts: state.toasts,
      uiCommands: state.uiCommands,
      logs: state.logs,
      actionCalls: state.actionCalls,
      durationMs,
      blocked: isBlockingHook(hookName),
      error: errorMessage,
    };
  } finally {
    if (timeoutHandle !== undefined) {
      clearTimeout(timeoutHandle);
    }
    for (const handle of pendingSleepTimers) {
      clearTimeout(handle);
    }
    pendingSleepTimers.clear();
  }
}

export async function runReplExpressionAsync(
  expression: string,
  ctx: ClientHookContext,
  options?: ClientHookOptions
): Promise<ReplExecutionResult> {
  const state = createClientRuntimeState('repl', ctx, { asyncMode: true });

  if (typeof expression !== 'string' || expression.trim().length === 0) {
    return {
      result: undefined,
      values: state.currentValues,
      errors: state.currentErrors,
      optionsOverrides: state.currentOptionsOverrides,
      fieldOverrides: state.currentFieldOverrides,
      toasts: state.toasts,
      uiCommands: state.uiCommands,
      actionCalls: state.actionCalls,
      logs: [],
      durationMs: 0,
    };
  }

  const trimmed = expression.trim();
  const start = nowMs();
  const timeoutMs =
    typeof options?.timeoutMs === 'number' && options.timeoutMs > 0
      ? options.timeoutMs
      : DEFAULT_ASYNC_TIMEOUT_MS;

  const unsafeReason = detectUnsafePattern(trimmed);
  if (unsafeReason) {
    const durationMs = roundMs(nowMs() - start);
    state.recordLog('error', [unsafeReason]);
    state.markSettled();
    return {
      result: undefined,
      values: state.currentValues,
      errors: state.currentErrors,
      optionsOverrides: state.currentOptionsOverrides,
      fieldOverrides: state.currentFieldOverrides,
      toasts: state.toasts,
      uiCommands: state.uiCommands,
      actionCalls: state.actionCalls,
      logs: state.logs,
      durationMs,
      error: unsafeReason,
    };
  }

  // Execute in an opaque-origin sandboxed iframe in browser contexts
  if (canUseSandboxedIframe()) {
    const sandboxed = await executeClientInSandboxedIframe({
      mode: 'repl',
      code: trimmed,
      timeoutMs,
      values: state.currentValues,
      errors: state.currentErrors,
      optionsOverrides: state.currentOptionsOverrides,
      fieldOverrides: state.currentFieldOverrides,
      callAction: ctx.callAction,
      onProgress: ctx.onProgress,
    });
    state.markSettled();
    return {
      result: sandboxed.result,
      values: sandboxed.values,
      errors: sandboxed.errors,
      optionsOverrides: sandboxed.optionsOverrides,
      fieldOverrides: sandboxed.fieldOverrides,
      toasts: sandboxed.toasts,
      uiCommands: sandboxed.uiCommands,
      actionCalls: sandboxed.actionCalls,
      logs: sandboxed.logs,
      durationMs: sandboxed.durationMs,
      ...(sandboxed.error ? { error: sandboxed.error } : {}),
    };
  }

  const pendingSleepTimers = new Set<ReturnType<typeof setTimeout>>();
  const safeSleep = (ms: unknown): Promise<void> => {
    state.flushProgress();
    const numeric = Number(ms);
    const clamped = Math.min(
      MAX_SLEEP_MS,
      Math.max(0, Number.isFinite(numeric) ? numeric : 0)
    );
    return new Promise((resolve) => {
      if (state.isSettled()) {
        resolve();
        return;
      }
      const handle = setTimeout(() => {
        pendingSleepTimers.delete(handle);
        resolve();
      }, clamped);
      pendingSleepTimers.add(handle);
    });
  };

  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;

  try {
    // Compile as expression first (returns expression value automatically);
    // fall back to statement block if expression syntax fails (e.g. `const x = 1; return x;`).
    const exprBody = [
      'return (async function() {',
      '  "use strict";',
      '  return (',
      trimmed,
      '  );',
      '})();',
    ].join('\n');

    const stmtBody = [
      'return (async function() {',
      '  "use strict";',
      trimmed,
      '})();',
    ].join('\n');

    let factory: (...args: unknown[]) => unknown;
    try {
      factory = new Function(
        'form',
        'values',
        'console',
        'sleep',
        ...FORBIDDEN_CLIENT_GLOBALS,
        exprBody
      ) as (...args: unknown[]) => unknown;
    } catch {
      factory = new Function(
        'form',
        'values',
        'console',
        'sleep',
        ...FORBIDDEN_CLIENT_GLOBALS,
        stmtBody
      ) as (...args: unknown[]) => unknown;
    }

    const executionPromise = Promise.resolve().then(() =>
      factory(
        state.formApi,
        state.currentValues,
        state.sandboxConsole,
        safeSleep,
        ...UNDEFINED_GLOBAL_ARGS
      )
    );
    executionPromise.catch(() => {});

    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timeoutHandle = setTimeout(() => {
        reject(new Error(`REPL expression timed out after ${timeoutMs}ms`));
      }, timeoutMs);
    });

    const rawResult = await Promise.race([executionPromise, timeoutPromise]);
    const durationMs = roundMs(nowMs() - start);
    state.markSettled();

    return {
      result: serializeLogArg(rawResult),
      values: state.currentValues,
      errors: state.currentErrors,
      optionsOverrides: state.currentOptionsOverrides,
      fieldOverrides: state.currentFieldOverrides,
      toasts: state.toasts,
      uiCommands: state.uiCommands,
      actionCalls: state.actionCalls,
      logs: state.logs,
      durationMs,
    };
  } catch (err) {
    const durationMs = roundMs(nowMs() - start);
    const errorMessage = formatError(err);
    state.recordLog('error', [errorMessage]);
    state.markSettled();

    return {
      result: undefined,
      values: state.currentValues,
      errors: state.currentErrors,
      optionsOverrides: state.currentOptionsOverrides,
      fieldOverrides: state.currentFieldOverrides,
      toasts: state.toasts,
      uiCommands: state.uiCommands,
      actionCalls: state.actionCalls,
      logs: state.logs,
      durationMs,
      error: errorMessage,
    };
  } finally {
    if (timeoutHandle !== undefined) {
      clearTimeout(timeoutHandle);
    }
    for (const handle of pendingSleepTimers) {
      clearTimeout(handle);
    }
    pendingSleepTimers.clear();
  }
}
