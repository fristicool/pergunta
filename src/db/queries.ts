import crypto from 'node:crypto';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import {
  slugify,
  type Block,
  type FormInput,
  type FormRecord,
  type FormTheme,
  type FormUpdateInput,
  type FormWithCount,
  type ScriptConfig,
  type ScriptFixture,
  type ScriptRevision,
  type SubmissionRecord,
} from '@/lib/types';
import { db, ensureSeeded } from './index';
import {
  forms,
  scriptRevisions,
  submissions,
  type FormRow,
  type ScriptRevisionRow,
  type SubmissionRow,
} from './schema';

const MAX_REVISIONS_PER_FORM = 30;

function safeJsonParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function normalizeFixtures(raw: unknown): ScriptFixture[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (item): item is ScriptFixture =>
      Boolean(item) && typeof item === 'object' && typeof (item as ScriptFixture).id === 'string'
  );
}

function normalizeScriptConfig(raw: unknown): ScriptConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { allowedDomains: [], secrets: {} };
  }
  const obj = raw as Record<string, unknown>;
  const allowedDomains = Array.isArray(obj.allowedDomains)
    ? obj.allowedDomains
        .map((d) => String(d ?? '').trim())
        .filter((d) => d.length > 0)
    : [];
  const secrets: Record<string, string> = {};
  if (obj.secrets && typeof obj.secrets === 'object' && !Array.isArray(obj.secrets)) {
    for (const [k, v] of Object.entries(obj.secrets as Record<string, unknown>)) {
      if (typeof v === 'string') {
        secrets[k] = v;
      }
    }
  }
  return { allowedDomains, secrets };
}

function toFormRecord(row: FormRow): FormRecord {
  const parsedTheme = safeJsonParse<FormTheme>(row.themeJson, {});
  const parsedFixtures = safeJsonParse<unknown>(row.fixturesJson, []);
  const parsedScriptConfig = safeJsonParse<unknown>(row.scriptConfigJson, {});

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
    fixtures: normalizeFixtures(parsedFixtures),
    scriptConfig: normalizeScriptConfig(parsedScriptConfig),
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

function toScriptRevision(row: ScriptRevisionRow): ScriptRevision {
  return {
    id: row.id,
    formId: row.formId,
    clientScript: row.clientScript,
    serverScript: row.serverScript,
    note: row.note,
    createdAt: row.createdAt,
  };
}

function recordScriptRevision(input: {
  formId: string;
  clientScript: string;
  serverScript: string;
  note: string;
  createdAt: string;
}): void {
  db.insert(scriptRevisions)
    .values({
      id: crypto.randomUUID(),
      formId: input.formId,
      clientScript: input.clientScript,
      serverScript: input.serverScript,
      note: input.note,
      createdAt: input.createdAt,
    })
    .run();

  // Keep only the latest MAX_REVISIONS_PER_FORM revisions for this form
  const allIds = db
    .select({ id: scriptRevisions.id })
    .from(scriptRevisions)
    .where(eq(scriptRevisions.formId, input.formId))
    .orderBy(desc(scriptRevisions.createdAt), desc(sql`rowid`))
    .all();

  if (allIds.length > MAX_REVISIONS_PER_FORM) {
    const staleIds = allIds
      .slice(MAX_REVISIONS_PER_FORM)
      .map((entry) => entry.id);
    if (staleIds.length > 0) {
      db.delete(scriptRevisions)
        .where(inArray(scriptRevisions.id, staleIds))
        .run();
    }
  }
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

/**
 * Returns a form by slug with `scriptConfig` stripped so secrets and domain
 * rules are never exposed to public runner pages or public API callers.
 */
export function getPublicFormBySlug(slug: string): FormRecord | null {
  const form = getFormBySlug(slug);
  if (!form) return null;
  return {
    ...form,
    scriptConfig: { allowedDomains: [], secrets: {} },
  };
}

export function createForm(input: FormInput): FormRecord {
  ensureSeeded();

  const now = new Date().toISOString();
  const baseSlug = input.slug ? input.slug : slugify(input.title);
  const slug = input.slug ? input.slug : generateUniqueSlug(baseSlug);
  const normalizedConfig = normalizeScriptConfig(input.scriptConfig);
  const normalizedFixtures = normalizeFixtures(input.fixtures);

  const row: FormRow = {
    id: crypto.randomUUID(),
    slug,
    title: input.title,
    description: input.description ?? '',
    blocksJson: JSON.stringify(input.blocks ?? []),
    clientScript: input.clientScript ?? '',
    serverScript: input.serverScript ?? '',
    themeJson: JSON.stringify(input.theme ?? {}),
    fixturesJson: JSON.stringify(normalizedFixtures),
    scriptConfigJson: JSON.stringify(normalizedConfig),
    createdAt: now,
    updatedAt: now,
  };

  db.insert(forms).values(row).run();

  if (
    row.clientScript.trim().length > 0 ||
    row.serverScript.trim().length > 0
  ) {
    recordScriptRevision({
      formId: row.id,
      clientScript: row.clientScript,
      serverScript: row.serverScript,
      note: 'Initial scripts',
      createdAt: now,
    });
  }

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
    fixturesJson:
      input.fixtures !== undefined
        ? JSON.stringify(normalizeFixtures(input.fixtures))
        : existing.fixturesJson,
    scriptConfigJson:
      input.scriptConfig !== undefined
        ? JSON.stringify(normalizeScriptConfig(input.scriptConfig))
        : existing.scriptConfigJson,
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
      fixturesJson: updated.fixturesJson,
      scriptConfigJson: updated.scriptConfigJson,
      updatedAt: updated.updatedAt,
    })
    .where(eq(forms.id, id))
    .run();

  const clientChanged = updated.clientScript !== existing.clientScript;
  const serverChanged = updated.serverScript !== existing.serverScript;

  if (clientChanged || serverChanged) {
    const note =
      clientChanged && serverChanged
        ? 'Updated client.js & server.js'
        : clientChanged
          ? 'Updated client.js'
          : 'Updated server.js';
    recordScriptRevision({
      formId: updated.id,
      clientScript: updated.clientScript,
      serverScript: updated.serverScript,
      note,
      createdAt: now,
    });
  }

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
    fixturesJson: existing.fixturesJson,
    scriptConfigJson: existing.scriptConfigJson,
    createdAt: now,
    updatedAt: now,
  };

  db.insert(forms).values(row).run();

  if (
    row.clientScript.trim().length > 0 ||
    row.serverScript.trim().length > 0
  ) {
    recordScriptRevision({
      formId: row.id,
      clientScript: row.clientScript,
      serverScript: row.serverScript,
      note: 'Duplicated form scripts',
      createdAt: now,
    });
  }

  return toFormRecord(row);
}

export function listScriptRevisions(formId: string): ScriptRevision[] {
  ensureSeeded();

  const rows = db
    .select()
    .from(scriptRevisions)
    .where(eq(scriptRevisions.formId, formId))
    .orderBy(desc(scriptRevisions.createdAt), desc(sql`rowid`))
    .limit(MAX_REVISIONS_PER_FORM)
    .all();

  return rows.map(toScriptRevision);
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
