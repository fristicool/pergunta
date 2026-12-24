import type {
  ActionCallLog,
  CallActionOptions,
  ClientHookResult,
  ClientUiCommand,
  FieldUiOverride,
  OutboundRequestLog,
  ScriptLogEntry,
  ScriptToast,
  SelectOption,
} from '@/lib/types';
import {
  FORBIDDEN_CLIENT_GLOBALS,
  formatError,
  nowMs,
  roundMs,
  safeClone,
} from './sandbox';

const SANDBOX_MESSAGE_SOURCE = 'pergunta-client-sandbox';

export function buildClientSandboxSrcdoc(): string {
  // Opaque origin iframe (sandbox="allow-scripts" WITHOUT allow-same-origin).
  // CSP blocks all outbound network fetches, images, frames, and form actions.
  const bootstrap = `
(function () {
  'use strict';
  var SOURCE = ${JSON.stringify(SANDBOX_MESSAGE_SOURCE)};
  var initialized = false;
  var runId = '';
  var callSeq = 0;
  var pendingActions = {};
  var settled = false;

  function post(msg) {
    msg.source = SOURCE;
    msg.runId = runId;
    window.parent.postMessage(msg, '*');
  }

  function safeClone(val, seen) {
    if (val === null || typeof val !== 'object') return val;
    if (val instanceof Date) return new Date(val.getTime());
    if (val instanceof RegExp) return new RegExp(val.source, val.flags);
    seen = seen || new WeakMap();
    if (seen.has(val)) return seen.get(val);
    if (Array.isArray(val)) {
      var arr = [];
      seen.set(val, arr);
      for (var i = 0; i < val.length; i++) arr[i] = safeClone(val[i], seen);
      return arr;
    }
    var out = {};
    seen.set(val, out);
    var keys = Object.keys(val);
    for (var j = 0; j < keys.length; j++) {
      var k = keys[j];
      if (k === '__proto__' || k === 'prototype' || k === 'constructor') continue;
      out[k] = safeClone(val[k], seen);
    }
    return out;
  }

  function isDangerousKey(k) {
    return k === '__proto__' || k === 'prototype' || k === 'constructor';
  }

  function serializeArg(arg, seen) {
    if (arg === null || arg === undefined || typeof arg === 'string' || typeof arg === 'number' || typeof arg === 'boolean') return arg;
    if (typeof arg === 'bigint') return arg.toString() + 'n';
    if (typeof arg === 'symbol') return arg.toString();
    if (typeof arg === 'function') return '[Function' + (arg.name ? ': ' + arg.name : '') + ']';
    if (arg instanceof Error) return { name: arg.name, message: arg.message };
    if (arg instanceof Date) return arg.toISOString();
    if (arg instanceof RegExp) return arg.toString();
    if (typeof arg === 'object') {
      seen = seen || new WeakSet();
      if (seen.has(arg)) return '[Circular]';
      seen.add(arg);
      if (Array.isArray(arg)) return arg.map(function (x) { return serializeArg(x, seen); });
      var out = {};
      var keys = Object.keys(arg);
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        if (isDangerousKey(k)) continue;
        out[k] = serializeArg(arg[k], seen);
      }
      return out;
    }
    return String(arg);
  }

  function formatErr(err) {
    if (err instanceof Error) return err.message || err.name;
    if (err && typeof err === 'object') {
      if (typeof err.message === 'string' && err.message) return err.message;
      if (typeof err.name === 'string' && err.name) return err.name;
    }
    return String(err);
  }

  function hasActiveErrors(errors) {
    var keys = Object.keys(errors);
    for (var i = 0; i < keys.length; i++) {
      var msg = errors[keys[i]];
      if (typeof msg === 'string' && msg.trim().length > 0) return true;
    }
    return false;
  }

  window.addEventListener('message', function (event) {
    var data = event.data;
    if (!data || typeof data !== 'object' || data.source !== SOURCE) return;

    if (data.type === 'actionResult' && data.runId === runId) {
      var pending = pendingActions[data.callId];
      if (!pending) return;
      delete pendingActions[data.callId];
      if (data.ok) {
        pending.resolve(safeClone(data.data));
      } else {
        pending.reject(new Error(data.error || 'Action failed'));
      }
      return;
    }

    if (data.type !== 'init' || initialized) return;
    initialized = true;
    runId = data.runId;

    var mode = data.mode;
    var hookName = data.hookName || 'repl';
    var code = String(data.code || '');
    var ctx = data.ctxSnapshot || {};
    var forbiddenGlobals = Array.isArray(data.forbiddenGlobals) ? data.forbiddenGlobals : [];
    var undefinedArgs = forbiddenGlobals.map(function () { return undefined; });

    var currentValues = safeClone(ctx.values || {});
    var currentErrors = safeClone(ctx.errors || {});
    var currentOptionsOverrides = safeClone(ctx.optionsOverrides || {});
    var currentFieldOverrides = safeClone(ctx.fieldOverrides || {});
    var toasts = [];
    var uiCommands = [];
    var logs = [];
    var toastSeq = 0;
    var start = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();

    function now() {
      return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    }

    function snapshotState() {
      return {
        values: safeClone(currentValues),
        errors: safeClone(currentErrors),
        optionsOverrides: safeClone(currentOptionsOverrides),
        fieldOverrides: safeClone(currentFieldOverrides),
        toasts: safeClone(toasts),
        uiCommands: safeClone(uiCommands),
      };
    }

    function flushProgress() {
      if (settled) return;
      post({ type: 'progress', state: snapshotState() });
    }

    function recordLog(level, args) {
      if (settled) return;
      logs.push({
        level: level,
        args: Array.prototype.slice.call(args).map(function (a) { return serializeArg(a); }),
        timestamp: Date.now(),
        hook: hookName,
      });
    }

    var sandboxConsole = Object.freeze({
      log: function () { recordLog('log', arguments); },
      warn: function () { recordLog('warn', arguments); },
      error: function () { recordLog('error', arguments); },
    });

    function patchOverride(key, patch) {
      if (settled || typeof key !== 'string' || !key || isDangerousKey(key)) return;
      var prev = currentFieldOverrides[key] || {};
      var next = {};
      var pKeys = Object.keys(prev);
      for (var i = 0; i < pKeys.length; i++) next[pKeys[i]] = prev[pKeys[i]];
      var nKeys = Object.keys(patch);
      for (var j = 0; j < nKeys.length; j++) next[nKeys[j]] = patch[nKeys[j]];
      currentFieldOverrides[key] = next;
    }

    function sanitizeCallOpts(raw) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
      var out = {};
      if (typeof raw.debounceMs === 'number' && isFinite(raw.debounceMs) && raw.debounceMs >= 0) {
        out.debounceMs = Math.min(10000, Math.floor(raw.debounceMs));
      }
      if (typeof raw.cacheTtlMs === 'number' && isFinite(raw.cacheTtlMs) && raw.cacheTtlMs >= 0) {
        out.cacheTtlMs = Math.min(300000, Math.floor(raw.cacheTtlMs));
      }
      return Object.keys(out).length > 0 ? out : undefined;
    }

    var formApi = {
      get values() { return currentValues; },
      setValue: function (key, val) {
        if (settled || typeof key !== 'string' || !key || isDangerousKey(key)) return;
        currentValues[key] = safeClone(val);
      },
      setOptions: function (key, optionsArray) {
        if (settled || typeof key !== 'string' || !key || isDangerousKey(key)) return;
        if (Array.isArray(optionsArray)) currentOptionsOverrides[key] = safeClone(optionsArray);
      },
      setError: function (key, message) {
        if (settled || typeof key !== 'string' || !key || isDangerousKey(key)) return;
        currentErrors[key] = (message === null || message === undefined || message === '') ? null : String(message);
      },
      setHidden: function (key, hidden) { patchOverride(key, { hidden: Boolean(hidden) }); },
      setDisabled: function (key, disabled) { patchOverride(key, { disabled: Boolean(disabled) }); },
      setRequired: function (key, required) { patchOverride(key, { required: Boolean(required) }); },
      setLabel: function (key, label) {
        if (label === null || label === undefined) return;
        patchOverride(key, { label: String(label) });
      },
      setHint: function (key, hint) {
        patchOverride(key, { hint: (hint === null || hint === undefined || hint === '') ? null : String(hint) });
      },
      setLoading: function (key, loading) { patchOverride(key, { loading: Boolean(loading) }); },
      toast: function (message, tone) {
        if (settled) return;
        var text = String(message === undefined || message === null ? '' : message).trim();
        if (!text) return;
        toastSeq += 1;
        var validTone = (tone === 'success' || tone === 'warning' || tone === 'error') ? tone : 'info';
        toasts.push({ id: 'toast-' + Date.now() + '-' + toastSeq, message: text, tone: validTone });
      },
      focus: function (key) {
        if (settled || typeof key !== 'string' || !key.trim() || isDangerousKey(key)) return;
        uiCommands.push({ type: 'focus', key: key.trim() });
      },
      scrollTo: function (key) {
        if (settled || typeof key !== 'string' || !key.trim() || isDangerousKey(key)) return;
        uiCommands.push({ type: 'scrollTo', key: key.trim() });
      },
      goToPage: function (page) {
        if (settled) return;
        var num = Number(page);
        if (!isFinite(num)) return;
        uiCommands.push({ type: 'goToPage', page: Math.max(0, Math.floor(num)) });
      },
      callAction: function (actionName, params, callOptions) {
        if (typeof actionName !== 'string' || !actionName.trim()) {
          return Promise.reject(new Error('form.callAction() requires a non-empty action name'));
        }
        if (!ctx.hasCallAction) {
          return Promise.reject(new Error('form.callAction() is unavailable in this environment'));
        }
        var clonedParams = (params && typeof params === 'object' && !Array.isArray(params)) ? safeClone(params) : {};
        var cleanOptions = sanitizeCallOpts(callOptions);
        flushProgress();
        callSeq += 1;
        var callId = 'c-' + callSeq;
        return new Promise(function (resolve, reject) {
          pendingActions[callId] = { resolve: resolve, reject: reject };
          post({
            type: 'callAction',
            callId: callId,
            actionName: actionName.trim(),
            params: clonedParams,
            options: cleanOptions,
            state: snapshotState(),
          });
        });
      },
    };

    function safeSleep(ms) {
      flushProgress();
      var n = Number(ms);
      var clamped = Math.min(2500, Math.max(0, isFinite(n) ? n : 0));
      return new Promise(function (resolve) {
        if (settled) { resolve(); return; }
        setTimeout(resolve, clamped);
      });
    }

    function finish(payload) {
      if (settled) return;
      settled = true;
      payload.durationMs = Math.round(Math.max(0, now() - start) * 100) / 100;
      payload.logs = logs;
      payload.state = {
        values: safeClone(currentValues),
        errors: safeClone(currentErrors),
        optionsOverrides: safeClone(currentOptionsOverrides),
        fieldOverrides: safeClone(currentFieldOverrides),
        toasts: safeClone(toasts),
        uiCommands: safeClone(uiCommands),
      };
      payload.type = 'done';
      post(payload);
    }

    function isBlocking(h) {
      return h === 'onBeforeSubmit' || h === 'onStepChange';
    }

    Promise.resolve().then(function () {
      if (mode === 'repl') {
        var exprBody = 'return (async function() { "use strict"; return (\\n' + code + '\\n); })();';
        var stmtBody = 'return (async function() { "use strict";\\n' + code + '\\n})();';
        var factory;
        var argNames = ['form', 'values', 'console', 'sleep'].concat(forbiddenGlobals);
        try {
          factory = Function.apply(null, argNames.concat([exprBody]));
        } catch (_e) {
          factory = Function.apply(null, argNames.concat([stmtBody]));
        }
        return factory.apply(null, [formApi, currentValues, sandboxConsole, safeSleep].concat(undefinedArgs));
      }

      var body = [
        'return (function() {',
        '  "use strict";',
        code,
        '  return {',
        '    onLoad: typeof onLoad === "function" ? onLoad : undefined,',
        '    onChange: typeof onChange === "function" ? onChange : undefined,',
        '    onDebouncedChange: typeof onDebouncedChange === "function" ? onDebouncedChange : undefined,',
        '    onBlur: typeof onBlur === "function" ? onBlur : undefined,',
        '    onStepChange: typeof onStepChange === "function" ? onStepChange : undefined,',
        '    onBeforeSubmit: typeof onBeforeSubmit === "function" ? onBeforeSubmit : undefined,',
        '  };',
        '})();',
      ].join('\\n');
      var hookArgNames = ['console', 'sleep'].concat(forbiddenGlobals);
      var hookFactory = Function.apply(null, hookArgNames.concat([body]));
      var hooks = hookFactory.apply(null, [sandboxConsole, safeSleep].concat(undefinedArgs));
      var fn = hooks && hooks[hookName];
      if (typeof fn !== 'function') return undefined;
      if (hookName === 'onChange' || hookName === 'onDebouncedChange' || hookName === 'onBlur') {
        return fn(ctx.fieldKey, safeClone(ctx.fieldValue), formApi);
      }
      if (hookName === 'onStepChange') {
        return fn(ctx.fromStep || 0, ctx.toStep || 0, formApi);
      }
      return fn(formApi);
    }).then(function (ret) {
      if (mode === 'repl') {
        finish({ ok: true, result: serializeArg(ret) });
        return;
      }
      var blocked = false;
      if (hookName === 'onBeforeSubmit') {
        blocked = ret === false || hasActiveErrors(currentErrors);
      } else if (hookName === 'onStepChange') {
        blocked = ret === false;
      }
      finish({ ok: true, blocked: blocked });
    }).catch(function (err) {
      var msg = formatErr(err);
      recordLog('error', [msg]);
      finish({
        ok: false,
        error: msg,
        blocked: mode === 'hook' ? isBlocking(hookName) : false,
      });
    });
  });
})();
`;

  // Escape </script so embedded strings can never terminate the script element
  const safeBootstrap = bootstrap.replace(/<\/script/gi, '<\\/script');
  return (
    '<!doctype html><html><head><meta charset="utf-8">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\' \'unsafe-eval\'; connect-src \'none\'; img-src \'none\'; style-src \'none\'; frame-src \'none\'; form-action \'none\';">' +
    '</head><body><script>' +
    safeBootstrap +
    '</script></body></html>'
  );
}

