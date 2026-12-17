import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createWebhookDelivery, getFormById } from '@/db/queries';
import { getCurrentUser, requireOwnedForm } from '@/lib/auth';
import {
  createKvAdapter,
  runServerActionAsync,
} from '@/lib/engine/server-runner';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';
import type { ScriptConfig, ServerActionResult } from '@/lib/types';
import { parseJsonBody, validationErrorResponse } from '../../../_lib';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{ id: string }>;
};

const serverActionInputSchema = z.object({
  action: z.string().trim().min(1, 'Action name is required').max(120),
  params: z.record(z.string(), z.unknown()).optional(),
  values: z.record(z.string(), z.unknown()).optional(),
  dryRun: z.boolean().optional(),
  serverScript: z.string().optional(),
  scriptConfig: z
    .object({
      allowedDomains: z.array(z.string().trim().min(1).max(255)).optional(),
      secrets: z.record(z.string(), z.string()).optional(),
    })
    .optional(),
});

export async function POST(request: Request, context: RouteContext) {
  const { id } = await context.params;

  const rate = checkRateLimit(request, `action:${id}`, {
    limit: 60,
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

  const validated = serverActionInputSchema.safeParse(parsedBody.data);
  if (!validated.success) {
    return validationErrorResponse(validated.error);
  }

  const isDryRun = validated.data.dryRun === true;
  const hasDraftOverrides =
    validated.data.serverScript !== undefined ||
    validated.data.scriptConfig !== undefined;

  let form = await getFormById(id);
  let user = await getCurrentUser();

  if (isDryRun || hasDraftOverrides) {
    const ownership = await requireOwnedForm(id);
    if (!ownership.ok) {
      return ownership.response;
    }
    form = ownership.form;
    user = ownership.user;
  } else if (!form) {
    return NextResponse.json({ error: 'Form not found' }, { status: 404 });
  }

  const serverScript =
    isDryRun && typeof validated.data.serverScript === 'string'
      ? validated.data.serverScript
      : form.serverScript;

  const scriptConfig: ScriptConfig | undefined =
    isDryRun && validated.data.scriptConfig
      ? {
          allowedDomains:
            validated.data.scriptConfig.allowedDomains ??
            form.scriptConfig?.allowedDomains ??
            [],
          secrets: {
            ...(form.scriptConfig?.secrets ?? {}),
            ...(validated.data.scriptConfig.secrets ?? {}),
          },
        }
      : form.scriptConfig;

  let actionResult: ServerActionResult;
  try {
    actionResult = await runServerActionAsync(
      serverScript,
      {
        action: validated.data.action,
        params: validated.data.params ?? {},
        values: validated.data.values ?? {},
        formMeta: {
          id: form.id,
          slug: form.slug,
          title: form.title,
          description: form.description,
        },
        scriptConfig,
        user,
      },
      {
        kvStore: createKvAdapter(form.id, { dryRun: isDryRun }),
      }
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unexpected server action error';
    actionResult = {
      ok: false,
      action: validated.data.action,
      data: null,
      logs: [
        {
          level: 'error',
          args: [message],
          timestamp: Date.now(),
          hook: `action:${validated.data.action}`,
        },
      ],
      outboundRequests: [],
      kvChanges: [],
      webhookDeliveries: [],
      durationMs: 0,
      error: message,
    };
  }

  if (
    !isDryRun &&
    Array.isArray(actionResult.webhookDeliveries) &&
    actionResult.webhookDeliveries.length > 0
  ) {
    actionResult.webhookDeliveries = await Promise.all(
      actionResult.webhookDeliveries.map((delivery) =>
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

  if (!actionResult.ok) {
    return NextResponse.json(
      {
        error: actionResult.error || 'Server action failed',
        actionResult,
      },
      { status: 422 }
    );
  }

  return NextResponse.json({ actionResult }, { status: 200 });
}
