import { NextResponse } from 'next/server';
import type { z } from 'zod';

export function isUniqueConstraintError(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    return false;
  }

  const candidate = err as {
    code?: unknown;
    message?: unknown;
    cause?: { code?: unknown; message?: unknown };
  };

  const codes = [candidate.code, candidate.cause?.code];
  for (const code of codes) {
    if (
      code === 'SQLITE_CONSTRAINT_UNIQUE' ||
      code === 'SQLITE_CONSTRAINT'
    ) {
      return true;
    }
  }

  const messages = [candidate.message, candidate.cause?.message];
  for (const msg of messages) {
    if (typeof msg === 'string' && msg.includes('UNIQUE constraint failed')) {
      return true;
    }
  }

  return false;
}

export async function parseJsonBody(
  request: Request,
  options: { allowEmpty?: boolean } = {}
): Promise<{ ok: true; data: unknown } | { ok: false; error: string }> {
  let rawText: string;
  try {
    rawText = await request.text();
  } catch {
    return { ok: false, error: 'Failed to read request body' };
  }

  if (rawText.trim().length === 0) {
    if (options.allowEmpty) {
      return { ok: true, data: {} };
    }
    return { ok: false, error: 'Request body is required' };
  }

  try {
    return { ok: true, data: JSON.parse(rawText) };
  } catch {
    return { ok: false, error: 'Invalid JSON body' };
  }
}

export function validationErrorResponse(error: z.ZodError) {
  const issues = error.issues.map((issue) => ({
    path: issue.path.join('.'),
    message: issue.message,
  }));

  const first = issues[0];
  const summary = first
    ? first.path
      ? `${first.path}: ${first.message}`
      : first.message
    : 'Validation failed';

  return NextResponse.json(
    {
      error: summary,
      issues,
    },
    { status: 400 }
  );
}
