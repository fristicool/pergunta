import vm from 'node:vm';
import type {
  FormMeta,
  OutboundRequestLog,
  ScriptConfig,
  ScriptLogEntry,
  ServerActionResult,
  ServerScriptResult,
} from '@/lib/types';
import {
  detectUnsafePattern,
  formatError,
  isDangerousKey,
  nowMs,
  roundMs,
  safeClone,
} from './sandbox';

export interface ServerScriptInput {
  values: Record<string, unknown>;
  formMeta: FormMeta;
  scriptConfig?: ScriptConfig;
}

export interface ServerActionInput {
  action: string;
  params?: Record<string, unknown>;
  values?: Record<string, unknown>;
  formMeta: FormMeta;
  scriptConfig?: ScriptConfig;
}

export interface ServerScriptOptions {
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

const DEFAULT_TIMEOUT_MS = 2000;
const DEFAULT_ACTION_TIMEOUT_MS = 4000;
const MAX_RESPONSE_PREVIEW_CHARS = 500;

const SHADOWED_SERVER_GLOBALS = [
  'process',
  'fs',
  'require',
  'module',
  'exports',
  'global',
  'globalThis',
  'Buffer',
  'fetch',
  'setTimeout',
  'setInterval',
  'setImmediate',
  'clearTimeout',
  'clearInterval',
  'clearImmediate',
  'queueMicrotask',
  'XMLHttpRequest',
  'WebSocket',
  'window',
  'document',
  'self',
  'Function',
  'eval',
] as const;

function safeJsonStringify(value: unknown): string {
  const seen = new WeakSet<object>();
  return JSON.stringify(value, (_key, val) => {
    if (typeof val === 'bigint') {
      return val.toString();
    }
    if (typeof val === 'object' && val !== null) {
      if (seen.has(val)) {
        return '[Circular]';
      }
      seen.add(val);
    }
    return val;
  });
}

function normalizeServerOutput(parsed: unknown): Record<string, unknown> {
  if (parsed === null || parsed === undefined) {
    return {};
  }
  if (typeof parsed === 'object' && !Array.isArray(parsed)) {
    return parsed as Record<string, unknown>;
  }
  return { result: parsed };
}

function normalizeHostname(raw: string): string {
  let host = raw.trim().toLowerCase();
  if (host.startsWith('[') && host.endsWith(']')) {
    host = host.slice(1, -1);
  }
  if (host.endsWith('.')) {
    host = host.slice(0, -1);
  }
  return host;
}

function isPrivateOrLoopbackHost(rawHostname: string): boolean {
  const host = normalizeHostname(rawHostname);
  if (!host) return true;

  if (host === 'localhost' || host.endsWith('.localhost')) {
    return true;
  }

  // IPv4 check
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 10) return true; // 10.0.0.0/8 private
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
    if (a === 192 && b === 168) return true; // 192.168.0.0/16 private
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 private
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 shared/CGNAT
    return false;
  }

  // IPv6 loopback, unspecified, link-local, unique local, IPv4-mapped
  if (
    host === '::1' ||
    host === '::' ||
    /^0+:0+:0+:0+:0+:0+:0+:[01]$/.test(host) ||
    host.startsWith('fe80:') ||
    host.startsWith('fc') ||
    host.startsWith('fd') ||
    host.startsWith('::ffff:')
  ) {
    return true;
  }

  return false;
}

function normalizeAllowedDomains(domains?: string[]): string[] {
  if (!Array.isArray(domains)) return [];
  return domains
    .map((d) => normalizeHostname(String(d ?? '')))
    .filter((d) => d.length > 0);
}

function matchesAllowedDomain(
  hostname: string,
  allowedDomains: string[]
): boolean {
  for (const entry of allowedDomains) {
    if (entry === hostname) {
      return true;
    }
    if (entry.startsWith('*.')) {
      const suffix = entry.slice(2);
      if (
        suffix.length > 0 &&
        hostname.endsWith(`.${suffix}`) &&
        hostname.length > suffix.length + 1
      ) {
        return true;
      }
    }
  }
  return false;
}

