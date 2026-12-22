import { NextResponse } from 'next/server';

interface RateLimitBucketEntry {
  timestamps: number[];
  windowMs: number;
  lastSeen: number;
}

export interface RateLimitOptions {
  limit: number;
  windowMs: number;
  forceInTest?: boolean;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfterSec: number;
}

const MAX_STORE_ENTRIES = 10_000;

const globalForRateLimit = globalThis as typeof globalThis & {
  __perguntaRateLimitStore?: Map<string, RateLimitBucketEntry>;
};

function getStore(): Map<string, RateLimitBucketEntry> {
  if (!globalForRateLimit.__perguntaRateLimitStore) {
    globalForRateLimit.__perguntaRateLimitStore = new Map();
  }
  return globalForRateLimit.__perguntaRateLimitStore;
}

export function clearRateLimitStore(): void {
  getStore().clear();
}

export function extractClientIp(request: Request): string {
  const trustProxy = process.env.TRUST_PROXY?.toLowerCase() !== 'false';
  if (!trustProxy) {
    return 'unknown';
  }

  const trustCf = process.env.TRUST_CLOUDFLARE_IP?.toLowerCase() !== 'false';
  if (trustCf) {
    const cfIp = request.headers.get('cf-connecting-ip')?.trim();
    if (cfIp) return cfIp;
  }

  const forwardedFor = request.headers.get('x-forwarded-for');
  if (forwardedFor) {
    const hops = forwardedFor
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    // Prefer the rightmost non-private hop to avoid spoofed leftmost client headers
    for (let i = hops.length - 1; i >= 0; i -= 1) {
      const hop = hops[i]!;
      const isPrivate =
        hop.startsWith('10.') ||
        hop.startsWith('127.') ||
        hop.startsWith('192.168.') ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(hop) ||
        hop === '::1';
      if (!isPrivate) return hop;
    }
    if (hops[0]) return hops[0];
  }

  const realIp = request.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;

  return 'unknown';
}

function pruneStore(store: Map<string, RateLimitBucketEntry>, now: number): void {
  if (store.size < MAX_STORE_ENTRIES) return;

  for (const [key, entry] of store.entries()) {
    if (now - entry.lastSeen > entry.windowMs) {
      store.delete(key);
    }
  }

  if (store.size >= MAX_STORE_ENTRIES) {
    const oldest = [...store.entries()].sort((a, b) => a[1].lastSeen - b[1].lastSeen);
    const toRemove = Math.ceil(store.size * 0.25);
    for (let i = 0; i < toRemove && i < oldest.length; i += 1) {
      store.delete(oldest[i]![0]);
    }
  }
}

export function checkRateLimit(
  request: Request,
  bucket: string,
  options: RateLimitOptions
): RateLimitResult {
  const now = Date.now();
  const isTest =
    process.env.VITEST === 'true' || process.env.NODE_ENV === 'test';

  if (isTest && !options.forceInTest) {
    return {
      allowed: true,
      limit: options.limit,
      remaining: options.limit,
      resetAt: now + options.windowMs,
      retryAfterSec: 0,
    };
  }

  const store = getStore();
  pruneStore(store, now);

  const ip = extractClientIp(request);
  const storeKey = `${bucket}:${ip}`;
  const cutoff = now - options.windowMs;
  const existing = store.get(storeKey);
  const validTimestamps = existing
    ? existing.timestamps.filter((ts) => ts > cutoff)
    : [];

  if (validTimestamps.length >= options.limit) {
    const oldestValid = validTimestamps[0] ?? now;
    const resetAt = oldestValid + options.windowMs;
    const retryAfterSec = Math.max(1, Math.ceil((resetAt - now) / 1000));
    store.set(storeKey, {
      timestamps: validTimestamps,
      windowMs: options.windowMs,
      lastSeen: now,
    });
    return {
      allowed: false,
      limit: options.limit,
      remaining: 0,
      resetAt,
      retryAfterSec,
    };
  }

  validTimestamps.push(now);
  store.set(storeKey, {
    timestamps: validTimestamps,
    windowMs: options.windowMs,
    lastSeen: now,
  });

  const resetAt = (validTimestamps[0] ?? now) + options.windowMs;
  return {
    allowed: true,
    limit: options.limit,
    remaining: Math.max(0, options.limit - validTimestamps.length),
    resetAt,
    retryAfterSec: 0,
  };
}

export function rateLimitResponse(result: RateLimitResult): NextResponse {
  return NextResponse.json(
    {
      error: 'Too many requests. Please slow down and try again.',
      retryAfterSec: result.retryAfterSec,
    },
    {
      status: 429,
      headers: {
        'Retry-After': String(result.retryAfterSec),
        'X-RateLimit-Limit': String(result.limit),
        'X-RateLimit-Remaining': String(result.remaining),
        'X-RateLimit-Reset': String(Math.ceil(result.resetAt / 1000)),
      },
    }
  );
}
