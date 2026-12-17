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
  __scriptformRateLimitStore?: Map<string, RateLimitBucketEntry>;
};

function getStore(): Map<string, RateLimitBucketEntry> {
  if (!globalForRateLimit.__scriptformRateLimitStore) {
    globalForRateLimit.__scriptformRateLimitStore = new Map();
  }
  return globalForRateLimit.__scriptformRateLimitStore;
}

export function clearRateLimitStore(): void {
  getStore().clear();
}

export function extractClientIp(request: Request): string {
  const cfIp = request.headers.get('cf-connecting-ip')?.trim();
  if (cfIp) return cfIp;

  const forwardedFor = request.headers.get('x-forwarded-for');
  if (forwardedFor) {
    const first = forwardedFor.split(',')[0]?.trim();
    if (first) return first;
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
