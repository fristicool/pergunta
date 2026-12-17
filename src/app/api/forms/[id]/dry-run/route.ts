import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getFormById } from '@/db/queries';
import { runServerScriptAsync } from '@/lib/engine/server-runner';
import type { ScriptConfig, ServerScriptResult } from '@/lib/types';
import { parseJsonBody, validationErrorResponse } from '../../../_lib';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{ id: string }>;
};

const dryRunInputSchema = z.object({
  values: z.record(z.string(), z.unknown()),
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

  const validated = dryRunInputSchema.safeParse(parsedBody.data);
  if (!validated.success) {
    return validationErrorResponse(validated.error);
  }

  const form = getFormById(id);
  if (!form) {
    return NextResponse.json({ error: 'Form not found' }, { status: 404 });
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

  let serverResult: ServerScriptResult;
  try {
    serverResult = await runServerScriptAsync(serverScript, {
      values: validated.data.values,
      formMeta: {
        id: form.id,
        slug: form.slug,
        title: form.title,
        description: form.description,
      },
      scriptConfig: mergedConfig,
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

  return NextResponse.json({ serverResult }, { status: 200 });
}
