import { sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { ensureSeeded } from '@/db';
import {
  getUserWorkspaceRole,
  getWorkspaceById,
  getWorkspaceEntitlements,
  listWorkspaceMembers,
  removeWorkspaceMember,
  updateWorkspaceMemberRole,
  upsertWorkspaceMember,
} from '@/db/queries';
import { user as authUsers } from '@/db/schema';
import { requireApiUser } from '@/lib/auth';
import { planFeatureBlockedResponse } from '@/lib/billing';
import { detectConfiguredEmailProvider } from '@/lib/email';
import { canRolePerform } from '@/lib/rbac';
import { parseJsonBody, validationErrorResponse } from '../../../_lib';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{ id: string }>;
};

const inviteMemberSchema = z.object({
  email: z.string().trim().email('Valid email address is required').max(200),
  role: z.enum(['admin', 'developer', 'editor']).default('editor'),
});

const updateRoleSchema = z.object({
  memberId: z.string().min(1),
  role: z.enum(['admin', 'developer', 'editor']),
});

export async function GET(_request: Request, context: RouteContext) {
  const { id } = await context.params;
  const auth = await requireApiUser();
  if (!auth.ok) return auth.response;

  const role = await getUserWorkspaceRole(id, auth.user);
  if (!role) {
    return NextResponse.json(
      { error: 'Forbidden: you do not have access to this workspace' },
      { status: 403 }
    );
  }

  const members = await listWorkspaceMembers(id);
  const { entitlements } = await getWorkspaceEntitlements(id);
  return NextResponse.json(
    {
      members,
      role,
      hostEmailConfigured: detectConfiguredEmailProvider() !== 'none',
      multiTenant: entitlements.multiTenant,
      teamRbacEnabled: entitlements.teamRbac,
      effectivePlan: entitlements.effectivePlan,
    },
    { status: 200 }
  );
}

export async function POST(request: Request, context: RouteContext) {
  const { id } = await context.params;
  const auth = await requireApiUser();
  if (!auth.ok) return auth.response;

  const role = await getUserWorkspaceRole(id, auth.user);
  if (!role || !canRolePerform(role, 'admin')) {
    return NextResponse.json(
      { error: 'Forbidden: only workspace admins can invite members' },
      { status: 403 }
    );
  }

  const { entitlements } = await getWorkspaceEntitlements(id);
  if (entitlements.multiTenant && !entitlements.teamRbac) {
    return planFeatureBlockedResponse({
      message:
        'Inviting team members and Ops/Dev RBAC require Pergunta Cloud Team.',
      currentPlan: entitlements.effectivePlan,
      requiredPlan: 'team',
    });
  }

  const parsed = await parseJsonBody(request);
  if (!parsed.ok) {
    return NextResponse.json(
      { error: parsed.error },
      { status: parsed.status }
    );
  }

  const validated = inviteMemberSchema.safeParse(parsed.data);
  if (!validated.success) {
    return validationErrorResponse(validated.error);
  }

  const normalizedEmail = validated.data.email.trim().toLowerCase();
  const ws = await getWorkspaceById(id);
  const members = await listWorkspaceMembers(id);
  const existingMember = members.find((m) => m.email === normalizedEmail);
  if (
    ws &&
    existingMember &&
    existingMember.userId === ws.ownerId &&
    validated.data.role !== 'admin'
  ) {
    return NextResponse.json(
      { error: 'Cannot demote the workspace owner' },
      { status: 400 }
    );
  }

  // Bind to an existing account immediately if one matches by email
  const db = await ensureSeeded();
  const matchedUsers = await db
    .select({ id: authUsers.id })
    .from(authUsers)
    .where(sql`lower(${authUsers.email}) = ${normalizedEmail}`)
    .limit(1);
  const matchedUserId = matchedUsers[0]?.id ?? null;

  const member = await upsertWorkspaceMember({
    workspaceId: id,
    email: normalizedEmail,
    role: validated.data.role,
    userId: matchedUserId,
  });

  return NextResponse.json({ member }, { status: 201 });
}

export async function PATCH(request: Request, context: RouteContext) {
  const { id } = await context.params;
  const auth = await requireApiUser();
  if (!auth.ok) return auth.response;

  const role = await getUserWorkspaceRole(id, auth.user);
  if (!role || !canRolePerform(role, 'admin')) {
    return NextResponse.json(
      { error: 'Forbidden: only workspace admins can update member roles' },
      { status: 403 }
    );
  }

  const parsed = await parseJsonBody(request);
  if (!parsed.ok) {
    return NextResponse.json(
      { error: parsed.error },
      { status: parsed.status }
    );
  }

  const validated = updateRoleSchema.safeParse(parsed.data);
  if (!validated.success) {
    return validationErrorResponse(validated.error);
  }

  const ws = await getWorkspaceById(id);
  const members = await listWorkspaceMembers(id);
  const target = members.find((m) => m.id === validated.data.memberId);
  if (!target) {
    return NextResponse.json({ error: 'Member not found' }, { status: 404 });
  }
  if (ws && target.userId === ws.ownerId && validated.data.role !== 'admin') {
    return NextResponse.json(
      { error: 'Cannot demote the workspace owner' },
      { status: 400 }
    );
  }

  const member = await updateWorkspaceMemberRole(
    id,
    validated.data.memberId,
    validated.data.role
  );
  if (!member) {
    return NextResponse.json({ error: 'Member not found' }, { status: 404 });
  }

  return NextResponse.json({ member }, { status: 200 });
}

export async function DELETE(request: Request, context: RouteContext) {
  const { id } = await context.params;
  const auth = await requireApiUser();
  if (!auth.ok) return auth.response;

  const role = await getUserWorkspaceRole(id, auth.user);
  if (!role || !canRolePerform(role, 'admin')) {
    return NextResponse.json(
      { error: 'Forbidden: only workspace admins can remove members' },
      { status: 403 }
    );
  }

  const url = new URL(request.url);
  const memberId = url.searchParams.get('memberId')?.trim() || '';
  if (!memberId) {
    return NextResponse.json(
      { error: 'memberId query parameter is required' },
      { status: 400 }
    );
  }

  const ws = await getWorkspaceById(id);
  const members = await listWorkspaceMembers(id);
  const target = members.find((m) => m.id === memberId);
  if (!target) {
    return NextResponse.json({ error: 'Member not found' }, { status: 404 });
  }
  if (ws && target.userId === ws.ownerId) {
    return NextResponse.json(
      { error: 'Cannot remove the workspace owner' },
      { status: 400 }
    );
  }

  await removeWorkspaceMember(id, memberId);
  return NextResponse.json({ deleted: true }, { status: 200 });
}
