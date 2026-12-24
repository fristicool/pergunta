import crypto from 'node:crypto';
import dns from 'node:dns';
import net from 'node:net';
import {
  kvDelete,
  kvGet,
  kvIncr,
  kvList,
  kvSet,
} from '@/db/queries';
import type {
  BeforeLoadResult,
  Block,
  FieldUiOverride,
  FormMeta,
  KvChangeLog,
  OutboundRequestLog,
  PaymentProviderName,
  PaymentStatus,
  PublicAuthUser,
  ScriptConfig,
  ScriptLogEntry,
  SelectOption,
  ServerActionResult,
  ServerScriptResult,
  WebhookDeliveryRecord,
} from '@/lib/types';
import { checkEuViesVat } from '@/lib/eu-vies';
import { evaluateExpression } from './expression';
import { executeInQuickJS } from './quickjs-runtime';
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

export type DnsLookupFn = (
  hostname: string
) => Promise<Array<{ address: string; family: number }>>;

export interface ServerScriptOptions {
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  isCustomFetch?: boolean;
  lookupImpl?: DnsLookupFn;
  kvStore?: ServerKvAdapter;
  submissionId?: string | null;
  onWebhookDelivery?: WebhookDeliveryRecorder;
  memoryLimitBytes?: number;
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
  isCustomFetch?: boolean;
  lookupImpl?: DnsLookupFn;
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
const MAX_REDIRECT_HOPS = 3;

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
  'clearTimeout',
  'clearInterval',
  'setImmediate',
  'clearImmediate',
  'queueMicrotask',
  'Function',
  'WebAssembly',
  'Deno',
  'Bun',
  'window',
  'document',
  'XMLHttpRequest',
  'WebSocket',
] as const;

export function createInMemoryKvAdapter(
  seed?: Record<string, unknown>
): SyncServerKvAdapter {
  const store = new Map<string, { value: unknown; updatedAt: string }>();
  if (seed && typeof seed === 'object') {
    const now = new Date().toISOString();
    for (const [key, value] of Object.entries(seed)) {
      store.set(key, { value: safeClone(value), updatedAt: now });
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
      const existing = store.get(key);
      const numeric =
        existing === undefined
          ? 0
          : typeof existing.value === 'number'
            ? existing.value
            : Number(existing.value);
      const current = Number.isFinite(numeric) ? numeric : 0;
      const next = current + safeDelta;
      store.set(key, { value: next, updatedAt: new Date().toISOString() });
      return next;
    },
    delete(key: string): boolean {
      return store.delete(key);
    },
    list(prefix?: string) {
      const out: Array<{ key: string; value: unknown; updatedAt: string }> = [];
      for (const [key, entry] of store.entries()) {
        if (!prefix || key.startsWith(prefix)) {
          out.push({
            key,
            value: safeClone(entry.value),
            updatedAt: entry.updatedAt,
          });
        }
      }
      return out.sort((a, b) => a.key.localeCompare(b.key));
    },
  };
}

export function createKvAdapter(
  formId: string,
  options?: { dryRun?: boolean }
): ServerKvAdapter {
  if (!options?.dryRun) {
    return {
      get: (key: string) => kvGet(formId, key),
      set: async (key: string, value: unknown) => {
        await kvSet(formId, key, value);
      },
      incr: (key: string, delta = 1) => kvIncr(formId, key, delta),
      delete: (key: string) => kvDelete(formId, key),
      list: (prefix?: string) => kvList(formId, prefix),
    };
  }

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

function isPrivateIpv4Octets(a: number, b: number): boolean {
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 10) return true; // 10.0.0.0/8 private
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 private
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 private
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a >= 224) return true; // multicast & reserved
  return false;
}

const MAX_OUTBOUND_RESPONSE_BYTES = 2 * 1024 * 1024; // 2 MB