function sanitizeSecrets(secrets?: Record<string, string>): Record<string, string> {
  const clean: Record<string, string> = {};
  if (!secrets || typeof secrets !== 'object' || Array.isArray(secrets)) {
    return clean;
  }
  for (const [key, value] of Object.entries(secrets)) {
    if (isDangerousKey(key)) continue;
    if (typeof value === 'string') {
      clean[key] = value;
    }
  }
  return clean;
}

function sanitizeHeaders(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined;
  }
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (isDangerousKey(k) || v === undefined || v === null) continue;
    headers[k] = String(v);
  }
  return headers;
}

const VM_HELPER_PREAMBLE = [
  '    const __deepFreeze = (obj) => {',
  '      if (obj === null || typeof obj !== "object") return obj;',
  '      Object.freeze(obj);',
  '      for (const key of Object.keys(obj)) {',
  '        __deepFreeze(obj[key]);',
  '      }',
  '      return obj;',
  '    };',
  '    const __serializeArg = (arg, seen) => {',
  '      if (arg === null || arg === undefined) return arg === undefined ? null : null;',
  '      const t = typeof arg;',
  '      if (t === "string" || t === "number" || t === "boolean") return arg;',
  '      if (t === "bigint") return arg.toString() + "n";',
  '      if (t === "symbol") return String(arg);',
  '      if (t === "function") return "[Function" + (arg.name ? ": " + arg.name : "") + "]";',
  '      if (arg instanceof Error) return { name: arg.name, message: arg.message };',
  '      if (arg instanceof Date) return arg.toISOString();',
  '      if (arg instanceof RegExp) return arg.toString();',
  '      if (t === "object") {',
  '        if (seen.has(arg)) return "[Circular]";',
  '        seen.add(arg);',
  '        if (Array.isArray(arg)) return arg.map((item) => __serializeArg(item, seen));',
  '        const out = {};',
  '        for (const key of Object.keys(arg)) {',
  '          out[key] = __serializeArg(arg[key], seen);',
  '        }',
  '        return out;',
  '      }',
  '      return String(arg);',
  '    };',
  '    const __log = (level, args) => {',
  '      try {',
  '        const serialized = args.map((a) => __serializeArg(a, new WeakSet()));',
  '        __emitLog(level, JSON.stringify(serialized));',
  '      } catch {',
  '        __emitLog(level, JSON.stringify(args.map((a) => String(a))));',
  '      }',
  '    };',
  '    const console = Object.freeze({',
  '      log: (...args) => __log("log", args),',
  '      warn: (...args) => __log("warn", args),',
  '      error: (...args) => __log("error", args),',
  '    });',
].join('\n');

