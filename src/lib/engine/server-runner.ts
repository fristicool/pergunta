import crypto from 'node:crypto';
import vm from 'node:vm';
import {
  kvDelete,
  kvGet,
  kvIncr,
  kvList,
  kvSet,
} from '@/db/queries';
import type {
  BeforeLoadResult,
  FieldUiOverride,
  FormMeta,
  KvChangeLog,
  OutboundRequestLog,
  PublicAuthUser,
  ScriptConfig,
  ScriptLogEntry,
  SelectOption,
  ServerActionResult,
  ServerScriptResult,
  WebhookDeliveryRecord,
} from '@/lib/types';
import {
  detectUnsafePattern,
  formatError,
  isDangerousKey,
  nowMs,
  roundMs,
  safeClone,
} from './sandbox';

export interface ServerKvAdapter {
  get: (key: string) => unknown | Promise<unknown>;
  set: (key: string, value: unknown) => void | Promise<void>;
  incr: (key: string, delta?: number) => number | Promise<number>;
  delete: (key: string) => boolean | Promise<boolean>;
  list: (
    prefix?: string
  ) =>
    | Array<{ key: string; value: unknown; updatedAt?: string }>
    | Promise<Array<{ key: string; value: unknown; updatedAt?: string }>>;
}

export interface SyncServerKvAdapter {
  get: (key: string) => unknown;
  set: (key: string, value: unknown) => void;
  incr: (key: string, delta?: number) => number;
  delete: (key: string) => boolean;
  list: (
    prefix?: string
  ) => Array<{ key: string; value: unknown; updatedAt?: string }>;
}

export interface ServerScriptInput {
  values: Record<string, unknown>;
  formMeta: FormMeta;
  scriptConfig?: ScriptConfig;
  user?: PublicAuthUser | null;
}

export interface ServerActionInput {
  action: string;
  params?: Record<string, unknown>;
  values?: Record<string, unknown>;
  formMeta: FormMeta;
  scriptConfig?: ScriptConfig;
  user?: PublicAuthUser | null;
}

export interface ServerBeforeLoadInput {
  formMeta: FormMeta;
  urlParams?: Record<string, string | string[] | undefined>;
  scriptConfig?: ScriptConfig;
  user?: PublicAuthUser | null;
}

export type WebhookDeliveryRecorder = (
  delivery: Omit<WebhookDeliveryRecord, 'id' | 'createdAt'>
) => WebhookDeliveryRecord;

export interface ServerScriptOptions {
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  kvStore?: ServerKvAdapter;
  submissionId?: string | null;
  onWebhookDelivery?: WebhookDeliveryRecorder;
}

export interface DeliverSignedWebhookInput {
  formId: string;
  submissionId?: string | null;
  url: string;
  payload: Record<string, unknown>;
  secret?: string;
  maxRetries?: number;
  headers?: Record<string, string>;
  allowedDomains: string[];
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  activeControllers?: Set<AbortController>;
}

export interface DeliverSignedWebhookOutput {
  blocked: boolean;
  record: Omit<WebhookDeliveryRecord, 'id' | 'createdAt'>;
  outboundRequest: OutboundRequestLog;
}

const DEFAULT_TIMEOUT_MS = 2000;
const DEFAULT_ACTION_TIMEOUT_MS = 4000;
const MAX_RESPONSE_PREVIEW_CHARS = 500;
const MAX_KV_KEY_LENGTH = 200;
const WEBHOOK_RETRY_BACKOFF_MS = 150;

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

export function createInMemoryKvAdapter(
  initial?: Record<string, unknown>
): SyncServerKvAdapter {
  const store = new Map<string, { value: unknown; updatedAt: string }>();
  if (initial && typeof initial === 'object') {
    const now = new Date().toISOString();
    for (const [k, v] of Object.entries(initial)) {
      store.set(k, { value: safeClone(v), updatedAt: now });
    }
  }

  return {
    get(key: string): unknown {
      const entry = store.get(key);
      return entry ? safeClone(entry.value) : undefined;
    },
    set(key: string, value: unknown): void {
      store.set(key, {
        value: safeClone(value),
        updatedAt: new Date().toISOString(),
      });
    },
    incr(key: string, delta = 1): number {
      const safeDelta = Number.isFinite(delta) ? delta : 1;
      const entry = store.get(key);
      const currentRaw = entry ? entry.value : 0;
      const numeric =
        typeof currentRaw === 'number' ? currentRaw : Number(currentRaw);
      const current = Number.isFinite(numeric) ? numeric : 0;
      const next = current + safeDelta;
      store.set(key, { value: next, updatedAt: new Date().toISOString() });
      return next;
    },
    delete(key: string): boolean {
      return store.delete(key);
    },
    list(prefix?: string) {
      const entries = Array.from(store.entries())
        .filter(([k]) => !prefix || k.startsWith(prefix))
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, entry]) => ({
          key,
          value: safeClone(entry.value),
          updatedAt: entry.updatedAt,
        }));
      return entries;
    },
  };
}

