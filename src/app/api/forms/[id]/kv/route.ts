import { NextResponse } from 'next/server';
import { z } from 'zod';
import { kvDelete, kvList, kvSet } from '@/db/queries';
import { requireOwnedForm } from '@/lib/auth';
import { parseJsonBody, validationErrorResponse } from '../../../_lib';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{ id: string }>;
};

const kvPutSchema = z.object({
  key: z.string().trim().min(1, 'KV key is required').max(200),
  value: z.unknown(),
});

export async function GET(request: Request, context: RouteContext) {
  const { id } = await context.params;
  const ownership = await requireOwnedForm(id);
  if (!ownership.ok) {
    return ownership.response;
  }

  const url = new URL(request.url);
  const prefix = url.searchParams.get('prefix') ?? undefined;
  const entries = await kvList(ownership.form.id, prefix);
  return NextResponse.json({ entries }, { status: 200 });
}

export async function PUT(request: Request, context: RouteContext) {
  const { id } = await context.params;
  const ownership = await requireOwnedForm(id, 'edit_scripts');
  if (!ownership.ok) {
    return ownership.response;
  }

  const parsedBody = await parseJsonBody(request);
  if (!parsedBody.ok) {
    return NextResponse.json(
      { error: parsedBody.error },
      { status: parsedBody.status }
    );
  }

  if (
    !parsedBody.data ||
    typeof parsedBody.data !== 'object' ||
    Array.isArray(parsedBody.data)
  ) {
    return NextResponse.json(
      { error: 'Request body must be a JSON object' },
      { status: 400 }
    );
  }

  const validated = kvPutSchema.safeParse(parsedBody.data);
  if (!validated.success) {
    return validationErrorResponse(validated.error);
  }

  const entry = await kvSet(
    ownership.form.id,
    validated.data.key,
    validated.data.value
  );
  return NextResponse.json({ entry }, { status: 200 });
}

export async function DELETE(request: Request, context: RouteContext) {
  const { id } = await context.params;
  const ownership = await requireOwnedForm(id, 'edit_scripts');
  if (!ownership.ok) {
    return ownership.response;
  }

  const url = new URL(request.url);
  const key = (url.searchParams.get('key') ?? '').trim();
  if (!key) {
    return NextResponse.json(
      { error: 'Query parameter "key" is required' },
      { status: 400 }
    );
  }

  const deleted = await kvDelete(ownership.form.id, key);
  return NextResponse.json({ deleted }, { status: 200 });
}