export interface SandboxIframeRunInput {
  mode: 'hook' | 'repl';
  code: string;
  hookName?: string;
  timeoutMs: number;
  values: Record<string, unknown>;
  errors: Record<string, string | null>;
  optionsOverrides: Record<string, SelectOption[]>;
  fieldOverrides: Record<string, FieldUiOverride>;
  fieldKey?: string;
  fieldValue?: unknown;
  fromStep?: number;
  toStep?: number;
  callAction?: (
    actionName: string,
    params?: Record<string, unknown>,
    options?: CallActionOptions
  ) => Promise<{
    ok: boolean;
    data: unknown;
    durationMs?: number;
    error?: string;
    outboundRequests?: OutboundRequestLog[];
  }>;
  onProgress?: (partial: {
    values: Record<string, unknown>;
    errors: Record<string, string | null>;
    optionsOverrides: Record<string, SelectOption[]>;
    fieldOverrides: Record<string, FieldUiOverride>;
    toasts: ScriptToast[];
    uiCommands?: ClientUiCommand[];
  }) => void;
}

export interface SandboxIframeRunOutput {
  result?: unknown;
  values: Record<string, unknown>;
  errors: Record<string, string | null>;
  optionsOverrides: Record<string, SelectOption[]>;
  fieldOverrides: Record<string, FieldUiOverride>;
  toasts: ScriptToast[];
  uiCommands: ClientUiCommand[];
  actionCalls: ActionCallLog[];
  logs: ScriptLogEntry[];
  durationMs: number;
  blocked: boolean;
  error?: string;
}