export function runServerScript(
  script: string,
  input: ServerScriptInput,
  options?: ServerScriptOptions
): ServerScriptResult {
  if (typeof script !== 'string' || script.trim().length === 0) {
    return {
      ok: true,
      output: { message: 'Thank you for your submission!' },
      logs: [],
      durationMs: 0,
    };
  }

  const logs: ScriptLogEntry[] = [];
  const start = nowMs();
  const timeoutMs =
    typeof options?.timeoutMs === 'number' && options.timeoutMs > 0
      ? options.timeoutMs
      : DEFAULT_TIMEOUT_MS;

  const recordHostErrorLog = (message: string) => {
    logs.push({
      level: 'error',
      args: [message],
      timestamp: Date.now(),
      hook: 'onSubmit',
    });
  };

  const unsafeReason = detectUnsafePattern(script);
  if (unsafeReason) {
    const durationMs = roundMs(nowMs() - start);
    recordHostErrorLog(unsafeReason);
    return {
      ok: false,
      output: null,
      logs,
      durationMs,
      error: unsafeReason,
    };
  }

  try {
    const sandbox: Record<string, unknown> = Object.create(null);

    sandbox.__inputJson = safeJsonStringify({
      values: safeClone(input.values ?? {}),
      formMeta: safeClone(input.formMeta),
    });
    sandbox.__secretsJson = safeJsonStringify(
      sanitizeSecrets(input.scriptConfig?.secrets)
    );

    sandbox.__emitLog = (level: unknown, serializedArgsJson: unknown) => {
      const normalizedLevel: ScriptLogEntry['level'] =
        level === 'warn' || level === 'error' ? level : 'log';
      let args: unknown[];
      if (typeof serializedArgsJson === 'string') {
        try {
          const parsed = JSON.parse(serializedArgsJson);
          args = Array.isArray(parsed) ? parsed : [parsed];
        } catch {
          args = [serializedArgsJson];
        }
      } else {
        args = [String(serializedArgsJson)];
      }
      logs.push({
        level: normalizedLevel,
        args,
        timestamp: Date.now(),
        hook: 'onSubmit',
      });
    };

    const context = vm.createContext(sandbox, {
      codeGeneration: {
        strings: false,
        wasm: false,
      },
    });

    const shadowedParams = SHADOWED_SERVER_GLOBALS.join(', ');

    const wrapped = [
      `(function(__inputJson, __secretsJson, __emitLog, ${shadowedParams}) {`,
      '  delete this.__inputJson;',
      '  delete this.__secretsJson;',
      '  delete this.__emitLog;',
      '  return (function() {',
      '    "use strict";',
      VM_HELPER_PREAMBLE,
      '    const __parsed = JSON.parse(__inputJson);',
      '    const __input = {',
      '      values: __parsed.values,',
      '      formMeta: __parsed.formMeta,',
      '      ctx: Object.freeze({',
      '        secrets: __deepFreeze(JSON.parse(__secretsJson)),',
      '      }),',
      '    };',
      '    const __result = (function() {',
      '      "use strict";',
      script,
      '      if (typeof onSubmit !== "function") {',
      '        throw new Error("Server script must define an onSubmit({ values, formMeta }) function");',
      '      }',
      '      return onSubmit(__input);',
      '    })();',
      '    if (__result !== null && typeof __result === "object" && typeof __result.then === "function") {',
      '      throw new Error("onSubmit must be synchronous (async functions are not supported)");',
      '    }',
      '    const __json = JSON.stringify(__result === undefined ? null : __result);',
      '    return __json === undefined ? "null" : __json;',
      '  })();',
      '})(__inputJson, __secretsJson, __emitLog);',
    ].join('\n');

    const compiled = new vm.Script(wrapped, { filename: 'onSubmit.js' });
    const rawJson = compiled.runInContext(context, { timeout: timeoutMs });

    const parsedOutput =
      typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
    const output = normalizeServerOutput(parsedOutput);
    const durationMs = roundMs(nowMs() - start);

    return {
      ok: true,
      output,
      logs,
      durationMs,
    };
  } catch (err) {
    const durationMs = roundMs(nowMs() - start);
    const errorMessage = formatError(err);
    recordHostErrorLog(errorMessage);

    return {
      ok: false,
      output: null,
      logs,
      durationMs,
      error: errorMessage,
    };
  }
}

