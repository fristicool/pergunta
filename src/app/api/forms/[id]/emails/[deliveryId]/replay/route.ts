import { NextResponse } from 'next/server';
import {
  createEmailDelivery,
  getEffectiveFormSecrets,
  getEmailDeliveryById,
  getFormById,
  getFormWorkspaceEntitlements,
} from '@/db/queries';
import { requireOwnedForm } from '@/lib/auth';
import { planFeatureBlockedResponse } from '@/lib/billing';
import { sendTransactionalEmail } from '@/lib/email';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{ id: string; deliveryId: string }>;
};

export async function POST(request: Request, context: RouteContext) {
  const { id, deliveryId } = await context.params;
  const rate = checkRateLimit(request, `email-replay:${id}`, {
    limit: 20,
    windowMs: 60_000,
  });
  if (!rate.allowed) {
    return rateLimitResponse(rate);
  }
  const ownership = await requireOwnedForm(id);
  if (!ownership.ok) {
    return ownership.response;
  }
  const rawForm = (await getFormById(ownership.form.id)) ?? ownership.form;
  const { entitlements } = await getFormWorkspaceEntitlements(rawForm);
  if (entitlements.multiTenant && !entitlements.emails) {
    return planFeatureBlockedResponse({
      message:
        'Transactional email notifications and replays require Pergunta Cloud Pro or Team.',
      currentPlan: entitlements.effectivePlan,
      requiredPlan: 'pro',
    });
  }
  const effectiveSecrets = await getEffectiveFormSecrets(rawForm);

  const original = await getEmailDeliveryById(rawForm.id, deliveryId);
  if (!original) {
    return NextResponse.json(
      { error: 'Email delivery not found' },
      { status: 404 }
    );
  }

  const sendRes = await sendTransactionalEmail(
    {
      to: original.to,
      subject: original.subject,
      text: original.bodyText,
    },
    {
      emailConfig: rawForm.emailConfig,
      secrets: effectiveSecrets,
      singleRecipient: original.kind === 'respondent_receipt',
    }
  );

  const delivery = await createEmailDelivery({
    formId: rawForm.id,
    submissionId: original.submissionId,
    kind: original.kind,
    provider: sendRes.provider,
    to: original.to,
    subject: original.subject,
    bodyText: original.bodyText,
    ok: sendRes.ok,
    statusCode: sendRes.statusCode,
    providerMessageId: sendRes.providerMessageId,
    error: sendRes.error,
    attempts: original.attempts + 1,
  });

  return NextResponse.json({ delivery }, { status: 200 });
}
