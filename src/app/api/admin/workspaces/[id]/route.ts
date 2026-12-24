import { NextResponse } from 'next/server';
import { z } from 'zod';
import { adminUpdateWorkspacePlan } from '@/db/queries';
import { requirePlatformAdmin } from '@/lib/admin';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';
import { parseJsonBody, validationErrorResponse } from '../../../_lib';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{ id: string }>;
};

const updateWorkspacePlanSchema = z.object({
  plan: z.enum(['free', 'pro', 'team']),
  subscriptionStatus: z
    .enum([
      'active',
      'trialing',
      'past_due',
      'canceled',
      'incomplete',
      'unpaid',
    ])
    .nullable()
    .optional(),
});

export async function PATCH(request: Request, context: RouteContext) {
  const { id } = await context.params;
  const rate = checkRateLimit(request, 'admin-workspace-update', {
    limit: 30,
    windowMs: 60_000,
  });
  if (!rate.allowed) {
    return rateLimitResponse(rate);
  }

  const admin = await requirePlatformAdmin();
  if (!admin.ok) return admin.response;

  const parsed = await parseJsonBody(request, { maxBytes: 16 * 1024 });
  if (!parsed.ok) {
    return NextResponse.json(
      { error: parsed.error },
      { status: parsed.status }
    );
  }

  const validated = updateWorkspacePlanSchema.safeParse(parsed.data);
  if (!validated.success) {
    return validationErrorResponse(validated.error);
  }

  const workspace = await adminUpdateWorkspacePlan(id, validated.data);
  if (!workspace) {
    return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
  }

  return NextResponse.json(
    {
      workspace: {
        id: workspace.id,
        name: workspace.name,
        slug: workspace.slug,
        ownerId: workspace.ownerId,
        plan: workspace.plan,
        subscriptionStatus: workspace.subscriptionStatus ?? null,
        updatedAt: workspace.updatedAt,
      },
    },
    { status: 200 }
  );
}