async function readResponseTextCapped(
  response: Response,
  maxBytes = MAX_OUTBOUND_RESPONSE_BYTES
): Promise<string> {
  if (!response.body) {
    const text = await response.text();
    if (Buffer.byteLength(text, 'utf8') > maxBytes) {
      throw new Error(`Response body exceeded maximum allowed size of ${maxBytes} bytes`);
    }
    return text;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error(`Response body exceeded maximum allowed size of ${maxBytes} bytes`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8').decode(merged);
}

function expandIpv6Groups(raw: string): number[] | null {
  let addr = raw.toLowerCase();
  const lastColon = addr.lastIndexOf(':');
  if (lastColon !== -1 && addr.includes('.')) {
    const v4Part = addr.slice(lastColon + 1);
    const v4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(v4Part);
    if (!v4Match) return null;
    const o = v4Match.slice(1).map(Number);
    if (o.some((n) => n < 0 || n > 255)) return null;
    const g1 = ((o[0]! << 8) | o[1]!).toString(16);
    const g2 = ((o[2]! << 8) | o[3]!).toString(16);
    addr = `${addr.slice(0, lastColon + 1)}${g1}:${g2}`;
  }

  const halves = addr.split('::');
  if (halves.length > 2) return null;

  const parseSide = (part: string): number[] | null => {
    if (!part) return [];
    const tokens = part.split(':');
    const out: number[] = [];
    for (const tok of tokens) {
      if (!/^[0-9a-f]{1,4}$/.test(tok)) return null;
      out.push(parseInt(tok, 16));
    }
    return out;
  };

  if (halves.length === 1) {
    const groups = parseSide(halves[0]!);
    return groups && groups.length === 8 ? groups : null;
  }

  const left = parseSide(halves[0]!);
  const right = parseSide(halves[1]!);
  if (!left || !right) return null;
  const fillCount = 8 - (left.length + right.length);
  if (fillCount < 1) return null;
  return [...left, ...new Array<number>(fillCount).fill(0), ...right];
}

/**
 * Blocks loopback, RFC 1918 private, link-local/metadata, CGNAT, unspecified,
 * multicast, ULA, NAT64, 6to4, Teredo, IPv4-compatible, and IPv4-mapped IPv6 addresses.
 */
export function isPrivateOrLoopbackHost(rawHostname: string): boolean {
  const host = normalizeHostname(rawHostname);
  if (!host) return true;

  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.internal') ||
    host.endsWith('.local')
  ) {
    return true;
  }

  const cleanHost = host.includes('%') ? host.split('%')[0]! : host;

  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(
    cleanHost
  );
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    return isPrivateIpv4Octets(a, b);
  }

  if (cleanHost.includes(':')) {
    const g = expandIpv6Groups(cleanHost);
    if (!g) return true;

    const allZeroFirst5 = g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0;
    const allZeroFirst6 = allZeroFirst5 && g[5] === 0;

    if (allZeroFirst6 && g[6] === 0 && (g[7] === 0 || g[7] === 1)) {
      return true;
    }
    if (allZeroFirst6) {
      return isPrivateIpv4Octets((g[6]! >> 8) & 0xff, g[6]! & 0xff);
    }
    if (allZeroFirst5 && g[5] === 0xffff) {
      return isPrivateIpv4Octets((g[6]! >> 8) & 0xff, g[6]! & 0xff);
    }
    if (g[0] === 0x0064 && g[1] === 0xff9b && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0) {
      return isPrivateIpv4Octets((g[6]! >> 8) & 0xff, g[6]! & 0xff);
    }
    if (g[0] === 0x2002 && isPrivateIpv4Octets((g[1]! >> 8) & 0xff, g[1]! & 0xff)) {
      return true;
    }
    if (g[0] === 0x2001 && g[1] === 0x0000) {
      return true;
    }
    if ((g[0]! & 0xffc0) === 0xfe80) return true;
    if ((g[0]! & 0xfe00) === 0xfc00) return true;
    if ((g[0]! & 0xff00) === 0xff00) return true;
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

function isPrivateFetchAllowedByEnv(): boolean {
  return process.env.PERGUNTA_ALLOW_PRIVATE_FETCH?.toLowerCase() === 'true';
}

export function validateOutboundUrl(
  urlStr: string,
  allowedDomains: string[],
  kind: 'fetch' | 'webhook'
): { ok: true; hostname: string; parsedUrl: URL } | { ok: false; error: string } {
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
    if (!isPrivateFetchAllowedByEnv() || !allowedDomains.includes(hostname)) {
      return {
        ok: false,
        error: `Blocked ${kind} to private or loopback address "${hostname}"`,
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

  return { ok: true, hostname, parsedUrl };
}

async function resolveAndValidateOutboundUrl(
  urlStr: string,
  allowedDomains: string[],
  kind: 'fetch' | 'webhook',
  lookupImpl?: DnsLookupFn,
  isCustomFetch?: boolean
): Promise<
  { ok: true; hostname: string; parsedUrl: URL } | { ok: false; error: string }
> {
  const staticCheck = validateOutboundUrl(urlStr, allowedDomains, kind);
  if (!staticCheck.ok) return staticCheck;

  const { hostname } = staticCheck;
  const allowPrivate =
    isPrivateFetchAllowedByEnv() && allowedDomains.includes(hostname);

  // Skip real DNS lookup only for mocked unit-test fetchers without an explicit lookupImpl
  if (allowPrivate || (isCustomFetch && !lookupImpl)) {
    return staticCheck;
  }

  // Literal IPs already passed isPrivateOrLoopbackHost above
  if (net.isIP(hostname) !== 0) {
    return staticCheck;
  }

  const doLookup =
    lookupImpl ??
    ((h: string) => dns.promises.lookup(h, { all: true, verbatim: true }));

  let records: Array<{ address: string; family: number }>;
  try {
    records = await doLookup(hostname);
  } catch {
    return {
      ok: false,
      error: `Blocked ${kind}: DNS lookup failed for "${hostname}"`,
    };
  }

  if (!Array.isArray(records) || records.length === 0) {
    return {
      ok: false,
      error: `Blocked ${kind}: DNS returned no addresses for "${hostname}"`,
    };
  }

  for (const record of records) {
    if (isPrivateOrLoopbackHost(record.address)) {
      return {
        ok: false,
        error: `Blocked ${kind} to "${hostname}": resolved to private or loopback address "${record.address}"`,
      };
    }
  }

  return staticCheck;
}

async function performSafeFetch(input: {
  url: string;
  init: RequestInit;
  allowedDomains: string[];
  kind: 'fetch' | 'webhook';
  fetchFn: typeof fetch;
  isCustomFetch: boolean;
  lookupImpl?: DnsLookupFn;
}): Promise<{
  response: Response;
  finalUrl: string;
  hostname: string;
}> {
  let currentUrl = input.url;
  let currentMethod = (input.init.method ?? 'GET').toUpperCase();
  let currentBody = input.init.body;
  let currentHeaders: Record<string, string> | undefined = input.init.headers
    ? { ...(input.init.headers as Record<string, string>) }
    : undefined;

  for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop++) {
    const check = await resolveAndValidateOutboundUrl(
      currentUrl,
      input.allowedDomains,
      input.kind,
      input.lookupImpl,
      input.isCustomFetch
    );
    if (!check.ok) {
      throw new Error(check.error);
    }

    const response = await input.fetchFn(currentUrl, {
      ...input.init,
      ...(currentHeaders ? { headers: currentHeaders } : {}),
      method: currentMethod,
      body: currentBody,
      redirect: 'manual',
    });

    const isRedirect =
      response.status >= 300 &&
      response.status < 400 &&
      response.headers?.get('location');
    if (!isRedirect) {
      return { response, finalUrl: currentUrl, hostname: check.hostname };
    }

    if (hop === MAX_REDIRECT_HOPS) {
      throw new Error(
        `Blocked ${input.kind}: exceeded maximum of ${MAX_REDIRECT_HOPS} redirects`
      );
    }

    const prevOrigin = new URL(currentUrl).origin;
    const location = response.headers.get('location')!;
    let nextUrlObj: URL;
    try {
      nextUrlObj = new URL(location, currentUrl);
    } catch {
      throw new Error(`Blocked ${input.kind}: malformed redirect Location header`);
    }
    if (nextUrlObj.origin !== prevOrigin && currentHeaders) {
      for (const hKey of Object.keys(currentHeaders)) {
        const lower = hKey.toLowerCase();
        if (
          lower === 'authorization' ||
          lower === 'cookie' ||
          lower === 'proxy-authorization'
        ) {
          delete currentHeaders[hKey];
        }
      }
    }
    currentUrl = nextUrlObj.toString();
    if (response.status === 303 || ((response.status === 301 || response.status === 302) && currentMethod === 'POST')) {
      currentMethod = 'GET';
      currentBody = undefined;
    }
  }

  throw new Error(`Blocked ${input.kind}: redirect resolution failed`);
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

  const isCustomFetch =
    input.isCustomFetch ??
    (Boolean(input.fetchImpl) && input.fetchImpl !== globalThis.fetch);
  const validation = await resolveAndValidateOutboundUrl(
    input.url,
    allowedDomains,
    'webhook',
    input.lookupImpl,
    isCustomFetch
  );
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
      'X-Pergunta-Signature': signature,
      'X-Pergunta-Timestamp': timestamp,
      'X-Pergunta-Event': 'form.submitted',
    };

    const controller = new AbortController();
    input.activeControllers?.add(controller);
    const reqTimeout = setTimeout(() => controller.abort(), remainingMs);

    try {
      const { response } = await performSafeFetch({
        url: input.url,
        init: {
          method: 'POST',
          headers,
          body: bodyJson,
          signal: controller.signal,
        },
        allowedDomains,
        kind: 'webhook',
        fetchFn,
        lookupImpl: input.lookupImpl,
        isCustomFetch,
      });

      const text = await readResponseTextCapped(response);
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
      if (lastError.startsWith('Blocked webhook')) {
        break;
      }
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

const QJS_HOST_GLOBAL_NAMES = [
  '__hostDone',
  '__hostFail',
  '__emitLog',
  '__hostFetch',
  '__hostKvGet',
  '__hostKvSet',
  '__hostKvIncr',
  '__hostKvDelete',
  '__hostKvList',
  '__hostViesCheck',
  '__hostWebhook',
  '__inputJson',
  '__secretsJson',
  '__actionNameJson',
  '__paramsJson',
];

function wrapWithQjsIsolation(innerLines: string[]): string {
  const shadowedParams = SHADOWED_SERVER_GLOBALS.join(', ');
  const deleteStmt = `for (const __gk of ${JSON.stringify(QJS_HOST_GLOBAL_NAMES)}) { try { delete globalThis[__gk]; } catch {} }`;
  return [
    '(function() {',
    '  "use strict";',
    '  const __hostDoneRef = globalThis.__hostDone;',
    '  const __hostFailRef = globalThis.__hostFail;',
    '  const __emitLogRef = globalThis.__emitLog;',
    '  const __hostFetchRef = globalThis.__hostFetch;',
    '  const __hostKvGetRef = globalThis.__hostKvGet;',
    '  const __hostKvSetRef = globalThis.__hostKvSet;',
    '  const __hostKvIncrRef = globalThis.__hostKvIncr;',
    '  const __hostKvDeleteRef = globalThis.__hostKvDelete;',
    '  const __hostKvListRef = globalThis.__hostKvList;',
    '  const __hostViesCheckRef = globalThis.__hostViesCheck;',
    '  const __hostWebhookRef = globalThis.__hostWebhook;',
    '  const __inputJsonRef = globalThis.__inputJson;',
    '  const __secretsJsonRef = globalThis.__secretsJson;',
    '  const __actionNameJsonRef = globalThis.__actionNameJson;',
    '  const __paramsJsonRef = globalThis.__paramsJson;',
    `  ${deleteStmt}`,
    `  return (function(${shadowedParams}) {`,
    '    "use strict";',
    ...innerLines,
    '  })();',
    '})();',
  ].join('\n');
}

const QJS_HELPER_PREAMBLE = [
  'const __deepFreeze = (obj) => {',
  '  if (obj === null || typeof obj !== "object") return obj;',
  '  Object.freeze(obj);',
  '  for (const key of Object.keys(obj)) {',
  '    __deepFreeze(obj[key]);',
  '  }',
  '  return obj;',
  '};',
  'const __serializeArg = (arg, seen) => {',
  '  if (arg === null || arg === undefined) return null;',
  '  const t = typeof arg;',
  '  if (t === "string" || t === "number" || t === "boolean") return arg;',
  '  if (t === "bigint") return arg.toString() + "n";',
  '  if (t === "symbol") return String(arg);',
  '  if (t === "function") return "[Function" + (arg.name ? ": " + arg.name : "") + "]";',
  '  if (arg instanceof Error) return { name: arg.name, message: arg.message };',
  '  if (arg instanceof Date) return arg.toISOString();',
  '  if (arg instanceof RegExp) return arg.toString();',
  '  if (t === "object") {',
  '    if (seen.has(arg)) return "[Circular]";',
  '    seen.add(arg);',
  '    if (Array.isArray(arg)) return arg.map((item) => __serializeArg(item, seen));',
  '    const out = {};',
  '    for (const key of Object.keys(arg)) {',
  '      out[key] = __serializeArg(arg[key], seen);',
  '    }',
  '    return out;',
  '  }',
  '  return String(arg);',
  '};',
  'const __log = (level, args) => {',
  '  try {',
  '    const serialized = args.map((a) => __serializeArg(a, new WeakSet()));',
  '    __emitLogRef(level, JSON.stringify(serialized));',
  '  } catch {',
  '    __emitLogRef(level, JSON.stringify(args.map((a) => String(a))));',
  '  }',
  '};',
  'const console = Object.freeze({',
  '  log: (...args) => __log("log", args),',
  '  warn: (...args) => __log("warn", args),',
  '  error: (...args) => __log("error", args),',
  '});',
].join('\n');

const QJS_FETCH_PREAMBLE = [
  'const __fetch = async (url, init) => {',
  '  let initJson = "null";',
  '  if (init !== undefined && init !== null) {',
  '    initJson = JSON.stringify({',
  '      method: init.method,',
  '      headers: init.headers,',
  '      body: init.body,',
  '    });',
  '  }',
  '  const payloadJson = await __hostFetchRef(String(url), initJson);',
  '  const p = JSON.parse(payloadJson);',
  '  return Object.freeze({',
  '    ok: Boolean(p.ok),',
  '    status: Number(p.status),',
  '    statusText: String(p.statusText || ""),',
  '    text: () => Promise.resolve(String(p.bodyText || "")),',
  '    json: () => Promise.resolve().then(() => JSON.parse(String(p.bodyText || ""))),',
  '  });',
  '};',
].join('\n');

const QJS_VIES_PREAMBLE = [
  'const __vies = Object.freeze({',
  '  async checkVat(vatNumber, options) {',
  '    const raw = await __hostViesCheckRef(String(vatNumber ?? ""), options ? JSON.stringify(options) : "{}");',
  '    return JSON.parse(raw);',
  '  },',
  '});',
].join('\n');

const QJS_KV_PREAMBLE = [
  'const __kv = Object.freeze({',
  '  get: async (key) => {',
  '    const raw = await __hostKvGetRef(String(key));',
  '    return raw === null || raw === undefined ? undefined : JSON.parse(raw);',
  '  },',
  '  set: async (key, value) => {',
  '    const encoded = JSON.stringify(value === undefined ? null : value);',
  '    await __hostKvSetRef(String(key), encoded === undefined ? "null" : encoded);',
  '  },',
  '  incr: async (key, delta) => {',
  '    const raw = await __hostKvIncrRef(String(key), String(delta === undefined ? 1 : Number(delta)));',
  '    return raw === null || raw === undefined ? 0 : JSON.parse(raw);',
  '  },',
  '  delete: async (key) => {',
  '    const raw = await __hostKvDeleteRef(String(key));',
  '    return raw === null || raw === undefined ? false : Boolean(JSON.parse(raw));',
  '  },',
  '  list: async (prefix) => {',
  '    const raw = await __hostKvListRef(prefix === undefined || prefix === null ? "" : String(prefix));',
  '    return raw === null || raw === undefined ? [] : JSON.parse(raw);',
  '  },',
  '});',
].join('\n');

const QJS_WEBHOOK_PREAMBLE = [
  'const __webhook = async (url, payload, options) => {',
  '  const payloadJson = JSON.stringify(payload === undefined || payload === null ? {} : payload);',
  '  let optionsJson = "null";',
  '  if (options !== undefined && options !== null && typeof options === "object") {',
  '    optionsJson = JSON.stringify({',
  '      secret: options.secret,',
  '      maxRetries: options.maxRetries,',
  '      headers: options.headers,',
  '    });',
  '  }',
  '  const resultJson = await __hostWebhookRef(String(url), payloadJson === undefined ? "{}" : payloadJson, optionsJson);',
  '  return Object.freeze(JSON.parse(resultJson));',
  '};',
].join('\n');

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

function buildSyncEmitLog(
  logs: ScriptLogEntry[],
  hookName: string,
  isSettled: () => boolean
) {
  return (level: string, serializedArgsJson: string): null => {
    if (isSettled()) return null;
    const normalizedLevel: ScriptLogEntry['level'] =
      level === 'warn' || level === 'error' ? level : 'log';
    let args: unknown[];
    try {
      const parsed = JSON.parse(serializedArgsJson);
      args = Array.isArray(parsed) ? parsed : [parsed];
    } catch {
      args = [serializedArgsJson];
    }
    logs.push({
      level: normalizedLevel,
      args,
      timestamp: Date.now(),
      hook: hookName,
    });
    return null;
  };
}

function buildAsyncKvBridges(
  kvStore: ServerKvAdapter,
  kvChanges: KvChangeLog[]
): Record<string, (...args: string[]) => Promise<string | null>> {
  return {
    __hostKvGet: async (rawKey: string) => {
      const key = normalizeKvKey(rawKey);
      const val = await kvStore.get(key);
      return val === undefined ? null : safeJsonStringify(val);
    },
    __hostKvSet: async (rawKey: string, rawValueJson: string) => {
      const key = normalizeKvKey(rawKey);
      const parsed = rawValueJson ? JSON.parse(rawValueJson) : null;
      await kvStore.set(key, parsed);
      kvChanges.push({ op: 'set', key, value: safeClone(parsed) });
      return 'null';
    },
    __hostKvIncr: async (rawKey: string, rawDelta: string) => {
      const key = normalizeKvKey(rawKey);
      const num = Number(rawDelta);
      const delta = Number.isFinite(num) ? num : 1;
      const next = await kvStore.incr(key, delta);
      kvChanges.push({ op: 'incr', key, value: next });
      return safeJsonStringify(next);
    },
    __hostKvDelete: async (rawKey: string) => {
      const key = normalizeKvKey(rawKey);
      const deleted = await kvStore.delete(key);
      kvChanges.push({ op: 'delete', key });
      return safeJsonStringify(Boolean(deleted));
    },
    __hostKvList: async (rawPrefix: string) => {
      const prefix = rawPrefix.length > 0 ? rawPrefix : undefined;
      const entries = await kvStore.list(prefix);
      return safeJsonStringify(entries);
    },
  };
}

function buildAsyncFetchBridge(config: {
  allowedDomains: string[];
  outboundRequests: OutboundRequestLog[];
  activeControllers: Set<AbortController>;
  fetchFn: typeof fetch;
  isCustomFetch: boolean;
  lookupImpl?: DnsLookupFn;
  deadline: number;
  timeoutMs: number;
  isSettled: () => boolean;
}) {
  return async (urlStr: string, rawInitJson: string): Promise<string> => {
    let parsedInit: {
      method?: unknown;
      headers?: unknown;
      body?: unknown;
    } = {};
    if (rawInitJson && rawInitJson !== 'null') {
      try {
        const parsed = JSON.parse(rawInitJson);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          parsedInit = parsed as typeof parsedInit;
        }
      } catch {
        // ignore malformed init
      }
    }

    const method = (
      typeof parsedInit.method === 'string' &&
      parsedInit.method.trim().length > 0
        ? parsedInit.method.trim()
        : 'GET'
    ).toUpperCase();

    const fail = (message: string, reqDuration = 0): never => {
      if (!config.isSettled()) {
        config.outboundRequests.push({
          method,
          url: urlStr,
          ok: false,
          durationMs: roundMs(reqDuration),
          error: message,
        });
      }
      throw new Error(message);
    };

    if (config.isSettled()) {
      return fail(`Script execution timed out after ${config.timeoutMs}ms`);
    }

    const remainingMs = Math.floor(config.deadline - nowMs());
    if (remainingMs <= 0) {
      return fail(`Fetch timed out after ${config.timeoutMs}ms`);
    }

    const reqStart = nowMs();
    const controller = new AbortController();
    config.activeControllers.add(controller);
    const reqTimeout = setTimeout(() => controller.abort(), remainingMs);

    const headers = sanitizeHeaders(parsedInit.headers);
    let body: string | undefined;
    if (parsedInit.body !== undefined && parsedInit.body !== null) {
      body =
        typeof parsedInit.body === 'string'
          ? parsedInit.body
          : safeJsonStringify(parsedInit.body);
    }

    try {
      const { response, hostname } = await performSafeFetch({
        url: urlStr,
        init: {
          method,
          ...(headers ? { headers } : {}),
          ...(body !== undefined ? { body } : {}),
          signal: controller.signal,
        },
        allowedDomains: config.allowedDomains,
        kind: 'fetch',
        fetchFn: config.fetchFn,
        lookupImpl: config.lookupImpl,
        isCustomFetch: config.isCustomFetch,
      });

      const text = await readResponseTextCapped(response);
      const durationMs = roundMs(nowMs() - reqStart);
      if (!config.isSettled()) {
        config.outboundRequests.push({
          method,
          url: urlStr,
          status: response.status,
          ok: response.ok,
          durationMs,
          responsePreview: text.slice(0, MAX_RESPONSE_PREVIEW_CHARS),
        });
      }
      void hostname;
      return JSON.stringify({
        ok: response.ok,
        status: response.status,
        statusText: response.statusText ?? '',
        bodyText: text,
      });
    } catch (err) {
      const durationMs = roundMs(nowMs() - reqStart);
      const msg = controller.signal.aborted
        ? `Fetch timed out after ${config.timeoutMs}ms`
        : formatError(err);
      return fail(msg, durationMs);
    } finally {
      clearTimeout(reqTimeout);
      config.activeControllers.delete(controller);
    }
  };
}

function buildAsyncWebhookBridge(config: {
  formId: string;
  submissionId?: string | null;
  allowedDomains: string[];
  defaultSecret: string;
  outboundRequests: OutboundRequestLog[];
  webhookDeliveries: WebhookDeliveryRecord[];
  onWebhookDelivery?: WebhookDeliveryRecorder;
  activeControllers: Set<AbortController>;
  fetchFn: typeof fetch;
  isCustomFetch: boolean;
  lookupImpl?: DnsLookupFn;
  deadline: number;
  timeoutMs: number;
  isSettled: () => boolean;
}) {
  return async (
    urlStr: string,
    rawPayloadJson: string,
    rawOptionsJson: string
  ): Promise<string> => {
    if (config.isSettled()) {
      throw new Error(`Script execution timed out after ${config.timeoutMs}ms`);
    }

    let payloadObj: Record<string, unknown> = {};
    if (rawPayloadJson) {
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
    if (rawOptionsJson && rawOptionsJson !== 'null') {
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
        : config.defaultSecret;

    const remainingMs = Math.max(1, Math.floor(config.deadline - nowMs()));

    const outcome = await deliverSignedWebhook({
      formId: config.formId,
      submissionId: config.submissionId ?? null,
      url: urlStr,
      payload: payloadObj,
      secret: signingSecret,
      maxRetries: parsedOpts.maxRetries,
      headers: parsedOpts.headers,
      allowedDomains: config.allowedDomains,
      fetchImpl: config.fetchFn,
      isCustomFetch: config.isCustomFetch,
      lookupImpl: config.lookupImpl,
      timeoutMs: remainingMs,
      activeControllers: config.activeControllers,
    });

    if (!config.isSettled()) {
      config.outboundRequests.push(outcome.outboundRequest);
      const stored: WebhookDeliveryRecord = config.onWebhookDelivery
        ? config.onWebhookDelivery(outcome.record)
        : {
            ...outcome.record,
            id: crypto.randomUUID(),
            createdAt: new Date().toISOString(),
          };
      config.webhookDeliveries.push(stored);

      if (outcome.blocked) {
        throw new Error(outcome.record.error || 'Webhook blocked');
      }

      return JSON.stringify({
        id: stored.id,
        ok: stored.ok,
        status: stored.statusCode,
        statusCode: stored.statusCode,
        attempts: stored.attempts,
        durationMs: stored.durationMs,
        signature: stored.signature,
        responsePreview: stored.responsePreview,
        error: stored.error,
      });
    }

    throw new Error(`Script execution timed out after ${config.timeoutMs}ms`);
  };
}

function buildAsyncViesBridge(config: {
  outboundRequests: OutboundRequestLog[];
  activeControllers: Set<AbortController>;
  fetchFn: typeof fetch;
  deadline: number;
  timeoutMs: number;
  isSettled: () => boolean;
}) {
  return async (vat: string, optsJson: string): Promise<string> => {
    if (config.isSettled()) {
      throw new Error(`Script execution timed out after ${config.timeoutMs}ms`);
    }
    const remainingMs = Math.floor(config.deadline - nowMs());
    if (remainingMs <= 0) {
      throw new Error(`Script execution timed out after ${config.timeoutMs}ms`);
    }

    let sellerCountry: string | undefined;
    try {
      const parsed = JSON.parse(optsJson || '{}') as { sellerCountry?: string };
      if (typeof parsed.sellerCountry === 'string') {
        sellerCountry = parsed.sellerCountry;
      }
    } catch {
      // ignore
    }

    const reqStart = nowMs();
    const controller = new AbortController();
    config.activeControllers.add(controller);
    const timer = setTimeout(() => controller.abort(), remainingMs);
    const abortAwareFetch: typeof fetch = (input, init) =>
      config.fetchFn(input, { ...init, signal: controller.signal });

    try {
      const res = await checkEuViesVat(vat, {
        sellerCountry,
        fetchImpl: abortAwareFetch,
        timeoutMs: remainingMs,
      });
      const durationMs = roundMs(nowMs() - reqStart);
      if (!config.isSettled()) {
        config.outboundRequests.push({
          method: 'POST',
          url: 'https://ec.europa.eu/taxation_customs/vies/rest-api/check-vat-number',
          status: res.ok ? 200 : undefined,
          ok: res.ok,
          durationMs,
          responsePreview: safeJsonStringify(res).slice(0, MAX_RESPONSE_PREVIEW_CHARS),
          ...(res.error ? { error: res.error } : {}),
        });
      }
      return safeJsonStringify(res);
    } finally {
      clearTimeout(timer);
      config.activeControllers.delete(controller);
    }
  };
}

function buildSettlementTrailer(invocationExpr: string): string {
  return [
    '(async () => {',
    '  try {',
    `    const __res = await (${invocationExpr});`,
    '    const __json = JSON.stringify(__res === undefined ? null : __res);',
    '    __hostDoneRef(__json === undefined ? "null" : __json);',
    '  } catch (__err) {',
    '    const __msg = __err && __err.name && __err.message && __err.name !== "Error" ? __err.name + ": " + __err.message : String(__err && __err.message ? __err.message : __err);',
    '    __hostFailRef(__msg);',
    '  }',
    '})();',
  ].join('\n');
}

/**
 * Executes a server onSubmit script inside an isolated QuickJS-NG WebAssembly runtime.
 * Kept exported as `runServerScript` for backwards compatibility with existing tests.
 */
export async function runServerScript(
  script: string,
  input: ServerScriptInput,
  options?: ServerScriptOptions
): Promise<ServerScriptResult> {
  return await runServerScriptAsync(script, input, options);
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
  const isCustomFetch = Boolean(options?.fetchImpl) && options?.fetchImpl !== globalThis.fetch;
  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  const kvStore = options?.kvStore ?? createInMemoryKvAdapter();

  try {
    const code = wrapWithQjsIsolation([
      QJS_HELPER_PREAMBLE,
      QJS_FETCH_PREAMBLE,
      QJS_KV_PREAMBLE,
      QJS_VIES_PREAMBLE,
      QJS_WEBHOOK_PREAMBLE,
      '  const __parsed = JSON.parse(__inputJsonRef);',
      '  const __secrets = __deepFreeze(JSON.parse(__secretsJsonRef));',
      '  const __input = {',
      '    values: __deepFreeze(__parsed.values),',
      '    formMeta: __deepFreeze(__parsed.formMeta),',
      '    ctx: Object.freeze({',
      '      secrets: __secrets,',
      '      fetch: __fetch,',
      '      kv: __kv,',
      '      vies: __vies,',
      '      webhook: __webhook,',
      '      user: __deepFreeze(__parsed.user ?? null),',
      '    }),',
      '  };',
      buildSettlementTrailer(
        [
          '(function() {',
          '  "use strict";',
          script,
          '  if (typeof onSubmit !== "function") {',
          '    throw new Error("Server script must define an onSubmit({ values, formMeta, ctx }) function");',
          '  }',
          '  return onSubmit(__input);',
          '})()',
        ].join('\n')
      ),
    ]);

    const rawJson = await executeInQuickJS({
      code,
      filename: 'onSubmit.js',
      timeoutMs,
      memoryLimitBytes: options?.memoryLimitBytes,
      globals: {
        __inputJson: safeJsonStringify({
          values: safeClone(input.values ?? {}),
          formMeta: safeClone(input.formMeta),
          user: sanitizeAuthUser(input.user),
        }),
        __secretsJson: safeJsonStringify(secrets),
      },
      syncFns: {
        __emitLog: buildSyncEmitLog(logs, 'onSubmit', () => settled),
      },
      asyncFns: {
        __hostFetch: buildAsyncFetchBridge({
          allowedDomains,
          outboundRequests,
          activeControllers,
          fetchFn,
          isCustomFetch,
          lookupImpl: options?.lookupImpl,
          deadline,
          timeoutMs,
          isSettled: () => settled,
        }),
        ...buildAsyncKvBridges(kvStore, kvChanges),
        __hostViesCheck: buildAsyncViesBridge({
          outboundRequests,
          activeControllers,
          fetchFn,
          deadline,
          timeoutMs,
          isSettled: () => settled,
        }),
        __hostWebhook: buildAsyncWebhookBridge({
          formId: input.formMeta.id,
          submissionId: options?.submissionId ?? null,
          allowedDomains,
          defaultSecret: secrets.WEBHOOK_SECRET ?? '',
          outboundRequests,
          webhookDeliveries,
          onWebhookDelivery: options?.onWebhookDelivery,
          activeControllers,
          fetchFn,
          isCustomFetch,
          lookupImpl: options?.lookupImpl,
          deadline,
          timeoutMs,
          isSettled: () => settled,
        }),
      },
      onAbort: () => {
        for (const controller of activeControllers) {
          controller.abort();
        }
      },
    });

    const parsedOutput = JSON.parse(rawJson);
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
    return {
      ok: false,
      action: actionName,
      data: null,
      logs,
      outboundRequests,
      kvChanges,
      webhookDeliveries,
      durationMs: 0,
      error: `Server action "${actionName}" is not defined in onSubmit.js`,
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
  const isCustomFetch = Boolean(options?.fetchImpl) && options?.fetchImpl !== globalThis.fetch;
  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  const kvStore = options?.kvStore ?? createInMemoryKvAdapter();

  try {
    const canCheckFallbackFn = /^[a-zA-Z0-9_$]+$/.test(actionName);
    const fallbackResolverLine = canCheckFallbackFn
      ? `  if (!__found && typeof action_${actionName} === "function") { __found = true; __invoke = () => action_${actionName}(__params, __ctx); }`
      : '';

    const code = wrapWithQjsIsolation([
      QJS_HELPER_PREAMBLE,
      QJS_FETCH_PREAMBLE,
      QJS_KV_PREAMBLE,
      QJS_VIES_PREAMBLE,
      QJS_WEBHOOK_PREAMBLE,
      '  const __actionName = JSON.parse(__actionNameJsonRef);',
      '  const __params = JSON.parse(__paramsJsonRef);',
      '  const __parsed = JSON.parse(__inputJsonRef);',
      '  const __secrets = __deepFreeze(JSON.parse(__secretsJsonRef));',
      '  const __ctx = Object.freeze({',
      '    values: __deepFreeze(__parsed.values),',
      '    formMeta: __deepFreeze(__parsed.formMeta),',
      '    secrets: __secrets,',
      '    fetch: __fetch,',
      '    kv: __kv,',
      '    vies: __vies,',
      '    webhook: __webhook,',
      '    user: __deepFreeze(__parsed.user ?? null),',
      '  });',
      buildSettlementTrailer(
        [
          '(function() {',
          '  "use strict";',
          script,
          '  let __found = false;',
          '  let __invoke = null;',
          '  if (typeof actions === "object" && actions !== null && Object.prototype.hasOwnProperty.call(actions, __actionName) && typeof actions[__actionName] === "function") {',
          '    __found = true;',
          '    __invoke = () => actions[__actionName](__params, __ctx);',
          '  }',
          fallbackResolverLine,
          '  if (!__found || typeof __invoke !== "function") {',
          '    throw new Error(\'Server action "\' + __actionName + \'" is not defined in onSubmit.js\');',
          '  }',
          '  return __invoke();',
          '})()',
        ].join('\n')
      ),
    ]);

    const rawJson = await executeInQuickJS({
      code,
      filename: 'onSubmit.js',
      timeoutMs,
      memoryLimitBytes: options?.memoryLimitBytes,
      globals: {
        __actionNameJson: safeJsonStringify(actionName),
        __paramsJson: safeJsonStringify(safeClone(input.params ?? {})),
        __inputJson: safeJsonStringify({
          values: safeClone(input.values ?? {}),
          formMeta: safeClone(input.formMeta),
          user: sanitizeAuthUser(input.user),
        }),
        __secretsJson: safeJsonStringify(secrets),
      },
      syncFns: {
        __emitLog: buildSyncEmitLog(logs, hookLabel, () => settled),
      },
      asyncFns: {
        __hostFetch: buildAsyncFetchBridge({
          allowedDomains,
          outboundRequests,
          activeControllers,
          fetchFn,
          isCustomFetch,
          lookupImpl: options?.lookupImpl,
          deadline,
          timeoutMs,
          isSettled: () => settled,
        }),
        ...buildAsyncKvBridges(kvStore, kvChanges),
        __hostViesCheck: buildAsyncViesBridge({
          outboundRequests,
          activeControllers,
          fetchFn,
          deadline,
          timeoutMs,
          isSettled: () => settled,
        }),
        __hostWebhook: buildAsyncWebhookBridge({
          formId: input.formMeta.id,
          submissionId: options?.submissionId ?? null,
          allowedDomains,
          defaultSecret: secrets.WEBHOOK_SECRET ?? '',
          outboundRequests,
          webhookDeliveries,
          onWebhookDelivery: options?.onWebhookDelivery,
          activeControllers,
          fetchFn,
          isCustomFetch,
          lookupImpl: options?.lookupImpl,
          deadline,
          timeoutMs,
          isSettled: () => settled,
        }),
      },
      onAbort: () => {
        for (const controller of activeControllers) {
          controller.abort();
        }
      },
    });

    const data = JSON.parse(rawJson);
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
  const isCustomFetch = Boolean(options?.fetchImpl) && options?.fetchImpl !== globalThis.fetch;
  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  const kvStore = options?.kvStore ?? createInMemoryKvAdapter();

  try {
    const code = wrapWithQjsIsolation([
      QJS_HELPER_PREAMBLE,
      QJS_FETCH_PREAMBLE,
      QJS_KV_PREAMBLE,
      QJS_VIES_PREAMBLE,
      '  const __parsed = JSON.parse(__inputJsonRef);',
      '  const __secrets = __deepFreeze(JSON.parse(__secretsJsonRef));',
      '  const __input = {',
      '    formMeta: __deepFreeze(__parsed.formMeta),',
      '    urlParams: __deepFreeze(__parsed.urlParams),',
      '    ctx: Object.freeze({',
      '      secrets: __secrets,',
      '      fetch: __fetch,',
      '      kv: __kv,',
      '      vies: __vies,',
      '      user: __deepFreeze(__parsed.user ?? null),',
      '    }),',
      '  };',
      buildSettlementTrailer(
        [
          '(function() {',
          '  "use strict";',
          script,
          '  if (typeof onBeforeLoad !== "function") {',
          '    return null;',
          '  }',
          '  return onBeforeLoad(__input);',
          '})()',
        ].join('\n')
      ),
    ]);

    const rawJson = await executeInQuickJS({
      code,
      filename: 'onBeforeLoad.js',
      timeoutMs,
      memoryLimitBytes: options?.memoryLimitBytes,
      globals: {
        __inputJson: safeJsonStringify({
          formMeta: safeClone(input.formMeta),
          urlParams: safeClone(input.urlParams ?? {}),
          user: sanitizeAuthUser(input.user),
        }),
        __secretsJson: safeJsonStringify(secrets),
      },
      syncFns: {
        __emitLog: buildSyncEmitLog(logs, 'onBeforeLoad', () => settled),
      },
      asyncFns: {
        __hostFetch: buildAsyncFetchBridge({
          allowedDomains,
          outboundRequests,
          activeControllers,
          fetchFn,
          isCustomFetch,
          lookupImpl: options?.lookupImpl,
          deadline,
          timeoutMs,
          isSettled: () => settled,
        }),
        ...buildAsyncKvBridges(kvStore, kvChanges),
        __hostViesCheck: buildAsyncViesBridge({
          outboundRequests,
          activeControllers,
          fetchFn,
          deadline,
          timeoutMs,
          isSettled: () => settled,
        }),
      },
      onAbort: () => {
        for (const controller of activeControllers) {
          controller.abort();
        }
      },
    });

    const parsed = JSON.parse(rawJson);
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
    for (const controller of activeControllers) {
      controller.abort();
    }
    activeControllers.clear();
  }
}

export interface BeforePayResult {
  ok: boolean;
  found: boolean;
  amountCents?: number;
  currency?: string;
  description?: string;
  metadata?: Record<string, string>;
  reserveKv?: { key: string; quantity: number };
  logs: ScriptLogEntry[];
  outboundRequests: OutboundRequestLog[];
  kvChanges?: KvChangeLog[];
  durationMs: number;
  error?: string;
}

export interface PaymentSucceededResult {
  ok: boolean;
  found: boolean;
  output: Record<string, unknown> | null;
  logs: ScriptLogEntry[];
  outboundRequests: OutboundRequestLog[];
  kvChanges?: KvChangeLog[];
  webhookDeliveries?: WebhookDeliveryRecord[];
  durationMs: number;
  error?: string;
}

const ZERO_DECIMAL_CURRENCIES = new Set([
  'JPY',
  'ISK',
  'KRW',
  'VND',
  'CLP',
  'PYG',
  'UGX',
]);

export function computeServerAuthoritativeAmountCents(
  block: Pick<Block, 'amountExpression'>,
  values: Record<string, unknown>,
  currency = 'EUR'
): number | null {
  const expr = block.amountExpression?.trim();
  if (!expr) return null;
  const evaluated = evaluateExpression(expr, values);
  if (evaluated.error) return null;
  const num = Number(evaluated.value);
  if (!Number.isFinite(num) || num <= 0) return null;
  if (ZERO_DECIMAL_CURRENCIES.has(currency.toUpperCase())) {
    return Math.round(num);
  }
  return Math.round(num * 100);
}

export async function runBeforePayAsync(
  script: string,
  input: {
    values: Record<string, unknown>;
    formMeta: FormMeta;
    scriptConfig?: ScriptConfig;
    user?: PublicAuthUser | null;
  },
  options?: ServerScriptOptions
): Promise<BeforePayResult> {
  const start = nowMs();
  const logs: ScriptLogEntry[] = [];
  const outboundRequests: OutboundRequestLog[] = [];
  const kvChanges: KvChangeLog[] = [];

  if (!script || script.trim().length === 0 || !/\bonBeforePay\b/.test(script)) {
    return {
      ok: true,
      found: false,
      logs,
      outboundRequests,
      durationMs: roundMs(nowMs() - start),
    };
  }

  const unsafeReason = detectUnsafePattern(script);
  if (unsafeReason) {
    return {
      ok: false,
      found: true,
      logs,
      outboundRequests,
      durationMs: roundMs(nowMs() - start),
      error: `Blocked unsafe pattern in server script: ${unsafeReason}`,
    };
  }

  const timeoutMs =
    typeof options?.timeoutMs === 'number' && options.timeoutMs > 0
      ? options.timeoutMs
      : DEFAULT_ACTION_TIMEOUT_MS;
  const deadline = start + timeoutMs;
  const activeControllers = new Set<AbortController>();
  let settled = false;

  const allowedDomains = normalizeAllowedDomains(
    input.scriptConfig?.allowedDomains
  );
  const secrets = sanitizeSecrets(input.scriptConfig?.secrets);
  const isCustomFetch = Boolean(options?.fetchImpl) && options?.fetchImpl !== globalThis.fetch;
  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  const kvStore = options?.kvStore ?? createInMemoryKvAdapter();

  try {
    const code = wrapWithQjsIsolation([
      QJS_HELPER_PREAMBLE,
      QJS_FETCH_PREAMBLE,
      QJS_KV_PREAMBLE,
      QJS_VIES_PREAMBLE,
      '  const __parsed = JSON.parse(__inputJsonRef);',
      '  const __secrets = __deepFreeze(JSON.parse(__secretsJsonRef));',
      '  const __input = {',
      '    values: __deepFreeze(__parsed.values),',
      '    formMeta: __deepFreeze(__parsed.formMeta),',
      '    ctx: Object.freeze({',
      '      secrets: __secrets,',
      '      fetch: __fetch,',
      '      kv: __kv,',
      '      vies: __vies,',
      '      user: __deepFreeze(__parsed.user ?? null),',
      '    }),',
      '  };',
      buildSettlementTrailer(
        [
          '(function() {',
          '  "use strict";',
          script,
          '  if (typeof onBeforePay !== "function") {',
          '    return { __missing: true };',
          '  }',
          '  return onBeforePay(__input);',
          '})()',
        ].join('\n')
      ),
    ]);

    const rawJson = await executeInQuickJS({
      code,
      filename: 'onBeforePay.js',
      timeoutMs,
      memoryLimitBytes: options?.memoryLimitBytes,
      globals: {
        __inputJson: safeJsonStringify({
          values: safeClone(input.values),
          formMeta: safeClone(input.formMeta),
          user: sanitizeAuthUser(input.user),
        }),
        __secretsJson: safeJsonStringify(secrets),
      },
      syncFns: {
        __emitLog: buildSyncEmitLog(logs, 'onBeforePay', () => settled),
      },
      asyncFns: {
        __hostFetch: buildAsyncFetchBridge({
          allowedDomains,
          outboundRequests,
          activeControllers,
          fetchFn,
          isCustomFetch,
          lookupImpl: options?.lookupImpl,
          deadline,
          timeoutMs,
          isSettled: () => settled,
        }),
        ...buildAsyncKvBridges(kvStore, kvChanges),
        __hostViesCheck: buildAsyncViesBridge({
          outboundRequests,
          activeControllers,
          fetchFn,
          deadline,
          timeoutMs,
          isSettled: () => settled,
        }),
      },
      onAbort: () => {
        for (const controller of activeControllers) {
          controller.abort();
        }
      },
    });

    const parsed = JSON.parse(rawJson);
    const durationMs = roundMs(nowMs() - start);
    settled = true;

    if (
      parsed &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed) &&
      (parsed as Record<string, unknown>).__missing === true
    ) {
      return {
        ok: true,
        found: false,
        logs,
        outboundRequests,
        ...(kvChanges.length > 0 ? { kvChanges } : {}),
        durationMs,
      };
    }

    const obj =
      parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};

    const amountCents =
      typeof obj.amountCents === 'number' && Number.isFinite(obj.amountCents)
        ? Math.round(obj.amountCents)
        : typeof obj.amount === 'number' && Number.isFinite(obj.amount)
          ? Math.round(obj.amount * 100)
          : undefined;

    const currency =
      typeof obj.currency === 'string' && obj.currency.trim().length === 3
        ? obj.currency.trim().toUpperCase()
        : undefined;

    const description =
      typeof obj.description === 'string' && obj.description.trim()
        ? obj.description.trim().slice(0, 200)
        : undefined;

    let metadata: Record<string, string> | undefined;
    if (obj.metadata && typeof obj.metadata === 'object' && !Array.isArray(obj.metadata)) {
      metadata = {};
      for (const [k, v] of Object.entries(obj.metadata as Record<string, unknown>)) {
        if (!isDangerousKey(k) && v !== undefined && v !== null) {
          metadata[k] = String(v).slice(0, 200);
        }
      }
    }

    let reserveKv: { key: string; quantity: number } | undefined;
    if (obj.reserveKv && typeof obj.reserveKv === 'object' && !Array.isArray(obj.reserveKv)) {
      const r = obj.reserveKv as Record<string, unknown>;
      const key = typeof r.key === 'string' ? r.key.trim() : '';
      const qty = typeof r.quantity === 'number' && Number.isFinite(r.quantity) ? Math.floor(r.quantity) : 1;
      if (key && qty > 0) {
        reserveKv = { key: key.slice(0, MAX_KV_KEY_LENGTH), quantity: qty };
      }
    }

    return {
      ok: true,
      found: true,
      ...(amountCents !== undefined ? { amountCents } : {}),
      ...(currency ? { currency } : {}),
      ...(description ? { description } : {}),
      ...(metadata ? { metadata } : {}),
      ...(reserveKv ? { reserveKv } : {}),
      logs,
      outboundRequests,
      ...(kvChanges.length > 0 ? { kvChanges } : {}),
      durationMs,
    };
  } catch (err) {
    const durationMs = roundMs(nowMs() - start);
    const errorMessage = formatError(err);
    settled = true;
    logs.push({
      level: 'error',
      args: [errorMessage],
      timestamp: Date.now(),
      hook: 'onBeforePay',
    });
    return {
      ok: false,
      found: true,
      logs,
      outboundRequests,
      ...(kvChanges.length > 0 ? { kvChanges } : {}),
      durationMs,
      error: errorMessage,
    };
  } finally {
    settled = true;
    for (const controller of activeControllers) {
      controller.abort();
    }
    activeControllers.clear();
  }
}

export async function runPaymentSucceededAsync(
  script: string,
  input: {
    values: Record<string, unknown>;
    submissionId: string;
    payment: {
      provider: PaymentProviderName;
      externalId: string;
      status: PaymentStatus;
      amountCents: number;
      currency: string;
    };
    formMeta: FormMeta;
    scriptConfig?: ScriptConfig;
    user?: PublicAuthUser | null;
  },
  options?: ServerScriptOptions
): Promise<PaymentSucceededResult> {
  const start = nowMs();
  const logs: ScriptLogEntry[] = [];
  const outboundRequests: OutboundRequestLog[] = [];
  const kvChanges: KvChangeLog[] = [];
  const webhookDeliveries: WebhookDeliveryRecord[] = [];

  if (
    !script ||
    script.trim().length === 0 ||
    !/\bonPaymentSucceeded\b/.test(script)
  ) {
    return {
      ok: true,
      found: false,
      output: null,
      logs,
      outboundRequests,
      durationMs: roundMs(nowMs() - start),
    };
  }

  const unsafeReason = detectUnsafePattern(script);
  if (unsafeReason) {
    return {
      ok: false,
      found: true,
      output: null,
      logs,
      outboundRequests,
      durationMs: roundMs(nowMs() - start),
      error: `Blocked unsafe pattern in server script: ${unsafeReason}`,
    };
  }

  const timeoutMs =
    typeof options?.timeoutMs === 'number' && options.timeoutMs > 0
      ? options.timeoutMs
      : DEFAULT_ACTION_TIMEOUT_MS;
  const deadline = start + timeoutMs;
  const activeControllers = new Set<AbortController>();
  let settled = false;

  const allowedDomains = normalizeAllowedDomains(
    input.scriptConfig?.allowedDomains
  );
  const secrets = sanitizeSecrets(input.scriptConfig?.secrets);
  const isCustomFetch = Boolean(options?.fetchImpl) && options?.fetchImpl !== globalThis.fetch;
  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  const kvStore = options?.kvStore ?? createInMemoryKvAdapter();

  try {
    const code = wrapWithQjsIsolation([
      QJS_HELPER_PREAMBLE,
      QJS_FETCH_PREAMBLE,
      QJS_KV_PREAMBLE,
      QJS_VIES_PREAMBLE,
      QJS_WEBHOOK_PREAMBLE,
      '  const __parsed = JSON.parse(__inputJsonRef);',
      '  const __secrets = __deepFreeze(JSON.parse(__secretsJsonRef));',
      '  const __input = {',
      '    values: __deepFreeze(__parsed.values),',
      '    submissionId: __parsed.submissionId,',
      '    payment: __deepFreeze(__parsed.payment),',
      '    formMeta: __deepFreeze(__parsed.formMeta),',
      '    ctx: Object.freeze({',
      '      secrets: __secrets,',
      '      fetch: __fetch,',
      '      kv: __kv,',
      '      vies: __vies,',
      '      webhook: __webhook,',
      '      user: __deepFreeze(__parsed.user ?? null),',
      '    }),',
      '  };',
      buildSettlementTrailer(
        [
          '(function() {',
          '  "use strict";',
          script,
          '  if (typeof onPaymentSucceeded !== "function") {',
          '    return { __missing: true };',
          '  }',
          '  return onPaymentSucceeded(__input);',
          '})()',
        ].join('\n')
      ),
    ]);

    const rawJson = await executeInQuickJS({
      code,
      filename: 'onPaymentSucceeded.js',
      timeoutMs,
      memoryLimitBytes: options?.memoryLimitBytes,
      globals: {
        __inputJson: safeJsonStringify({
          values: safeClone(input.values),
          submissionId: input.submissionId,
          payment: safeClone(input.payment),
          formMeta: safeClone(input.formMeta),
          user: sanitizeAuthUser(input.user),
        }),
        __secretsJson: safeJsonStringify(secrets),
      },
      syncFns: {
        __emitLog: buildSyncEmitLog(logs, 'onPaymentSucceeded', () => settled),
      },
      asyncFns: {
        __hostFetch: buildAsyncFetchBridge({
          allowedDomains,
          outboundRequests,
          activeControllers,
          fetchFn,
          isCustomFetch,
          lookupImpl: options?.lookupImpl,
          deadline,
          timeoutMs,
          isSettled: () => settled,
        }),
        ...buildAsyncKvBridges(kvStore, kvChanges),
        __hostViesCheck: buildAsyncViesBridge({
          outboundRequests,
          activeControllers,
          fetchFn,
          deadline,
          timeoutMs,
          isSettled: () => settled,
        }),
        __hostWebhook: buildAsyncWebhookBridge({
          formId: input.formMeta.id,
          submissionId: input.submissionId,
          allowedDomains,
          defaultSecret: secrets.WEBHOOK_SECRET ?? '',
          outboundRequests,
          webhookDeliveries,
          onWebhookDelivery: options?.onWebhookDelivery,
          activeControllers,
          fetchFn,
          isCustomFetch,
          lookupImpl: options?.lookupImpl,
          deadline,
          timeoutMs,
          isSettled: () => settled,
        }),
      },
      onAbort: () => {
        for (const controller of activeControllers) {
          controller.abort();
        }
      },
    });

    const parsed = JSON.parse(rawJson);
    const durationMs = roundMs(nowMs() - start);
    settled = true;

    if (
      parsed &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed) &&
      (parsed as Record<string, unknown>).__missing === true
    ) {
      return {
        ok: true,
        found: false,
        output: null,
        logs,
        outboundRequests,
        ...(kvChanges.length > 0 ? { kvChanges } : {}),
        ...(webhookDeliveries.length > 0 ? { webhookDeliveries } : {}),
        durationMs,
      };
    }

    const output =
      parsed === null || parsed === undefined
        ? null
        : typeof parsed === 'object' && !Array.isArray(parsed)
          ? (parsed as Record<string, unknown>)
          : { value: parsed };

    return {
      ok: true,
      found: true,
      output,
      logs,
      outboundRequests,
      ...(kvChanges.length > 0 ? { kvChanges } : {}),
      ...(webhookDeliveries.length > 0 ? { webhookDeliveries } : {}),
      durationMs,
    };
  } catch (err) {
    const durationMs = roundMs(nowMs() - start);
    const errorMessage = formatError(err);
    settled = true;
    logs.push({
      level: 'error',
      args: [errorMessage],
      timestamp: Date.now(),
      hook: 'onPaymentSucceeded',
    });
    return {
      ok: false,
      found: true,
      output: null,
      logs,
      outboundRequests,
      ...(kvChanges.length > 0 ? { kvChanges } : {}),
      ...(webhookDeliveries.length > 0 ? { webhookDeliveries } : {}),
      durationMs,
      error: errorMessage,
    };
  } finally {
    settled = true;
    for (const controller of activeControllers) {
      controller.abort();
    }
    activeControllers.clear();
  }
}
