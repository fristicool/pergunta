import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  createWorkspace,
  ensurePersonalWorkspace,
  listWorkspacesForUser,
} from '@/db/queries';
import { isPlatformAdminUser } from '@/lib/admin';
import { requireApiUser } from '@/lib/auth';
import {
  getWorkspaceEntitlementsFromRow,
  planFeatureBlockedResponse,
} from '@/lib/billing';
import { isMultiTenantMode } from '@/lib/payments';
import { parseJsonBody, validationErrorResponse } from '../_lib';

export const dynamic = 'force-dynamic';

const createWorkspaceSchema = z.object({
  name: z.string().trim().min(1, 'Workspace name is required').max(120),
});

export async function GET() {
  const auth = await requireApiUser();
  if (!auth.ok) return auth.response;

  await ensurePersonalWorkspace(auth.user);
  const workspaces = await listWorkspacesForUser(auth.user);
  return NextResponse.json({ workspaces }, { status: 200 });
}

export async function POST(request: Request) {
  const auth = await requireApiUser();
  if (!auth.ok) return auth.response;

  if (isMultiTenantMode() && !isPlatformAdminUser(auth.user)) {
    const existing = await listWorkspacesForUser(auth.user);
    const owned = existing.filter((w) => w.ownerId === auth.user.sub);
    if (owned.length > 0) {
      let allowedMax: number | null = 1;
      let highestPlan: 'free' | 'pro' | 'team' = 'free';
      for (const ws of owned) {
        const ent = getWorkspaceEntitlementsFromRow({
          plan: ws.plan,
          subscriptionStatus: ws.subscriptionStatus,
        });
        if (ent.effectivePlan === 'team') {
          highestPlan = 'team';
          allowedMax = null;
          break;
        }
        if (ent.effectivePlan === 'pro') {
          highestPlan = 'pro';
          allowedMax =
            allowedMax === null ? null : Math.max(allowedMax, ent.maxWorkspaces ?? 3);
        }
      }
      if (allowedMax !== null && owned.length >= allowedMax) {
        return planFeatureBlockedResponse({
          message: `Workspace limit reached (${allowedMax} on ${highestPlan}). Upgrade to Pergunta Cloud Team for unlimited workspaces.`,
          code: 'PLAN_LIMIT_REACHED',
          currentPlan: highestPlan,
          requiredPlan: highestPlan === 'free' ? 'pro' : 'team',
        });
      }
    }
  }

  const parsed = await parseJsonBody(request);
  if (!parsed.ok) {
    return NextResponse.json(
      { error: parsed.error },
      { status: parsed.status }
    );
  }

  const validated = createWorkspaceSchema.safeParse(parsed.data);
  if (!validated.success) {
    return validationErrorResponse(validated.error);
  }

  const workspace = await createWorkspace({
    name: validated.data.name,
    ownerId: auth.user.sub,
    ownerEmail: auth.user.email,
  });

  return NextResponse.json({ workspace }, { status: 201 });
}
