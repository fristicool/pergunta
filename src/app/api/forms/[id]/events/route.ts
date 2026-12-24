import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  getFormById,
  recordAnalyticsEvent,
  upsertPartialSubmission,
} from '@/db/queries';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';
import { parseJsonBody, validationErrorResponse } from '../../../_lib';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{ id: string }>;
};

const eventSchema = z.object({
  sessionId: z.string().trim().min(4).max(120),
  eventType: z.enum(['view', 'start', 'step', 'submit']),
  stepIndex: z.number().int().min(0).max(200).optional(),
  partialValues: z.record(z.string(), z.unknown()).optional(),
});

export async function POST(request: Request, context: RouteContext) {
  const { id } = await context.params;
  const rate = checkRateLimit(request, `events:${id}`, {
    limit: 120,
    windowMs: 60_000,
  });
  if (!rate.allowed) {
    return rateLimitResponse(rate);
  }

  const parsed = await parseJsonBody(request, { maxBytes: 64 * 1024 });
  if (!parsed.ok) {
    return NextResponse.json(
      { error: parsed.error },
      { status: parsed.status }
    );
  }

  const validated = eventSchema.safeParse(parsed.data);
  if (!validated.success) {
    return validationErrorResponse(validated.error);
  }

  const form = await getFormById(id);
  if (!form) {
    return NextResponse.json({ error: 'Form not found' }, { status: 404 });
  }

  await recordAnalyticsEvent({
    formId: form.id,
    sessionId: validated.data.sessionId,
    eventType: validated.data.eventType,
    stepIndex: validated.data.stepIndex,
  });

  if (
    validated.data.partialValues &&
    validated.data.eventType !== 'submit'
  ) {
    await upsertPartialSubmission({
      formId: form.id,
      sessionId: validated.data.sessionId,
      stepIndex: validated.data.stepIndex ?? 0,
      values: validated.data.partialValues,
    });
  }

  return NextResponse.json({ ok: true }, { status: 200 });
}
