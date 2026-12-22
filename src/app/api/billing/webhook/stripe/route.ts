import { NextResponse } from 'next/server';
import {
  getWorkspaceById,
  getWorkspaceByStripeCustomerId,
  getWorkspaceByStripeSubscriptionId,
  updateWorkspaceBilling,
} from '@/db/queries';
import {
  epochToIsoString,
  extractStripeId,
  normalizeWorkspacePlan,
  resolvePlanFromPriceId,
  verifyStripeBillingWebhook,
  type StripeBillingEventObject,
} from '@/lib/billing';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

async function resolveTargetWorkspace(obj: StripeBillingEventObject) {
  const metadataWsId =
    obj.metadata?.workspaceId?.trim() || obj.client_reference_id?.trim() || '';
  if (metadataWsId) {
    const byId = await getWorkspaceById(metadataWsId);
    if (byId) return byId;
  }

  const subscriptionId =
    extractStripeId(obj.subscription) ||
    (obj.id?.startsWith('sub_') ? obj.id : null);
  if (subscriptionId) {
    const bySub = await getWorkspaceByStripeSubscriptionId(subscriptionId);
    if (bySub) return bySub;
  }

  const customerId = extractStripeId(obj.customer);
  if (customerId) {
    const byCustomer = await getWorkspaceByStripeCustomerId(customerId);
    if (byCustomer) return byCustomer;
  }

  return null;
}

export async function POST(request: Request) {
  const rate = checkRateLimit(request, 'billing-webhook:stripe', {
    limit: 120,
    windowMs: 60_000,
  });
  if (!rate.allowed) {
    return rateLimitResponse(rate);
  }

  const rawBody = await request.text();
  const signatureHeader = request.headers.get('stripe-signature') ?? '';

  const verified = verifyStripeBillingWebhook({ rawBody, signatureHeader });
  if (!verified.ok) {
    return NextResponse.json({ error: verified.error }, { status: 400 });
  }

  const { event } = verified;
  const obj = event.data?.object;
  if (!obj) {
    return NextResponse.json({ received: true }, { status: 200 });
  }

  const workspace = await resolveTargetWorkspace(obj);
  if (!workspace) {
    // Acknowledge unknown events cleanly so Stripe doesn't retry indefinitely
    return NextResponse.json(
      { received: true, ignored: 'workspace_not_found' },
      { status: 200 }
    );
  }

  const customerId = extractStripeId(obj.customer);
  const priceId = obj.items?.data?.[0]?.price?.id ?? null;
  const periodEndEpoch =
    obj.current_period_end ?? obj.items?.data?.[0]?.current_period_end ?? null;
  const periodEndIso = epochToIsoString(periodEndEpoch);

  switch (event.type) {
    case 'checkout.session.completed': {
      const rawPlan = obj.metadata?.plan;
      const plan =
        rawPlan === 'pro' || rawPlan === 'team' ? rawPlan : workspace.plan;
      const subscriptionId = extractStripeId(obj.subscription);
      await updateWorkspaceBilling(workspace.id, {
        plan: normalizeWorkspacePlan(plan),
        subscriptionStatus: 'active',
        ...(customerId ? { stripeCustomerId: customerId } : {}),
        ...(subscriptionId ? { stripeSubscriptionId: subscriptionId } : {}),
      });
      break;
    }

    case 'customer.subscription.created':
    case 'customer.subscription.updated': {
      const mappedPlan = resolvePlanFromPriceId(priceId);
      const metadataPlan =
        obj.metadata?.plan === 'pro' || obj.metadata?.plan === 'team'
          ? obj.metadata.plan
          : null;
      const subscriptionId = obj.id?.startsWith('sub_')
        ? obj.id
        : extractStripeId(obj.subscription);
      const nextStatus = obj.status ?? workspace.subscriptionStatus ?? 'active';
      const nextPlan =
        nextStatus === 'canceled'
          ? 'free'
          : mappedPlan ?? metadataPlan ?? workspace.plan;

      await updateWorkspaceBilling(workspace.id, {
        plan: nextPlan,
        subscriptionStatus: nextStatus,
        ...(customerId ? { stripeCustomerId: customerId } : {}),
        ...(subscriptionId ? { stripeSubscriptionId: subscriptionId } : {}),
        ...(periodEndIso ? { billingCurrentPeriodEnd: periodEndIso } : {}),
      });
      break;
    }

    case 'customer.subscription.deleted': {
      await updateWorkspaceBilling(workspace.id, {
        plan: 'free',
        subscriptionStatus: 'canceled',
        ...(customerId ? { stripeCustomerId: customerId } : {}),
        ...(periodEndIso ? { billingCurrentPeriodEnd: periodEndIso } : {}),
      });
      break;
    }

    case 'invoice.payment_failed': {
      await updateWorkspaceBilling(workspace.id, {
        subscriptionStatus: 'past_due',
        ...(customerId ? { stripeCustomerId: customerId } : {}),
      });
      break;
    }

    case 'invoice.paid': {
      await updateWorkspaceBilling(workspace.id, {
        subscriptionStatus: 'active',
        ...(customerId ? { stripeCustomerId: customerId } : {}),
        ...(periodEndIso ? { billingCurrentPeriodEnd: periodEndIso } : {}),
      });
      break;
    }

    default:
      break;
  }

  return NextResponse.json(
    { received: true, workspaceId: workspace.id, eventType: event.type },
    { status: 200 }
  );
}
