import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as billingWebhookRoute } from '@/app/api/billing/webhook/stripe/route';
import { GET as analyticsRoute } from '@/app/api/forms/[id]/analytics/route';
import { POST as checkoutRoute } from '@/app/api/forms/[id]/checkout/route';
import { POST as publishRoute } from '@/app/api/forms/[id]/publish/route';
import { PATCH as patchFormRoute } from '@/app/api/forms/[id]/route';
import { POST as submitRoute } from '@/app/api/forms/[id]/submit/route';
import { POST as createFormRoute } from '@/app/api/forms/route';
import { GET as getBillingRoute } from '@/app/api/workspaces/[id]/billing/route';
import { POST as billingCheckoutRoute } from '@/app/api/workspaces/[id]/billing/checkout/route';
import { POST as billingPortalRoute } from '@/app/api/workspaces/[id]/billing/portal/route';
import { POST as inviteMemberRoute } from '@/app/api/workspaces/[id]/members/route';
import { POST as createWorkspaceRoute } from '@/app/api/workspaces/route';
import { ensureSeeded } from '@/db';
import {
  deleteForm,
  getWorkspaceById,
  updateWorkspaceBilling,
  updateWorkspaceSecrets,
} from '@/db/queries';
import { submissions, workspaces } from '@/db/schema';
import { setTestAuthSession } from '@/lib/auth';
import {
  createBillingCheckoutSession,
  createBillingPortalSession,
  getWorkspaceEntitlementsFromRow,
} from '@/lib/billing';
import { signStripeWebhookPayload } from '@/lib/payments/stripe';
import { eq } from 'drizzle-orm';

const savedEnv: Record<string, string | undefined> = {};
const ENV_KEYS = [
  'PERGUNTA_MULTI_TENANT',
  'STRIPE_BILLING_SECRET_KEY',
  'STRIPE_BILLING_WEBHOOK_SECRET',
  'STRIPE_PRICE_PRO_MONTHLY',
  'STRIPE_PRICE_TEAM_MONTHLY',
  'APP_BASE_URL',
];

const createdFormIds: string[] = [];
const createdWorkspaceIds: string[] = [];

function jsonReq(url: string, method: string, body: unknown): Request {
  return new Request(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  for (const key of ENV_KEYS) {
    savedEnv[key] = process.env[key];
  }
  process.env.PERGUNTA_MULTI_TENANT = 'true';
  process.env.STRIPE_BILLING_SECRET_KEY = 'sk_test_billing_key';
  process.env.STRIPE_BILLING_WEBHOOK_SECRET = 'whsec_test_billing_secret';
  process.env.STRIPE_PRICE_PRO_MONTHLY = 'price_pro_monthly_test';
  process.env.STRIPE_PRICE_TEAM_MONTHLY = 'price_team_monthly_test';
  process.env.APP_BASE_URL = 'https://pergunta.eu';
});

afterEach(async () => {
  setTestAuthSession(undefined);
  vi.restoreAllMocks();
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
  while (createdFormIds.length > 0) {
    await deleteForm(createdFormIds.pop()!);
  }
  const db = await ensureSeeded();
  while (createdWorkspaceIds.length > 0) {
    await db
      .delete(workspaces)
      .where(eq(workspaces.id, createdWorkspaceIds.pop()!));
  }
});