export function createKvAdapter(
  formId: string,
  options?: { dryRun?: boolean }
): ServerKvAdapter {
  const dryRun = Boolean(options?.dryRun);

  if (!dryRun) {
    return {
      get: (key) => kvGet(formId, key),
      set: async (key, value) => {
        await kvSet(formId, key, value);
      },
      incr: (key, delta = 1) => kvIncr(formId, key, delta),
      delete: (key) => kvDelete(formId, key),
      list: (prefix) => kvList(formId, prefix),
    };
  }

  // Dry-run overlay: reads fall through to PostgreSQL, writes & deletes stay in memory
  const overlay = new Map<string, { value: unknown; updatedAt: string }>();
  const deleted = new Set<string>();

  const readKey = async (key: string): Promise<unknown> => {
    if (deleted.has(key)) return undefined;
    if (overlay.has(key)) {
      return safeClone(overlay.get(key)!.value);
    }
    return await kvGet(formId, key);
  };

  return {
    get: readKey,
    set(key: string, value: unknown): void {
      deleted.delete(key);
      overlay.set(key, {
        value: safeClone(value),
        updatedAt: new Date().toISOString(),
      });
    },
    async incr(key: string, delta = 1): Promise<number> {
      const safeDelta = Number.isFinite(delta) ? delta : 1;
      const currentRaw = await readKey(key);
      const numeric =
        typeof currentRaw === 'number'
          ? currentRaw
          : currentRaw === undefined
            ? 0
            : Number(currentRaw);
      const current = Number.isFinite(numeric) ? numeric : 0;
      const next = current + safeDelta;
      deleted.delete(key);
      overlay.set(key, { value: next, updatedAt: new Date().toISOString() });
      return next;
    },
    async delete(key: string): Promise<boolean> {
      const existed = (await readKey(key)) !== undefined;
      overlay.delete(key);
      deleted.add(key);
      return existed;
    },
    async list(prefix?: string) {
      const merged = new Map<
        string,
        { key: string; value: unknown; updatedAt: string }
      >();
      const baseEntries = await kvList(formId, prefix);
      for (const entry of baseEntries) {
        if (!deleted.has(entry.key)) {
          merged.set(entry.key, entry);
        }
      }
      for (const [k, entry] of overlay.entries()) {
        if (!prefix || k.startsWith(prefix)) {
          merged.set(k, {
            key: k,
            value: safeClone(entry.value),
            updatedAt: entry.updatedAt,
          });
        }
      }
      return Array.from(merged.values()).sort((a, b) =>
        a.key.localeCompare(b.key)
      );
    },
  };
}