const VM_FETCH_PREAMBLE = [
  '    const __fetch = (url, init) => {',
  '      let initJson = "null";',
  '      if (init !== undefined && init !== null) {',
  '        initJson = JSON.stringify({',
  '          method: init.method,',
  '          headers: init.headers,',
  '          body: init.body,',
  '        });',
  '      }',
  '      return new Promise((resolve, reject) => {',
  '        __hostFetch(',
  '          String(url),',
  '          initJson,',
  '          (payloadJson) => {',
  '            try {',
  '              const p = JSON.parse(payloadJson);',
  '              resolve(Object.freeze({',
  '                ok: Boolean(p.ok),',
  '                status: Number(p.status),',
  '                statusText: String(p.statusText || ""),',
  '                text: () => Promise.resolve(String(p.bodyText || "")),',
  '                json: () => Promise.resolve().then(() => JSON.parse(String(p.bodyText || ""))),',
  '              }));',
  '            } catch (e) {',
  '              reject(new Error(String(e && e.message ? e.message : e)));',
  '            }',
  '          },',
  '          (errMsg) => {',
  '            reject(new Error(String(errMsg)));',
  '          }',
  '        );',
  '      });',
  '    };',
].join('\n');

function createHostEmitLog(
  logs: ScriptLogEntry[],
  hookName: string,
  isSettled: () => boolean
) {
  return (level: unknown, serializedArgsJson: unknown) => {
    if (isSettled()) return;
    const normalizedLevel: ScriptLogEntry['level'] =
      level === 'warn' || level === 'error' ? level : 'log';
    let args: unknown[];
    if (typeof serializedArgsJson === 'string') {
      try {
        const parsed = JSON.parse(serializedArgsJson);
        args = Array.isArray(parsed) ? parsed : [parsed];
      } catch {
        args = [serializedArgsJson];
      }
    } else {
      args = [String(serializedArgsJson)];
    }
    logs.push({
      level: normalizedLevel,
      args,
      timestamp: Date.now(),
      hook: hookName,
    });
  };
}

function createHostFetch(config: {
  allowedDomains: string[];
  outboundRequests: OutboundRequestLog[];
  activeControllers: Set<AbortController>;
  fetchFn: typeof fetch;
  deadline: number;
  timeoutMs: number;
  isSettled: () => boolean;
}) {
  const {
    allowedDomains,
    outboundRequests,
    activeControllers,
    fetchFn,
    deadline,
    timeoutMs,
    isSettled,
  } = config;

  return (
    rawUrl: unknown,
    rawInitJson: unknown,
    onResolve: (payloadJson: string) => void,
    onReject: (errMessage: string) => void
  ) => {
    const urlStr = String(rawUrl ?? '');
    let parsedInit: {
      method?: unknown;
      headers?: unknown;
      body?: unknown;
    } = {};
    if (typeof rawInitJson === 'string' && rawInitJson !== 'null') {
      try {
        const parsed = JSON.parse(rawInitJson);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          parsedInit = parsed as typeof parsedInit;
        }
      } catch {
        // ignore malformed init JSON
      }
    }

    const method = (
      typeof parsedInit.method === 'string' && parsedInit.method.trim().length > 0
        ? parsedInit.method.trim()
        : 'GET'
    ).toUpperCase();

    const failRequest = (message: string, reqDuration = 0) => {
      if (!isSettled()) {
        outboundRequests.push({
          method,
          url: urlStr,
          ok: false,
          durationMs: roundMs(reqDuration),
          error: message,
        });
      }
      try {
        onReject(message);
      } catch {
        // ignore if VM settled
      }
    };

    if (isSettled()) {
      failRequest(`Script execution timed out after ${timeoutMs}ms`);
      return;
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(urlStr);
    } catch {
      failRequest(`Invalid fetch URL: "${urlStr}"`);
      return;
    }

    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      failRequest(
        `Blocked fetch protocol "${parsedUrl.protocol}" (only http/https allowed)`
      );
      return;
    }

    const hostname = normalizeHostname(parsedUrl.hostname);

    if (isPrivateOrLoopbackHost(hostname)) {
      if (!allowedDomains.includes(hostname)) {
        failRequest(
          `Blocked fetch to private or loopback address "${hostname}" (add "${hostname}" to allowedDomains to override)`
        );
        return;
      }
    } else if (
      allowedDomains.length === 0 ||
      !matchesAllowedDomain(hostname, allowedDomains)
    ) {
      failRequest(
        `Blocked fetch to "${hostname}": domain is not in allowedDomains`
      );
      return;
    }

    const remainingMs = Math.floor(deadline - nowMs());
    if (remainingMs <= 0) {
      failRequest(`Fetch timed out after ${timeoutMs}ms`);
      return;
    }

    const reqStart = nowMs();
    const controller = new AbortController();
    activeControllers.add(controller);

    const reqTimeoutHandle = setTimeout(() => {
      controller.abort();
    }, remainingMs);

    const headers = sanitizeHeaders(parsedInit.headers);
    let body: string | undefined;
    if (parsedInit.body !== undefined && parsedInit.body !== null) {
      body =
        typeof parsedInit.body === 'string'
          ? parsedInit.body
          : safeJsonStringify(parsedInit.body);
    }

    Promise.resolve()
      .then(() =>
        fetchFn(urlStr, {
          method,
          ...(headers ? { headers } : {}),
          ...(body !== undefined ? { body } : {}),
          signal: controller.signal,
        })
      )
      .then(async (response) => {
        const text = await response.text();
        const durationMs = roundMs(nowMs() - reqStart);
        if (!isSettled()) {
          outboundRequests.push({
            method,
            url: urlStr,
            status: response.status,
            ok: response.ok,
            durationMs,
            responsePreview: text.slice(0, MAX_RESPONSE_PREVIEW_CHARS),
          });
        }
        const payloadJson = JSON.stringify({
          ok: response.ok,
          status: response.status,
          statusText: response.statusText ?? '',
          bodyText: text,
        });
        if (!isSettled()) {
          onResolve(payloadJson);
        }
      })
      .catch((err) => {
        const durationMs = roundMs(nowMs() - reqStart);
        const msg = controller.signal.aborted
          ? `Fetch to "${hostname}" timed out`
          : formatError(err);
        failRequest(msg, durationMs);
      })
      .finally(() => {
        clearTimeout(reqTimeoutHandle);
        activeControllers.delete(controller);
      });
  };
}

