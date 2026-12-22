import { NextResponse } from 'next/server';
import {
  createWebhookDelivery,
  getWebhookDeliveryById,
} from '@/db/queries';
import { requireOwnedForm } from '@/lib/auth';
import { deliverSignedWebhook } from '@/lib/engine/server-runner';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{ id: string; deliveryId: string }>;
};

export async function POST(request: Request, context: RouteContext) {
  const { id, deliveryId } = await context.params;
  const rate = checkRateLimit(request, `webhook-replay:${id}`, {
    limit: 20,
    windowMs: 60_000,
  });
  if (!rate.allowed) {
    return rateLimitResponse(rate);
  }
  const ownership = await requireOwnedForm(id, 'edit_scripts');
  if (!ownership.ok) {
    return ownership.response;
  }
  const form = ownership.form;

  const original = await getWebhookDeliveryById(form.id, deliveryId);
  if (!original) {
    return NextResponse.json(
      { error: 'Webhook delivery not found' },
      { status: 404 }
    );
  }

  const outcome = await deliverSignedWebhook({
    formId: form.id,
    submissionId: original.submissionId,
    url: original.url,
    payload: original.payload,
    secret: form.scriptConfig?.secrets?.WEBHOOK_SECRET ?? '',
    allowedDomains: form.scriptConfig?.allowedDomains ?? [],
  });

  const delivery = await createWebhookDelivery(outcome.record);
  return NextResponse.json({ delivery }, { status: 200 });
}