describe('SaaS Billing & Cloud-only Entitlements', () => {
  it('keeps self-hosted MIT mode 100% unlocked when PERGUNTA_MULTI_TENANT is false', () => {
    const ent = getWorkspaceEntitlementsFromRow(
      { plan: 'free', subscriptionStatus: null },
      { multiTenant: false }
    );
    expect(ent).toMatchObject({
      effectivePlan: 'team',
      multiTenant: false,
      monthlySubmissionsLimit: null,
      hideBranding: true,
      payments: true,
      emails: true,
      publishAndAnalytics: true,
      teamRbac: true,
      maxWorkspaces: null,
    });
  });

  it('enforces Free, Pro, and Team entitlements in multi-tenant Cloud mode', async () => {
    const owner = {
      sub: `billing-owner-${Date.now()}`,
      name: 'Cloud Founder',
      email: `founder-${Date.now()}@pergunta.eu`,
      emailVerified: true,
    };
    setTestAuthSession(owner);

    const wsRes = await createWorkspaceRoute(
      jsonReq('http://localhost/api/workspaces', 'POST', { name: 'Free Cloud WS' })
    );
    expect(wsRes.status).toBe(201);
    const { workspace } = await wsRes.json();
    createdWorkspaceIds.push(workspace.id);

    // Free plan blocks creating a 2nd workspace
    const secondWs = await createWorkspaceRoute(
      jsonReq('http://localhost/api/workspaces', 'POST', { name: 'Second WS' })
    );
    expect(secondWs.status).toBe(402);

    const formRes = await createFormRoute(
      jsonReq('http://localhost/api/forms', 'POST', {
        title: 'Cloud Test Form',
        workspaceId: workspace.id,
        blocks: [
          { id: 'b1', key: 'name', type: 'text', label: 'Name' },
          {
            id: 'p1',
            key: 'pay',
            type: 'payment',
            label: 'Pay',
            paymentProvider: 'mollie',
            amountExpression: '10',
          },
        ],
        serverScript:
          'function onBeforePay() { return { amountCents: 1000, currency: "EUR", description: "Cloud test" }; } function onSubmit() { return { ok: true }; }',
      })
    );
    expect(formRes.status).toBe(201);
    const { form } = await formRes.json();
    createdFormIds.push(form.id);

    // Free blocks hideBranding, publish, analytics, checkout, and member invites
    const hideRes = await patchFormRoute(
      jsonReq(`http://localhost/api/forms/${form.id}`, 'PATCH', {
        theme: { hideBranding: true },
      }),
      { params: Promise.resolve({ id: form.id }) }
    );
    expect(hideRes.status).toBe(402);

    const pubRes = await publishRoute(
      jsonReq(`http://localhost/api/forms/${form.id}/publish`, 'POST', {
        action: 'publish',
      }),
      { params: Promise.resolve({ id: form.id }) }
    );
    expect(pubRes.status).toBe(402);

    const analyticsRes = await analyticsRoute(
      new Request(`http://localhost/api/forms/${form.id}/analytics`),
      { params: Promise.resolve({ id: form.id }) }
    );
    expect(analyticsRes.status).toBe(402);

    // Free + no key configured returns 400 guiding user to test_... key
    const noKeyCheckoutRes = await checkoutRoute(
      jsonReq(`http://localhost/api/forms/${form.id}/checkout`, 'POST', {
        values: { name: 'Ada' },
      }),
      { params: Promise.resolve({ id: form.id }) }
    );
    expect(noKeyCheckoutRes.status).toBe(400);
    const noKeyJson = await noKeyCheckoutRes.json();
    expect(noKeyJson.error).toContain('test_...');

    // Free + live Mollie key is blocked with 402
    await updateWorkspaceSecrets(workspace.id, {
      MOLLIE_API_KEY: 'live_cloud_blocked_key',
    });
    const liveKeyCheckoutRes = await checkoutRoute(
      jsonReq(`http://localhost/api/forms/${form.id}/checkout`, 'POST', {
        values: { name: 'Ada' },
      }),
      { params: Promise.resolve({ id: form.id }) }
    );
    expect(liveKeyCheckoutRes.status).toBe(402);
    const liveKeyJson = await liveKeyCheckoutRes.json();
    expect(liveKeyJson.code).toBe('PLAN_FEATURE_LOCKED');
    expect(liveKeyJson.requiredPlan).toBe('pro');

    // Free + unknown prefix key fails closed with 402
    await updateWorkspaceSecrets(workspace.id, {
      MOLLIE_API_KEY: 'custom_unknown_key',
    });
    const unknownKeyCheckoutRes = await checkoutRoute(
      jsonReq(`http://localhost/api/forms/${form.id}/checkout`, 'POST', {
        values: { name: 'Ada' },
      }),
      { params: Promise.resolve({ id: form.id }) }
    );
    expect(unknownKeyCheckoutRes.status).toBe(402);

    // Free + test Mollie key is allowed end-to-end
    await updateWorkspaceSecrets(workspace.id, {
      MOLLIE_API_KEY: 'test_free_sandbox_key',
    });
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: 'tr_free_test_1',
          status: 'open',
          _links: {
            checkout: { href: 'https://www.mollie.com/checkout/test/1' },
          },
        }),
        { status: 201 }
      )
    );
    const testKeyCheckoutRes = await checkoutRoute(
      jsonReq(`http://localhost/api/forms/${form.id}/checkout`, 'POST', {
        values: { name: 'Ada' },
      }),
      { params: Promise.resolve({ id: form.id }) }
    );
    expect(testKeyCheckoutRes.status).toBe(201);
    const testKeyJson = await testKeyCheckoutRes.json();
    expect(testKeyJson.checkoutUrl).toBe(
      'https://www.mollie.com/checkout/test/1'
    );

    // Clear workspace payment key before quota checks
    await updateWorkspaceSecrets(workspace.id, {
      MOLLIE_API_KEY: null,
    });

    const inviteRes = await inviteMemberRoute(
      jsonReq(`http://localhost/api/workspaces/${workspace.id}/members`, 'POST', {
        email: 'teammate@pergunta.eu',
        role: 'editor',
      }),
      { params: Promise.resolve({ id: workspace.id }) }
    );
    expect(inviteRes.status).toBe(402);

    // Simulate hitting 250 monthly submissions on Free (1 already created by test checkout)
    const db = await ensureSeeded();
    const now = new Date().toISOString();
    await db.insert(submissions).values(
      Array.from({ length: 249 }, (_, idx) => ({
        id: `quota-${workspace.id}-${idx}`,
        formId: form.id,
        valuesJson: '{}',
        createdAt: now,
      }))
    );

    const plainFormRes = await createFormRoute(
      jsonReq('http://localhost/api/forms', 'POST', {
        title: 'Plain Quota Form',
        workspaceId: workspace.id,
        blocks: [{ id: 't1', key: 'name', type: 'text', label: 'Name' }],
        serverScript: 'function onSubmit() { return { ok: true }; }',
      })
    );
    const { form: plainForm } = await plainFormRes.json();
    createdFormIds.push(plainForm.id);

    const blockedSubmit = await submitRoute(
      jsonReq(`http://localhost/api/forms/${plainForm.id}/submit`, 'POST', {
        values: { name: 'Over limit' },
      }),
      { params: Promise.resolve({ id: plainForm.id }) }
    );
    expect(blockedSubmit.status).toBe(402);
    const blockedJson = await blockedSubmit.json();
    expect(blockedJson.code).toBe('PLAN_LIMIT_REACHED');

    // Upgrade to Pro: unlocks submit, hideBranding, publish, analytics, and checkout gate; still blocks member invites
    await updateWorkspaceBilling(workspace.id, {
      plan: 'pro',
      subscriptionStatus: 'active',
    });

    const proSubmit = await submitRoute(
      jsonReq(`http://localhost/api/forms/${plainForm.id}/submit`, 'POST', {
        values: { name: 'Allowed on Pro' },
      }),
      { params: Promise.resolve({ id: plainForm.id }) }
    );
    expect(proSubmit.status).toBe(201);

    const proHide = await patchFormRoute(
      jsonReq(`http://localhost/api/forms/${form.id}`, 'PATCH', {
        theme: { hideBranding: true },
      }),
      { params: Promise.resolve({ id: form.id }) }
    );
    expect(proHide.status).toBe(200);

    const proPub = await publishRoute(
      jsonReq(`http://localhost/api/forms/${form.id}/publish`, 'POST', {
        action: 'publish',
      }),
      { params: Promise.resolve({ id: form.id }) }
    );
    expect(proPub.status).toBe(200);

    const proAnalytics = await analyticsRoute(
      new Request(`http://localhost/api/forms/${form.id}/analytics`),
      { params: Promise.resolve({ id: form.id }) }
    );
    expect(proAnalytics.status).toBe(200);

    // Checkout now passes the 402 plan gate with no key (400) and with a live key (201)
    const proCheckout = await checkoutRoute(
      jsonReq(`http://localhost/api/forms/${form.id}/checkout`, 'POST', {
        values: { name: 'Ada' },
      }),
      { params: Promise.resolve({ id: form.id }) }
    );
    expect(proCheckout.status).toBe(400);

    await updateWorkspaceSecrets(workspace.id, {
      MOLLIE_API_KEY: 'live_pro_allowed_key',
    });
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: 'tr_pro_live_1',
          status: 'open',
          _links: {
            checkout: { href: 'https://www.mollie.com/checkout/live/1' },
          },
        }),
        { status: 201 }
      )
    );
    const proLiveCheckout = await checkoutRoute(
      jsonReq(`http://localhost/api/forms/${form.id}/checkout`, 'POST', {
        values: { name: 'Ada' },
      }),
      { params: Promise.resolve({ id: form.id }) }
    );
    expect(proLiveCheckout.status).toBe(201);

    const proInvite = await inviteMemberRoute(
      jsonReq(`http://localhost/api/workspaces/${workspace.id}/members`, 'POST', {
        email: 'teammate@pergunta.eu',
        role: 'editor',
      }),
      { params: Promise.resolve({ id: workspace.id }) }
    );
    expect(proInvite.status).toBe(402);

    // Upgrade to Team: unlocks member invites and 2nd workspace
    await updateWorkspaceBilling(workspace.id, {
      plan: 'team',
      subscriptionStatus: 'active',
    });
    const teamInvite = await inviteMemberRoute(
      jsonReq(`http://localhost/api/workspaces/${workspace.id}/members`, 'POST', {
        email: 'teammate@pergunta.eu',
        role: 'editor',
      }),
      { params: Promise.resolve({ id: workspace.id }) }
    );
    expect(teamInvite.status).toBe(201);

    const teamSecondWs = await createWorkspaceRoute(
      jsonReq('http://localhost/api/workspaces', 'POST', { name: 'Second WS' })
    );
    expect(teamSecondWs.status).toBe(201);
    const { workspace: ws2 } = await teamSecondWs.json();
    createdWorkspaceIds.push(ws2.id);
  });

  it('handles Stripe Billing checkout, portal, and webhook lifecycle transitions', async () => {
    const owner = {
      sub: `stripe-owner-${Date.now()}`,
      name: 'Stripe Owner',
      email: `stripe-${Date.now()}@pergunta.eu`,
      emailVerified: true,
    };
    setTestAuthSession(owner);

    const wsRes = await createWorkspaceRoute(
      jsonReq('http://localhost/api/workspaces', 'POST', { name: 'Webhook WS' })
    );
    const { workspace } = await wsRes.json();
    createdWorkspaceIds.push(workspace.id);

    // Unit-check checkout & portal request formation with mocked fetch
    const fetchSpy = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'cs_test_123',
            url: 'https://checkout.stripe.com/c/pay/cs_test_123',
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            url: 'https://billing.stripe.com/p/session/test_portal',
          }),
          { status: 200 }
        )
      );

    const session = await createBillingCheckoutSession({
      workspaceId: workspace.id,
      workspaceName: workspace.name,
      plan: 'pro',
      customerEmail: owner.email,
      successUrl: 'https://pergunta.eu/dashboard?view=billing&billing=success',
      cancelUrl: 'https://pergunta.eu/dashboard?view=billing&billing=canceled',
      fetchImpl: fetchSpy,
    });
    expect(session.sessionId).toBe('cs_test_123');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const checkoutBody = String(fetchSpy.mock.calls[0]?.[1]?.body ?? '');
    expect(checkoutBody).toContain('mode=subscription');
    expect(checkoutBody).toContain('price_pro_monthly_test');
    expect(checkoutBody).toContain(`metadata%5BworkspaceId%5D=${workspace.id}`);

    const portal = await createBillingPortalSession({
      customerId: 'cus_test_123',
      returnUrl: 'https://pergunta.eu/dashboard?view=billing',
      fetchImpl: fetchSpy,
    });
    expect(portal.url).toContain('billing.stripe.com');

    // Invalid webhook signature is rejected
    const badHook = await billingWebhookRoute(
      new Request('http://localhost/api/billing/webhook/stripe', {
        method: 'POST',
        headers: { 'stripe-signature': 't=123,v1=deadbeef' },
        body: '{}',
      })
    );
    expect(badHook.status).toBe(400);

    const sendSignedEvent = async (payload: object) => {
      const raw = JSON.stringify(payload);
      const sig = signStripeWebhookPayload(
        raw,
        process.env.STRIPE_BILLING_WEBHOOK_SECRET!
      );
      return billingWebhookRoute(
        new Request('http://localhost/api/billing/webhook/stripe', {
          method: 'POST',
          headers: { 'stripe-signature': sig },
          body: raw,
        })
      );
    };

    // 1. checkout.session.completed (unpaid SEPA) -> pro / incomplete
    const evtUnpaid = await sendSignedEvent({
      id: `evt_unpaid_${workspace.id}`,
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_test_unpaid',
          customer: 'cus_live_1',
          subscription: 'sub_live_1',
          payment_status: 'unpaid',
          metadata: { workspaceId: workspace.id, plan: 'pro' },
        },
      },
    });
    expect(evtUnpaid.status).toBe(200);
    let updated = await getWorkspaceById(workspace.id);
    expect(updated?.plan).toBe('pro');
    expect(updated?.subscriptionStatus).toBe('incomplete');

    // Duplicate event.id is ignored cleanly
    const evtDup = await sendSignedEvent({
      id: `evt_unpaid_${workspace.id}`,
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_test_unpaid',
          customer: 'cus_live_1',
          subscription: 'sub_live_1',
          payment_status: 'paid',
          metadata: { workspaceId: workspace.id, plan: 'team' },
        },
      },
    });
    expect(evtDup.status).toBe(200);
    expect((await evtDup.json()).duplicate).toBe(true);
    expect((await getWorkspaceById(workspace.id))?.plan).toBe('pro');

    // 1b. checkout.session.completed (paid) -> pro / active
    const evt1 = await sendSignedEvent({
      id: `evt_paid_${workspace.id}`,
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_test_123',
          customer: 'cus_live_1',
          subscription: 'sub_live_1',
          payment_status: 'paid',
          metadata: { workspaceId: workspace.id, plan: 'pro' },
        },
      },
    });
    expect(evt1.status).toBe(200);
    updated = await getWorkspaceById(workspace.id);
    expect(updated?.plan).toBe('pro');
    expect(updated?.subscriptionStatus).toBe('active');
    expect(updated?.stripeCustomerId).toBe('cus_live_1');
    expect(updated?.stripeSubscriptionId).toBe('sub_live_1');

    // Active subscriber calling /billing/checkout is routed to Portal (no duplicate subscription)
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          url: 'https://billing.stripe.com/p/session/upgrade_portal',
        }),
        { status: 200 }
      )
    );
    const activeUpgradeRes = await billingCheckoutRoute(
      jsonReq(
        `http://localhost/api/workspaces/${workspace.id}/billing/checkout`,
        'POST',
        { plan: 'team' }
      ),
      { params: Promise.resolve({ id: workspace.id }) }
    );
    expect(activeUpgradeRes.status).toBe(200);
    expect(await activeUpgradeRes.json()).toEqual({
      url: 'https://billing.stripe.com/p/session/upgrade_portal',
      portal: true,
    });

    // 2. customer.subscription.updated -> team via price ID
    const periodEnd = Math.floor(Date.now() / 1000) + 30 * 86400;
    const evt2 = await sendSignedEvent({
      type: 'customer.subscription.updated',
      data: {
        object: {
          id: 'sub_live_1',
          customer: 'cus_live_1',
          status: 'active',
          current_period_end: periodEnd,
          items: { data: [{ price: { id: 'price_team_monthly_test' } }] },
        },
      },
    });
    expect(evt2.status).toBe(200);
    updated = await getWorkspaceById(workspace.id);
    expect(updated?.plan).toBe('team');
    expect(updated?.billingCurrentPeriodEnd).toBeTruthy();

    // 3. invoice.payment_failed -> past_due
    const evt3 = await sendSignedEvent({
      type: 'invoice.payment_failed',
      data: {
        object: {
          customer: 'cus_live_1',
          subscription: 'sub_live_1',
        },
      },
    });
    expect(evt3.status).toBe(200);
    expect((await getWorkspaceById(workspace.id))?.subscriptionStatus).toBe(
      'past_due'
    );

    // 4. GET /api/workspaces/[id]/billing reflects live state
    const snapRes = await getBillingRoute(
      new Request(`http://localhost/api/workspaces/${workspace.id}/billing`),
      { params: Promise.resolve({ id: workspace.id }) }
    );
    expect(snapRes.status).toBe(200);
    const snap = await snapRes.json();
    expect(snap.effectivePlan).toBe('team');
    expect(snap.subscriptionStatus).toBe('past_due');
    expect(snap.hasCustomer).toBe(true);

    // 5. customer.subscription.deleted -> free / canceled
    const evt4 = await sendSignedEvent({
      type: 'customer.subscription.deleted',
      data: {
        object: {
          id: 'sub_live_1',
          customer: 'cus_live_1',
          status: 'canceled',
        },
      },
    });
    expect(evt4.status).toBe(200);
    updated = await getWorkspaceById(workspace.id);
    expect(updated?.plan).toBe('free');
    expect(updated?.subscriptionStatus).toBe('canceled');

    // Billing route endpoints enforce auth/admin role cleanly via mocked global fetch
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: 'cs_route_1',
          url: 'https://checkout.stripe.com/c/pay/cs_route_1',
        }),
        { status: 200 }
      )
    );
    const routeCheckoutRes = await billingCheckoutRoute(
      jsonReq(
        `http://localhost/api/workspaces/${workspace.id}/billing/checkout`,
        'POST',
        { plan: 'pro' }
      ),
      { params: Promise.resolve({ id: workspace.id }) }
    );
    expect(routeCheckoutRes.status).toBe(200);

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          url: 'https://billing.stripe.com/p/session/route_portal',
        }),
        { status: 200 }
      )
    );
    const routePortalRes = await billingPortalRoute(
      new Request(
        `http://localhost/api/workspaces/${workspace.id}/billing/portal`,
        { method: 'POST' }
      ),
      { params: Promise.resolve({ id: workspace.id }) }
    );
    expect(routePortalRes.status).toBe(200);
  });
});