export async function runServerScriptAsync(
  script: string,
  input: ServerScriptInput,
  options?: ServerScriptOptions
): Promise<ServerScriptResult> {
  if (typeof script !== 'string' || script.trim().length === 0) {
    return {
      ok: true,
      output: { message: 'Thank you for your submission!' },
      logs: [],
      outboundRequests: [],
      durationMs: 0,
    };
  }

  const logs: ScriptLogEntry[] = [];
  const outboundRequests: OutboundRequestLog[] = [];
  const start = nowMs();
  const timeoutMs =
    typeof options?.timeoutMs === 'number' && options.timeoutMs > 0
      ? options.timeoutMs
      : DEFAULT_TIMEOUT_MS;
  const deadline = start + timeoutMs;
  let settled = false;

  const recordHostErrorLog = (message: string) => {
    if (settled) return;
    logs.push({
      level: 'error',
      args: [message],
      timestamp: Date.now(),
      hook: 'onSubmit',
    });
  };

  const unsafeReason = detectUnsafePattern(script);
  if (unsafeReason) {
    const durationMs = roundMs(nowMs() - start);
    recordHostErrorLog(unsafeReason);
    settled = true;
    return {
      ok: false,
      output: null,
      logs,
      outboundRequests,
      durationMs,
      error: unsafeReason,
    };
  }

  const allowedDomains = normalizeAllowedDomains(
    input.scriptConfig?.allowedDomains
  );
  const activeControllers = new Set<AbortController>();
  const fetchFn = options?.fetchImpl ?? globalThis.fetch;

  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;

  try {
    const sandbox: Record<string, unknown> = Object.create(null);

    sandbox.__inputJson = safeJsonStringify({
      values: safeClone(input.values ?? {}),
      formMeta: safeClone(input.formMeta),
    });
    sandbox.__secretsJson = safeJsonStringify(
      sanitizeSecrets(input.scriptConfig?.secrets)
    );
    sandbox.__emitLog = createHostEmitLog(logs, 'onSubmit', () => settled);
    sandbox.__hostFetch = createHostFetch({
      allowedDomains,
      outboundRequests,
      activeControllers,
      fetchFn,
      deadline,
      timeoutMs,
      isSettled: () => settled,
    });

    const context = vm.createContext(sandbox, {
      codeGeneration: {
        strings: false,
        wasm: false,
      },
    });

    const shadowedParams = SHADOWED_SERVER_GLOBALS.join(', ');

    const wrapped = [
      `(function(__inputJson, __secretsJson, __emitLog, __hostFetch, ${shadowedParams}) {`,
      '  delete this.__inputJson;',
      '  delete this.__secretsJson;',
      '  delete this.__emitLog;',
      '  delete this.__hostFetch;',
      '  return (function() {',
      '    "use strict";',
      VM_HELPER_PREAMBLE,
      '    const __parsed = JSON.parse(__inputJson);',
      '    const __secrets = __deepFreeze(JSON.parse(__secretsJson));',
      VM_FETCH_PREAMBLE,
      '    const __input = {',
      '      values: __parsed.values,',
      '      formMeta: __parsed.formMeta,',
      '      ctx: Object.freeze({',
      '        secrets: __secrets,',
      '        fetch: __fetch,',
      '      }),',
      '    };',
      '    const __result = (function() {',
      '      "use strict";',
      script,
      '      if (typeof onSubmit !== "function") {',
      '        throw new Error("Server script must define an onSubmit({ values, formMeta, ctx }) function");',
      '      }',
      '      return onSubmit(__input);',
      '    })();',
      '    if (__result !== null && (typeof __result === "object" || typeof __result === "function") && typeof __result.then === "function") {',
      '      return __result.then((resolved) => {',
      '        const __json = JSON.stringify(resolved === undefined ? null : resolved);',
      '        return __json === undefined ? "null" : __json;',
      '      });',
      '    }',
      '    const __json = JSON.stringify(__result === undefined ? null : __result);',
      '    return __json === undefined ? "null" : __json;',
      '  })();',
      '})(__inputJson, __secretsJson, __emitLog, __hostFetch);',
    ].join('\n');

    const compiled = new vm.Script(wrapped, { filename: 'onSubmit.js' });
    const rawResult = compiled.runInContext(context, { timeout: timeoutMs });

    let rawJson: unknown;
    if (
      rawResult !== null &&
      (typeof rawResult === 'object' || typeof rawResult === 'function') &&
      typeof (rawResult as PromiseLike<unknown>).then === 'function'
    ) {
      const remaining = Math.max(1, Math.floor(deadline - nowMs()));
      const vmPromise = Promise.resolve(rawResult);
      // Prevent unhandled rejection if timeout triggers first
      vmPromise.catch(() => {});

      const timeoutPromise = new Promise<never>((_resolve, reject) => {
        timeoutHandle = setTimeout(() => {
          reject(
            new Error(`Server script execution timed out after ${timeoutMs}ms`)
          );
        }, remaining);
      });

      rawJson = await Promise.race([vmPromise, timeoutPromise]);
    } else {
      rawJson = rawResult;
    }

    const parsedOutput =
      typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
    const output = normalizeServerOutput(parsedOutput);
    const durationMs = roundMs(nowMs() - start);
    settled = true;

    return {
      ok: true,
      output,
      logs,
      outboundRequests,
      durationMs,
    };
  } catch (err) {
    const durationMs = roundMs(nowMs() - start);
    const errorMessage = formatError(err);
    recordHostErrorLog(errorMessage);
    settled = true;

    return {
      ok: false,
      output: null,
      logs,
      outboundRequests,
      durationMs,
      error: errorMessage,
    };
  } finally {
    settled = true;
    if (timeoutHandle !== undefined) {
      clearTimeout(timeoutHandle);
    }
    for (const controller of activeControllers) {
      controller.abort();
    }
    activeControllers.clear();
  }
}

