import { NextResponse } from 'next/server';
import {
  deleteForm,
  listScriptRevisions,
  listSubmissionsByFormId,
  updateForm,
} from '@/db/queries';
import { requireOwnedForm } from '@/lib/auth';
import { formUpdateSchema } from '@/lib/types';
import {
  isUniqueConstraintError,
  parseJsonBody,
  validationErrorResponse,
} from '../../_lib';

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
    const [submissions, revisions] = await Promise.all([
      listSubmissionsByFormId(id),
      listScriptRevisions(id),
    ]);
    return NextResponse.json(
      { form: ownership.form, submissions, revisions },
      { status: 200 }
    );
  } catch (err) {
    console.error(`GET /api/forms/${id} failed:`, err);
    return NextResponse.json(
      { error: 'Failed to load form' },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const { id } = await context.params;
  const ownership = await requireOwnedForm(id);
  if (!ownership.ok) {
    return ownership.response;
  }

  const parsedBody = await parseJsonBody(request);
  if (!parsedBody.ok) {
    return NextResponse.json(
      { error: parsedBody.error },
      { status: parsedBody.status }
    );
  }

  if (
    !parsedBody.data ||
    typeof parsedBody.data !== 'object' ||
    Array.isArray(parsedBody.data)
  ) {
    return NextResponse.json(
      { error: 'Request body must be a JSON object' },
      { status: 400 }
    );
  }

  const validated = formUpdateSchema.safeParse(parsedBody.data);
  if (!validated.success) {
    return validationErrorResponse(validated.error);
  }

  try {
    const form = await updateForm(id, validated.data);
    if (!form) {
      return NextResponse.json({ error: 'Form not found' }, { status: 404 });
    }

    return NextResponse.json({ form }, { status: 200 });
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      return NextResponse.json(
        { error: 'A form with this slug already exists' },
        { status: 409 }
      );
    }
    console.error(`PATCH /api/forms/${id} failed:`, err);
    return NextResponse.json(
      { error: 'Failed to update form' },
      { status: 500 }
    );
  }
}

export const PUT = PATCH;

export async function DELETE(_request: Request, context: RouteContext) {
  const { id } = await context.params;
  const ownership = await requireOwnedForm(id);
  if (!ownership.ok) {
    return ownership.response;
  }

  try {
    const deleted = await deleteForm(id);
    if (!deleted) {
      return NextResponse.json({ error: 'Form not found' }, { status: 404 });
    }

    return NextResponse.json({ deleted: true }, { status: 200 });
  } catch (err) {
    console.error(`DELETE /api/forms/${id} failed:`, err);
    return NextResponse.json(
      { error: 'Failed to delete form' },
      { status: 500 }
    );
  }
}
