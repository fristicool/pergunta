import { NextResponse } from 'next/server';
import {
  getEffectiveFormSecrets,
  getFormById,
  listEmailDeliveriesByFormId,
} from '@/db/queries';
import { requireOwnedForm } from '@/lib/auth';
import { detectConfiguredEmailProvider } from '@/lib/email';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(_request: Request, context: RouteContext) {
  const { id } = await context.params;
  const ownership = await requireOwnedForm(id, 'view');
  if (!ownership.ok) {
    return ownership.response;
  }

  const [deliveries, rawForm] = await Promise.all([
    listEmailDeliveriesByFormId(ownership.form.id),
    getFormById(ownership.form.id),
  ]);
  const effectiveSecrets = rawForm
    ? await getEffectiveFormSecrets(rawForm)
    : undefined;
  const configuredProvider = detectConfiguredEmailProvider(
    ownership.form.emailConfig,
    effectiveSecrets
  );

  return NextResponse.json(
    { deliveries, configuredProvider },
    { status: 200 }
  );
}
