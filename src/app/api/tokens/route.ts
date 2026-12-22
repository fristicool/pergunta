import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  createApiToken,
  deleteApiToken,
  listApiTokens,
} from '@/db/queries';
import { requireApiUser } from '@/lib/auth';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';
import { parseJsonBody, validationErrorResponse } from '../_lib';

export const dynamic = 'force-dynamic';

const createTokenSchema = z.object({
  name: z.string().trim().min(1, 'Token name is required').max(120),
});

export async function GET() {
  const auth = await requireApiUser();
  if (!auth.ok) return auth.response;

  const tokens = await listApiTokens(auth.user.sub);
  return NextResponse.json({ tokens }, { status: 200 });
}

export async function POST(request: Request) {
  const rate = checkRateLimit(request, 'api-tokens-create', {
    limit: 20,
    windowMs: 60_000,
  });
  if (!rate.allowed) {
    return rateLimitResponse(rate);
  }
  const auth = await requireApiUser();
  if (!auth.ok) return auth.response;

  const parsed = await parseJsonBody(request);
  if (!parsed.ok) {
    return NextResponse.json(
      { error: parsed.error },
      { status: parsed.status }
    );
  }

  const validated = createTokenSchema.safeParse(parsed.data);
  if (!validated.success) {
    return validationErrorResponse(validated.error);
  }

  const created = await createApiToken(auth.user.sub, validated.data.name);
  return NextResponse.json(created, { status: 201 });
}

export async function DELETE(request: Request) {
  const auth = await requireApiUser();
  if (!auth.ok) return auth.response;

  const url = new URL(request.url);
  const id = url.searchParams.get('id')?.trim() || '';
  if (!id) {
    return NextResponse.json(
      { error: 'id query parameter is required' },
      { status: 400 }
    );
  }

  const deleted = await deleteApiToken(auth.user.sub, id);
  if (!deleted) {
    return NextResponse.json({ error: 'Token not found' }, { status: 404 });
  }
  return NextResponse.json({ deleted: true }, { status: 200 });
}
