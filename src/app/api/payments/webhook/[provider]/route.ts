import { NextResponse } from 'next/server';
import {
  claimSubmissionPaidTransition,
  claimSubmissionReservationRelease,
  createWebhookDelivery,
  getEffectiveFormSecrets,
  getFormById,
  getFormWorkspaceEntitlements,
  getSubmissionById,
  getSubmissionByPaymentExternalId,
  kvIncr,
  resolveRuntimeForm,
  updateSubmissionPayment,
} from '@/db/queries';
import { dispatchFormEmails } from '@/lib/email';
import {
  createKvAdapter,
  runPaymentSucceededAsync,
  runServerScriptAsync,
} from '@/lib/engine/server-runner';
import {
  getPaymentProvider,
  resolvePaymentApiKey,
  resolvePaymentWebhookSecret,
} from '@/lib/payments';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';
import type { PaymentProviderName } from '@/lib/types';
import { readRawBodyCapped } from '../../../_lib';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{ provider: string }>;
};

export async function POST(request: Request, context: RouteContext) {
  const { provider: rawProvider } = await context.params;
  if (rawProvider !== 'mollie' && rawProvider !== 'stripe') {
    return NextResponse.json(
      { error: 'Unsupported payment provider' },
      { status: 400 }
    );
  }
  const providerName: PaymentProviderName = rawProvider;
  const rate = checkRateLimit(request, `payment-webhook:${providerName}`, {
    limit: 120,
    windowMs: 60_000,
  });
  if (!rate.allowed) {
    return rateLimitResponse(rate);
  }
  const provider = getPaymentProvider(providerName);

  const bodyResult = await readRawBodyCapped(request, 1024 * 1024);
  if (!bodyResult.ok) {
    return NextResponse.json(
      { error: bodyResult.error },
      { status: bodyResult.status }
    );
  }
  const rawBody = bodyResult.text;
  const url = new URL(request.url);
  const querySubmissionId = url.searchParams.get('submissionId')?.trim() || '';
  const queryFormId = url.searchParams.get('formId')?.trim() || '';

  // Load credential form hint ONLY to verify the webhook signature/API call;
  // do NOT trust query params to select the target submission before verification.
  let hintedSubmissionId = querySubmissionId;
  let hintedExternalId = '';
  if (providerName === 'mollie') {
    if (rawBody.trim().startsWith('{')) {
      try {
        const parsed = JSON.parse(rawBody) as { id?: string };
        hintedExternalId = parsed.id?.trim() ?? '';
      } catch {
        // handled by verifyWebhook
      }
    } else {
      hintedExternalId = new URLSearchParams(rawBody).get('id')?.trim() ?? '';
    }
  } else if (providerName === 'stripe') {
    try {
      const parsed = JSON.parse(rawBody) as {
        data?: { object?: { id?: string; metadata?: { submissionId?: string } } };
      };
      if (!hintedSubmissionId) {
        hintedSubmissionId = parsed.data?.object?.metadata?.submissionId?.trim() ?? '';
      }
      hintedExternalId = parsed.data?.object?.id?.trim() ?? '';
    } catch {
      // handled by verifyWebhook
    }
  }

  const hintedSubmission = hintedSubmissionId
    ? await getSubmissionById(hintedSubmissionId)
    : hintedExternalId
      ? await getSubmissionByPaymentExternalId(hintedExternalId)
      : null;

  const formIdForCreds = hintedSubmission?.formId || queryFormId || '';
  const form = formIdForCreds ? await getFormById(formIdForCreds) : null;

  const effectiveSecrets = form
    ? await getEffectiveFormSecrets(form)
    : undefined;
  const apiKey = resolvePaymentApiKey(providerName, effectiveSecrets);
  const webhookSecret = resolvePaymentWebhookSecret(
    providerName,
    effectiveSecrets
  );

  const verification = await provider.verifyWebhook({
    apiKey,
    webhookSecret,
    rawBody,
    headers: request.headers,
  });

  if (!verification.verified) {
    return NextResponse.json(
      { error: verification.error || 'Webhook verification failed' },
      { status: 400 }
    );
  }

  // Unrecognized / non-actionable event types (e.g. Stripe informational events)
  if (!verification.status) {
    return NextResponse.json(
      { ok: true, ignored: true, reason: 'Event type ignored' },
      { status: 200 }
    );
  }

  // Resolve target submission STRICTLY from verified metadata/externalId first
  let submission = verification.metadata?.submissionId
    ? await getSubmissionById(verification.metadata.submissionId)
    : null;
  if (!submission && verification.externalId) {
    submission = await getSubmissionByPaymentExternalId(verification.externalId);
  }
  if (!submission && hintedSubmission) {
    // Only accept hinted submission if verified externalId matches it
    if (
      hintedSubmission.paymentExternalId &&
      verification.externalId &&
      hintedSubmission.paymentExternalId === verification.externalId
    ) {
      submission = hintedSubmission;
    }
  }

  if (!submission) {
    return NextResponse.json(
      { ok: true, ignored: true, reason: 'Submission not found' },
      { status: 200 }
    );
  }

  // Enforce strict cryptographic & tenant binding checks before any state mutation
  if (!form || form.id !== submission.formId) {
    return NextResponse.json(
      { error: 'Webhook credential/form mismatch' },
      { status: 400 }
    );
  }
  if (submission.paymentProvider && submission.paymentProvider !== providerName) {
    return NextResponse.json(
      { error: 'Webhook payment provider mismatch' },
      { status: 400 }
    );
  }
  const isStripeRelatedObjectEvent =
    providerName === 'stripe' &&
    Boolean(submission.paymentExternalId?.startsWith('cs_')) &&
    Boolean(
      verification.externalId &&
        (verification.externalId.startsWith('pi_') ||
          verification.externalId.startsWith('ch_'))
    ) &&
    verification.metadata?.submissionId === submission.id &&
    verification.metadata?.formId === submission.formId;

  if (
    submission.paymentExternalId &&
    verification.externalId &&
    submission.paymentExternalId !== verification.externalId &&
    !isStripeRelatedObjectEvent
  ) {
    return NextResponse.json(
      { error: 'Webhook external payment id mismatch' },
      { status: 400 }
    );
  }
  if (
    verification.metadata?.submissionId &&
    verification.metadata.submissionId !== submission.id
  ) {
    return NextResponse.json(
      { error: 'Webhook metadata submissionId mismatch' },
      { status: 400 }
    );
  }
  if (
    verification.metadata?.formId &&
    verification.metadata.formId !== submission.formId
  ) {
    return NextResponse.json(
      { error: 'Webhook metadata formId mismatch' },
      { status: 400 }
    );
  }
  if (
    typeof verification.amountCents === 'number' &&
    typeof submission.paymentAmountCents === 'number' &&
    verification.amountCents !== submission.paymentAmountCents
  ) {
    return NextResponse.json(
      { error: 'Webhook payment amount mismatch' },
      { status: 400 }
    );
  }
  if (
    verification.currency &&
    submission.paymentCurrency &&
    verification.currency.toUpperCase() !== submission.paymentCurrency.toUpperCase()
  ) {
    return NextResponse.json(
      { error: 'Webhook payment currency mismatch' },
      { status: 400 }
    );
  }

  const targetForm = resolveRuntimeForm(form, { allowDraft: false });
  const runtimeScriptConfig = {
    allowedDomains: targetForm.scriptConfig?.allowedDomains ?? [],
    secrets: effectiveSecrets ?? targetForm.scriptConfig?.secrets ?? {},
  };

  const nextStatus = verification.status;
  const previousStatus = submission.paymentStatus;

  // Monotonic payment state machine: `paid` can only transition to `refunded`
  if (previousStatus === 'paid' && nextStatus !== 'refunded') {
    return NextResponse.json({ ok: true, status: 'paid', ignored: true });
  }

  // Release reserved KV inventory on terminal failure/expiry/cancellation (atomic, idempotent)
  if (
    (nextStatus === 'failed' ||
      nextStatus === 'expired' ||
      nextStatus === 'canceled') &&
    submission.paymentReservation &&
    !submission.paymentReservation.released
  ) {
    const claimedResv = await claimSubmissionReservationRelease(
      submission.id,
      nextStatus,
      verification.externalId ?? submission.paymentExternalId
    );
    if (claimedResv) {
      await kvIncr(
        targetForm.id,
        claimedResv.kvKey,
        claimedResv.quantity
      );
      return NextResponse.json({ ok: true, status: nextStatus, inventoryReleased: true });
    }
    return NextResponse.json({ ok: true, status: nextStatus, ignored: true });
  }

  // Handle paid transition (atomic claim: hooks run at most once)
  if (nextStatus === 'paid') {
    const claimed = await claimSubmissionPaidTransition(
      submission.id,
      verification.externalId ?? submission.paymentExternalId
    );
    if (!claimed) {
      return NextResponse.json({ ok: true, status: 'paid', ignored: true });
    }

    const kvStore = createKvAdapter(targetForm.id, { dryRun: false });
    const formMeta = {
      id: targetForm.id,
      slug: targetForm.slug,
      title: targetForm.title,
      description: targetForm.description,
    };

    const paymentHookResult = await runPaymentSucceededAsync(
      targetForm.serverScript,
      {
        values: claimed.values,
        submissionId: claimed.id,
        payment: {
          provider: providerName,
          externalId:
            verification.externalId ?? claimed.paymentExternalId ?? '',
          status: 'paid',
          amountCents:
            verification.amountCents ?? claimed.paymentAmountCents ?? 0,
          currency:
            verification.currency ?? claimed.paymentCurrency ?? 'EUR',
        },
        formMeta,
        scriptConfig: runtimeScriptConfig,
      },
      { kvStore, submissionId: claimed.id }
    );

    let finalOutput: Record<string, unknown> | null = paymentHookResult.output;
    let deliveries = paymentHookResult.webhookDeliveries ?? [];

    if (!paymentHookResult.found && targetForm.serverScript.trim().length > 0) {
      const submitRes = await runServerScriptAsync(
        targetForm.serverScript,
        {
          values: claimed.values,
          formMeta,
          scriptConfig: runtimeScriptConfig,
        },
        { kvStore, submissionId: claimed.id }
      );
      finalOutput = submitRes.output;
      deliveries = submitRes.webhookDeliveries ?? [];
    }

    if (deliveries.length > 0) {
      await Promise.all(
        deliveries.map((d) =>
          createWebhookDelivery({
            formId: targetForm.id,
            submissionId: claimed.id,
            url: d.url,
            payload: d.payload,
            signature: d.signature,
            statusCode: d.statusCode,
            ok: d.ok,
            attempts: d.attempts,
            durationMs: d.durationMs,
            responsePreview: d.responsePreview,
            error: d.error,
          })
        )
      );
    }

    await updateSubmissionPayment(claimed.id, {
      paymentStatus: 'paid',
      serverOutput: finalOutput,
    });

    const { entitlements } = await getFormWorkspaceEntitlements(form);
    if (
      entitlements.emails &&
      (targetForm.emailConfig?.ownerNotification?.enabled ||
        targetForm.emailConfig?.respondentReceipt?.enabled)
    ) {
      await dispatchFormEmails({
        form: targetForm,
        submission: {
          ...claimed,
          paymentStatus: 'paid',
          serverOutput: finalOutput,
        },
        serverOutput: finalOutput,
      }).catch((err) => {
        console.error(
          `Paid email dispatch failed for form ${targetForm.id}:`,
          err
        );
      });
    }

    return NextResponse.json({
      ok: true,
      status: 'paid',
    });
  }

  // Refunded or other valid forward status update (preserve original cs_ session id)
  if (nextStatus !== previousStatus) {
    await updateSubmissionPayment(submission.id, {
      paymentStatus: nextStatus,
      paymentExternalId:
        submission.paymentExternalId ?? verification.externalId,
    });
  }

  return NextResponse.json({ ok: true, status: nextStatus });
}
