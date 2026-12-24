import { NextResponse } from 'next/server';
import { deleteSubmission, getSubmissionById } from '@/db/queries';
import { requireOwnedForm } from '@/lib/auth';
import {
  deleteObjectKeys,
  extractSubmissionR2Keys,
  isR2Configured,
} from '@/lib/r2';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{ id: string; submissionId: string }>;
};

export async function DELETE(_request: Request, context: RouteContext) {
  const { id, submissionId } = await context.params;
  const ownership = await requireOwnedForm(id);
  if (!ownership.ok) {
    return ownership.response;
  }

  try {
    const existing = isR2Configured()
      ? await getSubmissionById(submissionId)
      : null;
    const deleted = await deleteSubmission(id, submissionId);
    if (!deleted) {
      return NextResponse.json(
        { error: 'Submission not found' },
        { status: 404 }
      );
    }

    if (existing && existing.formId === id) {
      const keys = extractSubmissionR2Keys(id, existing.values);
      if (keys.length > 0) {
        await deleteObjectKeys(keys);
      }
    }

    return NextResponse.json({ deleted: true }, { status: 200 });
  } catch (err) {
    console.error(
      `DELETE /api/forms/${id}/submissions/${submissionId} failed:`,
      err
    );
    return NextResponse.json(
      { error: 'Failed to delete submission' },
      { status: 500 }
    );
  }
}
