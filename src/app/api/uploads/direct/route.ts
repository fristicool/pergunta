import { NextResponse } from 'next/server';
import { requireOwnedForm } from '@/lib/auth';
import {
  buildAssetObjectKey,
  isR2Configured,
  resolvePublicAssetUrl,
  uploadObjectBuffer,
} from '@/lib/r2';

export const dynamic = 'force-dynamic';

const MAX_ASSET_BYTES = 10 * 1024 * 1024; // 10MB

export async function POST(request: Request) {
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: 'Invalid multipart form data' },
      { status: 400 }
    );
  }

  const rawFormId = formData.get('formId');
  const rawKind = formData.get('kind');
  const rawFile = formData.get('file');

  const formId = typeof rawFormId === 'string' ? rawFormId.trim() : '';
  const kind = rawKind === 'cover' || rawKind === 'image' ? rawKind : null;

  if (!formId || !kind || !(rawFile instanceof File)) {
    return NextResponse.json(
      { error: 'formId, kind ("cover" | "image"), and image file are required' },
      { status: 400 }
    );
  }

  const ownership = await requireOwnedForm(formId);
  if (!ownership.ok) {
    return ownership.response;
  }

  const contentType = rawFile.type || 'application/octet-stream';
  if (!/^image\/[a-z0-9.+-]+$/i.test(contentType)) {
    return NextResponse.json(
      { error: 'Only image uploads are allowed for covers and image blocks' },
      { status: 400 }
    );
  }

  if (!Number.isFinite(rawFile.size) || rawFile.size <= 0) {
    return NextResponse.json(
      { error: 'Image file must not be empty' },
      { status: 400 }
    );
  }

  if (rawFile.size > MAX_ASSET_BYTES) {
    return NextResponse.json(
      { error: 'Image must be 10 MB or smaller' },
      { status: 413 }
    );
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
      kind,
      rawFile.name || 'image.png'
    );
    const body = Buffer.from(await rawFile.arrayBuffer());
    await uploadObjectBuffer({
      key,
      body,
      contentType,
    });

    return NextResponse.json(
      {
        configured: true,
        key,
        publicUrl: resolvePublicAssetUrl(key),
      },
      { status: 200 }
    );
  } catch (err) {
    console.error('POST /api/uploads/direct failed:', err);
    return NextResponse.json(
      {
        error:
          'Failed to upload image to Cloudflare R2. Check R2 credentials, bucket name, and endpoint.',
      },
      { status: 502 }
    );
  }
}
