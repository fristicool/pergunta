import { NextResponse } from 'next/server';
import { getPublicFormBySlug } from '@/db/queries';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{ slug: string }>;
};

export async function GET(_request: Request, context: RouteContext) {
  const { slug } = await context.params;

  try {
    const form = await getPublicFormBySlug(slug);
    if (!form) {
      return NextResponse.json({ error: 'Form not found' }, { status: 404 });
    }

    return NextResponse.json({ form }, { status: 200 });
  } catch (err) {
    console.error(`GET /api/forms/by-slug/${slug} failed:`, err);
    return NextResponse.json(
      { error: 'Failed to load form' },
      { status: 500 }
    );
  }
}
