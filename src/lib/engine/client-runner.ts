import type {
  ClientHookResult,
  ScriptLogEntry,
  SelectOption,
} from '@/lib/types';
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

export type ClientHookName = 'onLoad' | 'onChange' | 'onBeforeSubmit';

export interface ClientHookContext {
  values: Record<string, unknown>;
  errors?: Record<string, string | null>;
  optionsOverrides?: Record<string, SelectOption[]>;
  fieldKey?: string;
  fieldValue?: unknown;
}

interface ClientFormApi {
  readonly values: Record<string, unknown>;
  setValue: (key: string, val: unknown) => void;
  setOptions: (key: string, optionsArray: SelectOption[]) => void;
  setError: (key: string, message: string | null) => void;
}

interface ExtractedHooks {
  onLoad?: (form: ClientFormApi) => unknown;
  onChange?: (fieldKey: string | undefined, value: unknown, form: ClientFormApi) => unknown;
  onBeforeSubmit?: (form: ClientFormApi) => unknown;
}

const UNDEFINED_GLOBAL_ARGS = FORBIDDEN_CLIENT_GLOBALS.map(() => undefined);

function hasActiveErrors(errors: Record<string, string | null>): boolean {
  return Object.values(errors).some(
    (msg) => typeof msg === 'string' && msg.trim().length > 0
  );
}

export function runClientHook(
  script: string,
  hookName: ClientHookName,
  ctx: ClientHookContext
): ClientHookResult {
  const currentValues: Record<string, unknown> = safeClone(ctx.values ?? {});
  const currentErrors: Record<string, string | null> = {
    ...(ctx.errors ?? {}),
  };
  const currentOptionsOverrides: Record<string, SelectOption[]> = safeClone(
    ctx.optionsOverrides ?? {}
  );

  if (typeof script !== 'string' || script.trim().length === 0) {
    return {
      values: currentValues,
      errors: currentErrors,
      optionsOverrides: currentOptionsOverrides,
      logs: [],
      durationMs: 0,
      blocked: false,
    };
  }

  const logs: ScriptLogEntry[] = [];
  const start = nowMs();

  const recordLog = (level: ScriptLogEntry['level'], args: unknown[]) => {
    logs.push({
      level,
      args: args.map((arg) => serializeLogArg(arg)),
      timestamp: Date.now(),
      hook: hookName,
    });
  };

  const sandboxConsole = Object.freeze({
    log: (...args: unknown[]) => recordLog('log', args),
    warn: (...args: unknown[]) => recordLog('warn', args),
    error: (...args: unknown[]) => recordLog('error', args),
  });

  const unsafeReason = detectUnsafePattern(script);
  if (unsafeReason) {
    const durationMs = roundMs(nowMs() - start);
    recordLog('error', [unsafeReason]);
    return {
      values: currentValues,
      errors: currentErrors,
      optionsOverrides: currentOptionsOverrides,
      logs,
      durationMs,
      blocked: hookName === 'onBeforeSubmit',
      error: unsafeReason,
    };
  }

  const formApi: ClientFormApi = {
    get values() {
      return currentValues;
    },
    setValue(key: string, val: unknown) {
      if (typeof key !== 'string' || key.length === 0 || isDangerousKey(key)) {
        return;
      }
      currentValues[key] = safeClone(val);
    },
    setOptions(key: string, optionsArray: SelectOption[]) {
      if (typeof key !== 'string' || key.length === 0 || isDangerousKey(key)) {
        return;
      }
      if (Array.isArray(optionsArray)) {
        currentOptionsOverrides[key] = safeClone(optionsArray);
      }
    },
    setError(key: string, message: string | null) {
      if (typeof key !== 'string' || key.length === 0 || isDangerousKey(key)) {
        return;
      }
      if (message === null || message === undefined || message === '') {
        currentErrors[key] = null;
      } else {
        currentErrors[key] = String(message);
      }
    },
  };

  try {
    // Outer non-strict wrapper shadows forbidden globals (including `eval`) as `undefined`.
    // Inner strict-mode IIFE runs the user script and extracts any defined lifecycle hooks.
    const body = [
      'return (function() {',
      '  "use strict";',
      script,
      '  return {',
      '    onLoad: typeof onLoad === "function" ? onLoad : undefined,',
      '    onChange: typeof onChange === "function" ? onChange : undefined,',
      '    onBeforeSubmit: typeof onBeforeSubmit === "function" ? onBeforeSubmit : undefined,',
      '  };',
      '})();',
    ].join('\n');

    const factory = new Function(
      'console',
      ...FORBIDDEN_CLIENT_GLOBALS,
      body
    );

    const hooks = factory(
      sandboxConsole,
      ...UNDEFINED_GLOBAL_ARGS
    ) as ExtractedHooks | undefined;

    let hookReturnValue: unknown = undefined;

    if (hookName === 'onChange') {
      const fn = hooks?.onChange;
      if (typeof fn === 'function') {
        hookReturnValue = fn(ctx.fieldKey, safeClone(ctx.fieldValue), formApi);
      }
    } else if (hookName === 'onLoad') {
      const fn = hooks?.onLoad;
      if (typeof fn === 'function') {
        hookReturnValue = fn(formApi);
      }
    } else {
      const fn = hooks?.onBeforeSubmit;
      if (typeof fn === 'function') {
        hookReturnValue = fn(formApi);
      }
    }

    const durationMs = roundMs(nowMs() - start);
    const blocked =
      hookName === 'onBeforeSubmit'
        ? hookReturnValue === false || hasActiveErrors(currentErrors)
        : false;

    return {
      values: currentValues,
      errors: currentErrors,
      optionsOverrides: currentOptionsOverrides,
      logs,
      durationMs,
      blocked,
    };
  } catch (err) {
    const durationMs = roundMs(nowMs() - start);
    const errorMessage = formatError(err);
    recordLog('error', [errorMessage]);

    return {
      values: currentValues,
      errors: currentErrors,
      optionsOverrides: currentOptionsOverrides,
      logs,
      durationMs,
      blocked: hookName === 'onBeforeSubmit',
      error: errorMessage,
    };
  }
}
