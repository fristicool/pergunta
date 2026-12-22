import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import {
  createForm,
  ensurePersonalWorkspace,
  ensureUserHasStarterForm,
  getUserWorkspaceRole,
  listFormsWithCounts,
} from '@/db/queries';
import { requireApiUser } from '@/lib/auth';
import { getTemplateById } from '@/lib/templates';
import { formInputSchema, type Block } from '@/lib/types';
import {
  isUniqueConstraintError,
  parseJsonBody,
  validationErrorResponse,
} from '../_lib';

export const dynamic = 'force-dynamic';

const STARTER_CLIENT_SCRIPT = `// Client-side reactive hooks (run in the browser)
// \`form\` exposes: form.values, form.setValue(key, value), form.setError(key, msg), form.setOptions(key, opts)

function onLoad(form) {
  // Runs once when the form mounts
  console.log('[onLoad] Form ready');
}

function onChange(fieldKey, value, form) {
  // Runs whenever any field changes
  // console.log('[onChange]', fieldKey, value);
}

function onBeforeSubmit(form) {
  // Return false to prevent submission
  return true;
}
`;

const STARTER_SERVER_SCRIPT = `// Server-side submission handler (runs in a sandboxed Node.js vm on submit)
// Return any JSON-serializable object to store & show on confirmation.

function onSubmit({ values, formMeta }) {
  console.log('[onSubmit] Received submission for', formMeta.slug);
  return {
    message: 'Thanks for your submission!',
    form: formMeta.title,
    submittedAt: new Date().toISOString(),
  };
}
`;

function buildStarterBlocks(title: string): Block[] {
  return [
    {
      id: 'blk-heading',
      key: 'heading',
      type: 'heading',
      label: title,
    },
    {
      id: 'blk-name',
      key: 'name',
      type: 'text',
      label: 'Your Name',
      placeholder: 'Jane Doe',
      required: true,
    },
  ];
}

export async function GET() {
  const auth = await requireApiUser();
  if (!auth.ok) {
    return auth.response;
  }

  try {
    await ensureUserHasStarterForm(auth.user.sub);
    const forms = await listFormsWithCounts(auth.user.sub, {
      email: auth.user.email,
      emailVerified: auth.user.emailVerified,
    });
    return NextResponse.json({ forms }, { status: 200 });
  } catch (err) {
    console.error('GET /api/forms failed:', err);
    return NextResponse.json(
      { error: 'Failed to load forms' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const auth = await requireApiUser();
  if (!auth.ok) {
    return auth.response;
  }

  const parsedBody = await parseJsonBody(request, { allowEmpty: true });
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

  const raw = parsedBody.data as Record<string, unknown>;
  const shortId = crypto.randomBytes(3).toString('hex');

  let candidate: Record<string, unknown>;

  if (raw.templateId !== undefined) {
    if (
      typeof raw.templateId !== 'string' ||
      raw.templateId.trim().length === 0
    ) {
      return NextResponse.json(
        { error: 'templateId must be a non-empty string' },
        { status: 400 }
      );
    }

    const template = getTemplateById(raw.templateId.trim());
    if (!template) {
      return NextResponse.json(
        { error: `Unknown template: ${raw.templateId.trim()}` },
        { status: 400 }
      );
    }

    const slug =
      raw.slug === undefined || raw.slug === ''
        ? `${template.form.slugPrefix}-${shortId}`
        : raw.slug;

    candidate = {
      title: raw.title === undefined ? template.form.title : raw.title,
      slug,
      description:
        raw.description === undefined
          ? template.form.description
          : raw.description,
      blocks:
        raw.blocks === undefined
          ? structuredClone(template.form.blocks)
          : raw.blocks,
      clientScript:
        raw.clientScript === undefined
          ? template.form.clientScript
          : raw.clientScript,
      serverScript:
        raw.serverScript === undefined
          ? template.form.serverScript
          : raw.serverScript,
      theme:
        raw.theme === undefined
          ? template.form.theme
            ? { ...template.form.theme }
            : {}
          : raw.theme,
      ...(raw.fixtures !== undefined
        ? { fixtures: raw.fixtures }
        : template.form.fixtures !== undefined
          ? { fixtures: structuredClone(template.form.fixtures) }
          : {}),
      ...(raw.scriptConfig !== undefined
        ? { scriptConfig: raw.scriptConfig }
        : template.form.scriptConfig !== undefined
          ? { scriptConfig: structuredClone(template.form.scriptConfig) }
          : {}),
      ...(raw.emailConfig !== undefined ? { emailConfig: raw.emailConfig } : {}),
      ...(raw.workspaceId !== undefined ? { workspaceId: raw.workspaceId } : {}),
    };
  } else {
    const isDefaultTitle = raw.title === undefined;
    const title = isDefaultTitle ? 'Untitled Form' : raw.title;

    const slug =
      raw.slug === undefined || raw.slug === ''
        ? isDefaultTitle
          ? `untitled-form-${shortId}`
          : undefined
        : raw.slug;

    const titleStr =
      typeof title === 'string' && title.trim().length > 0
        ? title.trim()
        : 'Untitled Form';

    candidate = {
      title,
      ...(slug !== undefined ? { slug } : {}),
      description: raw.description === undefined ? '' : raw.description,
      blocks:
        raw.blocks === undefined ? buildStarterBlocks(titleStr) : raw.blocks,
      clientScript:
        raw.clientScript === undefined ? STARTER_CLIENT_SCRIPT : raw.clientScript,
      serverScript:
        raw.serverScript === undefined ? STARTER_SERVER_SCRIPT : raw.serverScript,
      ...(raw.theme !== undefined ? { theme: raw.theme } : {}),
      ...(raw.fixtures !== undefined ? { fixtures: raw.fixtures } : {}),
      ...(raw.scriptConfig !== undefined
        ? { scriptConfig: raw.scriptConfig }
        : {}),
      ...(raw.emailConfig !== undefined ? { emailConfig: raw.emailConfig } : {}),
      ...(raw.workspaceId !== undefined
        ? { workspaceId: raw.workspaceId }
        : {}),
    };
  }

  const validated = formInputSchema.safeParse(candidate);
  if (!validated.success) {
    return validationErrorResponse(validated.error);
  }

  try {
    let targetWorkspaceId: string | null = validated.data.workspaceId ?? null;
    if (targetWorkspaceId) {
      const role = await getUserWorkspaceRole(targetWorkspaceId, auth.user);
      if (!role) {
        return NextResponse.json(
          { error: 'Forbidden: you are not a member of that workspace' },
          { status: 403 }
        );
      }
      if (role === 'editor') {
        const hasPrivilegedPayload =
          raw.clientScript !== undefined ||
          raw.serverScript !== undefined ||
          raw.scriptConfig !== undefined ||
          raw.fixtures !== undefined;
        if (hasPrivilegedPayload) {
          return NextResponse.json(
            {
              error:
                'Forbidden: Editors cannot create forms with scripts, secrets, allowed domains, or fixtures in a shared workspace.',
            },
            { status: 403 }
          );
        }
      }
    } else {
      const personal = await ensurePersonalWorkspace(auth.user);
      targetWorkspaceId = personal.id;
    }

    const form = await createForm(validated.data, {
      ownerId: auth.user.sub,
      workspaceId: targetWorkspaceId,
    });
    return NextResponse.json({ form }, { status: 201 });
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      return NextResponse.json(
        { error: 'A form with this slug already exists' },
        { status: 409 }
      );
    }
    console.error('POST /api/forms failed:', err);
    return NextResponse.json(
      { error: 'Failed to create form' },
      { status: 500 }
    );
  }
}
