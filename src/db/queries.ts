import crypto from 'node:crypto';
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import {
  decryptScriptConfigSecrets,
  encryptScriptConfigSecrets,
} from '@/lib/crypto';
import {
  slugify,
  type Block,
  type FormInput,
  type FormRecord,
  type FormTheme,
  type FormUpdateInput,
  type FormWithCount,
  type KvEntry,
  type ScriptConfig,
  type ScriptFixture,
  type ScriptRevision,
  type SubmissionRecord,
  type WebhookDeliveryRecord,
} from '@/lib/types';
import { ensureSeeded, type AppDatabase } from './index';
import {
  formKv,
  forms,
  scriptRevisions,
  submissions,
  webhookDeliveries,
  type FormRow,
  type ScriptRevisionRow,
  type SubmissionRow,
  type WebhookDeliveryRow,
} from './schema';
import { buildShowcaseFormRow, SHOWCASE_FORM_SLUG } from './seed';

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
      Boolean(item) &&
      typeof item === 'object' &&
      typeof (item as ScriptFixture).id === 'string'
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
  const parsedScriptConfig = normalizeScriptConfig(
    safeJsonParse<unknown>(row.scriptConfigJson, {})
  );

  return {
    id: row.id,
    ownerId: row.ownerId ?? null,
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
    scriptConfig: decryptScriptConfigSecrets(parsedScriptConfig),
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

async function recordScriptRevision(
  db: AppDatabase,
  input: {
    formId: string;
    clientScript: string;
    serverScript: string;
    note: string;
    createdAt?: string;
  }
): Promise<void> {
  const createdAt = input.createdAt ?? new Date().toISOString();
  await db.insert(scriptRevisions).values({
    id: crypto.randomUUID(),
    formId: input.formId,
    clientScript: input.clientScript,
    serverScript: input.serverScript,
    note: input.note,
    createdAt,
  });

  const allRevs = await db
    .select({ id: scriptRevisions.id })
    .from(scriptRevisions)
    .where(eq(scriptRevisions.formId, input.formId))
    .orderBy(desc(scriptRevisions.createdAt), desc(scriptRevisions.id));

  if (allRevs.length > MAX_REVISIONS_PER_FORM) {
    const staleIds = allRevs.slice(MAX_REVISIONS_PER_FORM).map((r) => r.id);
    if (staleIds.length > 0) {
      await db
        .delete(scriptRevisions)
        .where(inArray(scriptRevisions.id, staleIds));
    }
  }
}

async function generateUniqueSlug(
  db: AppDatabase,
  desiredSlug: string,
  excludeId?: string
): Promise<string> {
  let candidate = desiredSlug;
  let suffix = 2;

  while (true) {
    const rows = await db
      .select({ id: forms.id })
      .from(forms)
      .where(eq(forms.slug, candidate))
      .limit(1);

    const existing = rows[0];
    if (!existing || (excludeId && existing.id === excludeId)) {
      return candidate;
    }

    candidate = `${desiredSlug}-${suffix}`;
    suffix += 1;
  }
}

export async function claimUnownedFormsForUser(ownerId: string): Promise<void> {
  const db = await ensureSeeded();
  await db.update(forms).set({ ownerId }).where(isNull(forms.ownerId));
}

export async function ensureUserHasStarterForm(ownerId: string): Promise<void> {
  const db = await ensureSeeded();

  const existing = await db
    .select({ id: forms.id })
    .from(forms)
    .where(eq(forms.ownerId, ownerId))
    .limit(1);

  if (existing.length > 0) {
    return;
  }

  const unowned = await db
    .select({ id: forms.id })
    .from(forms)
    .where(isNull(forms.ownerId))
    .limit(1);

  if (unowned.length > 0) {
    await db.update(forms).set({ ownerId }).where(isNull(forms.ownerId));
    return;
  }

  const baseRow = buildShowcaseFormRow();
  const slug = await generateUniqueSlug(db, SHOWCASE_FORM_SLUG);
  const row: FormRow = {
    id: baseRow.id ?? crypto.randomUUID(),
    ownerId,
    slug,
    title: baseRow.title,
    description: baseRow.description ?? '',
    blocksJson: baseRow.blocksJson,
    clientScript: baseRow.clientScript ?? '',
    serverScript: baseRow.serverScript ?? '',
    themeJson: baseRow.themeJson ?? '{}',
    fixturesJson: baseRow.fixturesJson ?? '[]',
    scriptConfigJson: baseRow.scriptConfigJson ?? '{}',
    createdAt: baseRow.createdAt,
    updatedAt: baseRow.updatedAt,
  };

  await db.insert(forms).values(row);
  await recordScriptRevision(db, {
    formId: row.id,
    clientScript: row.clientScript,
    serverScript: row.serverScript,
    note: 'Initial showcase scripts',
    createdAt: row.createdAt,
  });
}

export async function listFormsWithCounts(
  ownerId?: string
): Promise<FormWithCount[]> {
  const db = await ensureSeeded();

  const baseQuery = db
    .select({
      form: forms,
      submissionCount: sql<number>`count(${submissions.id})`,
    })
    .from(forms)
    .leftJoin(submissions, eq(submissions.formId, forms.id));

  const rows = ownerId
    ? await baseQuery
        .where(eq(forms.ownerId, ownerId))
        .groupBy(forms.id)
        .orderBy(desc(forms.updatedAt))
    : await baseQuery.groupBy(forms.id).orderBy(desc(forms.updatedAt));

  return rows.map((row) => ({
    ...toFormRecord(row.form),
    submissionCount: Number(row.submissionCount ?? 0),
  }));
}

export async function getFormById(id: string): Promise<FormRecord | null> {
  const db = await ensureSeeded();

  const rows = await db.select().from(forms).where(eq(forms.id, id)).limit(1);
  return rows[0] ? toFormRecord(rows[0]) : null;
}

export async function getFormBySlug(slug: string): Promise<FormRecord | null> {
  const db = await ensureSeeded();

  const rows = await db
    .select()
    .from(forms)
    .where(eq(forms.slug, slug))
    .limit(1);
  return rows[0] ? toFormRecord(rows[0]) : null;
}

/**
 * Returns a form by slug with `scriptConfig` stripped so secrets and domain
 * rules are never exposed to public runner pages or public API callers.
 */
export async function getPublicFormBySlug(
  slug: string
): Promise<FormRecord | null> {
  const form = await getFormBySlug(slug);
  if (!form) return null;
  return {
    ...form,
    scriptConfig: { allowedDomains: [], secrets: {} },
  };
}

export async function createForm(
  input: FormInput,
  options?: { ownerId?: string | null }
): Promise<FormRecord> {
  const db = await ensureSeeded();

  const now = new Date().toISOString();
  const baseSlug = input.slug ? input.slug : slugify(input.title);
  const slug = input.slug ? input.slug : await generateUniqueSlug(db, baseSlug);
  const normalizedConfig = encryptScriptConfigSecrets(
    normalizeScriptConfig(input.scriptConfig)
  );
  const normalizedFixtures = normalizeFixtures(input.fixtures);

  const row: FormRow = {
    id: crypto.randomUUID(),
    ownerId: options?.ownerId ?? null,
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

  await db.insert(forms).values(row);

  if (
    row.clientScript.trim().length > 0 ||
    row.serverScript.trim().length > 0
  ) {
    await recordScriptRevision(db, {
      formId: row.id,
      clientScript: row.clientScript,
      serverScript: row.serverScript,
      note: 'Initial scripts',
      createdAt: now,
    });
  }

  return toFormRecord(row);
}

export async function updateForm(
  id: string,
  input: FormUpdateInput
): Promise<FormRecord | null> {
  const db = await ensureSeeded();

  const existingRows = await db
    .select()
    .from(forms)
    .where(eq(forms.id, id))
    .limit(1);
  const existing = existingRows[0];
  if (!existing) {
    return null;
  }

  const now = new Date().toISOString();
  const nextScriptConfigJson =
    input.scriptConfig !== undefined
      ? JSON.stringify(
          encryptScriptConfigSecrets(normalizeScriptConfig(input.scriptConfig))
        )
      : existing.scriptConfigJson;

  const updated: FormRow = {
    id: existing.id,
    ownerId: existing.ownerId,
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
    scriptConfigJson: nextScriptConfigJson,
    createdAt: existing.createdAt,
    updatedAt: now,
  };

  await db
    .update(forms)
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
    .where(eq(forms.id, id));

  const clientChanged = updated.clientScript !== existing.clientScript;
  const serverChanged = updated.serverScript !== existing.serverScript;

  if (clientChanged || serverChanged) {
    const note =
      clientChanged && serverChanged
        ? 'Updated client.js & server.js'
        : clientChanged
          ? 'Updated client.js'
          : 'Updated server.js';
    await recordScriptRevision(db, {
      formId: updated.id,
      clientScript: updated.clientScript,
      serverScript: updated.serverScript,
      note,
      createdAt: now,
    });
  }

  return toFormRecord(updated);
}

export async function duplicateForm(
  id: string,
  options?: { ownerId?: string | null }
): Promise<FormRecord | null> {
  const db = await ensureSeeded();

  const existingRows = await db
    .select()
    .from(forms)
    .where(eq(forms.id, id))
    .limit(1);
  const existing = existingRows[0];
  if (!existing) {
    return null;
  }

  const now = new Date().toISOString();
  const baseSlug = `${existing.slug.slice(0, 100)}-copy`.replace(/-+/g, '-');
  const slug = await generateUniqueSlug(db, baseSlug);

  const row: FormRow = {
    id: crypto.randomUUID(),
    ownerId:
      options?.ownerId !== undefined
        ? options.ownerId
        : existing.ownerId ?? null,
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

  await db.insert(forms).values(row);

  if (
    row.clientScript.trim().length > 0 ||
    row.serverScript.trim().length > 0
  ) {
    await recordScriptRevision(db, {
      formId: row.id,
      clientScript: row.clientScript,
      serverScript: row.serverScript,
      note: 'Duplicated form scripts',
      createdAt: now,
    });
  }

  return toFormRecord(row);
}

export async function listScriptRevisions(
  formId: string
): Promise<ScriptRevision[]> {
  const db = await ensureSeeded();

  const rows = await db
    .select()
    .from(scriptRevisions)
    .where(eq(scriptRevisions.formId, formId))
    .orderBy(desc(scriptRevisions.createdAt), desc(scriptRevisions.id))
    .limit(MAX_REVISIONS_PER_FORM);

  return rows.map(toScriptRevision);
}

export async function deleteForm(id: string): Promise<boolean> {
  const db = await ensureSeeded();

  const deleted = await db
    .delete(forms)
    .where(eq(forms.id, id))
    .returning({ id: forms.id });
  return deleted.length > 0;
}

export async function deleteSubmission(
  formId: string,
  submissionId: string
): Promise<boolean> {
  const db = await ensureSeeded();

  const deleted = await db
    .delete(submissions)
    .where(
      and(eq(submissions.id, submissionId), eq(submissions.formId, formId))
    )
    .returning({ id: submissions.id });
  return deleted.length > 0;
}

export async function listSubmissionsByFormId(
  formId: string
): Promise<SubmissionRecord[]> {
  const db = await ensureSeeded();

  const rows = await db
    .select()
    .from(submissions)
    .where(eq(submissions.formId, formId))
    .orderBy(desc(submissions.createdAt));

  return rows.map(toSubmissionRecord);
}

export async function createSubmission(input: {
  formId: string;
  values: Record<string, unknown>;
  serverOutput: Record<string, unknown> | null;
}): Promise<SubmissionRecord> {
  const db = await ensureSeeded();

  const now = new Date().toISOString();
  const row: SubmissionRow = {
    id: crypto.randomUUID(),
    formId: input.formId,
    valuesJson: JSON.stringify(input.values),
    serverOutputJson:
      input.serverOutput !== null ? JSON.stringify(input.serverOutput) : null,
    createdAt: now,
  };

  await db.insert(submissions).values(row);
  return toSubmissionRecord(row);
}

// ---------------------------------------------------------------------------
// Per-form KV Store (form_kv)
// ---------------------------------------------------------------------------

function serializeKvValue(value: unknown): string {
  const json = JSON.stringify(value === undefined ? null : value);
  return json === undefined ? 'null' : json;
}

export async function kvGet(formId: string, key: string): Promise<unknown> {
  const db = await ensureSeeded();
  const rows = await db
    .select()
    .from(formKv)
    .where(and(eq(formKv.formId, formId), eq(formKv.key, key)))
    .limit(1);
  if (!rows[0]) return undefined;
  return safeJsonParse<unknown>(rows[0].valueJson, null);
}

export async function kvSet(
  formId: string,
  key: string,
  value: unknown
): Promise<KvEntry> {
  const db = await ensureSeeded();
  const now = new Date().toISOString();
  const valueJson = serializeKvValue(value);

  await db
    .insert(formKv)
    .values({
      formId,
      key,
      valueJson,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [formKv.formId, formKv.key],
      set: {
        valueJson,
        updatedAt: now,
      },
    });

  return {
    key,
    value: safeJsonParse<unknown>(valueJson, null),
    updatedAt: now,
  };
}

export async function kvIncr(
  formId: string,
  key: string,
  delta = 1
): Promise<number> {
  const db = await ensureSeeded();
  const safeDelta = Number.isFinite(delta) ? delta : 1;
  const now = new Date().toISOString();

  return await db.transaction(async (tx) => {
    const existingRows = await tx
      .select({ valueJson: formKv.valueJson })
      .from(formKv)
      .where(and(eq(formKv.formId, formId), eq(formKv.key, key)))
      .limit(1);

    let current = 0;
    if (existingRows[0]) {
      const parsed = safeJsonParse<unknown>(existingRows[0].valueJson, 0);
      const numeric = typeof parsed === 'number' ? parsed : Number(parsed);
      current = Number.isFinite(numeric) ? numeric : 0;
    }

    const next = current + safeDelta;
    const nextJson = JSON.stringify(next);

    await tx
      .insert(formKv)
      .values({
        formId,
        key,
        valueJson: nextJson,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [formKv.formId, formKv.key],
        set: {
          valueJson: nextJson,
          updatedAt: now,
        },
      });

    return next;
  });
}

export async function kvDelete(formId: string, key: string): Promise<boolean> {
  const db = await ensureSeeded();
  const deleted = await db
    .delete(formKv)
    .where(and(eq(formKv.formId, formId), eq(formKv.key, key)))
    .returning({ key: formKv.key });
  return deleted.length > 0;
}

export async function kvList(
  formId: string,
  prefix?: string
): Promise<KvEntry[]> {
  const db = await ensureSeeded();
  const rows = await db
    .select()
    .from(formKv)
    .where(eq(formKv.formId, formId))
    .orderBy(asc(formKv.key));

  const entries = rows.map((row) => ({
    key: row.key,
    value: safeJsonParse<unknown>(row.valueJson, null),
    updatedAt: row.updatedAt,
  }));

  if (typeof prefix === 'string' && prefix.length > 0) {
    return entries.filter((entry) => entry.key.startsWith(prefix));
  }
  return entries;
}

// ---------------------------------------------------------------------------
// Webhook Deliveries (webhook_deliveries)
// ---------------------------------------------------------------------------

function toWebhookDeliveryRecord(
  row: WebhookDeliveryRow
): WebhookDeliveryRecord {
  const parsedPayload = safeJsonParse<unknown>(row.payloadJson, {});
  const payload =
    parsedPayload &&
    typeof parsedPayload === 'object' &&
    !Array.isArray(parsedPayload)
      ? (parsedPayload as Record<string, unknown>)
      : { value: parsedPayload };

  return {
    id: row.id,
    formId: row.formId,
    submissionId: row.submissionId ?? null,
    url: row.url,
    payload,
    signature: row.signature,
    statusCode: row.statusCode ?? null,
    ok: Boolean(row.ok),
    attempts: Number(row.attempts ?? 1),
    durationMs: Number(row.durationMs ?? 0),
    responsePreview: row.responsePreview ?? null,
    error: row.error ?? null,
    createdAt: row.createdAt,
  };
}

export async function createWebhookDelivery(
  record: Omit<WebhookDeliveryRecord, 'id' | 'createdAt'> & {
    id?: string;
    createdAt?: string;
  }
): Promise<WebhookDeliveryRecord> {
  const db = await ensureSeeded();
  const now = record.createdAt ?? new Date().toISOString();
  const row: WebhookDeliveryRow = {
    id: record.id ?? crypto.randomUUID(),
    formId: record.formId,
    submissionId: record.submissionId ?? null,
    url: record.url,
    payloadJson: JSON.stringify(record.payload ?? {}),
    signature: record.signature,
    statusCode: record.statusCode ?? null,
    ok: Boolean(record.ok),
    attempts: Math.max(1, Math.floor(record.attempts ?? 1)),
    durationMs: Number.isFinite(record.durationMs) ? record.durationMs : 0,
    responsePreview: record.responsePreview ?? null,
    error: record.error ?? null,
    createdAt: now,
  };

  await db.insert(webhookDeliveries).values(row);
  return toWebhookDeliveryRecord(row);
}

export async function listWebhookDeliveries(
  formId: string
): Promise<WebhookDeliveryRecord[]> {
  const db = await ensureSeeded();
  const rows = await db
    .select()
    .from(webhookDeliveries)
    .where(eq(webhookDeliveries.formId, formId))
    .orderBy(desc(webhookDeliveries.createdAt), desc(webhookDeliveries.id));

  return rows.map(toWebhookDeliveryRecord);
}

export async function getWebhookDeliveryById(
  formId: string,
  deliveryId: string
): Promise<WebhookDeliveryRecord | null> {
  const db = await ensureSeeded();
  const rows = await db
    .select()
    .from(webhookDeliveries)
    .where(
      and(
        eq(webhookDeliveries.id, deliveryId),
        eq(webhookDeliveries.formId, formId)
      )
    )
    .limit(1);

  return rows[0] ? toWebhookDeliveryRecord(rows[0]) : null;
}
