import { NextResponse } from 'next/server';
import {
  getFormAnalyticsSummary,
  getFormWorkspaceEntitlements,
  listPartialSubmissions,
} from '@/db/queries';
import { requireOwnedForm } from '@/lib/auth';
import { planFeatureBlockedResponse } from '@/lib/billing';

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

  const { entitlements } = await getFormWorkspaceEntitlements(ownership.form);
  if (entitlements.multiTenant && !entitlements.publishAndAnalytics) {
    return planFeatureBlockedResponse({
      message:
        'Funnel analytics and partial submissions require Pergunta Cloud Pro or Team.',
      currentPlan: entitlements.effectivePlan,
      requiredPlan: 'pro',
    });
  }

  const [summary, partials] = await Promise.all([
    getFormAnalyticsSummary(ownership.form.id),
    listPartialSubmissions(ownership.form.id),
  ]);

  return NextResponse.json({ summary, partials }, { status: 200 });
}
