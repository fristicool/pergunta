import { NextResponse } from 'next/server';
import { requireOwnedForm } from '@/lib/auth';
import { createPresignedDownloadUrl, isR2Configured } from '@/lib/r2';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(request: Request, context: RouteContext) {
  const { id } = await context.params;
  const ownership = await requireOwnedForm(id, 'view');
  if (!ownership.ok) {
    return ownership.response;
  }

  const url = new URL(request.url);
  const key = (url.searchParams.get('key') ?? '').trim();
  const filename = url.searchParams.get('filename') ?? undefined;
  const shouldRedirect = url.searchParams.get('redirect') === '1';

  const expectedPrefix = `forms/${ownership.form.id}/submissions/`;
  if (
    !key ||
    !key.startsWith(expectedPrefix) ||
    key.includes('..') ||
    key.includes('\\')
  ) {
    return NextResponse.json(
      { error: 'Forbidden: invalid object key for this form' },
      { status: 403 }
    );
  }

  if (!isR2Configured()) {
    return NextResponse.json(
      { error: 'Cloudflare R2 storage is not configured' },
      { status: 501 }
    );
  }

  try {
    const downloadUrl = await createPresignedDownloadUrl({
      key,
      filename,
    });

    if (shouldRedirect) {
      return NextResponse.redirect(downloadUrl);
    }

    return NextResponse.json({ downloadUrl }, { status: 200 });
  } catch (err) {
    console.error(`GET /api/forms/${id}/uploads/sign failed:`, err);
    return NextResponse.json(
      { error: 'Failed to sign download URL' },
      { status: 500 }
    );
  }
}
