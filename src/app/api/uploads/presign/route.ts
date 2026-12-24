import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireOwnedForm } from '@/lib/auth';
import {
  buildAssetObjectKey,
  createPresignedUploadUrl,
  hasBlockedUploadSignature,
  isR2Configured,
  resolvePublicAssetUrl,
  SAFE_RASTER_IMAGE_MIMES,
} from '@/lib/r2';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';
import { parseJsonBody, validationErrorResponse } from '../../_lib';

export const dynamic = 'force-dynamic';

const MAX_ASSET_BYTES = 10 * 1024 * 1024; // 10MB

const assetPresignSchema = z.object({
  formId: z.string().trim().min(1),
  kind: z.enum(['cover', 'image']),
  filename: z.string().trim().min(1).max(255),
  contentType: z
    .string()
    .trim()
    .refine(
      (val) =>
        SAFE_RASTER_IMAGE_MIMES.has(val.split(';')[0]!.trim().toLowerCase()),
      {
        message:
          'Only raster image uploads (PNG, JPEG, WebP, GIF, AVIF) are allowed',
      }
    ),
  size: z.number().finite().positive().max(MAX_ASSET_BYTES),
});

export async function POST(request: Request) {
  const rate = checkRateLimit(request, 'uploads-asset-presign', {
    limit: 30,
    windowMs: 60_000,
  });
  if (!rate.allowed) {
    return rateLimitResponse(rate);
  }

  const parsedBody = await parseJsonBody(request, { maxBytes: 16 * 1024 });
  if (!parsedBody.ok) {
    return NextResponse.json(
      { error: parsedBody.error },
      { status: parsedBody.status }
    );
  }

  const validated = assetPresignSchema.safeParse(parsedBody.data);
  if (!validated.success) {
    return validationErrorResponse(validated.error);
  }

  if (
    hasBlockedUploadSignature(
      validated.data.filename,
      validated.data.contentType
    )
  ) {
    return NextResponse.json(
      { error: 'Unsupported or unsafe file type' },
      { status: 400 }
    );
  }

  const ownership = await requireOwnedForm(validated.data.formId);
  if (!ownership.ok) {
    return ownership.response;
  }

  if (!isR2Configured()) {
    return NextResponse.json(
      {
        configured: false,
        error: 'Cloudflare R2 storage is not configured',
      },
      { status: 501 }
    );
  }

  try {
    const key = buildAssetObjectKey(
      ownership.form.id,
      validated.data.kind,
      validated.data.filename
    );
    const { uploadUrl } = await createPresignedUploadUrl({
      key,
      contentType: validated.data.contentType,
      contentLength: validated.data.size,
    });

    return NextResponse.json(
      {
        configured: true,
        uploadUrl,
        key,
        publicUrl: resolvePublicAssetUrl(key),
      },
      { status: 200 }
    );
  } catch (err) {
    console.error('POST /api/uploads/presign failed:', err);
    return NextResponse.json(
      { error: 'Failed to prepare asset upload' },
      { status: 500 }
    );
  }
}
