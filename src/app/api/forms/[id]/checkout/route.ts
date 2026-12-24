import { NextResponse } from 'next/server';
import {
  countWorkspaceSubmissionsForMonth,
  createSubmission,
  getEffectiveFormSecrets,
  getFormById,
  getFormWorkspaceEntitlements,
  getUserRoleForForm,
  kvIncr,
  resolveRuntimeForm,
  updateSubmissionPayment,
} from '@/db/queries';
import { getCurrentUser } from '@/lib/auth';
import {
  canUsePaymentKeyOnPlan,
  planFeatureBlockedResponse,
} from '@/lib/billing';
import {
  prepareServerSubmissionValues,
  validateRequiredBlocks,
} from '@/lib/engine/expression';
import {
  computeServerAuthoritativeAmountCents,
  createKvAdapter,
  runBeforePayAsync,
} from '@/lib/engine/server-runner';
import { getPaymentProvider, resolvePaymentApiKey } from '@/lib/payments';
import { signSubmissionStatusToken } from '@/lib/pdf-invoice';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';
import {
  submissionInputSchema,
  type Block,
  type PaymentProviderName,
  type PaymentReservation,
} from '@/lib/types';
import { parseJsonBody, validationErrorResponse } from '../../../_lib';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{ id: string }>;
};

function findPaymentBlock(blocks: Block[]): Block | null {
  for (const block of blocks) {
    if (block.type === 'payment') return block;
    if (block.type === 'section' && Array.isArray(block.children)) {
      const nested = findPaymentBlock(block.children);
      if (nested) return nested;
    }
  }
  return null;
}

function findCustomerEmail(
  blocks: Block[],
  values: Record<string, unknown>
): string | undefined {
  for (const block of blocks) {
    if (block.type === 'email' && block.key) {
      const raw = values[block.key];
      if (typeof raw === 'string' && raw.includes('@')) {
        return raw.trim();
      }
    }
    if (block.type === 'section' && Array.isArray(block.children)) {
      const nested = findCustomerEmail(block.children, values);
      if (nested) return nested;
    }
  }
  return undefined;
}

function resolveRequestOrigin(request: Request): string {
  const configured = process.env.APP_BASE_URL?.trim().replace(/\/+$/, '');
  if (configured) return configured;
  if (process.env.NODE_ENV === 'production') {
    console.warn(
      '[pergunta/checkout] APP_BASE_URL is not set; falling back to request origin header.'
    );
  }
  try {
    return new URL(request.url).origin;
  } catch {
    return 'http://localhost:3000';
  }
}

