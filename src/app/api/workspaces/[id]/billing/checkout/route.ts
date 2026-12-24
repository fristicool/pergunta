import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getUserWorkspaceRole, getWorkspaceById } from '@/db/queries';
import { requireApiUser } from '@/lib/auth';
import {
  createBillingCheckoutSession,
  createBillingPortalSession,
  getMissingBillingEnvVars,
  isBillingConfigured,
  resolveAppBaseUrl,
  resolveEffectivePlan,
} from '@/lib/billing';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';
import { canRolePerform } from '@/lib/rbac';
import { parseJsonBody, validationErrorResponse } from '../../../../_lib';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{ id: string }>;
};

const checkoutSchema = z.object({
  plan: z.enum(['pro', 'team']),
});

export async function POST(request: Request, context: RouteContext) {
  const { id } = await context.params;

  const rate = checkRateLimit(request, `billing-checkout:${id}`, {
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

  if (!isBillingConfigured()) {
    return NextResponse.json(
      {
        error: `Stripe Billing is not configured on this server. Missing: ${getMissingBillingEnvVars().join(', ')}`,
      },
      { status: 503 }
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

  const validated = checkoutSchema.safeParse(parsed.data);
  if (!validated.success) {
    return validationErrorResponse(validated.error);
  }

  const baseUrl = resolveAppBaseUrl(request);
  const successUrl = `${baseUrl}/dashboard?view=billing&billing=success&workspace=${encodeURIComponent(workspace.id)}`;
  const cancelUrl = `${baseUrl}/dashboard?view=billing&billing=canceled&workspace=${encodeURIComponent(workspace.id)}`;
  const returnUrl = `${baseUrl}/dashboard?view=billing&workspace=${encodeURIComponent(workspace.id)}`;

  // Route existing active subscribers to the Billing Portal instead of creating a duplicate subscription
  const activeEffectivePlan = resolveEffectivePlan(
    {
      plan: workspace.plan,
      subscriptionStatus: workspace.subscriptionStatus,
    },
    { multiTenant: true }
  );
  if (
    workspace.stripeSubscriptionId &&
    workspace.stripeCustomerId &&
    activeEffectivePlan !== 'free'
  ) {
    try {
      const portal = await createBillingPortalSession({
        customerId: workspace.stripeCustomerId,
        returnUrl,
      });
      return NextResponse.json(
        { url: portal.url, portal: true },
        { status: 200 }
      );
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Failed to open Stripe Billing Portal';
      console.error('[pergunta/billing/checkout] portal redirect failed:', message);
      return NextResponse.json({ error: message }, { status: 502 });
    }
  }

  try {
    const session = await createBillingCheckoutSession({
      workspaceId: workspace.id,
      workspaceName: workspace.name,
      plan: validated.data.plan,
      customerId: workspace.stripeCustomerId,
      customerEmail: auth.user.email,
      successUrl,
      cancelUrl,
    });
    return NextResponse.json(session, { status: 200 });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to start Stripe Checkout';
    console.error('[pergunta/billing/checkout] failed:', message);
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
