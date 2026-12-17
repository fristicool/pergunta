import { NextResponse } from 'next/server';
import { listScriptRevisions } from '@/db/queries';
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

  try {
    const revisions = await listScriptRevisions(id);
    return NextResponse.json({ revisions }, { status: 200 });
  } catch (err) {
    console.error(`GET /api/forms/${id}/revisions failed:`, err);
    return NextResponse.json(
      { error: 'Failed to load script revisions' },
      { status: 500 }
    );
  }
}
