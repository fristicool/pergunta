import { NextResponse } from 'next/server';
import { createSubmission, getFormById } from '@/db/queries';
import { runServerScriptAsync } from '@/lib/engine/server-runner';
import { submissionInputSchema, type ServerScriptResult } from '@/lib/types';
import { parseJsonBody, validationErrorResponse } from '../../../_lib';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function POST(request: Request, context: RouteContext) {
  const { id } = await context.params;

  const parsedBody = await parseJsonBody(request);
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

  const validated = submissionInputSchema.safeParse(parsedBody.data);
  if (!validated.success) {
    return validationErrorResponse(validated.error);
  }

  const form = getFormById(id);
  if (!form) {
    return NextResponse.json({ error: 'Form not found' }, { status: 404 });
  }

  let serverResult: ServerScriptResult;
  try {
    serverResult = await runServerScriptAsync(form.serverScript, {
      values: validated.data.values,
      formMeta: {
        id: form.id,
        slug: form.slug,
        title: form.title,
        description: form.description,
      },
      scriptConfig: form.scriptConfig,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unexpected server script error';
    serverResult = {
      ok: false,
      output: null,
      logs: [
        {
          level: 'error',
          args: [message],
          timestamp: Date.now(),
          hook: 'onSubmit',
        },
      ],
      outboundRequests: [],
      durationMs: 0,
      error: message,
    };
  }

  if (!serverResult.ok) {
    return NextResponse.json(
      {
        error: serverResult.error || 'Server script failed',
        serverResult,
      },
      { status: 422 }
    );
  }

  try {
    const submission = createSubmission({
      formId: form.id,
      values: validated.data.values,
      serverOutput: serverResult.output,
    });

    return NextResponse.json(
      {
        submission,
        serverResult,
      },
      { status: 201 }
    );
  } catch (err) {
    console.error(`POST /api/forms/${id}/submit persistence failed:`, err);
    return NextResponse.json(
      { error: 'Failed to save submission' },
      { status: 500 }
    );
  }
}
