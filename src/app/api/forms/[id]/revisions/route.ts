import { NextResponse } from 'next/server';
import { getFormById, listScriptRevisions } from '@/db/queries';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(_request: Request, context: RouteContext) {
  const { id } = await context.params;

  try {
    const form = getFormById(id);
    if (!form) {
      return NextResponse.json({ error: 'Form not found' }, { status: 404 });
    }

    const revisions = listScriptRevisions(id);
    return NextResponse.json({ revisions }, { status: 200 });
  } catch (err) {
    console.error(`GET /api/forms/${id}/revisions failed:`, err);
    return NextResponse.json(
      { error: 'Failed to load script revisions' },
      { status: 500 }
    );
  }
}
