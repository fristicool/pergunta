export const FORBIDDEN_CLIENT_GLOBALS = [
  'window',
  'document',
  'globalThis',
  'self',
  'localStorage',
  'sessionStorage',
  'fetch',
  'XMLHttpRequest',
  'WebSocket',
  'Function',
  'eval',
  'process',
  'require',
  'module',
  'exports',
  'importScripts',
  'navigator',
  'location',
  'alert',
  'confirm',
  'prompt',
  'setTimeout',
  'setInterval',
  'clearTimeout',
  'clearInterval',
  'setImmediate',
  'clearImmediate',
  'queueMicrotask',
  'top',
  'parent',
  'frames',
  'opener',
  'cookie',
  'global',
  'Buffer',
  'indexedDB',
  'caches',
  'EventSource',
  'Worker',
  'SharedWorker',
  'ServiceWorker',
  'history',
  'screen',
  'Deno',
  'Bun',
] as const;

interface EscapePatternRule {
  pattern: RegExp;
  label: string;
}

const ESCAPE_PATTERN_RULES: EscapePatternRule[] = [
  { pattern: /\b__proto__\b/, label: '__proto__' },
  { pattern: /\bprototype\b/, label: 'prototype' },
  { pattern: /\.\s*constructor\b/, label: '.constructor' },
  { pattern: /\[\s*['"`]constructor['"`]\s*\]/, label: "['constructor']" },
  { pattern: /\bconstructor\b/, label: 'constructor' },
  { pattern: /\bReflect\b/, label: 'Reflect' },
  { pattern: /\bProxy\b/, label: 'Proxy' },
  { pattern: /\bimport\s*\(/, label: 'import()' },
  { pattern: /\bgetPrototypeOf\b/, label: 'getPrototypeOf' },
  { pattern: /\bsetPrototypeOf\b/, label: 'setPrototypeOf' },
  { pattern: /\b__defineGetter__\b/, label: '__defineGetter__' },
  { pattern: /\b__defineSetter__\b/, label: '__defineSetter__' },
  { pattern: /\b__lookupGetter__\b/, label: '__lookupGetter__' },
  { pattern: /\b__lookupSetter__\b/, label: '__lookupSetter__' },
];

export function detectUnsafePattern(code: string): string | null {
  for (const rule of ESCAPE_PATTERN_RULES) {
    if (rule.pattern.test(code)) {
      return `Blocked unsafe pattern "${rule.label}" in sandboxed code`;
    }
  }
  return null;
}

const DANGEROUS_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

export function isDangerousKey(key: string): boolean {
  return DANGEROUS_KEYS.has(key);
}

export function safeClone<T>(value: T, seen = new WeakMap<object, unknown>()): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }

  if (value instanceof Date) {
    return new Date(value.getTime()) as unknown as T;
  }

  if (value instanceof RegExp) {
    return new RegExp(value.source, value.flags) as unknown as T;
  }

  if (seen.has(value as object)) {
    return seen.get(value as object) as T;
  }

  if (Array.isArray(value)) {
    const clonedArr: unknown[] = [];
    seen.set(value, clonedArr);
    for (let i = 0; i < value.length; i++) {
      clonedArr[i] = safeClone(value[i], seen);
    }
    return clonedArr as unknown as T;
  }

  const clonedObj: Record<string, unknown> = {};
  seen.set(value as object, clonedObj);
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (isDangerousKey(k)) continue;
    clonedObj[k] = safeClone(v, seen);
  }
  return clonedObj as T;
}

export function serializeLogArg(arg: unknown, seen = new WeakSet<object>()): unknown {
  if (
    arg === null ||
    arg === undefined ||
    typeof arg === 'string' ||
    typeof arg === 'number' ||
    typeof arg === 'boolean'
  ) {
    return arg;
  }

  if (typeof arg === 'bigint') {
    return `${arg.toString()}n`;
  }

  if (typeof arg === 'symbol') {
    return arg.toString();
  }

  if (typeof arg === 'function') {
    return `[Function${arg.name ? `: ${arg.name}` : ''}]`;
  }

  if (arg instanceof Error) {
    return {
      name: arg.name,
      message: arg.message,
    };
  }

  if (arg instanceof Date) {
    return arg.toISOString();
  }

  if (arg instanceof RegExp) {
    return arg.toString();
  }

  if (typeof arg === 'object') {
    if (seen.has(arg)) {
      return '[Circular]';
    }
    seen.add(arg);
    if (Array.isArray(arg)) {
      return arg.map((item) => serializeLogArg(item, seen));
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(arg as Record<string, unknown>)) {
      if (isDangerousKey(k)) continue;
      out[k] = serializeLogArg(v, seen);
    }
    return out;
  }

  return String(arg);
}

export function nowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

export function roundMs(duration: number): number {
  return Math.round(Math.max(0, duration) * 100) / 100;
}

export function formatError(err: unknown): string {
  if (err instanceof Error) {
    return err.message || err.name;
  }
  if (typeof err === 'object' && err !== null) {
    const maybeErr = err as { message?: unknown; name?: unknown };
    if (typeof maybeErr.message === 'string' && maybeErr.message.length > 0) {
      return maybeErr.message;
    }
    if (typeof maybeErr.name === 'string' && maybeErr.name.length > 0) {
      return maybeErr.name;
    }
  }
  return String(err);
}