export async function runServerActionAsync(
  script: string,
  input: ServerActionInput,
  options?: ServerScriptOptions
): Promise<ServerActionResult> {
  const actionName = typeof input.action === 'string' ? input.action.trim() : '';
  const hookLabel = actionName ? `action:${actionName}` : 'action';
  const logs: ScriptLogEntry[] = [];
  const outboundRequests: OutboundRequestLog[] = [];
  const start = nowMs();

  if (!actionName || isDangerousKey(actionName)) {
    const error = 'Invalid server action name';
    logs.push({
      level: 'error',
      args: [error],
      timestamp: Date.now(),
      hook: hookLabel,
    });
    return {
      ok: false,
      action: actionName,
      data: null,
      logs,
      outboundRequests,
      durationMs: roundMs(nowMs() - start),
      error,
    };
  }

  if (typeof script !== 'string' || script.trim().length === 0) {
    const error = `Server action "${actionName}" is not defined in onSubmit.js`;
    return {
      ok: false,
      action: actionName,
      data: null,
      logs,
      outboundRequests,
      durationMs: 0,
      error,
    };
  }

  const timeoutMs =
    typeof options?.timeoutMs === 'number' && options.timeoutMs > 0
      ? options.timeoutMs
      : DEFAULT_ACTION_TIMEOUT_MS;
  const deadline = start + timeoutMs;
  let settled = false;

  const recordHostErrorLog = (message: string) => {
    if (settled) return;
    logs.push({
      level: 'error',
      args: [message],
      timestamp: Date.now(),
      hook: hookLabel,
    });
  };

  const unsafeReason = detectUnsafePattern(script);
  if (unsafeReason) {
    const durationMs = roundMs(nowMs() - start);
    recordHostErrorLog(unsafeReason);
    settled = true;
    return {
      ok: false,
      action: actionName,
      data: null,
      logs,
      outboundRequests,
      durationMs,
      error: unsafeReason,
    };
  }

  const allowedDomains = normalizeAllowedDomains(
    input.scriptConfig?.allowedDomains
  );
  const activeControllers = new Set<AbortController>();
  const fetchFn = options?.fetchImpl ?? globalThis.fetch;

  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;

  try {
    const sandbox: Record<string, unknown> = Object.create(null);

    sandbox.__actionNameJson = safeJsonStringify(actionName);
    sandbox.__paramsJson = safeJsonStringify(safeClone(input.params ?? {}));
    sandbox.__inputJson = safeJsonStringify({
      values: safeClone(input.values ?? {}),
      formMeta: safeClone(input.formMeta),
    });
    sandbox.__secretsJson = safeJsonStringify(
      sanitizeSecrets(input.scriptConfig?.secrets)
    );
    sandbox.__emitLog = createHostEmitLog(logs, hookLabel, () => settled);
    sandbox.__hostFetch = createHostFetch({
      allowedDomains,
      outboundRequests,
      activeControllers,
      fetchFn,
      deadline,
      timeoutMs,
      isSettled: () => settled,
    });

    const context = vm.createContext(sandbox, {
      codeGeneration: {
        strings: false,
        wasm: false,
      },
    });

    const shadowedParams = SHADOWED_SERVER_GLOBALS.join(', ');
    const canCheckFallbackFn = /^[a-zA-Z0-9_$]+$/.test(actionName);
    const fallbackResolverLine = canCheckFallbackFn
      ? `      if (!__found && typeof action_${actionName} === "function") { __found = true; __invoke = () => action_${actionName}(__params, __ctx); }`
      : '';

    const wrapped = [
      `(function(__actionNameJson, __paramsJson, __inputJson, __secretsJson, __emitLog, __hostFetch, ${shadowedParams}) {`,
      '  delete this.__actionNameJson;',
      '  delete this.__paramsJson;',
      '  delete this.__inputJson;',
      '  delete this.__secretsJson;',
      '  delete this.__emitLog;',
      '  delete this.__hostFetch;',
      '  return (function() {',
      '    "use strict";',
      VM_HELPER_PREAMBLE,
      '    const __actionName = JSON.parse(__actionNameJson);',
      '    const __params = JSON.parse(__paramsJson);',
      '    const __parsed = JSON.parse(__inputJson);',
      '    const __secrets = __deepFreeze(JSON.parse(__secretsJson));',
      VM_FETCH_PREAMBLE,
      '    const __ctx = Object.freeze({',
      '      values: __deepFreeze(__parsed.values),',
      '      formMeta: __deepFreeze(__parsed.formMeta),',
      '      secrets: __secrets,',
      '      fetch: __fetch,',
      '    });',
      '    const __result = (function() {',
      '      "use strict";',
      script,
      '      let __found = false;',
      '      let __invoke = null;',
      '      if (typeof actions === "object" && actions !== null && Object.prototype.hasOwnProperty.call(actions, __actionName) && typeof actions[__actionName] === "function") {',
      '        __found = true;',
      '        __invoke = () => actions[__actionName](__params, __ctx);',
      '      }',
      fallbackResolverLine,
      '      if (!__found || typeof __invoke !== "function") {',
      '        throw new Error(\'Server action "\' + __actionName + \'" is not defined in onSubmit.js\');',
      '      }',
      '      return __invoke();',
      '    })();',
      '    if (__result !== null && (typeof __result === "object" || typeof __result === "function") && typeof __result.then === "function") {',
      '      return __result.then((resolved) => {',
      '        const __json = JSON.stringify(resolved === undefined ? null : resolved);',
      '        return __json === undefined ? "null" : __json;',
      '      });',
      '    }',
      '    const __json = JSON.stringify(__result === undefined ? null : __result);',
      '    return __json === undefined ? "null" : __json;',
      '  })();',
      '})(__actionNameJson, __paramsJson, __inputJson, __secretsJson, __emitLog, __hostFetch);',
    ].join('\n');

    const compiled = new vm.Script(wrapped, { filename: 'onSubmit.js' });
    const rawResult = compiled.runInContext(context, { timeout: timeoutMs });

    let rawJson: unknown;
    if (
      rawResult !== null &&
      (typeof rawResult === 'object' || typeof rawResult === 'function') &&
      typeof (rawResult as PromiseLike<unknown>).then === 'function'
    ) {
      const remaining = Math.max(1, Math.floor(deadline - nowMs()));
      const vmPromise = Promise.resolve(rawResult);
      // Prevent unhandled rejection if timeout triggers first
      vmPromise.catch(() => {});

      const timeoutPromise = new Promise<never>((_resolve, reject) => {
        timeoutHandle = setTimeout(() => {
          reject(
            new Error(
              `Server action "${actionName}" timed out after ${timeoutMs}ms`
            )
          );
        }, remaining);
      });

      rawJson = await Promise.race([vmPromise, timeoutPromise]);
    } else {
      rawJson = rawResult;
    }

    const data = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
    const durationMs = roundMs(nowMs() - start);
    settled = true;

    return {
      ok: true,
      action: actionName,
      data,
      logs,
      outboundRequests,
      durationMs,
    };
  } catch (err) {
    const durationMs = roundMs(nowMs() - start);
    const errorMessage = formatError(err);
    recordHostErrorLog(errorMessage);
    settled = true;

    return {
      ok: false,
      action: actionName,
      data: null,
      logs,
      outboundRequests,
      durationMs,
      error: errorMessage,
    };
  } finally {
    settled = true;
    if (timeoutHandle !== undefined) {
      clearTimeout(timeoutHandle);
    }
    for (const controller of activeControllers) {
      controller.abort();
    }
    activeControllers.clear();
  }
}
