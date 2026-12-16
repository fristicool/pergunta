import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { createForm, listFormsWithCounts } from '@/db/queries';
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
  try {
    const forms = listFormsWithCounts();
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
  const parsedBody = await parseJsonBody(request, { allowEmpty: true });
  if (!parsedBody.ok) {
    return NextResponse.json({ error: parsedBody.error }, { status: 400 });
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
  const isDefaultTitle = raw.title === undefined;
  const title = isDefaultTitle ? 'Untitled Form' : raw.title;

  const shortId = crypto.randomBytes(3).toString('hex');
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

  const candidate = {
    title,
    ...(slug !== undefined ? { slug } : {}),
    description: raw.description === undefined ? '' : raw.description,
    blocks:
      raw.blocks === undefined ? buildStarterBlocks(titleStr) : raw.blocks,
    clientScript:
      raw.clientScript === undefined ? STARTER_CLIENT_SCRIPT : raw.clientScript,
    serverScript:
      raw.serverScript === undefined ? STARTER_SERVER_SCRIPT : raw.serverScript,
  };

  const validated = formInputSchema.safeParse(candidate);
  if (!validated.success) {
    return validationErrorResponse(validated.error);
  }

  try {
    const form = createForm(validated.data);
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
