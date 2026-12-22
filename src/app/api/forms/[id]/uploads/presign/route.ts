import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getFormById, resolveRuntimeForm } from '@/db/queries';
import {
  buildSubmissionObjectKey,
  createPresignedUploadUrl,
  findBlockByKey,
  isR2Configured,
  validateUploadConstraints,
} from '@/lib/r2';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';
import { parseJsonBody, validationErrorResponse } from '../../../../_lib';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{ id: string }>;
};

const presignSchema = z.object({
  blockKey: z.string().trim().min(1, 'blockKey is required').max(120),
  filename: z.string().trim().min(1, 'filename is required').max(255),
  contentType: z.string().trim().min(1).max(200),
  size: z.number().finite().positive(),
});

export async function POST(request: Request, context: RouteContext) {
  const { id } = await context.params;

  const rate = checkRateLimit(request, `uploads:${id}`, {
    limit: 20,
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

  const validated = presignSchema.safeParse(parsedBody.data);
  if (!validated.success) {
    return validationErrorResponse(validated.error);
  }

  const rawForm = await getFormById(id);
  if (!rawForm) {
    return NextResponse.json({ error: 'Form not found' }, { status: 404 });
  }
  const form = resolveRuntimeForm(rawForm, { allowDraft: false });

  const block = findBlockByKey(form.blocks, validated.data.blockKey);
  if (!block) {
    return NextResponse.json(
      { error: `Block "${validated.data.blockKey}" not found` },
      { status: 404 }
    );
  }

  const check = validateUploadConstraints(block, {
    filename: validated.data.filename,
    contentType: validated.data.contentType,
    size: validated.data.size,
  });
  if (!check.ok) {
    return NextResponse.json({ error: check.error }, { status: check.status });
  }

  if (!isR2Configured()) {
    return NextResponse.json({ mode: 'inline' }, { status: 200 });
  }

  try {
    const key = buildSubmissionObjectKey(
      form.id,
      block.key,
      validated.data.filename
    );
    const { uploadUrl } = await createPresignedUploadUrl({
      key,
      contentType: validated.data.contentType,
      contentLength: validated.data.size,
    });

    return NextResponse.json(
      { mode: 'r2', uploadUrl, key },
      { status: 200 }
    );
  } catch (err) {
    console.error(`POST /api/forms/${id}/uploads/presign failed:`, err);
    return NextResponse.json(
      { error: 'Failed to prepare cloud upload' },
      { status: 500 }
    );
  }
}