let iframeRunCounter = 0;

export function canUseSandboxedIframe(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof document !== 'undefined' &&
    typeof document.createElement === 'function' &&
    Boolean(document.body)
  );
}

export function executeClientInSandboxedIframe(
  input: SandboxIframeRunInput
): Promise<SandboxIframeRunOutput> {
  const start = nowMs();
  iframeRunCounter += 1;
  const runId = `sb-${Date.now().toString(36)}-${iframeRunCounter}`;
  const actionCalls: ActionCallLog[] = [];
  const label = input.hookName ?? 'repl';
  const isBlocking =
    input.mode === 'hook' &&
    (input.hookName === 'onBeforeSubmit' || input.hookName === 'onStepChange');

  const iframe = document.createElement('iframe');
  iframe.setAttribute('sandbox', 'allow-scripts');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.setAttribute('tabindex', '-1');
  iframe.style.display = 'none';
  iframe.srcdoc = buildClientSandboxSrcdoc();

  return new Promise<SandboxIframeRunOutput>((resolve) => {
    let settled = false;
    let lastState = {
      values: safeClone(input.values),
      errors: { ...input.errors },
      optionsOverrides: safeClone(input.optionsOverrides),
      fieldOverrides: safeClone(input.fieldOverrides),
      toasts: [] as ScriptToast[],
      uiCommands: [] as ClientUiCommand[],
    };

    const cleanup = () => {
      window.removeEventListener('message', onMessage);
      clearTimeout(timer);
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    };

    const finish = (out: SandboxIframeRunOutput) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(out);
    };

    const timer = setTimeout(() => {
      const msg =
        input.mode === 'repl'
          ? `REPL expression timed out after ${input.timeoutMs}ms`
          : `Client hook "${label}" timed out after ${input.timeoutMs}ms`;
      finish({
        values: lastState.values,
        errors: lastState.errors,
        optionsOverrides: lastState.optionsOverrides,
        fieldOverrides: lastState.fieldOverrides,
        toasts: lastState.toasts,
        uiCommands: lastState.uiCommands,
        actionCalls,
        logs: [
          {
            level: 'error',
            args: [msg],
            timestamp: Date.now(),
            hook: label,
          },
        ],
        durationMs: roundMs(nowMs() - start),
        blocked: isBlocking,
        error: msg,
      });
    }, input.timeoutMs);

    const applyProgress = (rawState: unknown) => {
      if (!rawState || typeof rawState !== 'object') return;
      const st = rawState as Record<string, unknown>;
      lastState = {
        values: safeClone((st.values as Record<string, unknown>) ?? lastState.values),
        errors: safeClone((st.errors as Record<string, string | null>) ?? lastState.errors),
        optionsOverrides: safeClone(
          (st.optionsOverrides as Record<string, SelectOption[]>) ?? lastState.optionsOverrides
        ),
        fieldOverrides: safeClone(
          (st.fieldOverrides as Record<string, FieldUiOverride>) ?? lastState.fieldOverrides
        ),
        toasts: safeClone((st.toasts as ScriptToast[]) ?? lastState.toasts),
        uiCommands: safeClone((st.uiCommands as ClientUiCommand[]) ?? lastState.uiCommands),
      };
      if (typeof input.onProgress === 'function') {
        try {
          input.onProgress(safeClone(lastState));
        } catch {
          // ignore UI progress callback errors
        }
      }
    };

    const onMessage = (event: MessageEvent) => {
      if (settled) return;
      // Strict source & opaque-origin check
      if (event.source !== iframe.contentWindow) return;
      if (event.origin !== 'null') return;
      const data = event.data as Record<string, unknown> | null;
      if (
        !data ||
        typeof data !== 'object' ||
        data.source !== SANDBOX_MESSAGE_SOURCE ||
        data.runId !== runId
      ) {
        return;
      }

      if (data.type === 'progress') {
        applyProgress(data.state);
        return;
      }

      if (data.type === 'callAction') {
        applyProgress(data.state);
        const callId = String(data.callId ?? '');
        const actionName = String(data.actionName ?? '');
        const params = (data.params as Record<string, unknown>) ?? {};
        const options = data.options as CallActionOptions | undefined;

        const reply = (payload: { ok: boolean; data?: unknown; error?: string }) => {
          if (settled || !iframe.contentWindow) return;
          iframe.contentWindow.postMessage(
            {
              source: SANDBOX_MESSAGE_SOURCE,
              runId,
              type: 'actionResult',
              callId,
              ...payload,
            },
            '*'
          );
        };

        if (typeof input.callAction !== 'function') {
          reply({
            ok: false,
            error: 'form.callAction() is unavailable in this environment',
          });
          return;
        }

        const callStart = nowMs();
        input
          .callAction(actionName, params, options)
          .then((res) => {
            const durationMs =
              typeof res.durationMs === 'number' && Number.isFinite(res.durationMs)
                ? roundMs(res.durationMs)
                : roundMs(nowMs() - callStart);
            if (!settled) {
              actionCalls.push({
                action: actionName,
                ok: Boolean(res.ok),
                durationMs,
                ...(res.error ? { error: res.error } : {}),
                ...(res.outboundRequests
                  ? { outboundRequests: safeClone(res.outboundRequests) }
                  : {}),
              });
            }
            if (res.ok) {
              reply({ ok: true, data: safeClone(res.data) });
            } else {
              reply({ ok: false, error: res.error || 'Action failed' });
            }
          })
          .catch((err) => {
            const errMsg = formatError(err);
            if (!settled) {
              actionCalls.push({
                action: actionName,
                ok: false,
                durationMs: roundMs(nowMs() - callStart),
                error: errMsg,
              });
            }
            reply({ ok: false, error: errMsg });
          });
        return;
      }

      if (data.type === 'done') {
        applyProgress(data.state);
        const logs = Array.isArray(data.logs)
          ? (data.logs as ScriptLogEntry[])
          : [];
        const durationMs =
          typeof data.durationMs === 'number' && Number.isFinite(data.durationMs)
            ? roundMs(data.durationMs)
            : roundMs(nowMs() - start);
        finish({
          result: data.result,
          values: lastState.values,
          errors: lastState.errors,
          optionsOverrides: lastState.optionsOverrides,
          fieldOverrides: lastState.fieldOverrides,
          toasts: lastState.toasts,
          uiCommands: lastState.uiCommands,
          actionCalls,
          logs,
          durationMs,
          blocked: Boolean(data.blocked),
          ...(typeof data.error === 'string' && data.error
            ? { error: data.error }
            : {}),
        });
      }
    };

    window.addEventListener('message', onMessage);
    iframe.addEventListener(
      'load',
      () => {
        if (settled || !iframe.contentWindow) return;
        iframe.contentWindow.postMessage(
          {
            source: SANDBOX_MESSAGE_SOURCE,
            runId,
            type: 'init',
            mode: input.mode,
            code: input.code,
            hookName: input.hookName,
            forbiddenGlobals: [...FORBIDDEN_CLIENT_GLOBALS],
            ctxSnapshot: {
              values: safeClone(input.values),
              errors: { ...input.errors },
              optionsOverrides: safeClone(input.optionsOverrides),
              fieldOverrides: safeClone(input.fieldOverrides),
              fieldKey: input.fieldKey,
              fieldValue: safeClone(input.fieldValue),
              fromStep: input.fromStep,
              toStep: input.toStep,
              hasCallAction: typeof input.callAction === 'function',
            },
          },
          '*'
        );
      },
      { once: true }
    );

    document.body.appendChild(iframe);
  });
}

export type { ClientHookResult };
