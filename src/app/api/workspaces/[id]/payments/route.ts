import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  getUserWorkspaceRole,
  getWorkspaceById,
  getWorkspaceSecrets,
  updateWorkspaceSecrets,
} from '@/db/queries';
import { requireApiUser } from '@/lib/auth';
import { buildWorkspacePaymentStatus } from '@/lib/payments';
import { parseJsonBody, validationErrorResponse } from '../../../_lib';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{ id: string }>;
};

const updatePaymentKeysSchema = z.object({
  mollieApiKey: z.string().trim().max(500).nullable().optional(),
  stripeSecretKey: z.string().trim().max(500).nullable().optional(),
  stripeWebhookSecret: z.string().trim().max(500).nullable().optional(),
});

export async function GET(_request: Request, context: RouteContext) {
  const auth = await requireApiUser();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const role = await getUserWorkspaceRole(id, auth.user);
  if (!role) {
    return NextResponse.json(
      { error: 'Forbidden: you do not have access to this workspace' },
      { status: 403 }
    );
  }

  const workspace = await getWorkspaceById(id);
  if (!workspace) {
    return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
  }

  const secrets = await getWorkspaceSecrets(id);
  const canManage = role === 'admin' || role === 'developer';

  return NextResponse.json(
    buildWorkspacePaymentStatus({
      workspaceId: workspace.id,
      workspaceName: workspace.name,
      canManage,
      secrets,
    }),
    { status: 200 }
  );
}

export async function PUT(request: Request, context: RouteContext) {
  const auth = await requireApiUser();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const role = await getUserWorkspaceRole(id, auth.user);
  if (!role) {
    return NextResponse.json(
      { error: 'Forbidden: you do not have access to this workspace' },
      { status: 403 }
    );
  }
  if (role !== 'admin' && role !== 'developer') {
    return NextResponse.json(
      {
        error:
          'Forbidden: only Admin or Developer roles can update workspace payment keys',
      },
      { status: 403 }
    );
  }

  const workspace = await getWorkspaceById(id);
  if (!workspace) {
    return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
  }

  const parsed = await parseJsonBody(request);
  if (!parsed.ok) {
    return NextResponse.json(
      { error: parsed.error },
      { status: parsed.status }
    );
  }

  const validated = updatePaymentKeysSchema.safeParse(parsed.data);
  if (!validated.success) {
    return validationErrorResponse(validated.error);
  }

  const patch: Record<string, string | null> = {};
  if (validated.data.mollieApiKey !== undefined) {
    patch.MOLLIE_API_KEY = validated.data.mollieApiKey;
  }
  if (validated.data.stripeSecretKey !== undefined) {
    patch.STRIPE_SECRET_KEY = validated.data.stripeSecretKey;
  }
  if (validated.data.stripeWebhookSecret !== undefined) {
    patch.STRIPE_WEBHOOK_SECRET = validated.data.stripeWebhookSecret;
  }

  const nextSecrets = await updateWorkspaceSecrets(id, patch);

  return NextResponse.json(
    buildWorkspacePaymentStatus({
      workspaceId: workspace.id,
      workspaceName: workspace.name,
      canManage: true,
      secrets: nextSecrets,
    }),
    { status: 200 }
  );
}
