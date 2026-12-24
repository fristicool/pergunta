import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST as checkoutRoute } from '@/app/api/forms/[id]/checkout/route';
import { GET as statusRoute } from '@/app/api/forms/[id]/submissions/[submissionId]/status/route';
import { POST as paymentWebhookRoute } from '@/app/api/payments/webhook/[provider]/route';
import {
  GET as getWorkspacePaymentsRoute,
  PUT as putWorkspacePaymentsRoute,
} from '@/app/api/workspaces/[id]/payments/route';
import {
  createForm,
  createWorkspace,
  deleteForm,
  getEffectiveFormSecrets,
  getSubmissionById,
  kvGet,
  kvSet,
  updateWorkspaceBilling,
  upsertWorkspaceMember,
} from '@/db/queries';
import { setTestAuthSession } from '@/lib/auth';
import { resolvePaymentApiKey, signStripeWebhookPayload } from '@/lib/payments';

const createdFormIds: string[] = [];
const originalFetch = globalThis.fetch;

afterEach(async () => {
  vi.restoreAllMocks();
  globalThis.fetch = originalFetch;
  while (createdFormIds.length > 0) {
    const id = createdFormIds.pop()!;
    await deleteForm(id);
  }
});

function jsonReq(url: string, body: unknown): Request {
  return new Request(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('Native Payment Block (Mollie & Stripe)', () => {
  it('enforces server-authoritative pricing via onBeforePay, reserves/releases ctx.kv, and runs onPaymentSucceeded idempotently for Mollie', async () => {
    const form = await createForm({
      title: 'EU Workshop Ticket',
      description: '',
      blocks: [
        {
          id: 'qty',
          key: 'quantity',
          type: 'number',
          label: 'Tickets',
          required: true,
        },
        {
          id: 'email',
          key: 'email',
          type: 'email',
          label: 'Email',
          required: true,
        },
        {
          id: 'pay',
          key: 'payment',
          type: 'payment',
          label: 'Total due',
          paymentProvider: 'mollie',
          currency: 'EUR',
          amountExpression: '1',
        },
      ],
      clientScript: '',
      scriptConfig: {
        allowedDomains: [],
        secrets: { MOLLIE_API_KEY: 'test_mollie_key_123' },
      },
      serverScript: `
        async function onBeforePay({ values }) {
          const qty = Math.max(1, Math.floor(Number(values.quantity || 1)));
          return {
            amountCents: qty * 4900,
            currency: 'EUR',
            description: qty + ' workshop ticket(s)',
            reserveKv: { key: 'seats_left', quantity: qty },
          };
        }

        async function onPaymentSucceeded({ submissionId, payment, ctx }) {
          const seq = await ctx.kv.incr('paid_orders', 1);
          return {
            referenceCode: 'WS-2026-' + String(seq).padStart(4, '0'),
            paidCents: payment.amountCents,
            submissionId,
          };
        }
      `,
    });
    createdFormIds.push(form.id);

    await kvSet(form.id, 'seats_left', 3);

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = String(input);
      if (urlStr === 'https://api.mollie.com/v2/payments' && init?.method === 'POST') {
        const sent = JSON.parse(String(init.body));
        expect(sent.amount).toEqual({ currency: 'EUR', value: '98.00' });
        return new Response(
          JSON.stringify({
            id: 'tr_mollie_001',
            status: 'open',
            _links: { checkout: { href: 'https://www.mollie.com/checkout/select-method/001' } },
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (urlStr === 'https://api.mollie.com/v2/payments/tr_mollie_001') {
        return new Response(
          JSON.stringify({
            id: 'tr_mollie_001',
            status: 'paid',
            amount: { currency: 'EUR', value: '98.00' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('Not found', { status: 404 });
    });
    globalThis.fetch = fetchMock as typeof fetch;

    // 1. Checkout succeeds even when browser tries to tamper `total: 0.01`
    const checkoutRes = await checkoutRoute(
      jsonReq(`https://pergunta.eu/api/forms/${form.id}/checkout`, {
        values: { quantity: 2, email: 'ada@acme.eu', total: 0.01 },
      }),
      { params: Promise.resolve({ id: form.id }) }
    );
    expect(checkoutRes.status).toBe(201);
    const checkoutData = await checkoutRes.json();
    expect(checkoutData.checkoutUrl).toContain('mollie.com/checkout');
    expect(checkoutData.submission.paymentAmountCents).toBe(9800);
    expect(checkoutData.submission.paymentStatus).toBe('pending');
    expect(await kvGet(form.id, 'seats_left')).toBe(1);

    // 2. Trying to buy 2 more when only 1 seat remains returns 409 and preserves KV = 1
    const soldOutRes = await checkoutRoute(
      jsonReq(`https://pergunta.eu/api/forms/${form.id}/checkout`, {
        values: { quantity: 2, email: 'grace@acme.eu' },
      }),
      { params: Promise.resolve({ id: form.id }) }
    );
    expect(soldOutRes.status).toBe(409);
    expect(await kvGet(form.id, 'seats_left')).toBe(1);

    // 3. Verified Mollie webhook transitions to paid & runs onPaymentSucceeded once
    const webhookUrl = `https://pergunta.eu/api/payments/webhook/mollie?formId=${form.id}&submissionId=${checkoutData.submission.id}`;
    const wh1 = await paymentWebhookRoute(
      new Request(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'id=tr_mollie_001',
      }),
      { params: Promise.resolve({ provider: 'mollie' }) }
    );
    expect(wh1.status).toBe(200);
    const wh1Data = await wh1.json();
    expect(wh1Data.status).toBe('paid');
    expect(wh1Data.serverOutput).toBeUndefined();
    const persistedPaid = await getSubmissionById(checkoutData.submission.id);
    expect(persistedPaid?.serverOutput?.referenceCode).toBe('WS-2026-0001');

    // Duplicate webhook is idempotent (paid_orders stays 1)
    const wh2 = await paymentWebhookRoute(
      new Request(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'id=tr_mollie_001',
      }),
      { params: Promise.resolve({ provider: 'mollie' }) }
    );
    expect(wh2.status).toBe(200);
    expect(await kvGet(form.id, 'paid_orders')).toBe(1);

    // 4. Status endpoint requires signed statusToken (or owner auth) and returns invoice link when paid
    const unauthStatusRes = await statusRoute(
      new Request(`https://pergunta.eu/api/forms/${form.id}/submissions/${checkoutData.submission.id}/status`),
      { params: Promise.resolve({ id: form.id, submissionId: checkoutData.submission.id }) }
    );
    expect(unauthStatusRes.status).toBe(401);

    const statusRes = await statusRoute(
      new Request(
        `https://pergunta.eu/api/forms/${form.id}/submissions/${checkoutData.submission.id}/status?token=${encodeURIComponent(checkoutData.statusToken)}`
      ),
      { params: Promise.resolve({ id: form.id, submissionId: checkoutData.submission.id }) }
    );
    expect(statusRes.status).toBe(200);
    const statusData = await statusRes.json();
    expect(statusData.paymentStatus).toBe('paid');
    expect(statusData.serverOutput.referenceCode).toBe('WS-2026-0001');
    expect(statusData.invoiceDownloadUrl).toContain('invoice.pdf?downloadToken=');
  });

  it('releases reserved KV inventory exactly once on expired Mollie payment webhook', async () => {
    const form = await createForm({
      title: 'Limited Seat Release',
      description: '',
      blocks: [
        {
          id: 'pay',
          key: 'payment',
          type: 'payment',
          label: 'Seat',
          paymentProvider: 'mollie',
          currency: 'EUR',
          amountExpression: '25',
          reserveKvKey: 'seats_left',
        },
      ],
      clientScript: '',
      serverScript: '',
      scriptConfig: {
        allowedDomains: [],
        secrets: { MOLLIE_API_KEY: 'test_mollie_key_456' },
      },
    });
    createdFormIds.push(form.id);
    await kvSet(form.id, 'seats_left', 5);

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = String(input);
      if (urlStr === 'https://api.mollie.com/v2/payments' && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            id: 'tr_mollie_exp',
            status: 'open',
            _links: { checkout: { href: 'https://www.mollie.com/checkout/exp' } },
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          id: 'tr_mollie_exp',
          status: 'expired',
          amount: { currency: 'EUR', value: '25.00' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const checkoutRes = await checkoutRoute(
      jsonReq(`https://pergunta.eu/api/forms/${form.id}/checkout`, { values: {} }),
      { params: Promise.resolve({ id: form.id }) }
    );
    const { submission } = await checkoutRes.json();
    expect(await kvGet(form.id, 'seats_left')).toBe(4);

    const whUrl = `https://pergunta.eu/api/payments/webhook/mollie?formId=${form.id}&submissionId=${submission.id}`;
    await paymentWebhookRoute(
      new Request(whUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'id=tr_mollie_exp',
      }),
      { params: Promise.resolve({ provider: 'mollie' }) }
    );
    expect(await kvGet(form.id, 'seats_left')).toBe(5);

    // Duplicate expiry webhook does NOT double-release inventory
    await paymentWebhookRoute(
      new Request(whUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'id=tr_mollie_exp',
      }),
      { params: Promise.resolve({ provider: 'mollie' }) }
    );
    expect(await kvGet(form.id, 'seats_left')).toBe(5);
    expect((await getSubmissionById(submission.id))?.paymentStatus).toBe('expired');
  });

  it('creates Stripe Checkout session and rejects tampered Stripe-Signature webhooks', async () => {
    const whSecret = 'whsec_test_stripe_secret';
    const form = await createForm({
      title: 'Stripe Pro Checkout',
      description: '',
      blocks: [
        {
          id: 'pay',
          key: 'payment',
          type: 'payment',
          label: 'Pro plan',
          paymentProvider: 'stripe',
          currency: 'EUR',
          amountExpression: '49',
        },
      ],
      clientScript: '',
      serverScript: `
        async function onPaymentSucceeded({ payment }) {
          return { confirmed: true, amountCents: payment.amountCents };
        }
      `,
      scriptConfig: {
        allowedDomains: [],
        secrets: {
          STRIPE_SECRET_KEY: 'sk_test_123',
          STRIPE_WEBHOOK_SECRET: whSecret,
        },
      },
    });
    createdFormIds.push(form.id);

    globalThis.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          id: 'cs_test_001',
          url: 'https://checkout.stripe.com/c/pay/cs_test_001',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    ) as typeof fetch;

    const checkoutRes = await checkoutRoute(
      jsonReq(`https://pergunta.eu/api/forms/${form.id}/checkout`, { values: {} }),
      { params: Promise.resolve({ id: form.id }) }
    );
    expect(checkoutRes.status).toBe(201);
    const { submission, checkoutUrl } = await checkoutRes.json();
    expect(checkoutUrl).toContain('checkout.stripe.com');

    const eventBody = JSON.stringify({
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_test_001',
          amount_total: 4900,
          currency: 'eur',
          metadata: { formId: form.id, submissionId: submission.id },
        },
      },
    });

    // Tampered signature must fail with 400
    const badWh = await paymentWebhookRoute(
      new Request('https://pergunta.eu/api/payments/webhook/stripe', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Stripe-Signature': 't=12345,v1=deadbeef',
        },
        body: eventBody,
      }),
      { params: Promise.resolve({ provider: 'stripe' }) }
    );
    expect(badWh.status).toBe(400);

    // Valid signature marks submission paid
    const validSig = signStripeWebhookPayload(eventBody, whSecret);
    const goodWh = await paymentWebhookRoute(
      new Request('https://pergunta.eu/api/payments/webhook/stripe', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Stripe-Signature': validSig,
        },
        body: eventBody,
      }),
      { params: Promise.resolve({ provider: 'stripe' }) }
    );
    expect(goodWh.status).toBe(200);
    const goodData = await goodWh.json();
    expect(goodData.status).toBe('paid');
    expect(goodData.serverOutput).toBeUndefined();
    const persistedStripe = await getSubmissionById(submission.id);
    expect(persistedStripe?.serverOutput).toEqual({
      confirmed: true,
      amountCents: 4900,
    });

    // Refund webhook (ch_...) reconciles paid Checkout Session (cs_...) and preserves cs_ external ID
    const refundBody = JSON.stringify({
      type: 'charge.refunded',
      data: {
        object: {
          id: 'ch_test_001',
          amount: 4900,
          currency: 'eur',
          metadata: { formId: form.id, submissionId: submission.id },
        },
      },
    });
    const refundSig = signStripeWebhookPayload(refundBody, whSecret);
    const refundWh = await paymentWebhookRoute(
      new Request('https://pergunta.eu/api/payments/webhook/stripe', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Stripe-Signature': refundSig,
        },
        body: refundBody,
      }),
      { params: Promise.resolve({ provider: 'stripe' }) }
    );
    expect(refundWh.status).toBe(200);
    const refundedSub = await getSubmissionById(submission.id);
    expect(refundedSub?.paymentStatus).toBe('refunded');
    expect(refundedSub?.paymentExternalId).toBe('cs_test_001');
  });

  it('recomputes computed blocks server-side so tampering amountExpression target fails', async () => {
    const form = await createForm({
      title: 'Computed Total Tamper Check',
      description: '',
      blocks: [
        { id: 'qty', key: 'qty', type: 'number', label: 'Quantity', required: true },
        {
          id: 'total',
          key: 'total',
          type: 'computed',
          label: 'Total',
          expression: 'Number(values.qty || 1) * 50',
        },
        {
          id: 'pay',
          key: 'payment',
          type: 'payment',
          label: 'Pay',
          paymentProvider: 'mollie',
          currency: 'EUR',
          amountExpression: 'values.total',
        },
      ],
      clientScript: '',
      serverScript: '',
      scriptConfig: {
        allowedDomains: [],
        secrets: { MOLLIE_API_KEY: 'test_mollie_computed_key' },
      },
    });
    createdFormIds.push(form.id);

    globalThis.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          id: 'tr_comp_001',
          status: 'open',
          _links: { checkout: { href: 'https://www.mollie.com/checkout/comp' } },
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } }
      )
    ) as typeof fetch;

    const res = await checkoutRoute(
      jsonReq(`https://pergunta.eu/api/forms/${form.id}/checkout`, {
        values: { qty: 3, total: 0.01 },
      }),
      { params: Promise.resolve({ id: form.id }) }
    );
    expect(res.status).toBe(201);
    const data = await res.json();
    // 3 * 50 EUR = 15000 cents, NOT client-tampered 0.01 EUR (1 cent)
    expect(data.submission.paymentAmountCents).toBe(15000);
    expect(data.submission.values.total).toBe(150);
  });

  it('blocks global payment env fallback when PERGUNTA_MULTI_TENANT=true', () => {
    const prevMode = process.env.PERGUNTA_MULTI_TENANT;
    const prevMollie = process.env.MOLLIE_API_KEY;
    const prevStripe = process.env.STRIPE_SECRET_KEY;
    try {
      process.env.MOLLIE_API_KEY = 'global_mollie_key';
      process.env.STRIPE_SECRET_KEY = 'global_stripe_key';

      process.env.PERGUNTA_MULTI_TENANT = 'false';
      expect(resolvePaymentApiKey('mollie', {})).toBe('global_mollie_key');
      expect(resolvePaymentApiKey('stripe', {})).toBe('global_stripe_key');

      process.env.PERGUNTA_MULTI_TENANT = 'true';
      expect(resolvePaymentApiKey('mollie', {})).toBe('');
      expect(resolvePaymentApiKey('stripe', {})).toBe('');
      expect(resolvePaymentApiKey('mollie', { MOLLIE_API_KEY: 'tenant_key' })).toBe(
        'tenant_key'
      );
      expect(
        resolvePaymentApiKey('stripe', { STRIPE_SECRET_KEY: 'tenant_stripe' })
      ).toBe('tenant_stripe');
    } finally {
      if (prevMode === undefined) delete process.env.PERGUNTA_MULTI_TENANT;
      else process.env.PERGUNTA_MULTI_TENANT = prevMode;
      if (prevMollie === undefined) delete process.env.MOLLIE_API_KEY;
      else process.env.MOLLIE_API_KEY = prevMollie;
      if (prevStripe === undefined) delete process.env.STRIPE_SECRET_KEY;
      else process.env.STRIPE_SECRET_KEY = prevStripe;
    }
  });

  it('stores encrypted workspace payment keys, enforces RBAC, masks plaintext, and powers checkout + webhooks', async () => {
    const prevEncKey = process.env.PERGUNTA_ENCRYPTION_KEY;
    const prevMode = process.env.PERGUNTA_MULTI_TENANT;
    const prevMollieEnv = process.env.MOLLIE_API_KEY;
    const prevStripeEnv = process.env.STRIPE_SECRET_KEY;

    try {
      process.env.PERGUNTA_ENCRYPTION_KEY = 'workspace-payments-test-key-32b!';
      process.env.PERGUNTA_MULTI_TENANT = 'true';
      process.env.MOLLIE_API_KEY = 'global_should_be_ignored';
      process.env.STRIPE_SECRET_KEY = 'global_stripe_should_be_ignored';

      const ownerUser = {
        sub: `owner-${Date.now()}`,
        name: 'Workspace Owner',
        email: `owner-${Date.now()}@pergunta.eu`,
      };
      const devUser = {
        sub: `dev-${Date.now()}`,
        name: 'Dev User',
        email: `dev-${Date.now()}@pergunta.eu`,
      };
      const editorUser = {
        sub: `editor-${Date.now()}`,
        name: 'Editor User',
        email: `editor-${Date.now()}@pergunta.eu`,
      };

      const ws = await createWorkspace({
        name: 'EU Payments WS',
        ownerId: ownerUser.sub,
        ownerEmail: ownerUser.email,
      });
      await updateWorkspaceBilling(ws.id, {
        plan: 'pro',
        subscriptionStatus: 'active',
      });
      await upsertWorkspaceMember({
        workspaceId: ws.id,
        userId: devUser.sub,
        email: devUser.email,
        role: 'developer',
      });
      await upsertWorkspaceMember({
        workspaceId: ws.id,
        userId: editorUser.sub,
        email: editorUser.email,
        role: 'editor',
      });

      const mollieSecret = 'live_workspaceSecretMollieKey9876';
      const stripeSecret = 'sk_test_workspaceStripeKey4321';
      const stripeHook = 'whsec_workspaceHookSecret6543';

      // Editor cannot update workspace payment keys (403)
      setTestAuthSession(editorUser);
      const editorPut = await putWorkspacePaymentsRoute(
        new Request(`http://localhost/api/workspaces/${ws.id}/payments`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mollieApiKey: mollieSecret }),
        }),
        { params: Promise.resolve({ id: ws.id }) }
      );
      expect(editorPut.status).toBe(403);

      // Developer can save Mollie & Stripe keys; response never leaks plaintext
      setTestAuthSession(devUser);
      const devPut = await putWorkspacePaymentsRoute(
        new Request(`http://localhost/api/workspaces/${ws.id}/payments`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mollieApiKey: mollieSecret,
            stripeSecretKey: stripeSecret,
            stripeWebhookSecret: stripeHook,
          }),
        }),
        { params: Promise.resolve({ id: ws.id }) }
      );
      expect(devPut.status).toBe(200);
      const devPutText = await devPut.text();
      expect(devPutText).not.toContain(mollieSecret);
      expect(devPutText).not.toContain(stripeSecret);
      expect(devPutText).not.toContain(stripeHook);

      const devPutJson = JSON.parse(devPutText);
      expect(devPutJson.multiTenant).toBe(true);
      expect(devPutJson.envFallback).toEqual({ mollie: false, stripe: false });
      expect(devPutJson.mollie).toEqual({
        configured: true,
        mode: 'live',
        hint: 'live_••••9876',
      });
      expect(devPutJson.stripe).toEqual({
        configured: true,
        mode: 'test',
        hint: 'sk_test_••••4321',
        webhookConfigured: true,
        webhookHint: 'whsec_••••6543',
      });

      // Form inside workspace with empty form-level secrets inherits workspace keys
      const form = await createForm(
        {
          title: 'Inherited WS Checkout',
          description: '',
          workspaceId: ws.id,
          blocks: [
            {
              id: 'pay',
              key: 'payment',
              type: 'payment',
              label: 'Pay',
              required: true,
              paymentProvider: 'mollie',
              currency: 'EUR',
              amountExpression: '15',
            },
          ],
          clientScript: '',
          serverScript: '',
          scriptConfig: { allowedDomains: [], secrets: {} },
        },
        { ownerId: ownerUser.sub, workspaceId: ws.id }
      );
      createdFormIds.push(form.id);

      const inherited = await getEffectiveFormSecrets(form);
      expect(inherited.MOLLIE_API_KEY).toBe(mollieSecret);
      expect(inherited.STRIPE_SECRET_KEY).toBe(stripeSecret);

      // Form-level secret overrides workspace-level secret
      const overridden = await getEffectiveFormSecrets({
        ...form,
        scriptConfig: {
          allowedDomains: [],
          secrets: { MOLLIE_API_KEY: 'test_form_override_key' },
        },
      });
      expect(overridden.MOLLIE_API_KEY).toBe('test_form_override_key');

      // Checkout picks up workspace Mollie key automatically
      let seenAuthHeader = '';
      globalThis.fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
        const u = String(url);
        if (u.includes('api.mollie.com/v2/payments') && init?.method === 'POST') {
          seenAuthHeader = new Headers(init.headers).get('authorization') ?? '';
          return new Response(
            JSON.stringify({
              id: 'tr_ws_123',
              status: 'open',
              _links: {
                checkout: { href: 'https://www.mollie.com/checkout/select-method/ws123' },
              },
            }),
            { status: 201, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(
          JSON.stringify({
            id: 'tr_ws_123',
            status: 'paid',
            amount: { value: '15.00', currency: 'EUR' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch;

      const checkoutRes = await checkoutRoute(
        jsonReq(`http://localhost/api/forms/${form.id}/checkout`, { values: {} }),
        { params: Promise.resolve({ id: form.id }) }
      );
      expect(checkoutRes.status).toBe(201);
      expect(seenAuthHeader).toBe(`Bearer ${mollieSecret}`);

      const checkoutJson = await checkoutRes.json();
      const whRes = await paymentWebhookRoute(
        new Request(
          `http://localhost/api/payments/webhook/mollie?submissionId=${checkoutJson.submission.id}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: 'id=tr_ws_123',
          }
        ),
        { params: Promise.resolve({ provider: 'mollie' }) }
      );
      expect(whRes.status).toBe(200);
      const whJson = await whRes.json();
      expect(whJson.status).toBe('paid');

      // Clearing key with null works and GET reflects updated status
      setTestAuthSession(ownerUser);
      const clearRes = await putWorkspacePaymentsRoute(
        new Request(`http://localhost/api/workspaces/${ws.id}/payments`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mollieApiKey: null }),
        }),
        { params: Promise.resolve({ id: ws.id }) }
      );
      expect(clearRes.status).toBe(200);
      const getAfterClear = await getWorkspacePaymentsRoute(
        new Request(`http://localhost/api/workspaces/${ws.id}/payments`),
        { params: Promise.resolve({ id: ws.id }) }
      );
      expect(getAfterClear.status).toBe(200);
      const afterJson = await getAfterClear.json();
      expect(afterJson.mollie).toEqual({
        configured: false,
        mode: null,
        hint: null,
      });
      expect(afterJson.stripe.configured).toBe(true);
    } finally {
      setTestAuthSession(undefined);
      if (prevEncKey === undefined) delete process.env.PERGUNTA_ENCRYPTION_KEY;
      else process.env.PERGUNTA_ENCRYPTION_KEY = prevEncKey;
      if (prevMode === undefined) delete process.env.PERGUNTA_MULTI_TENANT;
      else process.env.PERGUNTA_MULTI_TENANT = prevMode;
      if (prevMollieEnv === undefined) delete process.env.MOLLIE_API_KEY;
      else process.env.MOLLIE_API_KEY = prevMollieEnv;
      if (prevStripeEnv === undefined) delete process.env.STRIPE_SECRET_KEY;
      else process.env.STRIPE_SECRET_KEY = prevStripeEnv;
    }
  });
});
