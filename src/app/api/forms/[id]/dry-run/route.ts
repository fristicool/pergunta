import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireOwnedForm } from '@/lib/auth';
import {
  createKvAdapter,
  runBeforeLoadAsync,
  runServerScriptAsync,
} from '@/lib/engine/server-runner';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';
import type {
  BeforeLoadResult,
  ScriptConfig,
  ServerScriptResult,
} from '@/lib/types';
import { parseJsonBody, validationErrorResponse } from '../../../_lib';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{ id: string }>;
};

const dryRunInputSchema = z.object({
  mode: z.enum(['onSubmit', 'onBeforeLoad']).optional().default('onSubmit'),
  values: z.record(z.string(), z.unknown()).optional().default({}),
  urlParams: z
    .record(z.string(), z.union([z.string(), z.array(z.string())]))
    .optional(),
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
  const rate = checkRateLimit(request, `dry-run:${id}`, {
    limit: 60,
    windowMs: 60_000,
  });
  if (!rate.allowed) {
    return rateLimitResponse(rate);
  }
  const ownership = await requireOwnedForm(id, 'edit_scripts');
  if (!ownership.ok) {
    return ownership.response;
  }
  const form = ownership.form;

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

  const validated = dryRunInputSchema.safeParse(parsedBody.data);
  if (!validated.success) {
    return validationErrorResponse(validated.error);
  }

  const serverScript =
    validated.data.serverScript !== undefined
      ? validated.data.serverScript
      : form.serverScript;

  const mergedConfig: ScriptConfig = {
    allowedDomains:
      validated.data.scriptConfig?.allowedDomains ??
      form.scriptConfig?.allowedDomains ??
      [],
    secrets: {
      ...(form.scriptConfig?.secrets ?? {}),
      ...(validated.data.scriptConfig?.secrets ?? {}),
    },
  };

  const formMeta = {
    id: form.id,
    slug: form.slug,
    title: form.title,
    description: form.description,
  };

  const dryRunKv = createKvAdapter(form.id, { dryRun: true });

  if (validated.data.mode === 'onBeforeLoad') {
    let beforeLoadResult: BeforeLoadResult;
    try {
      beforeLoadResult = await runBeforeLoadAsync(
        serverScript,
        {
          formMeta,
          urlParams: validated.data.urlParams ?? {},
          scriptConfig: mergedConfig,
          user: ownership.user,
        },
        {
          kvStore: dryRunKv,
        }
      );
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unexpected onBeforeLoad error';
      beforeLoadResult = {
        ok: false,
        logs: [
          {
            level: 'error',
            args: [message],
            timestamp: Date.now(),
            hook: 'onBeforeLoad',
          },
        ],
        outboundRequests: [],
        durationMs: 0,
        error: message,
      };
    }

    return NextResponse.json({ beforeLoadResult }, { status: 200 });
  }

  let serverResult: ServerScriptResult;
  try {
    serverResult = await runServerScriptAsync(
      serverScript,
      {
        values: validated.data.values,
        formMeta,
        scriptConfig: mergedConfig,
        user: ownership.user,
      },
      {
        kvStore: dryRunKv,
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

  return NextResponse.json({ serverResult }, { status: 200 });
}
