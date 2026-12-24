import { NextResponse } from 'next/server';
import type { z } from 'zod';

const DEFAULT_MAX_BODY_BYTES = 2 * 1024 * 1024; // 2MB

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
      code === '23505' ||
      code === 'SQLITE_CONSTRAINT_UNIQUE' ||
      code === 'SQLITE_CONSTRAINT'
    ) {
      return true;
    }
  }

  const messages = [candidate.message, candidate.cause?.message];
  for (const msg of messages) {
    if (
      typeof msg === 'string' &&
      (msg.includes('UNIQUE constraint failed') ||
        msg.includes('duplicate key value violates unique constraint'))
    ) {
      return true;
    }
  }

  return false;
}

export async function readRawBodyCapped(
  request: Request,
  maxBytes = 1024 * 1024
): Promise<
  { ok: true; text: string } | { ok: false; error: string; status: number }
> {
  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return {
        ok: false,
        error: 'Request body exceeds maximum size limit',
        status: 413,
      };
    }
  }

  let rawText: string;
  try {
    rawText = await request.text();
  } catch {
    return { ok: false, error: 'Failed to read request body', status: 400 };
  }

  if (Buffer.byteLength(rawText, 'utf8') > maxBytes) {
    return {
      ok: false,
      error: 'Request body exceeds maximum size limit',
      status: 413,
    };
  }

  return { ok: true, text: rawText };
}

export async function parseJsonBody(
  request: Request,
  options: { allowEmpty?: boolean; maxBytes?: number } = {}
): Promise<
  { ok: true; data: unknown } | { ok: false; error: string; status: number }
> {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BODY_BYTES;
  const rawResult = await readRawBodyCapped(request, maxBytes);
  if (!rawResult.ok) {
    return rawResult;
  }
  const rawText = rawResult.text;

  if (rawText.trim().length === 0) {
    if (options.allowEmpty) {
      return { ok: true, data: {} };
    }
    return { ok: false, error: 'Request body is required', status: 400 };
  }

  try {
    return { ok: true, data: JSON.parse(rawText) };
  } catch {
    return { ok: false, error: 'Invalid JSON body', status: 400 };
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
