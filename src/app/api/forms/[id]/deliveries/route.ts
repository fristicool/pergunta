import { NextResponse } from 'next/server';
import { listWebhookDeliveries } from '@/db/queries';
import { requireOwnedForm } from '@/lib/auth';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(_request: Request, context: RouteContext) {
  const { id } = await context.params;
  const ownership = await requireOwnedForm(id);
  if (!ownership.ok) {
    return ownership.response;
  }

  const deliveries = await listWebhookDeliveries(ownership.form.id);
  return NextResponse.json({ deliveries }, { status: 200 });
}
