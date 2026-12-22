import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  getFormWorkspaceEntitlements,
  publishFormSnapshot,
  unpublishFormSnapshot,
} from '@/db/queries';
import { requireOwnedForm } from '@/lib/auth';
import { planFeatureBlockedResponse } from '@/lib/billing';
import { parseJsonBody, validationErrorResponse } from '../../../_lib';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{ id: string }>;
};

const publishSchema = z.object({
  action: z.enum(['publish', 'unpublish']).default('publish'),
});

export async function POST(request: Request, context: RouteContext) {
  const { id } = await context.params;
  const ownership = await requireOwnedForm(id, 'edit_scripts');
  if (!ownership.ok) {
    return ownership.response;
  }

  const parsed = await parseJsonBody(request, { allowEmpty: true });
  if (!parsed.ok) {
    return NextResponse.json(
      { error: parsed.error },
      { status: parsed.status }
    );
  }

  const validated = publishSchema.safeParse(parsed.data ?? {});
  if (!validated.success) {
    return validationErrorResponse(validated.error);
  }
  const action = validated.data.action;

  if (action === 'publish') {
    const { entitlements } = await getFormWorkspaceEntitlements(ownership.form);
    if (entitlements.multiTenant && !entitlements.publishAndAnalytics) {
      return planFeatureBlockedResponse({
        message:
          'Staging/production publish snapshots require Pergunta Cloud Pro or Team.',
        currentPlan: entitlements.effectivePlan,
        requiredPlan: 'pro',
      });
    }
  }

  const form =
    action === 'unpublish'
      ? await unpublishFormSnapshot(ownership.form.id)
      : await publishFormSnapshot(ownership.form.id);

  if (!form) {
    return NextResponse.json({ error: 'Form not found' }, { status: 404 });
  }

  return NextResponse.json({ form, action }, { status: 200 });
}