function safeJsonStringify(value: unknown): string {
  const seen = new WeakSet<object>();
  const result = JSON.stringify(value, (_key, val) => {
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
  return result === undefined ? 'null' : result;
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

function validateOutboundUrl(
  urlStr: string,
  allowedDomains: string[],
  kind: 'fetch' | 'webhook'
): { ok: true; hostname: string } | { ok: false; error: string } {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(urlStr);
  } catch {
    return { ok: false, error: `Invalid ${kind} URL: "${urlStr}"` };
  }

  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    return {
      ok: false,
      error: `Blocked ${kind} protocol "${parsedUrl.protocol}" (only http/https allowed)`,
    };
  }

  const hostname = normalizeHostname(parsedUrl.hostname);

  if (isPrivateOrLoopbackHost(hostname)) {
    if (!allowedDomains.includes(hostname)) {
      return {
        ok: false,
        error: `Blocked ${kind} to private or loopback address "${hostname}" (add "${hostname}" to allowedDomains to override)`,
      };
    }
  } else if (
    allowedDomains.length === 0 ||
    !matchesAllowedDomain(hostname, allowedDomains)
  ) {
    return {
      ok: false,
      error: `Blocked ${kind} to "${hostname}": domain is not in allowedDomains`,
    };
  }

  return { ok: true, hostname };
}

function sanitizeSecrets(
  secrets?: Record<string, string>
): Record<string, string> {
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

export function computeWebhookSignature(
  bodyJson: string,
  secret: string
): string {
  const hex = crypto
    .createHmac('sha256', secret)
    .update(bodyJson)
    .digest('hex');
  return `sha256=${hex}`;
}

function delayMs(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function deliverSignedWebhook(
  input: DeliverSignedWebhookInput
): Promise<DeliverSignedWebhookOutput> {
  const allowedDomains = normalizeAllowedDomains(input.allowedDomains);
  const payloadObj: Record<string, unknown> =
    input.payload &&
    typeof input.payload === 'object' &&
    !Array.isArray(input.payload)
      ? safeClone(input.payload)
      : { value: safeClone(input.payload) };
  const bodyJson = safeJsonStringify(payloadObj);
  const signingSecret = typeof input.secret === 'string' ? input.secret : '';
  const signature = computeWebhookSignature(bodyJson, signingSecret);

  const validation = validateOutboundUrl(input.url, allowedDomains, 'webhook');
  if (!validation.ok) {
    return {
      blocked: true,
      record: {
        formId: input.formId,
        submissionId: input.submissionId ?? null,
        url: input.url,
        payload: payloadObj,
        signature,
        statusCode: null,
        ok: false,
        attempts: 1,
        durationMs: 0,
        responsePreview: null,
        error: validation.error,
      },
      outboundRequest: {
        method: 'POST',
        url: input.url,
        ok: false,
        durationMs: 0,
        error: validation.error,
      },
    };
  }

  const fetchFn = input.fetchImpl ?? globalThis.fetch;
  const timeoutMs =
    typeof input.timeoutMs === 'number' && input.timeoutMs > 0
      ? input.timeoutMs
      : DEFAULT_ACTION_TIMEOUT_MS;
  const overallStart = nowMs();
  const deadline = overallStart + timeoutMs;

  const rawMaxRetries =
    typeof input.maxRetries === 'number' && Number.isFinite(input.maxRetries)
      ? Math.floor(input.maxRetries)
      : 2;
  const clampedRetries = Math.min(Math.max(0, rawMaxRetries), 3);
  const maxAttempts = 1 + clampedRetries;

  const customHeaders = sanitizeHeaders(input.headers) ?? {};
  let attempts = 0;
  let lastStatusCode: number | null = null;
  let lastOk = false;
  let lastPreview: string | null = null;
  let lastError: string | null = null;

  while (attempts < maxAttempts) {
    const remainingMs = Math.floor(deadline - nowMs());
    if (remainingMs <= 0) {
      lastError = `Webhook delivery timed out after ${timeoutMs}ms`;
      break;
    }

    attempts += 1;
    const timestamp = String(Math.floor(Date.now() / 1000));
    const headers: Record<string, string> = {
      ...customHeaders,
      'Content-Type': 'application/json',
      'X-ScriptForm-Signature': signature,
      'X-ScriptForm-Timestamp': timestamp,
      'X-ScriptForm-Event': 'form.submitted',
    };

    const controller = new AbortController();
    input.activeControllers?.add(controller);
    const reqTimeout = setTimeout(() => controller.abort(), remainingMs);

    try {
      const response = await fetchFn(input.url, {
        method: 'POST',
        headers,
        body: bodyJson,
        signal: controller.signal,
      });

      const text = await response.text();
      lastStatusCode = response.status;
      lastOk = response.ok;
      lastPreview = text.slice(0, MAX_RESPONSE_PREVIEW_CHARS);
      lastError = response.ok ? null : `HTTP ${response.status}`;

      if (response.ok || response.status < 500) {
        break;
      }
    } catch (err) {
      lastStatusCode = null;
      lastOk = false;
      lastPreview = null;
      lastError = controller.signal.aborted
        ? `Webhook to "${validation.hostname}" timed out`
        : formatError(err);
    } finally {
      clearTimeout(reqTimeout);
      input.activeControllers?.delete(controller);
    }

    if (attempts < maxAttempts) {
      const timeLeft = Math.floor(deadline - nowMs());
      if (timeLeft <= 10) {
        break;
      }
      await delayMs(Math.min(WEBHOOK_RETRY_BACKOFF_MS, Math.max(0, timeLeft - 10)));
    }
  }

  const totalDurationMs = roundMs(nowMs() - overallStart);

  return {
    blocked: false,
    record: {
      formId: input.formId,
      submissionId: input.submissionId ?? null,
      url: input.url,
      payload: payloadObj,
      signature,
      statusCode: lastStatusCode,
      ok: lastOk,
      attempts: Math.max(1, attempts),
      durationMs: totalDurationMs,
      responsePreview: lastPreview,
      error: lastError,
    },
    outboundRequest: {
      method: 'POST',
      url: input.url,
      ...(lastStatusCode !== null ? { status: lastStatusCode } : {}),
      ok: lastOk,
      durationMs: totalDurationMs,
      ...(lastPreview !== null ? { responsePreview: lastPreview } : {}),
      ...(lastError !== null ? { error: lastError } : {}),
    },
  };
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

const VM_SYNC_KV_PREAMBLE = [
  '    const __kv = Object.freeze({',
  '      get: (key) => {',
  '        const raw = __hostKvGet(String(key));',
  '        if (raw === null || raw === undefined) return undefined;',
  '        return JSON.parse(raw);',
  '      },',
  '      set: (key, value) => {',
  '        const encoded = JSON.stringify(value === undefined ? null : value);',
  '        __hostKvSet(String(key), encoded === undefined ? "null" : encoded);',
  '      },',
  '      incr: (key, delta) => {',
  '        return __hostKvIncr(String(key), delta === undefined ? 1 : Number(delta));',
  '      },',
  '      delete: (key) => {',
  '        return Boolean(__hostKvDelete(String(key)));',
  '      },',
  '      list: (prefix) => {',
  '        const raw = __hostKvList(prefix === undefined || prefix === null ? "" : String(prefix));',
  '        return JSON.parse(raw);',
  '      },',
  '    });',
].join('\n');

const VM_KV_PREAMBLE = [
  '    const __kvCall = (fn, ...args) => new Promise((resolve, reject) => {',
  '      fn(...args, (json) => {',
  '        try {',
  '          resolve(json === null || json === undefined ? undefined : JSON.parse(json));',
  '        } catch (e) {',
  '          reject(new Error(String(e && e.message ? e.message : e)));',
  '        }',
  '      }, (errMsg) => reject(new Error(String(errMsg))));',
  '    });',
  '    const __kv = Object.freeze({',
  '      get: (key) => __kvCall(__hostKvGet, String(key)),',
  '      set: (key, value) => {',
  '        const encoded = JSON.stringify(value === undefined ? null : value);',
  '        return __kvCall(__hostKvSet, String(key), encoded === undefined ? "null" : encoded);',
  '      },',
  '      incr: (key, delta) => __kvCall(__hostKvIncr, String(key), delta === undefined ? 1 : Number(delta)),',
  '      delete: (key) => __kvCall(__hostKvDelete, String(key)),',
  '      list: (prefix) => __kvCall(__hostKvList, prefix === undefined || prefix === null ? "" : String(prefix)),',
  '    });',
].join('\n');

const VM_WEBHOOK_PREAMBLE = [
  '    const __webhook = (url, payload, options) => {',
  '      const payloadJson = JSON.stringify(payload === undefined || payload === null ? {} : payload);',
  '      let optionsJson = "null";',
  '      if (options !== undefined && options !== null && typeof options === "object") {',
  '        optionsJson = JSON.stringify({',
  '          secret: options.secret,',
  '          maxRetries: options.maxRetries,',
  '          headers: options.headers,',
  '        });',
  '      }',
  '      return new Promise((resolve, reject) => {',
  '        __hostWebhook(',
  '          String(url),',
  '          payloadJson === undefined ? "{}" : payloadJson,',
  '          optionsJson,',
  '          (resultJson) => {',
  '            try {',
  '              resolve(Object.freeze(JSON.parse(resultJson)));',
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

function sanitizeAuthUser(
  user?: PublicAuthUser | null
): PublicAuthUser | null {
  if (!user || typeof user.sub !== 'string' || !user.sub) {
    return null;
  }
  return {
    sub: user.sub,
    name: typeof user.name === 'string' ? user.name : null,
    email: typeof user.email === 'string' ? user.email : null,
    picture: typeof user.picture === 'string' ? user.picture : null,
  };
}

function normalizeKvKey(rawKey: unknown): string {
  const key = String(rawKey ?? '').trim();
  if (key.length === 0) {
    throw new Error('ctx.kv key must be a non-empty string');
  }
  if (key.length > MAX_KV_KEY_LENGTH) {
    throw new Error(`ctx.kv key exceeds maximum length of ${MAX_KV_KEY_LENGTH}`);
  }
  return key;
}

function attachSyncHostKv(
  sandbox: Record<string, unknown>,
  kvStore: SyncServerKvAdapter,
  kvChanges: KvChangeLog[],
  isSettled: () => boolean
) {
  sandbox.__hostKvGet = (rawKey: unknown): string | null => {
    if (isSettled()) return null;
    const key = normalizeKvKey(rawKey);
    const val = kvStore.get(key);
    if (val === undefined) return null;
    return safeJsonStringify(val);
  };

  sandbox.__hostKvSet = (rawKey: unknown, rawValueJson: unknown): void => {
    if (isSettled()) return;
    const key = normalizeKvKey(rawKey);
    const parsed =
      typeof rawValueJson === 'string' ? JSON.parse(rawValueJson) : null;
    kvStore.set(key, parsed);
    kvChanges.push({ op: 'set', key, value: safeClone(parsed) });
  };

  sandbox.__hostKvIncr = (rawKey: unknown, rawDelta: unknown): number => {
    if (isSettled()) return 0;
    const key = normalizeKvKey(rawKey);
    const delta =
      typeof rawDelta === 'number' && Number.isFinite(rawDelta)
        ? rawDelta
        : 1;
    const next = kvStore.incr(key, delta);
    kvChanges.push({ op: 'incr', key, value: next });
    return next;
  };

  sandbox.__hostKvDelete = (rawKey: unknown): boolean => {
    if (isSettled()) return false;
    const key = normalizeKvKey(rawKey);
    const deleted = kvStore.delete(key);
    kvChanges.push({ op: 'delete', key });
    return deleted;
  };

  sandbox.__hostKvList = (rawPrefix: unknown): string => {
    if (isSettled()) return '[]';
    const prefix =
      typeof rawPrefix === 'string' && rawPrefix.length > 0
        ? rawPrefix
        : undefined;
    return safeJsonStringify(kvStore.list(prefix));
  };
}

function attachHostKv(
  sandbox: Record<string, unknown>,
  kvStore: ServerKvAdapter,
  kvChanges: KvChangeLog[],
  isSettled: () => boolean
) {
  const runAsync = (
    fn: () => Promise<string | null>,
    onResolve: (json: string | null) => void,
    onReject: (err: string) => void
  ) => {
    Promise.resolve()
      .then(fn)
      .then((res) => {
        if (!isSettled()) {
          onResolve(res);
        }
      })
      .catch((err) => {
        if (!isSettled()) {
          onReject(formatError(err));
        }
      });
  };

  sandbox.__hostKvGet = (
    rawKey: unknown,
    onResolve: (json: string | null) => void,
    onReject: (err: string) => void
  ): void => {
    runAsync(
      async () => {
        const key = normalizeKvKey(rawKey);
        const val = await kvStore.get(key);
        return val === undefined ? null : safeJsonStringify(val);
      },
      onResolve,
      onReject
    );
  };

  sandbox.__hostKvSet = (
    rawKey: unknown,
    rawValueJson: unknown,
    onResolve: (json: string | null) => void,
    onReject: (err: string) => void
  ): void => {
    runAsync(
      async () => {
        const key = normalizeKvKey(rawKey);
        const parsed =
          typeof rawValueJson === 'string' ? JSON.parse(rawValueJson) : null;
        await kvStore.set(key, parsed);
        kvChanges.push({ op: 'set', key, value: safeClone(parsed) });
        return 'null';
      },
      onResolve,
      onReject
    );
  };

  sandbox.__hostKvIncr = (
    rawKey: unknown,
    rawDelta: unknown,
    onResolve: (json: string | null) => void,
    onReject: (err: string) => void
  ): void => {
    runAsync(
      async () => {
        const key = normalizeKvKey(rawKey);
        const delta =
          typeof rawDelta === 'number' && Number.isFinite(rawDelta)
            ? rawDelta
            : 1;
        const next = await kvStore.incr(key, delta);
        kvChanges.push({ op: 'incr', key, value: next });
        return safeJsonStringify(next);
      },
      onResolve,
      onReject
    );
  };

  sandbox.__hostKvDelete = (
    rawKey: unknown,
    onResolve: (json: string | null) => void,
    onReject: (err: string) => void
  ): void => {
    runAsync(
      async () => {
        const key = normalizeKvKey(rawKey);
        const deleted = await kvStore.delete(key);
        kvChanges.push({ op: 'delete', key });
        return safeJsonStringify(Boolean(deleted));
      },
      onResolve,
      onReject
    );
  };

  sandbox.__hostKvList = (
    rawPrefix: unknown,
    onResolve: (json: string | null) => void,
    onReject: (err: string) => void
  ): void => {
    runAsync(
      async () => {
        const prefix =
          typeof rawPrefix === 'string' && rawPrefix.length > 0
            ? rawPrefix
            : undefined;
        const entries = await kvStore.list(prefix);
        return safeJsonStringify(entries);
      },
      onResolve,
      onReject
    );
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
      typeof parsedInit.method === 'string' &&
      parsedInit.method.trim().length > 0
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

    const validation = validateOutboundUrl(urlStr, allowedDomains, 'fetch');
    if (!validation.ok) {
      failRequest(validation.error);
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
          ? `Fetch to "${validation.hostname}" timed out`
          : formatError(err);
        failRequest(msg, durationMs);
      })
      .finally(() => {
        clearTimeout(reqTimeoutHandle);
        activeControllers.delete(controller);
      });
  };
}

function createHostWebhook(config: {
  formId: string;
  submissionId?: string | null;
  allowedDomains: string[];
  defaultSecret: string;
  outboundRequests: OutboundRequestLog[];
  webhookDeliveries: WebhookDeliveryRecord[];
  onWebhookDelivery?: WebhookDeliveryRecorder;
  activeControllers: Set<AbortController>;
  fetchFn: typeof fetch;
  deadline: number;
  timeoutMs: number;
  isSettled: () => boolean;
}) {
  const {
    formId,
    submissionId,
    allowedDomains,
    defaultSecret,
    outboundRequests,
    webhookDeliveries,
    onWebhookDelivery,
    activeControllers,
    fetchFn,
    deadline,
    timeoutMs,
    isSettled,
  } = config;

  return (
    rawUrl: unknown,
    rawPayloadJson: unknown,
    rawOptionsJson: unknown,
    onResolve: (resultJson: string) => void,
    onReject: (errMessage: string) => void
  ) => {
    const urlStr = String(rawUrl ?? '');

    if (isSettled()) {
      try {
        onReject(`Script execution timed out after ${timeoutMs}ms`);
      } catch {
        // ignore
      }
      return;
    }

    let payloadObj: Record<string, unknown> = {};
    if (typeof rawPayloadJson === 'string') {
      try {
        const parsed = JSON.parse(rawPayloadJson);
        payloadObj =
          parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? (parsed as Record<string, unknown>)
            : { value: parsed };
      } catch {
        payloadObj = {};
      }
    }

    let parsedOpts: {
      secret?: string;
      maxRetries?: number;
      headers?: Record<string, string>;
    } = {};
    if (typeof rawOptionsJson === 'string' && rawOptionsJson !== 'null') {
      try {
        const parsed = JSON.parse(rawOptionsJson);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          parsedOpts = parsed as typeof parsedOpts;
        }
      } catch {
        // ignore malformed options
      }
    }

    const signingSecret =
      typeof parsedOpts.secret === 'string' && parsedOpts.secret.length > 0
        ? parsedOpts.secret
        : defaultSecret;

    const remainingMs = Math.max(1, Math.floor(deadline - nowMs()));

    deliverSignedWebhook({
      formId,
      submissionId: submissionId ?? null,
      url: urlStr,
      payload: payloadObj,
      secret: signingSecret,
      maxRetries: parsedOpts.maxRetries,
      headers: parsedOpts.headers,
      allowedDomains,
      fetchImpl: fetchFn,
      timeoutMs: remainingMs,
      activeControllers,
    })
      .then((outcome) => {
        if (!isSettled()) {
          outboundRequests.push(outcome.outboundRequest);
          const stored: WebhookDeliveryRecord = onWebhookDelivery
            ? onWebhookDelivery(outcome.record)
            : {
                ...outcome.record,
                id: crypto.randomUUID(),
                createdAt: new Date().toISOString(),
              };
          webhookDeliveries.push(stored);

          if (outcome.blocked) {
            onReject(outcome.record.error || 'Webhook blocked');
          } else {
            onResolve(
              JSON.stringify({
                id: stored.id,
                ok: stored.ok,
                status: stored.statusCode,
                statusCode: stored.statusCode,
                attempts: stored.attempts,
                durationMs: stored.durationMs,
                signature: stored.signature,
                responsePreview: stored.responsePreview,
                error: stored.error,
              })
            );
          }
        }
      })
      .catch((err) => {
        if (!isSettled()) {
          try {
            onReject(formatError(err));
          } catch {
            // ignore
          }
        }
      });
  };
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
  const kvChanges: KvChangeLog[] = [];
  const start = nowMs();
  const timeoutMs =
    typeof options?.timeoutMs === 'number' && options.timeoutMs > 0
      ? options.timeoutMs
      : DEFAULT_TIMEOUT_MS;
  let settled = false;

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
      user: sanitizeAuthUser(input.user),
    });
    sandbox.__secretsJson = safeJsonStringify(
      sanitizeSecrets(input.scriptConfig?.secrets)
    );
    sandbox.__emitLog = createHostEmitLog(logs, 'onSubmit', () => settled);
    attachSyncHostKv(
      sandbox,
      createInMemoryKvAdapter(),
      kvChanges,
      () => settled
    );

    const context = vm.createContext(sandbox, {
      codeGeneration: {
        strings: false,
        wasm: false,
      },
    });

    const shadowedParams = SHADOWED_SERVER_GLOBALS.join(', ');

    const wrapped = [
      `(function(__inputJson, __secretsJson, __emitLog, __hostKvGet, __hostKvSet, __hostKvIncr, __hostKvDelete, __hostKvList, ${shadowedParams}) {`,
      '  delete this.__inputJson;',
      '  delete this.__secretsJson;',
      '  delete this.__emitLog;',
      '  delete this.__hostKvGet;',
      '  delete this.__hostKvSet;',
      '  delete this.__hostKvIncr;',
      '  delete this.__hostKvDelete;',
      '  delete this.__hostKvList;',
      '  return (function() {',
      '    "use strict";',
      VM_HELPER_PREAMBLE,
      VM_SYNC_KV_PREAMBLE,
      '    const __parsed = JSON.parse(__inputJson);',
      '    const __input = {',
      '      values: __parsed.values,',
      '      formMeta: __parsed.formMeta,',
      '      ctx: Object.freeze({',
      '        secrets: __deepFreeze(JSON.parse(__secretsJson)),',
      '        kv: __kv,',
      '        user: __deepFreeze(__parsed.user ?? null),',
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
      '})(__inputJson, __secretsJson, __emitLog, __hostKvGet, __hostKvSet, __hostKvIncr, __hostKvDelete, __hostKvList);',
    ].join('\n');

    const compiled = new vm.Script(wrapped, { filename: 'onSubmit.js' });
    const rawJson = compiled.runInContext(context, { timeout: timeoutMs });

    const parsedOutput =
      typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
    const output = normalizeServerOutput(parsedOutput);
    const durationMs = roundMs(nowMs() - start);
    settled = true;

    return {
      ok: true,
      output,
      logs,
      ...(kvChanges.length > 0 ? { kvChanges } : {}),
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
      ...(kvChanges.length > 0 ? { kvChanges } : {}),
      durationMs,
      error: errorMessage,
    };
  }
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
      kvChanges: [],
      webhookDeliveries: [],
      durationMs: 0,
    };
  }

  const logs: ScriptLogEntry[] = [];
  const outboundRequests: OutboundRequestLog[] = [];
  const kvChanges: KvChangeLog[] = [];
  const webhookDeliveries: WebhookDeliveryRecord[] = [];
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
      kvChanges,
      webhookDeliveries,
      durationMs,
      error: unsafeReason,
    };
  }

  const allowedDomains = normalizeAllowedDomains(
    input.scriptConfig?.allowedDomains
  );
  const secrets = sanitizeSecrets(input.scriptConfig?.secrets);
  const activeControllers = new Set<AbortController>();
  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  const kvStore = options?.kvStore ?? createInMemoryKvAdapter();

  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;

  try {
    const sandbox: Record<string, unknown> = Object.create(null);

    sandbox.__inputJson = safeJsonStringify({
      values: safeClone(input.values ?? {}),
      formMeta: safeClone(input.formMeta),
      user: sanitizeAuthUser(input.user),
    });
    sandbox.__secretsJson = safeJsonStringify(secrets);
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
    attachHostKv(sandbox, kvStore, kvChanges, () => settled);
    sandbox.__hostWebhook = createHostWebhook({
      formId: input.formMeta.id,
      submissionId: options?.submissionId ?? null,
      allowedDomains,
      defaultSecret: secrets.WEBHOOK_SECRET ?? '',
      outboundRequests,
      webhookDeliveries,
      onWebhookDelivery: options?.onWebhookDelivery,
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
      `(function(__inputJson, __secretsJson, __emitLog, __hostFetch, __hostKvGet, __hostKvSet, __hostKvIncr, __hostKvDelete, __hostKvList, __hostWebhook, ${shadowedParams}) {`,
      '  delete this.__inputJson;',
      '  delete this.__secretsJson;',
      '  delete this.__emitLog;',
      '  delete this.__hostFetch;',
      '  delete this.__hostKvGet;',
      '  delete this.__hostKvSet;',
      '  delete this.__hostKvIncr;',
      '  delete this.__hostKvDelete;',
      '  delete this.__hostKvList;',
      '  delete this.__hostWebhook;',
      '  return (function() {',
      '    "use strict";',
      VM_HELPER_PREAMBLE,
      '    const __parsed = JSON.parse(__inputJson);',
      '    const __secrets = __deepFreeze(JSON.parse(__secretsJson));',
      VM_FETCH_PREAMBLE,
      VM_KV_PREAMBLE,
      VM_WEBHOOK_PREAMBLE,
      '    const __input = {',
      '      values: __parsed.values,',
      '      formMeta: __parsed.formMeta,',
      '      ctx: Object.freeze({',
      '        secrets: __secrets,',
      '        fetch: __fetch,',
      '        kv: __kv,',
      '        webhook: __webhook,',
      '        user: __deepFreeze(__parsed.user ?? null),',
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
      '})(__inputJson, __secretsJson, __emitLog, __hostFetch, __hostKvGet, __hostKvSet, __hostKvIncr, __hostKvDelete, __hostKvList, __hostWebhook);',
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
      kvChanges,
      webhookDeliveries,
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
      kvChanges,
      webhookDeliveries,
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
  const actionName =
    typeof input.action === 'string' ? input.action.trim() : '';
  const hookLabel = actionName ? `action:${actionName}` : 'action';
  const logs: ScriptLogEntry[] = [];
  const outboundRequests: OutboundRequestLog[] = [];
  const kvChanges: KvChangeLog[] = [];
  const webhookDeliveries: WebhookDeliveryRecord[] = [];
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
      kvChanges,
      webhookDeliveries,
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
      kvChanges,
      webhookDeliveries,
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
      kvChanges,
      webhookDeliveries,
      durationMs,
      error: unsafeReason,
    };
  }

  const allowedDomains = normalizeAllowedDomains(
    input.scriptConfig?.allowedDomains
  );
  const secrets = sanitizeSecrets(input.scriptConfig?.secrets);
  const activeControllers = new Set<AbortController>();
  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  const kvStore = options?.kvStore ?? createInMemoryKvAdapter();

  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;

  try {
    const sandbox: Record<string, unknown> = Object.create(null);

    sandbox.__actionNameJson = safeJsonStringify(actionName);
    sandbox.__paramsJson = safeJsonStringify(safeClone(input.params ?? {}));
    sandbox.__inputJson = safeJsonStringify({
      values: safeClone(input.values ?? {}),
      formMeta: safeClone(input.formMeta),
      user: sanitizeAuthUser(input.user),
    });
    sandbox.__secretsJson = safeJsonStringify(secrets);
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
    attachHostKv(sandbox, kvStore, kvChanges, () => settled);
    sandbox.__hostWebhook = createHostWebhook({
      formId: input.formMeta.id,
      submissionId: options?.submissionId ?? null,
      allowedDomains,
      defaultSecret: secrets.WEBHOOK_SECRET ?? '',
      outboundRequests,
      webhookDeliveries,
      onWebhookDelivery: options?.onWebhookDelivery,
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
      `(function(__actionNameJson, __paramsJson, __inputJson, __secretsJson, __emitLog, __hostFetch, __hostKvGet, __hostKvSet, __hostKvIncr, __hostKvDelete, __hostKvList, __hostWebhook, ${shadowedParams}) {`,
      '  delete this.__actionNameJson;',
      '  delete this.__paramsJson;',
      '  delete this.__inputJson;',
      '  delete this.__secretsJson;',
      '  delete this.__emitLog;',
      '  delete this.__hostFetch;',
      '  delete this.__hostKvGet;',
      '  delete this.__hostKvSet;',
      '  delete this.__hostKvIncr;',
      '  delete this.__hostKvDelete;',
      '  delete this.__hostKvList;',
      '  delete this.__hostWebhook;',
      '  return (function() {',
      '    "use strict";',
      VM_HELPER_PREAMBLE,
      '    const __actionName = JSON.parse(__actionNameJson);',
      '    const __params = JSON.parse(__paramsJson);',
      '    const __parsed = JSON.parse(__inputJson);',
      '    const __secrets = __deepFreeze(JSON.parse(__secretsJson));',
      VM_FETCH_PREAMBLE,
      VM_KV_PREAMBLE,
      VM_WEBHOOK_PREAMBLE,
      '    const __ctx = Object.freeze({',
      '      values: __deepFreeze(__parsed.values),',
      '      formMeta: __deepFreeze(__parsed.formMeta),',
      '      secrets: __secrets,',
      '      fetch: __fetch,',
      '      kv: __kv,',
      '      webhook: __webhook,',
      '      user: __deepFreeze(__parsed.user ?? null),',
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
      '})(__actionNameJson, __paramsJson, __inputJson, __secretsJson, __emitLog, __hostFetch, __hostKvGet, __hostKvSet, __hostKvIncr, __hostKvDelete, __hostKvList, __hostWebhook);',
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
      kvChanges,
      webhookDeliveries,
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
      kvChanges,
      webhookDeliveries,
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

function extractPlainRecord(val: unknown): Record<string, unknown> | undefined {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return undefined;
  return safeClone(val as Record<string, unknown>);
}

function extractOptionsOverrides(
  val: unknown
): Record<string, SelectOption[]> | undefined {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return undefined;
  const out: Record<string, SelectOption[]> = {};
  for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
    if (isDangerousKey(k) || !Array.isArray(v)) continue;
    out[k] = safeClone(v as SelectOption[]);
  }
  return out;
}

function extractFieldOverrides(
  val: unknown
): Record<string, FieldUiOverride> | undefined {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return undefined;
  const out: Record<string, FieldUiOverride> = {};
  for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
    if (isDangerousKey(k) || !v || typeof v !== 'object' || Array.isArray(v)) {
      continue;
    }
    out[k] = safeClone(v as FieldUiOverride);
  }
  return out;
}

export async function runBeforeLoadAsync(
  script: string,
  input: ServerBeforeLoadInput,
  options?: ServerScriptOptions
): Promise<BeforeLoadResult> {
  // Fast 0-overhead bypass when onBeforeLoad is not defined in script
  if (
    typeof script !== 'string' ||
    script.trim().length === 0 ||
    !/\bonBeforeLoad\b/.test(script)
  ) {
    return {
      ok: true,
      logs: [],
      outboundRequests: [],
      durationMs: 0,
    };
  }

  const logs: ScriptLogEntry[] = [];
  const outboundRequests: OutboundRequestLog[] = [];
  const kvChanges: KvChangeLog[] = [];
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
      hook: 'onBeforeLoad',
    });
  };

  const unsafeReason = detectUnsafePattern(script);
  if (unsafeReason) {
    const durationMs = roundMs(nowMs() - start);
    recordHostErrorLog(unsafeReason);
    settled = true;
    return {
      ok: false,
      logs,
      outboundRequests,
      kvChanges,
      durationMs,
      error: unsafeReason,
    };
  }

  const allowedDomains = normalizeAllowedDomains(
    input.scriptConfig?.allowedDomains
  );
  const secrets = sanitizeSecrets(input.scriptConfig?.secrets);
  const activeControllers = new Set<AbortController>();
  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  const kvStore = options?.kvStore ?? createInMemoryKvAdapter();

  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;

  try {
    const sandbox: Record<string, unknown> = Object.create(null);

    sandbox.__inputJson = safeJsonStringify({
      formMeta: safeClone(input.formMeta),
      urlParams: safeClone(input.urlParams ?? {}),
      user: sanitizeAuthUser(input.user),
    });
    sandbox.__secretsJson = safeJsonStringify(secrets);
    sandbox.__emitLog = createHostEmitLog(logs, 'onBeforeLoad', () => settled);
    sandbox.__hostFetch = createHostFetch({
      allowedDomains,
      outboundRequests,
      activeControllers,
      fetchFn,
      deadline,
      timeoutMs,
      isSettled: () => settled,
    });
    attachHostKv(sandbox, kvStore, kvChanges, () => settled);

    const context = vm.createContext(sandbox, {
      codeGeneration: {
        strings: false,
        wasm: false,
      },
    });

    const shadowedParams = SHADOWED_SERVER_GLOBALS.join(', ');

    const wrapped = [
      `(function(__inputJson, __secretsJson, __emitLog, __hostFetch, __hostKvGet, __hostKvSet, __hostKvIncr, __hostKvDelete, __hostKvList, ${shadowedParams}) {`,
      '  delete this.__inputJson;',
      '  delete this.__secretsJson;',
      '  delete this.__emitLog;',
      '  delete this.__hostFetch;',
      '  delete this.__hostKvGet;',
      '  delete this.__hostKvSet;',
      '  delete this.__hostKvIncr;',
      '  delete this.__hostKvDelete;',
      '  delete this.__hostKvList;',
      '  return (function() {',
      '    "use strict";',
      VM_HELPER_PREAMBLE,
      '    const __parsed = JSON.parse(__inputJson);',
      '    const __secrets = __deepFreeze(JSON.parse(__secretsJson));',
      VM_FETCH_PREAMBLE,
      VM_KV_PREAMBLE,
      '    const __input = {',
      '      formMeta: __deepFreeze(__parsed.formMeta),',
      '      urlParams: __deepFreeze(__parsed.urlParams),',
      '      ctx: Object.freeze({',
      '        secrets: __secrets,',
      '        fetch: __fetch,',
      '        kv: __kv,',
      '        user: __deepFreeze(__parsed.user ?? null),',
      '      }),',
      '    };',
      '    const __result = (function() {',
      '      "use strict";',
      script,
      '      if (typeof onBeforeLoad !== "function") {',
      '        return null;',
      '      }',
      '      return onBeforeLoad(__input);',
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
      '})(__inputJson, __secretsJson, __emitLog, __hostFetch, __hostKvGet, __hostKvSet, __hostKvIncr, __hostKvDelete, __hostKvList);',
    ].join('\n');

    const compiled = new vm.Script(wrapped, { filename: 'onBeforeLoad.js' });
    const rawResult = compiled.runInContext(context, { timeout: timeoutMs });

    let rawJson: unknown;
    if (
      rawResult !== null &&
      (typeof rawResult === 'object' || typeof rawResult === 'function') &&
      typeof (rawResult as PromiseLike<unknown>).then === 'function'
    ) {
      const remaining = Math.max(1, Math.floor(deadline - nowMs()));
      const vmPromise = Promise.resolve(rawResult);
      vmPromise.catch(() => {});

      const timeoutPromise = new Promise<never>((_resolve, reject) => {
        timeoutHandle = setTimeout(() => {
          reject(
            new Error(`onBeforeLoad timed out after ${timeoutMs}ms`)
          );
        }, remaining);
      });

      rawJson = await Promise.race([vmPromise, timeoutPromise]);
    } else {
      rawJson = rawResult;
    }

    const parsed =
      typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
    const durationMs = roundMs(nowMs() - start);
    settled = true;

    const obj =
      parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};

    const initialValues = extractPlainRecord(obj.initialValues);
    const optionsOverrides = extractOptionsOverrides(obj.optionsOverrides);
    const fieldOverrides = extractFieldOverrides(obj.fieldOverrides);
    const meta = extractPlainRecord(obj.meta);

    return {
      ok: true,
      ...(initialValues ? { initialValues } : {}),
      ...(optionsOverrides ? { optionsOverrides } : {}),
      ...(fieldOverrides ? { fieldOverrides } : {}),
      ...(meta ? { meta } : {}),
      logs,
      outboundRequests,
      ...(kvChanges.length > 0 ? { kvChanges } : {}),
      durationMs,
    };
  } catch (err) {
    const durationMs = roundMs(nowMs() - start);
    const errorMessage = formatError(err);
    recordHostErrorLog(errorMessage);
    settled = true;

    return {
      ok: false,
      logs,
      outboundRequests,
      ...(kvChanges.length > 0 ? { kvChanges } : {}),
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
