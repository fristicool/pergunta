import { NextResponse } from 'next/server';
import { z } from 'zod';
import { acceptWorkspaceInviteByToken } from '@/db/queries';
import { requireApiUser } from '@/lib/auth';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';
import { parseJsonBody, validationErrorResponse } from '../../../_lib';

export const dynamic = 'force-dynamic';

const acceptInviteSchema = z.object({
  token: z.string().trim().min(16, 'Invalid invite token').max(128),
});

export async function POST(request: Request) {
  const rate = checkRateLimit(request, 'workspace-invite-accept', {
    limit: 20,
    windowMs: 60_000,
  });
  if (!rate.allowed) {
    return rateLimitResponse(rate);
  }

  const auth = await requireApiUser();
  if (!auth.ok) return auth.response;

  const parsed = await parseJsonBody(request, { maxBytes: 8 * 1024 });
  if (!parsed.ok) {
    return NextResponse.json(
      { error: parsed.error },
      { status: parsed.status }
    );
  }

  const validated = acceptInviteSchema.safeParse(parsed.data);
  if (!validated.success) {
    return validationErrorResponse(validated.error);
  }

  const result = await acceptWorkspaceInviteByToken(
    validated.data.token,
    auth.user
  );
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status }
    );
  }

  return NextResponse.json(
    {
      accepted: true,
      workspaceId: result.workspaceId,
      role: result.role,
    },
    { status: 200 }
  );
}
