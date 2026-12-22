import { NextResponse } from 'next/server';
import { getFormById, resolveRuntimeForm } from '@/db/queries';
import {
  buildSubmissionObjectKey,
  findBlockByKey,
  isR2Configured,
  uploadObjectBuffer,
  validateUploadConstraints,
} from '@/lib/r2';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

const MAX_FORM_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB hard ceiling

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function POST(request: Request, context: RouteContext) {
  const { id } = await context.params;

  const rate = checkRateLimit(request, `uploads:${id}`, {
    limit: 20,
    windowMs: 60_000,
  });
  if (!rate.allowed) {
    return rateLimitResponse(rate);
  }

  // Reject oversized bodies and non-existent forms BEFORE buffering multipart formData
  const contentLength = Number(request.headers.get('content-length') ?? 0);
  if (
    Number.isFinite(contentLength) &&
    contentLength > MAX_FORM_UPLOAD_BYTES + 1024 * 1024
  ) {
    return NextResponse.json(
      { error: 'File exceeds maximum upload limit of 25 MB' },
      { status: 413 }
    );
  }

  const rawForm = await getFormById(id);
  if (!rawForm) {
    return NextResponse.json({ error: 'Form not found' }, { status: 404 });
  }
  const form = resolveRuntimeForm(rawForm, { allowDraft: false });

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: 'Invalid multipart form data' },
      { status: 400 }
    );
  }

  const rawBlockKey = formData.get('blockKey');
  const rawFile = formData.get('file');
  const blockKey = typeof rawBlockKey === 'string' ? rawBlockKey.trim() : '';

  if (!blockKey || blockKey.length > 120 || !(rawFile instanceof File)) {
    return NextResponse.json(
      { error: 'blockKey and file are required' },
      { status: 400 }
    );
  }

  const block = findBlockByKey(form.blocks, blockKey);
  if (!block) {
    return NextResponse.json(
      { error: `Block "${blockKey}" not found` },
      { status: 404 }
    );
  }

  const filename = rawFile.name || 'upload';
  const contentType = rawFile.type || 'application/octet-stream';

  const check = validateUploadConstraints(block, {
    filename,
    contentType,
    size: rawFile.size,
  });
  if (!check.ok) {
    return NextResponse.json({ error: check.error }, { status: check.status });
  }

  if (!isR2Configured()) {
    return NextResponse.json({ mode: 'inline' }, { status: 200 });
  }

  try {
    const key = buildSubmissionObjectKey(form.id, block.key, filename);
    const body = Buffer.from(await rawFile.arrayBuffer());
    await uploadObjectBuffer({
      key,
      body,
      contentType,
    });

    return NextResponse.json(
      {
        mode: 'r2',
        key,
        name: filename,
        size: rawFile.size,
        type: contentType,
      },
      { status: 200 }
    );
  } catch (err) {
    console.error(`POST /api/forms/${id}/uploads/direct failed:`, err);
    return NextResponse.json(
      { error: 'Failed to upload file to cloud storage.' },
      { status: 502 }
    );
  }
}
