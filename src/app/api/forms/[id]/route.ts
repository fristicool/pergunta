import { NextResponse } from 'next/server';
import {
  deleteForm,
  getFormWorkspaceEntitlements,
  getUserWorkspaceRole,
  listScriptRevisions,
  listSubmissionsByFormId,
  updateForm,
} from '@/db/queries';
import { requireOwnedForm } from '@/lib/auth';
import { planFeatureBlockedResponse } from '@/lib/billing';
import {
  deleteObjectKeys,
  extractFormAssetR2Keys,
  extractSubmissionR2Keys,
  isR2Configured,
} from '@/lib/r2';
import { canRolePerform, stripSecretsForRole } from '@/lib/rbac';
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

  // Enforce Editor vs Developer/Admin role separation
  if (ownership.role === 'editor') {
    const touchesPrivilegedField =
      validated.data.clientScript !== undefined ||
      validated.data.serverScript !== undefined ||
      validated.data.scriptConfig !== undefined ||
      validated.data.fixtures !== undefined ||
      validated.data.workspaceId !== undefined;
    if (touchesPrivilegedField) {
      return NextResponse.json(
        {
          error:
            'Forbidden: Editors can edit blocks, copy, theme, and emails, but cannot modify scripts, allowed domains, secrets, fixtures, or workspace assignment.',
        },
        { status: 403 }
      );
    }
  }

  // Enforce hideBranding entitlement in multi-tenant Cloud mode
  if (validated.data.theme?.hideBranding === true) {
    const { entitlements } = await getFormWorkspaceEntitlements(ownership.form);
    if (entitlements.multiTenant && !entitlements.hideBranding) {
      return planFeatureBlockedResponse({
        message:
          'Removing the "Made with Pergunta" badge requires Pergunta Cloud Pro or Team.',
        currentPlan: entitlements.effectivePlan,
        requiredPlan: 'pro',
      });
    }
  }

  // Enforce strict authorization on workspace reassignment (prevents cross-tenant key hijacking)
  if (
    validated.data.workspaceId !== undefined &&
    validated.data.workspaceId !== ownership.form.workspaceId
  ) {
    if (!canRolePerform(ownership.role, 'admin')) {
      return NextResponse.json(
        { error: 'Forbidden: only admins can move forms between workspaces.' },
        { status: 403 }
      );
    }
    if (validated.data.workspaceId !== null) {
      const targetRole = await getUserWorkspaceRole(
        validated.data.workspaceId,
        ownership.user
      );
      if (!canRolePerform(targetRole, 'edit_scripts')) {
        return NextResponse.json(
          {
            error:
              'Forbidden: you must be a developer or admin of the target workspace.',
          },
          { status: 403 }
        );
      }
    }
  }

  try {
    const form = await updateForm(id, validated.data);
    if (!form) {
      return NextResponse.json({ error: 'Form not found' }, { status: 404 });
    }

    return NextResponse.json(
      { form: stripSecretsForRole(form, ownership.role) },
      { status: 200 }
    );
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
  const ownership = await requireOwnedForm(id, 'edit_scripts');
  if (!ownership.ok) {
    return ownership.response;
  }

  try {
    let r2KeysToDelete: string[] = [];
    if (isR2Configured()) {
      const subs = await listSubmissionsByFormId(id, 5000);
      r2KeysToDelete = [
        ...extractFormAssetR2Keys(id, {
          cover: ownership.form.theme?.cover,
          blocks: ownership.form.blocks,
        }),
        ...subs.flatMap((s) => extractSubmissionR2Keys(id, s.values)),
      ];
    }

    const deleted = await deleteForm(id);
    if (!deleted) {
      return NextResponse.json({ error: 'Form not found' }, { status: 404 });
    }

    if (r2KeysToDelete.length > 0) {
      await deleteObjectKeys(r2KeysToDelete);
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
