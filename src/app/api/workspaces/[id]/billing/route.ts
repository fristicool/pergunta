import { NextResponse } from 'next/server';
import {
  getUserWorkspaceRole,
  getWorkspaceById,
  getWorkspaceUsage,
  isUserIdPlatformAdmin,
} from '@/db/queries';
import { isPlatformAdminUser } from '@/lib/admin';
import { requireApiUser } from '@/lib/auth';
import {
  getMissingBillingEnvVars,
  getWorkspaceEntitlementsFromRow,
  isBillingConfigured,
  normalizeSubscriptionStatus,
  normalizeWorkspacePlan,
} from '@/lib/billing';
import { detectConfiguredEmailProvider } from '@/lib/email';
import { canRolePerform } from '@/lib/rbac';
import type { WorkspaceBillingSnapshot } from '@/lib/types';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{ id: string }>;
};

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

  const workspace = await getWorkspaceById(id);
  if (!workspace) {
    return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
  }

  const usage = await getWorkspaceUsage(id);
  const ownerIsAdmin =
    (isPlatformAdminUser(auth.user) && workspace.ownerId === auth.user.sub) ||
    (await isUserIdPlatformAdmin(workspace.ownerId));
  const entitlements = getWorkspaceEntitlementsFromRow(
    ownerIsAdmin
      ? { plan: 'team', subscriptionStatus: null }
      : {
          plan: workspace.plan,
          subscriptionStatus: workspace.subscriptionStatus,
        }
  );
  const canManage = canRolePerform(role, 'admin');

  const snapshot: WorkspaceBillingSnapshot & { missingEnvVars?: string[] } = {
    workspaceId: workspace.id,
    workspaceName: workspace.name,
    canManage,
    multiTenant: entitlements.multiTenant,
    billingConfigured: isBillingConfigured(),
    plan: ownerIsAdmin ? 'team' : normalizeWorkspacePlan(workspace.plan),
    effectivePlan: entitlements.effectivePlan,
    subscriptionStatus: normalizeSubscriptionStatus(
      workspace.subscriptionStatus
    ),
    hasCustomer: Boolean(workspace.stripeCustomerId),
    hasSubscription: Boolean(workspace.stripeSubscriptionId),
    currentPeriodEnd: workspace.billingCurrentPeriodEnd ?? null,
    entitlements: {
      monthlySubmissionsLimit: entitlements.monthlySubmissionsLimit,
      hideBranding: entitlements.hideBranding,
      payments: entitlements.payments,
      emails: entitlements.emails,
      publishAndAnalytics: entitlements.publishAndAnalytics,
      teamRbac: entitlements.teamRbac,
      maxWorkspaces: entitlements.maxWorkspaces,
    },
    usage,
    hostEmailConfigured: detectConfiguredEmailProvider() !== 'none',
    ...(canManage && entitlements.multiTenant && !isBillingConfigured()
      ? { missingEnvVars: getMissingBillingEnvVars() }
      : {}),
  };

  return NextResponse.json(snapshot, { status: 200 });
}
