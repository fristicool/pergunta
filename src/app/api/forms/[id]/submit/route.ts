import { NextResponse } from 'next/server';
import {
  createSubmission,
  createWebhookDelivery,
  getFormById,
} from '@/db/queries';
import { getCurrentUser } from '@/lib/auth';
import {
  createKvAdapter,
  runServerScriptAsync,
} from '@/lib/engine/server-runner';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';
import { submissionInputSchema, type ServerScriptResult } from '@/lib/types';
import { parseJsonBody, validationErrorResponse } from '../../../_lib';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function POST(request: Request, context: RouteContext) {
  const { id } = await context.params;

  const rate = checkRateLimit(request, `submit:${id}`, {
    limit: 30,
    windowMs: 60_000,
  });
  if (!rate.allowed) {
    return rateLimitResponse(rate);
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

  const validated = submissionInputSchema.safeParse(parsedBody.data);
  if (!validated.success) {
    return validationErrorResponse(validated.error);
  }

  const form = await getFormById(id);
  if (!form) {
    return NextResponse.json({ error: 'Form not found' }, { status: 404 });
  }

  const user = await getCurrentUser();

  let serverResult: ServerScriptResult;
  try {
    serverResult = await runServerScriptAsync(
      form.serverScript,
      {
        values: validated.data.values,
        formMeta: {
          id: form.id,
          slug: form.slug,
          title: form.title,
          description: form.description,
        },
        scriptConfig: form.scriptConfig,
        user,
      },
      {
        kvStore: createKvAdapter(form.id, { dryRun: false }),
      }
    );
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
      kvChanges: [],
      webhookDeliveries: [],
      durationMs: 0,
      error: message,
    };
  }

  if (!serverResult.ok) {
    if (
      Array.isArray(serverResult.webhookDeliveries) &&
      serverResult.webhookDeliveries.length > 0
    ) {
      serverResult.webhookDeliveries = await Promise.all(
        serverResult.webhookDeliveries.map((delivery) =>
          createWebhookDelivery({
            formId: form.id,
            submissionId: null,
            url: delivery.url,
            payload: delivery.payload,
            signature: delivery.signature,
            statusCode: delivery.statusCode,
            ok: delivery.ok,
            attempts: delivery.attempts,
            durationMs: delivery.durationMs,
            responsePreview: delivery.responsePreview,
            error: delivery.error,
          })
        )
      );
    }

    return NextResponse.json(
      {
        error: serverResult.error || 'Server script failed',
        serverResult,
      },
      { status: 422 }
    );
  }

  try {
    const submission = await createSubmission({
      formId: form.id,
      values: validated.data.values,
      serverOutput: serverResult.output,
    });

    if (
      Array.isArray(serverResult.webhookDeliveries) &&
      serverResult.webhookDeliveries.length > 0
    ) {
      serverResult.webhookDeliveries = await Promise.all(
        serverResult.webhookDeliveries.map((delivery) =>
          createWebhookDelivery({
            formId: form.id,
            submissionId: submission.id,
            url: delivery.url,
            payload: delivery.payload,
            signature: delivery.signature,
            statusCode: delivery.statusCode,
            ok: delivery.ok,
            attempts: delivery.attempts,
            durationMs: delivery.durationMs,
            responsePreview: delivery.responsePreview,
            error: delivery.error,
          })
        )
      );
    }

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
