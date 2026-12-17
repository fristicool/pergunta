import crypto from 'node:crypto';
import { and, desc, eq, sql } from 'drizzle-orm';
import {
  slugify,
  type Block,
  type FormInput,
  type FormRecord,
  type FormTheme,
  type FormUpdateInput,
  type FormWithCount,
  type SubmissionRecord,
} from '@/lib/types';
import { db, ensureSeeded } from './index';
import { forms, submissions, type FormRow, type SubmissionRow } from './schema';

function safeJsonParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function toFormRecord(row: FormRow): FormRecord {
  const parsedTheme = safeJsonParse<FormTheme>(row.themeJson, {});
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    description: row.description,
    blocks: safeJsonParse<Block[]>(row.blocksJson, []),
    clientScript: row.clientScript,
    serverScript: row.serverScript,
    theme:
      parsedTheme && typeof parsedTheme === 'object' && !Array.isArray(parsedTheme)
        ? parsedTheme
        : {},
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toSubmissionRecord(row: SubmissionRow): SubmissionRecord {
  return {
    id: row.id,
    formId: row.formId,
    values: safeJsonParse<Record<string, unknown>>(row.valuesJson, {}),
    serverOutput: row.serverOutputJson
      ? safeJsonParse<Record<string, unknown> | null>(row.serverOutputJson, null)
      : null,
    createdAt: row.createdAt,
  };
}

function generateUniqueSlug(desiredSlug: string, excludeId?: string): string {
  let candidate = desiredSlug;
  let suffix = 2;

  while (true) {
    const existing = db
      .select({ id: forms.id })
      .from(forms)
      .where(eq(forms.slug, candidate))
      .get();

    if (!existing || (excludeId && existing.id === excludeId)) {
      return candidate;
    }

    candidate = `${desiredSlug}-${suffix}`;
    suffix += 1;
  }
}

export function listFormsWithCounts(): FormWithCount[] {
  ensureSeeded();

  const rows = db
    .select({
      form: forms,
      submissionCount: sql<number>`count(${submissions.id})`,
    })
    .from(forms)
    .leftJoin(submissions, eq(submissions.formId, forms.id))
    .groupBy(forms.id)
    .orderBy(desc(forms.updatedAt))
    .all();

  return rows.map((row) => ({
    ...toFormRecord(row.form),
    submissionCount: Number(row.submissionCount ?? 0),
  }));
}

export function getFormById(id: string): FormRecord | null {
  ensureSeeded();

  const row = db.select().from(forms).where(eq(forms.id, id)).get();
  return row ? toFormRecord(row) : null;
}

export function getFormBySlug(slug: string): FormRecord | null {
  ensureSeeded();

  const row = db.select().from(forms).where(eq(forms.slug, slug)).get();
  return row ? toFormRecord(row) : null;
}

export function createForm(input: FormInput): FormRecord {
  ensureSeeded();

  const now = new Date().toISOString();
  const baseSlug = input.slug ? input.slug : slugify(input.title);
  const slug = input.slug ? input.slug : generateUniqueSlug(baseSlug);

  const row: FormRow = {
    id: crypto.randomUUID(),
    slug,
    title: input.title,
    description: input.description ?? '',
    blocksJson: JSON.stringify(input.blocks ?? []),
    clientScript: input.clientScript ?? '',
    serverScript: input.serverScript ?? '',
    themeJson: JSON.stringify(input.theme ?? {}),
    createdAt: now,
    updatedAt: now,
  };

  db.insert(forms).values(row).run();
  return toFormRecord(row);
}

export function updateForm(
  id: string,
  input: FormUpdateInput
): FormRecord | null {
  ensureSeeded();

  const existing = db.select().from(forms).where(eq(forms.id, id)).get();
  if (!existing) {
    return null;
  }

  const now = new Date().toISOString();
  const updated: FormRow = {
    id: existing.id,
    slug: input.slug !== undefined ? input.slug : existing.slug,
    title: input.title !== undefined ? input.title : existing.title,
    description:
      input.description !== undefined ? input.description : existing.description,
    blocksJson:
      input.blocks !== undefined
        ? JSON.stringify(input.blocks)
        : existing.blocksJson,
    clientScript:
      input.clientScript !== undefined
        ? input.clientScript
        : existing.clientScript,
    serverScript:
      input.serverScript !== undefined
        ? input.serverScript
        : existing.serverScript,
    themeJson:
      input.theme !== undefined
        ? JSON.stringify(input.theme)
        : existing.themeJson,
    createdAt: existing.createdAt,
    updatedAt: now,
  };

  db.update(forms)
    .set({
      slug: updated.slug,
      title: updated.title,
      description: updated.description,
      blocksJson: updated.blocksJson,
      clientScript: updated.clientScript,
      serverScript: updated.serverScript,
      themeJson: updated.themeJson,
      updatedAt: updated.updatedAt,
    })
    .where(eq(forms.id, id))
    .run();

  return toFormRecord(updated);
}

export function duplicateForm(id: string): FormRecord | null {
  ensureSeeded();

  const existing = db.select().from(forms).where(eq(forms.id, id)).get();
  if (!existing) {
    return null;
  }

  const now = new Date().toISOString();
  const baseSlug = `${existing.slug.slice(0, 100)}-copy`.replace(/-+/g, '-');
  const slug = generateUniqueSlug(baseSlug);

  const row: FormRow = {
    id: crypto.randomUUID(),
    slug,
    title: `${existing.title} (Copy)`,
    description: existing.description,
    blocksJson: existing.blocksJson,
    clientScript: existing.clientScript,
    serverScript: existing.serverScript,
    themeJson: existing.themeJson,
    createdAt: now,
    updatedAt: now,
  };

  db.insert(forms).values(row).run();
  return toFormRecord(row);
}

export function deleteForm(id: string): boolean {
  ensureSeeded();

  const result = db.delete(forms).where(eq(forms.id, id)).run();
  return result.changes > 0;
}

export function deleteSubmission(formId: string, submissionId: string): boolean {
  ensureSeeded();

  const result = db
    .delete(submissions)
    .where(
      and(eq(submissions.id, submissionId), eq(submissions.formId, formId))
    )
    .run();
  return result.changes > 0;
}

export function listSubmissionsByFormId(formId: string): SubmissionRecord[] {
  ensureSeeded();

  const rows = db
    .select()
    .from(submissions)
    .where(eq(submissions.formId, formId))
    .orderBy(desc(submissions.createdAt))
    .all();

  return rows.map(toSubmissionRecord);
}

export function createSubmission(input: {
  formId: string;
  values: Record<string, unknown>;
  serverOutput: Record<string, unknown> | null;
}): SubmissionRecord {
  ensureSeeded();

  const now = new Date().toISOString();
  const row: SubmissionRow = {
    id: crypto.randomUUID(),
    formId: input.formId,
    valuesJson: JSON.stringify(input.values),
    serverOutputJson:
      input.serverOutput !== null ? JSON.stringify(input.serverOutput) : null,
    createdAt: now,
  };

  db.insert(submissions).values(row).run();
  return toSubmissionRecord(row);
}
