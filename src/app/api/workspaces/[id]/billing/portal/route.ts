import { NextResponse } from 'next/server';
import { getUserWorkspaceRole, getWorkspaceById } from '@/db/queries';
import { requireApiUser } from '@/lib/auth';
import {
  createBillingPortalSession,
  getBillingStripeSecretKey,
  resolveAppBaseUrl,
} from '@/lib/billing';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';
import { canRolePerform } from '@/lib/rbac';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function POST(request: Request, context: RouteContext) {
  const { id } = await context.params;

  const rate = checkRateLimit(request, `billing-portal:${id}`, {
    limit: 10,
    windowMs: 60_000,
  });
  if (!rate.allowed) {
    return rateLimitResponse(rate);
  }

  const auth = await requireApiUser();
  if (!auth.ok) return auth.response;

  const role = await getUserWorkspaceRole(id, auth.user);
  if (!role || !canRolePerform(role, 'admin')) {
    return NextResponse.json(
      { error: 'Forbidden: only workspace admins can manage billing' },
      { status: 403 }
    );
  }

  if (!getBillingStripeSecretKey()) {
    return NextResponse.json(
      {
        error: 'STRIPE_BILLING_SECRET_KEY is not configured on this server.',
      },
      { status: 503 }
    );
  }

  const workspace = await getWorkspaceById(id);
  if (!workspace) {
    return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
  }

  if (!workspace.stripeCustomerId) {
    return NextResponse.json(
      {
        error:
          'No active Stripe billing customer found for this workspace yet. Upgrade to a paid plan first.',
      },
      { status: 400 }
    );
  }

  const baseUrl = resolveAppBaseUrl(request);
  const returnUrl = `${baseUrl}/dashboard?view=billing&workspace=${encodeURIComponent(workspace.id)}`;

  try {
    const portal = await createBillingPortalSession({
      customerId: workspace.stripeCustomerId,
      returnUrl,
    });
    return NextResponse.json(portal, { status: 200 });
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'Failed to open Stripe Billing Portal';
    console.error('[pergunta/billing/portal] failed:', message);
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
