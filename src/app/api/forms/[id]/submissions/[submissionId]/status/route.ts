import { NextResponse } from 'next/server';
import { getSubmissionById } from '@/db/queries';
import { requireOwnedForm } from '@/lib/auth';
import {
  signInvoiceDownloadToken,
  verifySubmissionStatusToken,
} from '@/lib/pdf-invoice';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{ id: string; submissionId: string }>;
};

export async function GET(request: Request, context: RouteContext) {
  const { id, submissionId } = await context.params;
  const rate = checkRateLimit(request, `payment-status:${id}`, {
    limit: 60,
    windowMs: 60_000,
  });
  if (!rate.allowed) {
    return rateLimitResponse(rate);
  }

  const url = new URL(request.url);
  const token = url.searchParams.get('token')?.trim() ?? '';
  const hasValidToken = verifySubmissionStatusToken(id, submissionId, token);

  if (!hasValidToken) {
    const auth = await requireOwnedForm(id, 'view');
    if (!auth.ok) {
      return NextResponse.json(
        { error: 'Valid status token or authentication required' },
        { status: 401 }
      );
    }
  }

  const submission = await getSubmissionById(submissionId);
  if (!submission || submission.formId !== id) {
    return NextResponse.json({ error: 'Submission not found' }, { status: 404 });
  }

  const invoiceDownloadUrl =
    submission.paymentStatus === 'paid'
      ? `/api/forms/${encodeURIComponent(id)}/submissions/${encodeURIComponent(submission.id)}/invoice.pdf?downloadToken=${encodeURIComponent(signInvoiceDownloadToken(id, submission.id))}`
      : undefined;

  return NextResponse.json({
    id: submission.id,
    paymentStatus: submission.paymentStatus ?? null,
    paymentProvider: submission.paymentProvider ?? null,
    paymentAmountCents: submission.paymentAmountCents ?? null,
    paymentCurrency: submission.paymentCurrency ?? null,
    serverOutput: submission.serverOutput,
    ...(invoiceDownloadUrl ? { invoiceDownloadUrl } : {}),
  });
}
