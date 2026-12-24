import crypto from 'node:crypto';
import { and, asc, desc, eq, gte, inArray, isNull, like, or, sql } from 'drizzle-orm';
import { getAdminEmails, isPlatformAdminEmail } from '@/lib/admin';
import {
  getWorkspaceEntitlementsFromRow,
  normalizeSubscriptionStatus,
  normalizeWorkspacePlan,
  type WorkspaceEntitlements,
} from '@/lib/billing';
import {
  decryptScriptConfigSecrets,
  decryptSecretMap,
  encryptScriptConfigSecrets,
  encryptSecretMap,
} from '@/lib/crypto';
import { canRolePerform, stripSecretsForRole } from '@/lib/rbac';
import {
  slugify,
  type Block,
  type EmailDeliveryKind,
  type EmailDeliveryRecord,
  type FormEmailConfig,
  type FormInput,
  type AnalyticsEventType,
  type FormAnalyticsSummary,
  type PartialSubmissionRecord,
  type FormRecord,
  type FormTheme,
  type FormUpdateInput,
  type FormWithCount,
  type KvEntry,
  type PaymentProviderName,
  type PaymentReservation,
  type PaymentStatus,
  type PublishedFormSnapshot,
  type ApiTokenRecord,
  type ScriptConfig,
  type ScriptFixture,
  type ScriptRevision,
  type SubmissionRecord,
  type SubscriptionStatus,
  type WebhookDeliveryRecord,
  type WorkspaceMemberRecord,
  type WorkspacePlan,
  type WorkspaceRecord,
  type WorkspaceRole,
} from '@/lib/types';
import { ensureSeeded, type AppDatabase } from './index';
import {
  apiTokens,
  emailDeliveries,
  formAnalyticsEvents,
  formKv,
  forms,
  partialSubmissions,
  processedStripeEvents,
  scriptRevisions,
  submissions,
  user as authUsers,
  webhookDeliveries,
  workspaceMembers,
  workspaces,
  type ApiTokenRow,
  type EmailDeliveryRow,
  type FormRow,
  type PartialSubmissionRow,
  type ScriptRevisionRow,
  type SubmissionRow,
  type WebhookDeliveryRow,
  type WorkspaceMemberRow,
  type WorkspaceRow,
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

function toFormRecord(
  row: FormRow,
  options?: { decryptSecrets?: boolean }
): FormRecord {
  const parsedTheme = safeJsonParse<FormTheme>(row.themeJson, {});
  const parsedFixtures = safeJsonParse<unknown>(row.fixturesJson, []);
  const parsedScriptConfig = normalizeScriptConfig(
    safeJsonParse<unknown>(row.scriptConfigJson, {})
  );
  const parsedEmailConfig = safeJsonParse<FormEmailConfig>(
    row.emailConfigJson ?? '{}',
    {}
  );
  const parsedPublished = row.publishedSnapshotJson
    ? safeJsonParse<PublishedFormSnapshot | null>(
        row.publishedSnapshotJson,
        null
      )
    : null;

  return {
    id: row.id,
    ownerId: row.ownerId ?? null,
    workspaceId: row.workspaceId ?? null,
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
    scriptConfig:
      options?.decryptSecrets === false
        ? { allowedDomains: [], secrets: {} }
        : decryptScriptConfigSecrets(parsedScriptConfig),
    emailConfig:
      parsedEmailConfig &&
      typeof parsedEmailConfig === 'object' &&
      !Array.isArray(parsedEmailConfig)
        ? parsedEmailConfig
        : {},
    publishedSnapshot: parsedPublished,
    publishedAt: row.publishedAt ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * Resolves the effective runtime form: serves the published snapshot when available
 * unless `allowDraft` is explicitly authorized (staging/preview).
 */
export function resolveRuntimeForm(
  form: FormRecord,
  options?: { allowDraft?: boolean }
): FormRecord {
  if (!options?.allowDraft && form.publishedSnapshot) {
    const snap = form.publishedSnapshot;
    return {
      ...form,
      title: snap.title,
      description: snap.description,
      blocks: snap.blocks,
      clientScript: snap.clientScript,
      serverScript: snap.serverScript,
      theme: snap.theme,
      fixtures: snap.fixtures ?? [],
      emailConfig: snap.emailConfig ?? form.emailConfig,
    };
  }
  return form;
}

/**
 * Strips all server-side source code, secrets, email config, fixtures, snapshot,
 * and ownership identifiers before returning a form to unauthenticated browsers or APIs.
 */
export function toPublicForm(form: FormRecord): FormRecord {
  return {
    ...form,
    ownerId: null,
    workspaceId: null,
    serverScript: '',
    scriptConfig: { allowedDomains: [], secrets: {} },
    emailConfig: undefined,
    publishedSnapshot: null,
    fixtures: [],
  };
}

function toSubmissionRecord(row: SubmissionRow): SubmissionRecord {
  const reservation = row.paymentReservationJson
    ? safeJsonParse<PaymentReservation | null>(row.paymentReservationJson, null)
    : null;
  return {
    id: row.id,
    formId: row.formId,
    values: safeJsonParse<Record<string, unknown>>(row.valuesJson, {}),
    serverOutput: row.serverOutputJson
      ? safeJsonParse<Record<string, unknown> | null>(row.serverOutputJson, null)
      : null,
    paymentStatus: (row.paymentStatus as PaymentStatus | null) ?? null,
    paymentProvider: (row.paymentProvider as PaymentProviderName | null) ?? null,
    paymentExternalId: row.paymentExternalId ?? null,
    paymentAmountCents: row.paymentAmountCents ?? null,
    paymentCurrency: row.paymentCurrency ?? null,
    paymentCheckoutUrl: row.paymentCheckoutUrl ?? null,
    paymentReservation: reservation,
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
  for (let suffix = 2; suffix <= 52; suffix++) {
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
  }
  return `${desiredSlug}-${crypto.randomBytes(4).toString('hex')}`;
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

  const baseRow = buildShowcaseFormRow();
  const slug = await generateUniqueSlug(db, SHOWCASE_FORM_SLUG);
  const row: FormRow = {
    id: baseRow.id ?? crypto.randomUUID(),
    ownerId,
    workspaceId: null,
    slug,
    title: baseRow.title,
    description: baseRow.description ?? '',
    blocksJson: baseRow.blocksJson,
    clientScript: baseRow.clientScript ?? '',
    serverScript: baseRow.serverScript ?? '',
    themeJson: baseRow.themeJson ?? '{}',
    fixturesJson: baseRow.fixturesJson ?? '[]',
    scriptConfigJson: baseRow.scriptConfigJson ?? '{}',
    emailConfigJson: baseRow.emailConfigJson ?? '{}',
    publishedSnapshotJson: null,
    publishedAt: null,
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
  ownerId?: string,
  options?: { email?: string | null; emailVerified?: boolean; workspaceId?: string }
): Promise<FormWithCount[]> {
  const db = await ensureSeeded();

  const baseQuery = db
    .select({
      form: forms,
      submissionCount: sql<number>`count(${submissions.id})`,
    })
    .from(forms)
    .leftJoin(submissions, eq(submissions.formId, forms.id));

  if (!ownerId) {
    const rows = options?.workspaceId
      ? await baseQuery
          .where(eq(forms.workspaceId, options.workspaceId))
          .groupBy(forms.id)
          .orderBy(desc(forms.updatedAt))
      : await baseQuery.groupBy(forms.id).orderBy(desc(forms.updatedAt));
    return rows.map((row) => ({
      ...toFormRecord(row.form),
      submissionCount: Number(row.submissionCount ?? 0),
    }));
  }

  const userWorkspaces = await listWorkspacesForUser({
    sub: ownerId,
    email: options?.email ?? null,
    emailVerified: options?.emailVerified,
  });
  const wsRoleMap = new Map<string, WorkspaceRole>(
    userWorkspaces.map((w) => [w.id, w.role])
  );
  const wsIds = userWorkspaces.map((w) => w.id);

  const mapRow = (row: { form: FormRow; submissionCount: number }): FormWithCount => {
    const rec = toFormRecord(row.form);
    const role: WorkspaceRole = rec.workspaceId
      ? wsRoleMap.get(rec.workspaceId) ?? 'editor'
      : rec.ownerId === ownerId
        ? 'admin'
        : 'editor';
    const sanitized = canRolePerform(role, 'edit_scripts')
      ? rec
      : stripSecretsForRole(rec, role);
    return {
      ...sanitized,
      role,
      submissionCount: Number(row.submissionCount ?? 0),
    };
  };

  if (options?.workspaceId) {
    if (!wsIds.includes(options.workspaceId)) {
      return [];
    }
    const rows = await baseQuery
      .where(eq(forms.workspaceId, options.workspaceId))
      .groupBy(forms.id)
      .orderBy(desc(forms.updatedAt));
    return rows.map(mapRow);
  }

  const whereClause =
    wsIds.length > 0
      ? or(
          and(eq(forms.ownerId, ownerId), isNull(forms.workspaceId)),
          inArray(forms.workspaceId, wsIds)
        )
      : and(eq(forms.ownerId, ownerId), isNull(forms.workspaceId));

  const rows = await baseQuery
    .where(whereClause)
    .groupBy(forms.id)
    .orderBy(desc(forms.updatedAt));

  return rows.map(mapRow);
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
  const db = await ensureSeeded();
  const rows = await db
    .select()
    .from(forms)
    .where(eq(forms.slug, slug))
    .limit(1);
  if (!rows[0]) return null;
  const raw = toFormRecord(rows[0], { decryptSecrets: false });
  return toPublicForm(resolveRuntimeForm(raw, { allowDraft: false }));
}

export async function createForm(
  input: FormInput,
  options?: { ownerId?: string | null; workspaceId?: string | null }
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
    workspaceId: options?.workspaceId ?? input.workspaceId ?? null,
    slug,
    title: input.title,
    description: input.description ?? '',
    blocksJson: JSON.stringify(input.blocks ?? []),
    clientScript: input.clientScript ?? '',
    serverScript: input.serverScript ?? '',
    themeJson: JSON.stringify(input.theme ?? {}),
    fixturesJson: JSON.stringify(normalizedFixtures),
    scriptConfigJson: JSON.stringify(normalizedConfig),
    emailConfigJson: JSON.stringify(input.emailConfig ?? {}),
    publishedSnapshotJson: null,
    publishedAt: null,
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
  let nextScriptConfigJson = existing.scriptConfigJson;
  if (input.scriptConfig !== undefined) {
    const existingCfg = normalizeScriptConfig(
      safeJsonParse<unknown>(existing.scriptConfigJson, {})
    );
    const mergedSecrets =
      input.scriptConfig.secrets !== undefined
        ? encryptSecretMap(input.scriptConfig.secrets)
        : existingCfg.secrets;
    nextScriptConfigJson = JSON.stringify({
      allowedDomains: normalizeScriptConfig({
        allowedDomains: input.scriptConfig.allowedDomains,
        secrets: {},
      }).allowedDomains,
      secrets: mergedSecrets,
    });
  }

  const updated: FormRow = {
    id: existing.id,
    ownerId: existing.ownerId,
    workspaceId:
      input.workspaceId !== undefined ? input.workspaceId : existing.workspaceId,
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
    emailConfigJson:
      input.emailConfig !== undefined
        ? JSON.stringify(input.emailConfig)
        : existing.emailConfigJson,
    publishedSnapshotJson: existing.publishedSnapshotJson,
    publishedAt: existing.publishedAt,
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
      emailConfigJson: updated.emailConfigJson,
      workspaceId: updated.workspaceId,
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
    workspaceId: existing.workspaceId,
    slug,
    title: `${existing.title} (Copy)`,
    description: existing.description,
    blocksJson: existing.blocksJson,
    clientScript: existing.clientScript,
    serverScript: existing.serverScript,
    themeJson: existing.themeJson,
    fixturesJson: existing.fixturesJson,
    scriptConfigJson: existing.scriptConfigJson,
    emailConfigJson: existing.emailConfigJson,
    publishedSnapshotJson: null,
    publishedAt: null,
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
  formId: string,
  limit = 500
): Promise<SubmissionRecord[]> {
  const db = await ensureSeeded();

  const rows = await db
    .select()
    .from(submissions)
    .where(eq(submissions.formId, formId))
    .orderBy(desc(submissions.createdAt))
    .limit(limit);

  return rows.map(toSubmissionRecord);
}

export async function getSubmissionById(
  submissionId: string
): Promise<SubmissionRecord | null> {
  const db = await ensureSeeded();
  const rows = await db
    .select()
    .from(submissions)
    .where(eq(submissions.id, submissionId))
    .limit(1);
  return rows[0] ? toSubmissionRecord(rows[0]) : null;
}

export async function getSubmissionByPaymentExternalId(
  externalId: string
): Promise<SubmissionRecord | null> {
  const db = await ensureSeeded();
  const rows = await db
    .select()
    .from(submissions)
    .where(eq(submissions.paymentExternalId, externalId))
    .limit(1);
  return rows[0] ? toSubmissionRecord(rows[0]) : null;
}

export async function updateSubmissionPayment(
  submissionId: string,
  patch: {
    paymentStatus?: PaymentStatus | null;
    paymentExternalId?: string | null;
    paymentCheckoutUrl?: string | null;
    paymentReservation?: PaymentReservation | null;
    serverOutput?: Record<string, unknown> | null;
  }
): Promise<SubmissionRecord | null> {
  const db = await ensureSeeded();
  const updates: Partial<SubmissionRow> = {};
  if (patch.paymentStatus !== undefined) {
    updates.paymentStatus = patch.paymentStatus;
  }
  if (patch.paymentExternalId !== undefined) {
    updates.paymentExternalId = patch.paymentExternalId;
  }
  if (patch.paymentCheckoutUrl !== undefined) {
    updates.paymentCheckoutUrl = patch.paymentCheckoutUrl;
  }
  if (patch.paymentReservation !== undefined) {
    updates.paymentReservationJson = patch.paymentReservation
      ? JSON.stringify(patch.paymentReservation)
      : null;
  }
  if (patch.serverOutput !== undefined) {
    updates.serverOutputJson =
      patch.serverOutput !== null ? JSON.stringify(patch.serverOutput) : null;
  }

  if (Object.keys(updates).length === 0) {
    return getSubmissionById(submissionId);
  }

  const rows = await db
    .update(submissions)
    .set(updates)
    .where(eq(submissions.id, submissionId))
    .returning();
  return rows[0] ? toSubmissionRecord(rows[0]) : null;
}

/**
 * Atomically transitions a submission to `paid` only if it is not already `paid`.
 * Returns the updated submission when this caller won the transition, or `null` otherwise.
 */
export async function claimSubmissionPaidTransition(
  submissionId: string,
  externalId?: string | null
): Promise<SubmissionRecord | null> {
  const db = await ensureSeeded();
  const rows = await db
    .update(submissions)
    .set({
      paymentStatus: 'paid',
      ...(externalId ? { paymentExternalId: externalId } : {}),
    })
    .where(
      and(
        eq(submissions.id, submissionId),
        sql`COALESCE(${submissions.paymentStatus}, '') != 'paid'`
      )
    )
    .returning();
  return rows[0] ? toSubmissionRecord(rows[0]) : null;
}

/**
 * Atomically marks a submission's KV inventory reservation as released so
 * concurrent failed/expired/canceled webhooks cannot double-release seats.
 */
export async function claimSubmissionReservationRelease(
  submissionId: string,
  nextStatus: PaymentStatus,
  externalId?: string | null
): Promise<PaymentReservation | null> {
  const db = await ensureSeeded();
  return await db.transaction(async (tx) => {
    const existingRows = await tx
      .select()
      .from(submissions)
      .where(eq(submissions.id, submissionId))
      .for('update')
      .limit(1);
    const existing = existingRows[0];
    if (!existing || !existing.paymentReservationJson) return null;
    if (existing.paymentStatus === 'paid') return null;
    const resv = safeJsonParse<PaymentReservation | null>(
      existing.paymentReservationJson,
      null
    );
    if (!resv || resv.released) return null;
    const updatedResv: PaymentReservation = { ...resv, released: true };
    await tx
      .update(submissions)
      .set({
        paymentStatus: nextStatus,
        ...(externalId ? { paymentExternalId: externalId } : {}),
        paymentReservationJson: JSON.stringify(updatedResv),
      })
      .where(eq(submissions.id, submissionId));
    return updatedResv;
  });
}

export async function createSubmission(input: {
  formId: string;
  values: Record<string, unknown>;
  serverOutput: Record<string, unknown> | null;
  paymentStatus?: PaymentStatus | null;
  paymentProvider?: PaymentProviderName | null;
  paymentExternalId?: string | null;
  paymentAmountCents?: number | null;
  paymentCurrency?: string | null;
  paymentCheckoutUrl?: string | null;
  paymentReservation?: PaymentReservation | null;
}): Promise<SubmissionRecord> {
  const db = await ensureSeeded();

  const now = new Date().toISOString();
  const row: SubmissionRow = {
    id: crypto.randomUUID(),
    formId: input.formId,
    valuesJson: JSON.stringify(input.values),
    serverOutputJson:
      input.serverOutput !== null ? JSON.stringify(input.serverOutput) : null,
    paymentStatus: input.paymentStatus ?? null,
    paymentProvider: input.paymentProvider ?? null,
    paymentExternalId: input.paymentExternalId ?? null,
    paymentAmountCents: input.paymentAmountCents ?? null,
    paymentCurrency: input.paymentCurrency ?? null,
    paymentCheckoutUrl: input.paymentCheckoutUrl ?? null,
    paymentReservationJson: input.paymentReservation
      ? JSON.stringify(input.paymentReservation)
      : null,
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
      .for('update')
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
  prefix?: string,
  limit = 500
): Promise<KvEntry[]> {
  const db = await ensureSeeded();
  const hasPrefix = typeof prefix === 'string' && prefix.length > 0;
  const rows = await db
    .select()
    .from(formKv)
    .where(
      hasPrefix
        ? and(
            eq(formKv.formId, formId),
            like(formKv.key, `${prefix.replace(/[%_\\]/g, '\\$&')}%`)
          )
        : eq(formKv.formId, formId)
    )
    .orderBy(asc(formKv.key))
    .limit(limit);

  return rows.map((row) => ({
    key: row.key,
    value: safeJsonParse<unknown>(row.valueJson, null),
    updatedAt: row.updatedAt,
  }));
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
  formId: string,
  limit = 200
): Promise<WebhookDeliveryRecord[]> {
  const db = await ensureSeeded();
  const rows = await db
    .select()
    .from(webhookDeliveries)
    .where(eq(webhookDeliveries.formId, formId))
    .orderBy(desc(webhookDeliveries.createdAt), desc(webhookDeliveries.id))
    .limit(limit);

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

// ---------------------------------------------------------------------------
// Transactional Email Deliveries (email_deliveries)
// ---------------------------------------------------------------------------

function toEmailDeliveryRecord(row: EmailDeliveryRow): EmailDeliveryRecord {
  return {
    id: row.id,
    formId: row.formId,
    submissionId: row.submissionId ?? null,
    kind: row.kind as EmailDeliveryKind,
    provider: row.provider,
    to: row.toAddress,
    subject: row.subject,
    bodyText: row.bodyText,
    ok: row.ok,
    statusCode: row.statusCode ?? null,
    providerMessageId: row.providerMessageId ?? null,
    error: row.error ?? null,
    attempts: row.attempts,
    createdAt: row.createdAt,
  };
}

export async function createEmailDelivery(
  input: Omit<EmailDeliveryRecord, 'id' | 'createdAt'>
): Promise<EmailDeliveryRecord> {
  const db = await ensureSeeded();
  const row: EmailDeliveryRow = {
    id: crypto.randomUUID(),
    formId: input.formId,
    submissionId: input.submissionId ?? null,
    kind: input.kind,
    provider: input.provider,
    toAddress: input.to,
    subject: input.subject,
    bodyText: input.bodyText,
    ok: Boolean(input.ok),
    statusCode: input.statusCode ?? null,
    providerMessageId: input.providerMessageId ?? null,
    error: input.error ?? null,
    attempts: Math.max(1, Math.floor(input.attempts || 1)),
    createdAt: new Date().toISOString(),
  };

  await db.insert(emailDeliveries).values(row);
  return toEmailDeliveryRecord(row);
}

export async function listEmailDeliveriesByFormId(
  formId: string,
  limit = 200
): Promise<EmailDeliveryRecord[]> {
  const db = await ensureSeeded();
  const rows = await db
    .select()
    .from(emailDeliveries)
    .where(eq(emailDeliveries.formId, formId))
    .orderBy(desc(emailDeliveries.createdAt), desc(emailDeliveries.id))
    .limit(limit);

  return rows.map(toEmailDeliveryRecord);
}

export async function getEmailDeliveryById(
  formId: string,
  deliveryId: string
): Promise<EmailDeliveryRecord | null> {
  const db = await ensureSeeded();
  const rows = await db
    .select()
    .from(emailDeliveries)
    .where(
      and(
        eq(emailDeliveries.id, deliveryId),
        eq(emailDeliveries.formId, formId)
      )
    )
    .limit(1);

  return rows[0] ? toEmailDeliveryRecord(rows[0]) : null;
}

// ---------------------------------------------------------------------------
// Team Workspaces & RBAC Members (workspaces, workspace_members)
// ---------------------------------------------------------------------------

function normalizeWorkspaceRole(raw?: string | null): WorkspaceRole {
  if (raw === 'admin' || raw === 'developer' || raw === 'editor') {
    return raw;
  }
  return 'editor';
}

function toWorkspaceMemberRecord(
  row: WorkspaceMemberRow
): WorkspaceMemberRecord {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    userId: row.userId ?? null,
    email: row.email,
    role: normalizeWorkspaceRole(row.role),
    inviteToken: row.inviteToken ?? null,
    createdAt: row.createdAt,
  };
}

async function generateUniqueWorkspaceSlug(
  db: AppDatabase,
  desired: string
): Promise<string> {
  let candidate = slugify(desired);
  let suffix = 2;
  for (let i = 0; i < 50; i++) {
    const existing = await db
      .select({ id: workspaces.id })
      .from(workspaces)
      .where(eq(workspaces.slug, candidate))
      .limit(1);
    if (!existing[0]) return candidate;
    candidate = `${slugify(desired)}-${suffix}`;
    suffix += 1;
  }
  return `${slugify(desired)}-${crypto.randomUUID().slice(0, 6)}`;
}

export async function getWorkspaceById(
  workspaceId: string
): Promise<WorkspaceRow | null> {
  const db = await ensureSeeded();
  const rows = await db
    .select()
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .limit(1);
  return rows[0] ?? null;
}

function parseRawSecretsJson(raw?: string | null): Record<string, string> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const result: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'string') {
        result[k] = v;
      }
    }
    return result;
  } catch {
    return {};
  }
}

export async function getWorkspaceSecrets(
  workspaceId: string
): Promise<Record<string, string>> {
  const db = await ensureSeeded();
  const rows = await db
    .select({ secretsJson: workspaces.secretsJson })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .limit(1);
  if (!rows[0]) return {};
  return decryptSecretMap(parseRawSecretsJson(rows[0].secretsJson));
}

export async function updateWorkspaceSecrets(
  workspaceId: string,
  patch: Record<string, string | null>
): Promise<Record<string, string>> {
  const db = await ensureSeeded();
  const existing = await getWorkspaceSecrets(workspaceId);
  const next: Record<string, string> = { ...existing };

  for (const [key, value] of Object.entries(patch)) {
    const trimmedKey = key.trim();
    if (!trimmedKey) continue;
    if (value === null || value.trim() === '') {
      delete next[trimmedKey];
    } else {
      next[trimmedKey] = value.trim();
    }
  }

  const encrypted = encryptSecretMap(next);
  await db
    .update(workspaces)
    .set({
      secretsJson: JSON.stringify(encrypted),
      updatedAt: new Date().toISOString(),
    })
    .where(eq(workspaces.id, workspaceId));

  return next;
}

export async function getEffectiveFormSecrets(
  form: Pick<FormRecord, 'workspaceId' | 'ownerId' | 'scriptConfig'>
): Promise<Record<string, string>> {
  let workspaceId = form.workspaceId?.trim() || null;

  if (!workspaceId && form.ownerId) {
    const db = await ensureSeeded();
    const owned = await db
      .select({ id: workspaces.id })
      .from(workspaces)
      .where(eq(workspaces.ownerId, form.ownerId))
      .orderBy(asc(workspaces.createdAt))
      .limit(1);
    workspaceId = owned[0]?.id ?? null;
  }

  const workspaceSecrets = workspaceId
    ? await getWorkspaceSecrets(workspaceId)
    : {};

  return {
    ...workspaceSecrets,
    ...(form.scriptConfig?.secrets ?? {}),
  };
}

export async function createWorkspace(input: {
  name: string;
  ownerId: string;
  ownerEmail?: string | null;
}): Promise<WorkspaceRecord> {
  const db = await ensureSeeded();
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const slug = await generateUniqueWorkspaceSlug(db, input.name);

  const row: WorkspaceRow = {
    id,
    name: input.name.trim(),
    slug,
    ownerId: input.ownerId,
    secretsJson: '{}',
    plan: isPlatformAdminEmail(input.ownerEmail) ? 'team' : 'free',
    subscriptionStatus: null,
    stripeCustomerId: null,
    stripeSubscriptionId: null,
    billingCurrentPeriodEnd: null,
    createdAt: now,
    updatedAt: now,
  };
  await db.insert(workspaces).values(row);

  const memberEmail = (
    input.ownerEmail?.trim().toLowerCase() ||
    `${input.ownerId}@local.pergunta`
  );
  await db.insert(workspaceMembers).values({
    id: crypto.randomUUID(),
    workspaceId: id,
    userId: input.ownerId,
    email: memberEmail,
    role: 'admin',
    createdAt: now,
  });

  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    ownerId: row.ownerId,
    role: 'admin',
    memberCount: 1,
    plan: normalizeWorkspacePlan(row.plan),
    subscriptionStatus: null,
    stripeCustomerId: null,
    stripeSubscriptionId: null,
    billingCurrentPeriodEnd: null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function ensurePersonalWorkspace(user: {
  sub: string;
  name?: string | null;
  email?: string | null;
}): Promise<WorkspaceRecord> {
  const db = await ensureSeeded();
  const owned = await db
    .select()
    .from(workspaces)
    .where(eq(workspaces.ownerId, user.sub))
    .orderBy(asc(workspaces.createdAt))
    .limit(1);

  if (owned[0]) {
    await db
      .update(forms)
      .set({ workspaceId: owned[0].id })
      .where(and(eq(forms.ownerId, user.sub), isNull(forms.workspaceId)));
    return {
      id: owned[0].id,
      name: owned[0].name,
      slug: owned[0].slug,
      ownerId: owned[0].ownerId,
      role: 'admin',
      plan: normalizeWorkspacePlan(owned[0].plan),
      subscriptionStatus: normalizeSubscriptionStatus(
        owned[0].subscriptionStatus
      ),
      stripeCustomerId: owned[0].stripeCustomerId ?? null,
      stripeSubscriptionId: owned[0].stripeSubscriptionId ?? null,
      billingCurrentPeriodEnd: owned[0].billingCurrentPeriodEnd ?? null,
      createdAt: owned[0].createdAt,
      updatedAt: owned[0].updatedAt,
    };
  }

  const label = user.name?.trim()
    ? `${user.name.trim()}’s Workspace`
    : 'Personal Workspace';
  const created = await createWorkspace({
    name: label,
    ownerId: user.sub,
    ownerEmail: user.email,
  });

  await db
    .update(forms)
    .set({ workspaceId: created.id })
    .where(and(eq(forms.ownerId, user.sub), isNull(forms.workspaceId)));

  return created;
}

export async function listWorkspacesForUser(user: {
  sub: string;
  email?: string | null;
  emailVerified?: boolean;
}): Promise<WorkspaceRecord[]> {
  const db = await ensureSeeded();
  const normalizedEmail = user.email?.trim().toLowerCase() || null;
  const isVerified = user.emailVerified === true;

  // ONLY auto-claim pending email invitations when email ownership is verified
  if (normalizedEmail && isVerified) {
    await db
      .update(workspaceMembers)
      .set({ userId: user.sub, inviteToken: null })
      .where(
        and(
          eq(workspaceMembers.email, normalizedEmail),
          isNull(workspaceMembers.userId)
        )
      );
  }

  const memberFilter =
    normalizedEmail && isVerified
      ? or(
          eq(workspaceMembers.userId, user.sub),
          and(
            eq(workspaceMembers.email, normalizedEmail),
            isNull(workspaceMembers.userId)
          )
        )
      : eq(workspaceMembers.userId, user.sub);

  const memberRows = await db
    .select()
    .from(workspaceMembers)
    .where(memberFilter);

  const ownedRows = await db
    .select()
    .from(workspaces)
    .where(eq(workspaces.ownerId, user.sub));

  const roleByWorkspaceId = new Map<string, WorkspaceRole>();
  for (const m of memberRows) {
    roleByWorkspaceId.set(m.workspaceId, normalizeWorkspaceRole(m.role));
  }
  for (const w of ownedRows) {
    roleByWorkspaceId.set(w.id, 'admin');
  }

  const allIds = Array.from(roleByWorkspaceId.keys());
  if (allIds.length === 0) return [];

  const [wsRows, countRows] = await Promise.all([
    db
      .select()
      .from(workspaces)
      .where(inArray(workspaces.id, allIds))
      .orderBy(asc(workspaces.createdAt)),
    db
      .select({
        workspaceId: workspaceMembers.workspaceId,
        memberCount: sql<number>`count(${workspaceMembers.id})`,
      })
      .from(workspaceMembers)
      .where(inArray(workspaceMembers.workspaceId, allIds))
      .groupBy(workspaceMembers.workspaceId),
  ]);

  const countMap = new Map<string, number>(
    countRows.map((r) => [r.workspaceId, Number(r.memberCount ?? 0)])
  );

  return wsRows.map((w) => ({
    id: w.id,
    name: w.name,
    slug: w.slug,
    ownerId: w.ownerId,
    role: roleByWorkspaceId.get(w.id) ?? 'editor',
    memberCount: countMap.get(w.id) ?? 1,
    plan: normalizeWorkspacePlan(w.plan),
    subscriptionStatus: normalizeSubscriptionStatus(w.subscriptionStatus),
    stripeCustomerId: w.stripeCustomerId ?? null,
    stripeSubscriptionId: w.stripeSubscriptionId ?? null,
    billingCurrentPeriodEnd: w.billingCurrentPeriodEnd ?? null,
    createdAt: w.createdAt,
    updatedAt: w.updatedAt,
  }));
}

export async function getUserWorkspaceRole(
  workspaceId: string,
  user: { sub: string; email?: string | null; emailVerified?: boolean }
): Promise<WorkspaceRole | null> {
  const db = await ensureSeeded();
  const ws = await db
    .select({ ownerId: workspaces.ownerId })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .limit(1);
  if (!ws[0]) return null;
  if (ws[0].ownerId === user.sub) return 'admin';

  // Prefer deterministic match by userId first
  const byUserId = await db
    .select()
    .from(workspaceMembers)
    .where(
      and(
        eq(workspaceMembers.workspaceId, workspaceId),
        eq(workspaceMembers.userId, user.sub)
      )
    )
    .limit(1);
  if (byUserId[0]) {
    return normalizeWorkspaceRole(byUserId[0].role);
  }

  // Fall back to pending (unclaimed) email invite ONLY when email ownership is verified
  if (user.emailVerified !== true) return null;
  const normalizedEmail = user.email?.trim().toLowerCase() || null;
  if (!normalizedEmail) return null;

  const byEmail = await db
    .select()
    .from(workspaceMembers)
    .where(
      and(
        eq(workspaceMembers.workspaceId, workspaceId),
        eq(workspaceMembers.email, normalizedEmail),
        isNull(workspaceMembers.userId)
      )
    )
    .limit(1);
  if (!byEmail[0]) return null;
  await db
    .update(workspaceMembers)
    .set({ userId: user.sub, inviteToken: null })
    .where(
      and(
        eq(workspaceMembers.id, byEmail[0].id),
        isNull(workspaceMembers.userId)
      )
    );
  return normalizeWorkspaceRole(byEmail[0].role);
}

export async function getUserRoleForForm(
  form: FormRecord,
  user: { sub: string; email?: string | null; emailVerified?: boolean }
): Promise<WorkspaceRole | null> {
  if (form.workspaceId) {
    // Always enforce workspace membership when a form belongs to a workspace
    // (prevents removed ex-members from retaining admin access via form.ownerId)
    return getUserWorkspaceRole(form.workspaceId, user);
  }
  if (form.ownerId && form.ownerId === user.sub) {
    return 'admin';
  }
  return null;
}

export async function listWorkspaceMembers(
  workspaceId: string
): Promise<WorkspaceMemberRecord[]> {
  const db = await ensureSeeded();
  const rows = await db
    .select()
    .from(workspaceMembers)
    .where(eq(workspaceMembers.workspaceId, workspaceId))
    .orderBy(asc(workspaceMembers.createdAt));
  return rows.map(toWorkspaceMemberRecord);
}

export async function upsertWorkspaceMember(input: {
  workspaceId: string;
  email: string;
  role: WorkspaceRole;
  userId?: string | null;
}): Promise<WorkspaceMemberRecord> {
  const db = await ensureSeeded();
  const normalizedEmail = input.email.trim().toLowerCase();
  const generatedToken = input.userId
    ? null
    : crypto.randomBytes(24).toString('hex');
  const row: WorkspaceMemberRow = {
    id: crypto.randomUUID(),
    workspaceId: input.workspaceId,
    userId: input.userId ?? null,
    email: normalizedEmail,
    role: input.role,
    inviteToken: generatedToken,
    createdAt: new Date().toISOString(),
  };

  const result = await db
    .insert(workspaceMembers)
    .values(row)
    .onConflictDoUpdate({
      target: [workspaceMembers.workspaceId, workspaceMembers.email],
      set: {
        role: input.role,
        ...(input.userId
          ? { userId: input.userId, inviteToken: null }
          : {
              inviteToken: sql`CASE WHEN ${workspaceMembers.userId} IS NULL THEN COALESCE(${workspaceMembers.inviteToken}, ${generatedToken}) ELSE NULL END`,
            }),
      },
    })
    .returning();
  return toWorkspaceMemberRecord(result[0] ?? row);
}

export async function acceptWorkspaceInviteByToken(
  token: string,
  user: { sub: string; email?: string | null }
): Promise<
  | { ok: true; workspaceId: string; role: WorkspaceRole }
  | { ok: false; status: number; error: string }
> {
  const trimmedToken = token.trim();
  if (!trimmedToken) {
    return { ok: false, status: 400, error: 'Invite token is required' };
  }
  const db = await ensureSeeded();
  const rows = await db
    .select()
    .from(workspaceMembers)
    .where(
      and(
        eq(workspaceMembers.inviteToken, trimmedToken),
        isNull(workspaceMembers.userId)
      )
    )
    .limit(1);
  const invite = rows[0];
  if (!invite) {
    return {
      ok: false,
      status: 404,
      error: 'Invite not found or already accepted',
    };
  }

  const userEmail = user.email?.trim().toLowerCase() ?? '';
  if (!userEmail || userEmail !== invite.email.trim().toLowerCase()) {
    return {
      ok: false,
      status: 403,
      error: 'This invite was issued for a different email address',
    };
  }

  const updated = await db
    .update(workspaceMembers)
    .set({ userId: user.sub, inviteToken: null })
    .where(
      and(
        eq(workspaceMembers.id, invite.id),
        isNull(workspaceMembers.userId)
      )
    )
    .returning();
  if (!updated[0]) {
    return {
      ok: false,
      status: 404,
      error: 'Invite not found or already accepted',
    };
  }

  return {
    ok: true,
    workspaceId: updated[0].workspaceId,
    role: normalizeWorkspaceRole(updated[0].role),
  };
}

export async function updateWorkspaceMemberRole(
  workspaceId: string,
  memberId: string,
  role: WorkspaceRole
): Promise<WorkspaceMemberRecord | null> {
  const db = await ensureSeeded();
  const updated = await db
    .update(workspaceMembers)
    .set({ role })
    .where(
      and(
        eq(workspaceMembers.id, memberId),
        eq(workspaceMembers.workspaceId, workspaceId)
      )
    )
    .returning();
  return updated[0] ? toWorkspaceMemberRecord(updated[0]) : null;
}

export async function removeWorkspaceMember(
  workspaceId: string,
  memberId: string
): Promise<boolean> {
  const db = await ensureSeeded();
  const deleted = await db
    .delete(workspaceMembers)
    .where(
      and(
        eq(workspaceMembers.id, memberId),
        eq(workspaceMembers.workspaceId, workspaceId)
      )
    )
    .returning({ id: workspaceMembers.id });
  return deleted.length > 0;
}

// ---------------------------------------------------------------------------
// Workspace SaaS Billing & Cloud Entitlements
// ---------------------------------------------------------------------------

/**
 * Atomically marks a Stripe webhook event ID as processed for idempotency.
 * Returns `true` if this caller claimed the event, or `false` if already seen.
 */
export async function claimStripeEventProcessed(
  eventId: string
): Promise<boolean> {
  const trimmed = eventId.trim();
  if (!trimmed) return true;
  const db = await ensureSeeded();
  const rows = await db
    .insert(processedStripeEvents)
    .values({
      eventId: trimmed,
      createdAt: new Date().toISOString(),
    })
    .onConflictDoNothing()
    .returning({ eventId: processedStripeEvents.eventId });
  return rows.length > 0;
}

export async function getWorkspaceByStripeCustomerId(
  stripeCustomerId: string
): Promise<WorkspaceRow | null> {
  const trimmed = stripeCustomerId.trim();
  if (!trimmed) return null;
  const db = await ensureSeeded();
  const rows = await db
    .select()
    .from(workspaces)
    .where(eq(workspaces.stripeCustomerId, trimmed))
    .limit(1);
  return rows[0] ?? null;
}

export async function getWorkspaceByStripeSubscriptionId(
  stripeSubscriptionId: string
): Promise<WorkspaceRow | null> {
  const trimmed = stripeSubscriptionId.trim();
  if (!trimmed) return null;
  const db = await ensureSeeded();
  const rows = await db
    .select()
    .from(workspaces)
    .where(eq(workspaces.stripeSubscriptionId, trimmed))
    .limit(1);
  return rows[0] ?? null;
}

export async function updateWorkspaceBilling(
  workspaceId: string,
  patch: {
    plan?: string;
    subscriptionStatus?: string | null;
    stripeCustomerId?: string | null;
    stripeSubscriptionId?: string | null;
    billingCurrentPeriodEnd?: string | null;
  }
): Promise<WorkspaceRow | null> {
  const db = await ensureSeeded();
  const updates: Partial<typeof workspaces.$inferInsert> = {
    updatedAt: new Date().toISOString(),
  };
  if (patch.plan !== undefined) {
    updates.plan = normalizeWorkspacePlan(patch.plan);
  }
  if (patch.subscriptionStatus !== undefined) {
    updates.subscriptionStatus = normalizeSubscriptionStatus(
      patch.subscriptionStatus
    );
  }
  if (patch.stripeCustomerId !== undefined) {
    updates.stripeCustomerId = patch.stripeCustomerId;
  }
  if (patch.stripeSubscriptionId !== undefined) {
    updates.stripeSubscriptionId = patch.stripeSubscriptionId;
  }
  if (patch.billingCurrentPeriodEnd !== undefined) {
    updates.billingCurrentPeriodEnd = patch.billingCurrentPeriodEnd;
  }

  const rows = await db
    .update(workspaces)
    .set(updates)
    .where(eq(workspaces.id, workspaceId))
    .returning();
  return rows[0] ?? null;
}

export async function countWorkspaceSubmissionsForMonth(
  workspaceId: string,
  refDate = new Date()
): Promise<number> {
  const db = await ensureSeeded();
  const monthStart = new Date(
    Date.UTC(refDate.getUTCFullYear(), refDate.getUTCMonth(), 1, 0, 0, 0, 0)
  ).toISOString();

  const rows = await db
    .select({ count: sql<number>`count(${submissions.id})` })
    .from(submissions)
    .innerJoin(forms, eq(submissions.formId, forms.id))
    .where(
      and(
        eq(forms.workspaceId, workspaceId),
        gte(submissions.createdAt, monthStart)
      )
    );
  return Number(rows[0]?.count ?? 0);
}

export async function getWorkspaceUsage(workspaceId: string): Promise<{
  submissionsThisMonth: number;
  formsCount: number;
  membersCount: number;
}> {
  const db = await ensureSeeded();
  const [submissionsThisMonth, formCountRows, memberCountRows] =
    await Promise.all([
      countWorkspaceSubmissionsForMonth(workspaceId),
      db
        .select({ count: sql<number>`count(${forms.id})` })
        .from(forms)
        .where(eq(forms.workspaceId, workspaceId)),
      db
        .select({ count: sql<number>`count(${workspaceMembers.id})` })
        .from(workspaceMembers)
        .where(eq(workspaceMembers.workspaceId, workspaceId)),
    ]);

  return {
    submissionsThisMonth,
    formsCount: Number(formCountRows[0]?.count ?? 0),
    membersCount: Number(memberCountRows[0]?.count ?? 0),
  };
}

export async function isUserIdPlatformAdmin(
  userId: string
): Promise<boolean> {
  if (!userId || getAdminEmails().size === 0) return false;
  const db = await ensureSeeded();

  const userRows = await db
    .select({ email: authUsers.email })
    .from(authUsers)
    .where(eq(authUsers.id, userId))
    .limit(1);
  if (userRows[0]) {
    return isPlatformAdminEmail(userRows[0].email);
  }

  // Fallback for Auth0 / test sessions not present in Better Auth's user table
  const memberRows = await db
    .select({ email: workspaceMembers.email })
    .from(workspaceMembers)
    .where(eq(workspaceMembers.userId, userId));
  return memberRows.some((m) => isPlatformAdminEmail(m.email));
}

export async function getWorkspaceEntitlements(
  workspaceId: string
): Promise<{
  workspace: WorkspaceRow | null;
  entitlements: WorkspaceEntitlements;
}> {
  const ws = await getWorkspaceById(workspaceId);
  const ownerIsAdmin = ws ? await isUserIdPlatformAdmin(ws.ownerId) : false;
  return {
    workspace: ws,
    entitlements: getWorkspaceEntitlementsFromRow(
      ownerIsAdmin
        ? { plan: 'team', subscriptionStatus: null }
        : {
            plan: ws?.plan ?? 'free',
            subscriptionStatus: ws?.subscriptionStatus ?? null,
          }
    ),
  };
}

export async function getFormWorkspaceEntitlements(
  form: Pick<FormRecord, 'workspaceId' | 'ownerId'>
): Promise<{
  workspaceId: string | null;
  entitlements: WorkspaceEntitlements;
}> {
  let workspaceId = form.workspaceId?.trim() || null;
  if (!workspaceId && form.ownerId) {
    const db = await ensureSeeded();
    const owned = await db
      .select({ id: workspaces.id })
      .from(workspaces)
      .where(eq(workspaces.ownerId, form.ownerId))
      .orderBy(asc(workspaces.createdAt))
      .limit(1);
    workspaceId = owned[0]?.id ?? null;
  }

  if (!workspaceId) {
    return {
      workspaceId: null,
      entitlements: getWorkspaceEntitlementsFromRow({
        plan: 'free',
        subscriptionStatus: null,
      }),
    };
  }

  const { entitlements } = await getWorkspaceEntitlements(workspaceId);
  return { workspaceId, entitlements };
}

export async function countOwnedWorkspaces(ownerId: string): Promise<number> {
  const db = await ensureSeeded();
  const rows = await db
    .select({ count: sql<number>`count(${workspaces.id})` })
    .from(workspaces)
    .where(eq(workspaces.ownerId, ownerId));
  return Number(rows[0]?.count ?? 0);
}

// ---------------------------------------------------------------------------
// Staging / Production Publish Snapshots
// ---------------------------------------------------------------------------

export async function publishFormSnapshot(
  formId: string
): Promise<FormRecord | null> {
  const db = await ensureSeeded();
  const existingRows = await db
    .select()
    .from(forms)
    .where(eq(forms.id, formId))
    .limit(1);
  const existing = existingRows[0];
  if (!existing) return null;

  const now = new Date().toISOString();
  const current = toFormRecord(existing);
  const snapshot: PublishedFormSnapshot = {
    title: current.title,
    description: current.description,
    blocks: current.blocks,
    clientScript: current.clientScript,
    serverScript: current.serverScript,
    theme: current.theme,
    fixtures: current.fixtures ?? [],
    emailConfig: current.emailConfig ?? {},
    publishedAt: now,
  };

  const rows = await db
    .update(forms)
    .set({
      publishedSnapshotJson: JSON.stringify(snapshot),
      publishedAt: now,
      updatedAt: now,
    })
    .where(eq(forms.id, formId))
    .returning();

  return rows[0] ? toFormRecord(rows[0]) : null;
}

export async function unpublishFormSnapshot(
  formId: string
): Promise<FormRecord | null> {
  const db = await ensureSeeded();
  const rows = await db
    .update(forms)
    .set({
      publishedSnapshotJson: null,
      publishedAt: null,
      updatedAt: new Date().toISOString(),
    })
    .where(eq(forms.id, formId))
    .returning();
  return rows[0] ? toFormRecord(rows[0]) : null;
}

// ---------------------------------------------------------------------------
// Personal API Tokens for @pergunta/cli & CI (api_tokens)
// ---------------------------------------------------------------------------

function hashApiToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

function toApiTokenRecord(row: ApiTokenRow): ApiTokenRecord {
  return {
    id: row.id,
    userId: row.userId,
    name: row.name,
    prefix: row.tokenPrefix,
    lastUsedAt: row.lastUsedAt ?? null,
    createdAt: row.createdAt,
  };
}

export async function createApiToken(
  userId: string,
  name: string
): Promise<{ token: ApiTokenRecord; rawToken: string }> {
  const db = await ensureSeeded();
  const rawToken = `pg_live_${crypto.randomBytes(16).toString('hex')}`;
  const row: ApiTokenRow = {
    id: crypto.randomUUID(),
    userId,
    name: name.trim() || 'CLI Token',
    tokenPrefix: rawToken.slice(0, 14),
    tokenHash: hashApiToken(rawToken),
    lastUsedAt: null,
    createdAt: new Date().toISOString(),
  };

  await db.insert(apiTokens).values(row);
  return { token: toApiTokenRecord(row), rawToken };
}

export async function listApiTokens(userId: string): Promise<ApiTokenRecord[]> {
  const db = await ensureSeeded();
  const rows = await db
    .select()
    .from(apiTokens)
    .where(eq(apiTokens.userId, userId))
    .orderBy(desc(apiTokens.createdAt));
  return rows.map(toApiTokenRecord);
}

export async function deleteApiToken(
  userId: string,
  tokenId: string
): Promise<boolean> {
  const db = await ensureSeeded();
  const deleted = await db
    .delete(apiTokens)
    .where(and(eq(apiTokens.id, tokenId), eq(apiTokens.userId, userId)))
    .returning({ id: apiTokens.id });
  return deleted.length > 0;
}

export async function verifyApiToken(rawToken: string): Promise<{
  sub: string;
  name: string | null;
  email: string | null;
  picture: string | null;
} | null> {
  if (!rawToken || !rawToken.startsWith('pg_live_')) return null;
  const db = await ensureSeeded();
  const tokenHash = hashApiToken(rawToken.trim());
  const rows = await db
    .select()
    .from(apiTokens)
    .where(eq(apiTokens.tokenHash, tokenHash))
    .limit(1);
  const found = rows[0];
  if (!found) return null;

  await db
    .update(apiTokens)
    .set({ lastUsedAt: new Date().toISOString() })
    .where(eq(apiTokens.id, found.id));

  const userRows = await db
    .select({ name: authUsers.name, email: authUsers.email, image: authUsers.image })
    .from(authUsers)
    .where(eq(authUsers.id, found.userId))
    .limit(1);

  return {
    sub: found.userId,
    name: userRows[0]?.name ?? null,
    email: userRows[0]?.email ?? null,
    picture: userRows[0]?.image ?? null,
  };
}

// ---------------------------------------------------------------------------
// Privacy-First Funnel Analytics & Partial Submissions
// ---------------------------------------------------------------------------

function toPartialSubmissionRecord(
  row: PartialSubmissionRow
): PartialSubmissionRecord {
  return {
    id: row.id,
    formId: row.formId,
    sessionId: row.sessionId,
    stepIndex: row.stepIndex,
    values: safeJsonParse<Record<string, unknown>>(row.valuesJson, {}),
    updatedAt: row.updatedAt,
    createdAt: row.createdAt,
  };
}

export async function recordAnalyticsEvent(input: {
  formId: string;
  sessionId: string;
  eventType: AnalyticsEventType;
  stepIndex?: number;
}): Promise<void> {
  const db = await ensureSeeded();
  const stepIndex = Math.max(0, Math.floor(input.stepIndex ?? 0));

  await db
    .insert(formAnalyticsEvents)
    .values({
      id: crypto.randomUUID(),
      formId: input.formId,
      sessionId: input.sessionId,
      eventType: input.eventType,
      stepIndex,
      createdAt: new Date().toISOString(),
    })
    .onConflictDoNothing();
}

export async function upsertPartialSubmission(input: {
  formId: string;
  sessionId: string;
  stepIndex: number;
  values: Record<string, unknown>;
}): Promise<PartialSubmissionRecord> {
  const db = await ensureSeeded();
  const now = new Date().toISOString();
  const stepIndex = Math.max(0, Math.floor(input.stepIndex || 0));

  const row: PartialSubmissionRow = {
    id: crypto.randomUUID(),
    formId: input.formId,
    sessionId: input.sessionId,
    stepIndex,
    valuesJson: JSON.stringify(input.values),
    updatedAt: now,
    createdAt: now,
  };

  const rows = await db
    .insert(partialSubmissions)
    .values(row)
    .onConflictDoUpdate({
      target: [partialSubmissions.formId, partialSubmissions.sessionId],
      set: {
        stepIndex,
        valuesJson: row.valuesJson,
        updatedAt: now,
      },
    })
    .returning();
  return toPartialSubmissionRecord(rows[0] ?? row);
}

export async function deletePartialSubmission(
  formId: string,
  sessionId: string
): Promise<void> {
  const db = await ensureSeeded();
  await db
    .delete(partialSubmissions)
    .where(
      and(
        eq(partialSubmissions.formId, formId),
        eq(partialSubmissions.sessionId, sessionId)
      )
    );
}

export async function listPartialSubmissions(
  formId: string
): Promise<PartialSubmissionRecord[]> {
  const db = await ensureSeeded();
  const rows = await db
    .select()
    .from(partialSubmissions)
    .where(eq(partialSubmissions.formId, formId))
    .orderBy(desc(partialSubmissions.updatedAt))
    .limit(100);
  return rows.map(toPartialSubmissionRecord);
}

export async function getFormAnalyticsSummary(
  formId: string
): Promise<FormAnalyticsSummary> {
  const db = await ensureSeeded();
  const [grouped, subCountRows, partialCountRows] = await Promise.all([
    db
      .select({
        eventType: formAnalyticsEvents.eventType,
        stepIndex: formAnalyticsEvents.stepIndex,
        sessionCount: sql<number>`count(distinct ${formAnalyticsEvents.sessionId})`,
      })
      .from(formAnalyticsEvents)
      .where(eq(formAnalyticsEvents.formId, formId))
      .groupBy(formAnalyticsEvents.eventType, formAnalyticsEvents.stepIndex),
    db
      .select({ count: sql<number>`count(${submissions.id})` })
      .from(submissions)
      .where(eq(submissions.formId, formId)),
    db
      .select({ count: sql<number>`count(${partialSubmissions.id})` })
      .from(partialSubmissions)
      .where(eq(partialSubmissions.formId, formId)),
  ]);

  let viewCount = 0;
  let startCount = 0;
  let submitEventCount = 0;
  const stepCounts = new Map<number, number>();

  for (const row of grouped) {
    const n = Number(row.sessionCount ?? 0);
    if (row.eventType === 'view') viewCount = Math.max(viewCount, n);
    else if (row.eventType === 'start') startCount = Math.max(startCount, n);
    else if (row.eventType === 'submit') submitEventCount = Math.max(submitEventCount, n);
    else if (row.eventType === 'step') {
      stepCounts.set(row.stepIndex, (stepCounts.get(row.stepIndex) ?? 0) + n);
    }
  }

  const totalSubmissions = Math.max(
    submitEventCount,
    Number(subCountRows[0]?.count ?? 0)
  );
  const partialCount = Number(partialCountRows[0]?.count ?? 0);

  const views = Math.max(viewCount, startCount, submitEventCount);
  const starts = Math.max(startCount, submitEventCount);
  const startRate = views > 0 ? Math.round((starts / views) * 100) : 0;
  const completionRate =
    views > 0 ? Math.min(100, Math.round((totalSubmissions / views) * 100)) : 0;

  const sortedSteps = Array.from(stepCounts.entries()).sort(([a], [b]) => a - b);
  const steps = sortedSteps.map(([stepIndex, count], idx) => {
    const prevCount =
      idx === 0
        ? Math.max(views, count)
        : Math.max(sortedSteps[idx - 1]![1], count);
    const dropOffRate =
      prevCount > 0 ? Math.max(0, Math.round(((prevCount - count) / prevCount) * 100)) : 0;
    return { stepIndex, views: count, dropOffRate };
  });

  return {
    views,
    starts,
    submissions: totalSubmissions,
    startRate,
    completionRate,
    steps,
    partialCount,
  };
}

// ---------------------------------------------------------------------------
// Platform Admin Overview & Workspace Management
// ---------------------------------------------------------------------------

export interface PlatformAdminOverview {
  counts: {
    users: number;
    workspaces: number;
    forms: number;
    submissions: number;
    submissionsThisMonth: number;
    plans: {
      free: number;
      pro: number;
      team: number;
    };
    webhookDeliveriesTotal: number;
    webhookFailures24h: number;
    emailDeliveriesTotal: number;
    emailFailures24h: number;
  };
}

export interface AdminWorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  ownerId: string;
  ownerEmail: string | null;
  ownerIsAdmin: boolean;
  plan: WorkspacePlan;
  effectivePlan: WorkspacePlan;
  subscriptionStatus: SubscriptionStatus | null;
  hasCustomer: boolean;
  hasSubscription: boolean;
  billingCurrentPeriodEnd: string | null;
  formsCount: number;
  totalSubmissions: number;
  submissionsThisMonth: number;
  membersCount: number;
  createdAt: string;
  updatedAt: string;
}

export async function getPlatformAdminOverview(): Promise<PlatformAdminOverview> {
  const db = await ensureSeeded();
  const now = new Date();
  const monthStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0)
  ).toISOString();
  const last24h = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();

  const [
    userCountRows,
    wsRows,
    formCountRows,
    subTotalRows,
    subMonthRows,
    whTotalRows,
    whFailRows,
    emailTotalRows,
    emailFailRows,
    adminEmailsMap,
  ] = await Promise.all([
    db.select({ count: sql<number>`count(${authUsers.id})` }).from(authUsers),
    db
      .select({
        ownerId: workspaces.ownerId,
        plan: workspaces.plan,
        subscriptionStatus: workspaces.subscriptionStatus,
      })
      .from(workspaces),
    db.select({ count: sql<number>`count(${forms.id})` }).from(forms),
    db
      .select({ count: sql<number>`count(${submissions.id})` })
      .from(submissions),
    db
      .select({ count: sql<number>`count(${submissions.id})` })
      .from(submissions)
      .where(gte(submissions.createdAt, monthStart)),
    db
      .select({ count: sql<number>`count(${webhookDeliveries.id})` })
      .from(webhookDeliveries),
    db
      .select({ count: sql<number>`count(${webhookDeliveries.id})` })
      .from(webhookDeliveries)
      .where(
        and(
          eq(webhookDeliveries.ok, false),
          gte(webhookDeliveries.createdAt, last24h)
        )
      ),
    db
      .select({ count: sql<number>`count(${emailDeliveries.id})` })
      .from(emailDeliveries),
    db
      .select({ count: sql<number>`count(${emailDeliveries.id})` })
      .from(emailDeliveries)
      .where(
        and(
          eq(emailDeliveries.ok, false),
          gte(emailDeliveries.createdAt, last24h)
        )
      ),
    (async () => {
      const map = new Map<string, string>();
      if (getAdminEmails().size === 0) return map;
      const [uRows, mRows] = await Promise.all([
        db.select({ id: authUsers.id, email: authUsers.email }).from(authUsers),
        db
          .select({
            userId: workspaceMembers.userId,
            email: workspaceMembers.email,
          })
          .from(workspaceMembers),
      ]);
      for (const u of uRows) map.set(u.id, u.email);
      for (const m of mRows) {
        if (m.userId && !map.has(m.userId)) map.set(m.userId, m.email);
      }
      return map;
    })(),
  ]);

  const plans = { free: 0, pro: 0, team: 0 };
  for (const ws of wsRows) {
    const ownerIsAdmin = isPlatformAdminEmail(adminEmailsMap.get(ws.ownerId));
    const ent = getWorkspaceEntitlementsFromRow(
      ownerIsAdmin
        ? { plan: 'team', subscriptionStatus: null }
        : { plan: ws.plan, subscriptionStatus: ws.subscriptionStatus },
      { multiTenant: true }
    );
    plans[ent.effectivePlan] += 1;
  }

  return {
    counts: {
      users: Number(userCountRows[0]?.count ?? 0),
      workspaces: wsRows.length,
      forms: Number(formCountRows[0]?.count ?? 0),
      submissions: Number(subTotalRows[0]?.count ?? 0),
      submissionsThisMonth: Number(subMonthRows[0]?.count ?? 0),
      plans,
      webhookDeliveriesTotal: Number(whTotalRows[0]?.count ?? 0),
      webhookFailures24h: Number(whFailRows[0]?.count ?? 0),
      emailDeliveriesTotal: Number(emailTotalRows[0]?.count ?? 0),
      emailFailures24h: Number(emailFailRows[0]?.count ?? 0),
    },
  };
}

export async function listAllWorkspacesForAdmin(options?: {
  search?: string;
  plan?: string;
  limit?: number;
}): Promise<AdminWorkspaceSummary[]> {
  const db = await ensureSeeded();
  const limit = Math.max(1, Math.min(options?.limit ?? 200, 500));
  const now = new Date();
  const monthStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0)
  ).toISOString();

  const [
    wsRows,
    authUserRows,
    memberRows,
    formCountRows,
    subTotalRows,
    subMonthRows,
    memberCountRows,
  ] = await Promise.all([
    db.select().from(workspaces).orderBy(desc(workspaces.createdAt)),
    db.select({ id: authUsers.id, email: authUsers.email }).from(authUsers),
    db
      .select({
        workspaceId: workspaceMembers.workspaceId,
        userId: workspaceMembers.userId,
        email: workspaceMembers.email,
      })
      .from(workspaceMembers),
    db
      .select({
        workspaceId: forms.workspaceId,
        count: sql<number>`count(${forms.id})`,
      })
      .from(forms)
      .groupBy(forms.workspaceId),
    db
      .select({
        workspaceId: forms.workspaceId,
        count: sql<number>`count(${submissions.id})`,
      })
      .from(submissions)
      .innerJoin(forms, eq(submissions.formId, forms.id))
      .groupBy(forms.workspaceId),
    db
      .select({
        workspaceId: forms.workspaceId,
        count: sql<number>`count(${submissions.id})`,
      })
      .from(submissions)
      .innerJoin(forms, eq(submissions.formId, forms.id))
      .where(gte(submissions.createdAt, monthStart))
      .groupBy(forms.workspaceId),
    db
      .select({
        workspaceId: workspaceMembers.workspaceId,
        count: sql<number>`count(${workspaceMembers.id})`,
      })
      .from(workspaceMembers)
      .groupBy(workspaceMembers.workspaceId),
  ]);

  const userEmailById = new Map<string, string>(
    authUserRows.map((u) => [u.id, u.email])
  );
  const ownerEmailFallback = new Map<string, string>();
  for (const m of memberRows) {
    if (m.userId) {
      ownerEmailFallback.set(`${m.workspaceId}:${m.userId}`, m.email);
    }
  }
  const formsMap = new Map<string, number>();
  for (const r of formCountRows) {
    if (r.workspaceId) formsMap.set(r.workspaceId, Number(r.count ?? 0));
  }
  const subTotalMap = new Map<string, number>();
  for (const r of subTotalRows) {
    if (r.workspaceId) subTotalMap.set(r.workspaceId, Number(r.count ?? 0));
  }
  const subMonthMap = new Map<string, number>();
  for (const r of subMonthRows) {
    if (r.workspaceId) subMonthMap.set(r.workspaceId, Number(r.count ?? 0));
  }
  const memberCountMap = new Map<string, number>();
  for (const r of memberCountRows) {
    memberCountMap.set(r.workspaceId, Number(r.count ?? 0));
  }

  const searchLower = options?.search?.trim().toLowerCase() ?? '';
  const planFilter =
    options?.plan === 'free' ||
    options?.plan === 'pro' ||
    options?.plan === 'team'
      ? options.plan
      : null;

  const summaries: AdminWorkspaceSummary[] = [];
  for (const ws of wsRows) {
    const ownerEmail =
      userEmailById.get(ws.ownerId) ??
      ownerEmailFallback.get(`${ws.id}:${ws.ownerId}`) ??
      null;
    const ownerIsAdmin = isPlatformAdminEmail(ownerEmail);
    const plan = normalizeWorkspacePlan(ws.plan);
    const subscriptionStatus = normalizeSubscriptionStatus(
      ws.subscriptionStatus
    );
    const ent = getWorkspaceEntitlementsFromRow(
      ownerIsAdmin
        ? { plan: 'team', subscriptionStatus: null }
        : { plan, subscriptionStatus },
      { multiTenant: true }
    );

    if (planFilter && ent.effectivePlan !== planFilter) {
      continue;
    }
    if (searchLower) {
      const hay = `${ws.name} ${ws.slug} ${ownerEmail ?? ''}`.toLowerCase();
      if (!hay.includes(searchLower)) continue;
    }

    summaries.push({
      id: ws.id,
      name: ws.name,
      slug: ws.slug,
      ownerId: ws.ownerId,
      ownerEmail,
      ownerIsAdmin,
      plan,
      effectivePlan: ent.effectivePlan,
      subscriptionStatus,
      hasCustomer: Boolean(ws.stripeCustomerId),
      hasSubscription: Boolean(ws.stripeSubscriptionId),
      billingCurrentPeriodEnd: ws.billingCurrentPeriodEnd ?? null,
      formsCount: formsMap.get(ws.id) ?? 0,
      totalSubmissions: subTotalMap.get(ws.id) ?? 0,
      submissionsThisMonth: subMonthMap.get(ws.id) ?? 0,
      membersCount: memberCountMap.get(ws.id) ?? 0,
      createdAt: ws.createdAt,
      updatedAt: ws.updatedAt,
    });

    if (summaries.length >= limit) break;
  }

  return summaries;
}

export async function adminUpdateWorkspacePlan(
  workspaceId: string,
  input: {
    plan: WorkspacePlan;
    subscriptionStatus?: SubscriptionStatus | null;
  }
): Promise<WorkspaceRow | null> {
  return updateWorkspaceBilling(workspaceId, {
    plan: input.plan,
    subscriptionStatus:
      input.subscriptionStatus !== undefined ? input.subscriptionStatus : null,
  });
}