export async function POST(request: Request, context: RouteContext) {
  const { id } = await context.params;

  const rate = checkRateLimit(request, `checkout:${id}`, {
    limit: 20,
    windowMs: 60_000,
  });
  if (!rate.allowed) {
    return rateLimitResponse(rate);
  }

  const parsedBody = await parseJsonBody(request);
  if (!parsedBody.ok) {
    return NextResponse.json(
      { error: parsedBody.error },
      { status: parsedBody.status }
    );
  }

  if (
    !parsedBody.data ||
    typeof parsedBody.data !== 'object' ||
    Array.isArray(parsedBody.data)
  ) {
    return NextResponse.json(
      { error: 'Request body must be a JSON object' },
      { status: 400 }
    );
  }

  const validated = submissionInputSchema.safeParse(parsedBody.data);
  if (!validated.success) {
    return validationErrorResponse(validated.error);
  }

  const rawForm = await getFormById(id);
  if (!rawForm) {
    return NextResponse.json({ error: 'Form not found' }, { status: 404 });
  }

  const user = await getCurrentUser();
  const canEdit = user ? Boolean(await getUserRoleForForm(rawForm, user)) : false;
  const form = resolveRuntimeForm(rawForm, {
    allowDraft: Boolean(validated.data.staging && canEdit),
  });

  const { workspaceId, entitlements } = await getFormWorkspaceEntitlements(rawForm);
  if (
    entitlements.multiTenant &&
    workspaceId &&
    entitlements.monthlySubmissionsLimit !== null
  ) {
    const usedThisMonth = await countWorkspaceSubmissionsForMonth(workspaceId);
    if (usedThisMonth >= entitlements.monthlySubmissionsLimit) {
      return planFeatureBlockedResponse({
        message: `Monthly submission limit reached (${entitlements.monthlySubmissionsLimit}/month on ${entitlements.effectivePlan}). Upgrade your workspace plan to keep accepting checkouts.`,
        code: 'PLAN_LIMIT_REACHED',
        currentPlan: entitlements.effectivePlan,
        requiredPlan: entitlements.effectivePlan === 'free' ? 'pro' : 'team',
      });
    }
  }

  const paymentBlock = findPaymentBlock(form.blocks);
  if (!paymentBlock) {
    return NextResponse.json(
      { error: 'This form does not contain a payment block' },
      { status: 400 }
    );
  }

  const providerName: PaymentProviderName =
    paymentBlock.paymentProvider === 'stripe' ? 'stripe' : 'mollie';
  const effectiveSecrets = await getEffectiveFormSecrets(rawForm);
  const apiKey = resolvePaymentApiKey(providerName, effectiveSecrets);
  if (!apiKey) {
    if (entitlements.multiTenant && !entitlements.payments) {
      const testKeyLabel =
        providerName === 'stripe'
          ? 'Stripe test key (sk_test_...)'
          : 'Mollie test key (test_...)';
      return NextResponse.json(
        {
          error: `Payment provider "${providerName}" is not configured. Add a ${testKeyLabel} in Dashboard → Payments to test checkout flows free on the Free plan, or upgrade to Pro for live keys.`,
        },
        { status: 400 }
      );
    }
    const expectedSecret =
      providerName === 'stripe' ? 'STRIPE_SECRET_KEY' : 'MOLLIE_API_KEY';
    return NextResponse.json(
      {
        error: `Payment provider "${providerName}" is not configured. Add ${expectedSecret} in Dashboard → Payments, the Payment block inspector, form secrets, or server environment variables (self-hosted mode).`,
      },
      { status: 400 }
    );
  }

  if (!canUsePaymentKeyOnPlan(entitlements, apiKey)) {
    return planFeatureBlockedResponse({
      message:
        'Live Mollie & Stripe payments require Pergunta Cloud Pro or Team. Use a test API key (test_... or sk_test_...) to test checkout flows free on the Free plan.',
      currentPlan: entitlements.effectivePlan,
      requiredPlan: 'pro',
    });
  }

  const values = prepareServerSubmissionValues(
    form.blocks,
    validated.data.values
  );

  const requiredErrors = validateRequiredBlocks(form.blocks, values);
  const firstRequiredError = Object.values(requiredErrors)[0];
  if (firstRequiredError) {
    return NextResponse.json(
      { error: firstRequiredError, fieldErrors: requiredErrors },
      { status: 400 }
    );
  }

  // Strictly compute amount server-side (ignore any client-submitted amount or computed fields)
  const beforePay = await runBeforePayAsync(
    form.serverScript,
    {
      values,
      formMeta: {
        id: form.id,
        slug: form.slug,
        title: form.title,
        description: form.description,
      },
      scriptConfig: form.scriptConfig,
      user,
    },
    { kvStore: createKvAdapter(form.id, { dryRun: false }) }
  );

  if (!beforePay.ok) {
    return NextResponse.json(
      { error: beforePay.error || 'Failed to compute payment amount' },
      { status: 422 }
    );
  }

  const currency = (
    beforePay.currency ||
    paymentBlock.currency ||
    'EUR'
  ).toUpperCase();

  const amountCents = beforePay.found
    ? beforePay.amountCents ?? null
    : computeServerAuthoritativeAmountCents(paymentBlock, values, currency);

  if (
    amountCents === null ||
    !Number.isFinite(amountCents) ||
    amountCents <= 0
  ) {
    return NextResponse.json(
      {
        error:
          'Unable to determine a valid positive payment amount on the server. Define onBeforePay() in server.js or set amountExpression on the payment block.',
      },
      { status: 422 }
    );
  }
  const description = (
    beforePay.description ||
    paymentBlock.paymentDescription ||
    form.title ||
    'Pergunta payment'
  ).slice(0, 200);

  // Determine optional atomic KV inventory reservation
  let reservation: PaymentReservation | null = null;
  if (beforePay.reserveKv && beforePay.reserveKv.quantity > 0) {
    reservation = {
      kvKey: beforePay.reserveKv.key,
      quantity: beforePay.reserveKv.quantity,
      released: false,
    };
  } else if (paymentBlock.reserveKvKey?.trim()) {
    const qtyKey = paymentBlock.reserveQuantityKey?.trim();
    const rawQty = qtyKey ? Number(values[qtyKey]) : 1;
    const qty =
      Number.isFinite(rawQty) && rawQty > 0 ? Math.floor(rawQty) : 1;
    reservation = {
      kvKey: paymentBlock.reserveKvKey.trim(),
      quantity: qty,
      released: false,
    };
  }

  let reservationReserved = false;
  if (reservation) {
    const updated = await kvIncr(
      form.id,
      reservation.kvKey,
      -reservation.quantity
    );
    const remaining = typeof updated === 'number' ? updated : -1;
    if (remaining < 0) {
      await kvIncr(form.id, reservation.kvKey, reservation.quantity);
      return NextResponse.json(
        { error: 'Insufficient inventory for this order.' },
        { status: 409 }
      );
    }
    reservationReserved = true;
  }

  // Persist pending submission inside rollback guard so inventory never leaks
  let submission: Awaited<ReturnType<typeof createSubmission>> | null = null;
  try {
    submission = await createSubmission({
      formId: form.id,
      values,
      serverOutput: null,
      paymentStatus: 'pending',
      paymentProvider: providerName,
      paymentAmountCents: Math.round(amountCents),
      paymentCurrency: currency,
      paymentReservation: reservation,
    });

    const origin = resolveRequestOrigin(request);
    const statusToken = signSubmissionStatusToken(form.id, submission.id);
    const redirectUrl = `${origin}/f/${encodeURIComponent(form.slug)}?payment_return=${encodeURIComponent(submission.id)}&token=${encodeURIComponent(statusToken)}`;
    const webhookUrl = `${origin}/api/payments/webhook/${providerName}?formId=${encodeURIComponent(form.id)}&submissionId=${encodeURIComponent(submission.id)}`;
    const customerEmail = findCustomerEmail(form.blocks, values);

    const provider = getPaymentProvider(providerName);
    const checkout = await provider.createCheckout({
      apiKey,
      amountCents: Math.round(amountCents),
      currency,
      description,
      redirectUrl,
      cancelUrl: redirectUrl,
      webhookUrl,
      customerEmail,
      metadata: {
        ...(beforePay.metadata ?? {}),
        formId: form.id,
        submissionId: submission.id,
      },
    });

    const updatedSubmission = await updateSubmissionPayment(submission.id, {
      paymentExternalId: checkout.externalId,
      paymentCheckoutUrl: checkout.checkoutUrl,
      paymentStatus: checkout.status,
    });

    return NextResponse.json(
      {
        submission: updatedSubmission ?? submission,
        checkoutUrl: checkout.checkoutUrl,
        statusToken,
      },
      { status: 201 }
    );
  } catch (err) {
    if (reservation && reservationReserved) {
      await kvIncr(form.id, reservation.kvKey, reservation.quantity).catch(() => {});
      reservation = { ...reservation, released: true };
    }
    if (submission) {
      await updateSubmissionPayment(submission.id, {
        paymentStatus: 'failed',
        paymentReservation: reservation,
      }).catch(() => {});
    }
    const message =
      err instanceof Error ? err.message : 'Failed to initiate payment checkout';
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
