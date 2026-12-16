import vm from 'node:vm';
import type { FormMeta, ScriptLogEntry, ServerScriptResult } from '@/lib/types';
import {
  detectUnsafePattern,
  formatError,
  nowMs,
  roundMs,
  safeClone,
} from './sandbox';

export interface ServerScriptInput {
  values: Record<string, unknown>;
  formMeta: FormMeta;
}

export interface ServerScriptOptions {
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 2000;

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
      `(function(__inputJson, __emitLog, ${shadowedParams}) {`,
      '  delete this.__inputJson;',
      '  delete this.__emitLog;',
      '  return (function() {',
      '    "use strict";',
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
      '    const __input = JSON.parse(__inputJson);',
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
      '})(__inputJson, __emitLog);',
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
