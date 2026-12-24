import { afterEach, describe, expect, it } from 'vitest';
import {
  decryptScriptConfigSecrets,
  decryptString,
  encryptScriptConfigSecrets,
  encryptString,
  isEncryptionConfigured,
} from '@/lib/crypto';
import {
  buildAssetObjectKey,
  buildSubmissionObjectKey,
  resolveR2Endpoint,
  sanitizeFilename,
  validateUploadConstraints,
} from '@/lib/r2';
import {
  checkRateLimit,
  clearRateLimitStore,
  extractClientIp,
  rateLimitResponse,
} from '@/lib/rate-limit';
import type { Block } from '@/lib/types';

describe('Production security & storage helpers', () => {
  const originalKey = process.env.PERGUNTA_ENCRYPTION_KEY;

  afterEach(() => {
    if (originalKey === undefined) {
      delete process.env.PERGUNTA_ENCRYPTION_KEY;
    } else {
      process.env.PERGUNTA_ENCRYPTION_KEY = originalKey;
    }
    clearRateLimitStore();
  });

  it('encrypts and decrypts secrets with AES-256-GCM and supports legacy plaintext fallback', () => {
    delete process.env.PERGUNTA_ENCRYPTION_KEY;
    expect(isEncryptionConfigured()).toBe(false);
    expect(encryptString('plain-secret')).toBe('plain-secret');
    expect(decryptString('plain-secret')).toBe('plain-secret');

    process.env.PERGUNTA_ENCRYPTION_KEY =
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    expect(isEncryptionConfigured()).toBe(true);

    const enc1 = encryptString('whsec_live_123');
    const enc2 = encryptString('whsec_live_123');
    expect(enc1).toMatch(/^enc:v1:[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]+$/);
    expect(enc1).not.toBe(enc2); // fresh random IV every call
    expect(decryptString(enc1)).toBe('whsec_live_123');
    expect(decryptString(enc2)).toBe('whsec_live_123');
    // Legacy plaintext still decrypts cleanly
    expect(decryptString('legacy-unencrypted')).toBe('legacy-unencrypted');

    const encryptedConfig = encryptScriptConfigSecrets({
      allowedDomains: ['hooks.slack.com'],
      secrets: { SLACK_URL: 'https://hooks.slack.com/services/T/B/X' },
    });
    expect(encryptedConfig.secrets.SLACK_URL).toMatch(/^enc:v1:/);
    expect(decryptScriptConfigSecrets(encryptedConfig)).toEqual({
      allowedDomains: ['hooks.slack.com'],
      secrets: { SLACK_URL: 'https://hooks.slack.com/services/T/B/X' },
    });

    process.env.PERGUNTA_ENCRYPTION_KEY = 'wrong-key';
    expect(() => decryptString(enc1)).toThrow();
  });

  it('enforces sliding-window rate limits and extracts Cloudflare / proxy client IPs (CF opt-in)', async () => {
    const prevTrustCf = process.env.TRUST_CLOUDFLARE_IP;
    try {
      const cfReq = new Request('http://localhost/api/test', {
        headers: {
          'cf-connecting-ip': '203.0.113.42',
          'x-forwarded-for': '198.51.100.99, 10.0.0.1',
        },
      });
      // Default: ignore spoofable cf-connecting-ip
      delete process.env.TRUST_CLOUDFLARE_IP;
      expect(extractClientIp(cfReq)).toBe('198.51.100.99');

      // Opt-in: trust cf-connecting-ip when behind Cloudflare
      process.env.TRUST_CLOUDFLARE_IP = 'true';
      expect(extractClientIp(cfReq)).toBe('203.0.113.42');

      const xffReq = new Request('http://localhost/api/test', {
        headers: { 'x-forwarded-for': '198.51.100.7, 10.0.0.2' },
      });
      expect(extractClientIp(xffReq)).toBe('198.51.100.7');

      const opts = { limit: 2, windowMs: 60_000, forceInTest: true };
      const r1 = checkRateLimit(cfReq, 'test-bucket', opts);
      const r2 = checkRateLimit(cfReq, 'test-bucket', opts);
      const r3 = checkRateLimit(cfReq, 'test-bucket', opts);
      const otherIp = checkRateLimit(xffReq, 'test-bucket', opts);

      expect(r1.allowed).toBe(true);
      expect(r1.remaining).toBe(1);
      expect(r2.allowed).toBe(true);
      expect(r2.remaining).toBe(0);
      expect(r3.allowed).toBe(false);
      expect(otherIp.allowed).toBe(true);

      const res429 = rateLimitResponse(r3);
      expect(res429.status).toBe(429);
      expect(Number(res429.headers.get('Retry-After'))).toBeGreaterThanOrEqual(1);
      expect(res429.headers.get('X-RateLimit-Remaining')).toBe('0');
    } finally {
      if (prevTrustCf === undefined) delete process.env.TRUST_CLOUDFLARE_IP;
      else process.env.TRUST_CLOUDFLARE_IP = prevTrustCf;
    }
  });

  it('fails fast in production when PERGUNTA_ENCRYPTION_KEY is missing', () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevPhase = process.env.NEXT_PHASE;
    try {
      delete process.env.PERGUNTA_ENCRYPTION_KEY;
      delete process.env.NEXT_PHASE;
      (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
      expect(() => encryptString('secret-value')).toThrow(/PERGUNTA_ENCRYPTION_KEY/);
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;
      if (prevPhase === undefined) delete process.env.NEXT_PHASE;
      else process.env.NEXT_PHASE = prevPhase;
    }
  });

  it('sanitizes R2 filenames/keys and validates upload constraints', () => {
    expect(sanitizeFilename('../../etc/passwd')).toBe('passwd');
    expect(sanitizeFilename('invoice 2026 (final).PDF')).toBe(
      'invoice-2026-final-.PDF'
    );

    const subKey = buildSubmissionObjectKey('form_123', 'resume', '../cv.pdf');
    expect(subKey).toMatch(/^forms\/form_123\/submissions\/[0-9a-f-]+-cv\.pdf$/);

    const assetKey = buildAssetObjectKey('form_123', 'cover', 'hero image.png');
    expect(assetKey).toMatch(
      /^forms\/form_123\/assets\/cover-[0-9a-f-]+-hero-image\.png$/
    );

    const fileBlock: Block = {
      id: 'f1',
      key: 'doc',
      type: 'file',
      label: 'Document',
      accept: '.pdf,image/*',
      maxFileSizeMb: 2,
    };

    expect(
      validateUploadConstraints(fileBlock, {
        filename: 'brief.pdf',
        contentType: 'application/pdf',
        size: 1024,
      })
    ).toEqual({ ok: true });

    expect(
      validateUploadConstraints(fileBlock, {
        filename: 'malware.exe',
        contentType: 'application/x-msdownload',
        size: 1024,
      })
    ).toMatchObject({ ok: false, status: 400 });

    expect(
      validateUploadConstraints(fileBlock, {
        filename: 'huge.png',
        contentType: 'image/png',
        size: 3 * 1024 * 1024,
      })
    ).toMatchObject({ ok: false, status: 413 });

    const textBlock: Block = {
      id: 't1',
      key: 'name',
      type: 'text',
      label: 'Name',
    };
    expect(
      validateUploadConstraints(textBlock, {
        filename: 'a.txt',
        contentType: 'text/plain',
        size: 10,
      })
    ).toMatchObject({ ok: false, status: 400 });
  });

  it('normalizes R2 account IDs and explicit endpoints', () => {
    expect(resolveR2Endpoint('abc123')).toBe(
      'https://abc123.r2.cloudflarestorage.com'
    );
    expect(
      resolveR2Endpoint('https://abc123.r2.cloudflarestorage.com/')
    ).toBe('https://abc123.r2.cloudflarestorage.com');
    expect(
      resolveR2Endpoint('https://abc123.eu.r2.cloudflarestorage.com/bucket')
    ).toBe('https://abc123.eu.r2.cloudflarestorage.com');
    expect(resolveR2Endpoint('abc123.r2.cloudflarestorage.com')).toBe(
      'https://abc123.r2.cloudflarestorage.com'
    );
    expect(
      resolveR2Endpoint('abc123', 'https://custom-r2.example.com/')
    ).toBe('https://custom-r2.example.com');
  });
});
