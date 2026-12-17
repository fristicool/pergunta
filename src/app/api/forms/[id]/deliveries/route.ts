import { NextResponse } from 'next/server';
import { getFormById, listWebhookDeliveries } from '@/db/queries';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(_request: Request, context: RouteContext) {
  const { id } = await context.params;
  const form = getFormById(id);
  if (!form) {
    return NextResponse.json({ error: 'Form not found' }, { status: 404 });
  }

  const deliveries = listWebhookDeliveries(form.id);
  return NextResponse.json({ deliveries }, { status: 200 });
}
