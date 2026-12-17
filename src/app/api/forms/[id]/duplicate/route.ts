import { NextResponse } from 'next/server';
import { duplicateForm } from '@/db/queries';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function POST(_request: Request, context: RouteContext) {
  const { id } = await context.params;

  try {
    const form = duplicateForm(id);
    if (!form) {
      return NextResponse.json({ error: 'Form not found' }, { status: 404 });
    }

    return NextResponse.json({ form }, { status: 201 });
  } catch (err) {
    console.error(`POST /api/forms/${id}/duplicate failed:`, err);
    return NextResponse.json(
      { error: 'Failed to duplicate form' },
      { status: 500 }
    );
  }
}
