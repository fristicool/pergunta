import { NextResponse } from 'next/server';
import { getFormById, getSubmissionById } from '@/db/queries';
import { requireOwnedForm } from '@/lib/auth';
import {
  generateSubmissionInvoicePdf,
  verifyInvoiceDownloadToken,
} from '@/lib/pdf-invoice';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{ id: string; submissionId: string }>;
};

export async function GET(request: Request, context: RouteContext) {
  const { id, submissionId } = await context.params;
  const rate = checkRateLimit(request, `invoice-pdf:${id}`, {
    limit: 30,
    windowMs: 60_000,
  });
  if (!rate.allowed) {
    return rateLimitResponse(rate);
  }
  const url = new URL(request.url);
  const downloadToken = url.searchParams.get('downloadToken')?.trim() || '';

  const tokenValid = verifyInvoiceDownloadToken(id, submissionId, downloadToken);
  if (!tokenValid) {
    const auth = await requireOwnedForm(id, 'view');
    if (!auth.ok) {
      return auth.response;
    }
  }

  const [form, submission] = await Promise.all([
    getFormById(id),
    getSubmissionById(submissionId),
  ]);

  if (!form || !submission || submission.formId !== form.id) {
    return NextResponse.json({ error: 'Submission not found' }, { status: 404 });
  }

  const { buffer, filename } = await generateSubmissionInvoicePdf({
    form,
    submission,
  });

  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
