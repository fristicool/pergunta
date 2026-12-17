import { NextResponse } from 'next/server';
import {
  createWebhookDelivery,
  getFormById,
  getWebhookDeliveryById,
} from '@/db/queries';
import { deliverSignedWebhook } from '@/lib/engine/server-runner';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{ id: string; deliveryId: string }>;
};

export async function POST(_request: Request, context: RouteContext) {
  const { id, deliveryId } = await context.params;
  const form = getFormById(id);
  if (!form) {
    return NextResponse.json({ error: 'Form not found' }, { status: 404 });
  }

  const original = getWebhookDeliveryById(form.id, deliveryId);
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

  const delivery = createWebhookDelivery(outcome.record);
  return NextResponse.json({ delivery }, { status: 200 });
}
