import { NextResponse } from 'next/server';
import {
  createPresignedDownloadUrl,
  hasBlockedUploadSignature,
  isR2Configured,
} from '@/lib/r2';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

const SAFE_ASSET_KEY_REGEX =
  /^forms\/[a-zA-Z0-9_-]+\/assets\/(?:cover|image)-[a-zA-Z0-9._-]+$/;

export async function GET(request: Request) {
  const rate = checkRateLimit(request, 'uploads-asset-get', {
    limit: 120,
    windowMs: 60_000,
  });
  if (!rate.allowed) {
    return rateLimitResponse(rate);
  }

  const url = new URL(request.url);
  const key = (url.searchParams.get('key') ?? '').trim();

  if (
    !key ||
    !SAFE_ASSET_KEY_REGEX.test(key) ||
    key.includes('..') ||
    hasBlockedUploadSignature(key, '')
  ) {
    return NextResponse.json({ error: 'Invalid asset key' }, { status: 400 });
  }

  if (!isR2Configured()) {
    return NextResponse.json(
      { error: 'Cloudflare R2 storage is not configured' },
      { status: 501 }
    );
  }

  try {
    const signedUrl = await createPresignedDownloadUrl({
      key,
      expiresIn: 900,
    });
    return NextResponse.redirect(signedUrl);
  } catch (err) {
    console.error('GET /api/uploads/asset failed:', err);
    return NextResponse.json(
      { error: 'Failed to load asset' },
      { status: 500 }
    );
  }
}
