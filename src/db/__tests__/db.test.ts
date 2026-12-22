import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { describe, expect, it } from 'vitest';
import { ensureSeeded, getDbMode, initSchema, type AppDatabase } from '@/db';
import {
  createForm,
  createSubmission,
  createWebhookDelivery,
  deleteForm,
  deleteSubmission,
  duplicateForm,
  ensureUserHasStarterForm,
  getFormById,
  getFormBySlug,
  getPublicFormBySlug,
  getWebhookDeliveryById,
  kvDelete,
  kvGet,
  kvIncr,
  kvList,
  kvSet,
  listFormsWithCounts,
  listScriptRevisions,
  listSubmissionsByFormId,
  listWebhookDeliveries,
  updateForm,
} from '@/db/queries';
import * as schema from '@/db/schema';
import {
  SHOWCASE_BLOCKS,
  SHOWCASE_FIXTURES,
  SHOWCASE_FORM_SLUG,
  SHOWCASE_THEME,
  seedShowcaseFormIfEmpty,
} from '@/db/seed';
import {
  blockSchema,
  formInputSchema,
  formJsonSchema,
  formThemeSchema,
  formUpdateSchema,
  normalizeOptions,
} from '@/lib/types';

describe('Database seeding, schemas, migrations, and queries', () => {
  it('migrates legacy PostgreSQL databases missing new columns idempotently and seeds fresh showcase with utm_source + theme', async () => {
    const mem = new PGlite('memory://');
    try {
      // Simulate pre-upgrade forms table without theme_json / owner_id
      await mem.exec(`
        CREATE TABLE forms (
          id TEXT PRIMARY KEY NOT NULL,
          slug TEXT NOT NULL UNIQUE,
          title TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          blocks_json TEXT NOT NULL,
          client_script TEXT NOT NULL DEFAULT '',
          server_script TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
      `);

      await initSchema(async (statement) => {
        await mem.exec(statement);
      });
      await initSchema(async (statement) => {
        await mem.exec(statement);
      }); // idempotent second run

      const colsRes = await mem.query<{ column_name: string }>(
        "SELECT column_name FROM information_schema.columns WHERE table_name = 'forms'"
      );
      const colNames = colsRes.rows.map((r) => r.column_name);
      expect(colNames).toContain('theme_json');
      expect(colNames).toContain('fixtures_json');
      expect(colNames).toContain('script_config_json');
      expect(colNames).toContain('owner_id');

      const tablesRes = await mem.query<{ table_name: string }>(
        "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'"
      );
      const tableNames = tablesRes.rows.map((r) => r.table_name);
      expect(tableNames).toContain('script_revisions');
      expect(tableNames).toContain('form_kv');
      expect(tableNames).toContain('webhook_deliveries');

      const memDb = drizzle(mem, { schema }) as unknown as AppDatabase;
      expect(await seedShowcaseFormIfEmpty(memDb)).toBe(true);
      expect(await seedShowcaseFormIfEmpty(memDb)).toBe(false);

      const seededRows = await memDb.select().from(schema.forms).limit(1);
      const seededRow = seededRows[0];
      expect(seededRow).toBeDefined();
      const blocks = JSON.parse(seededRow!.blocksJson);
      expect(blocks).toHaveLength(SHOWCASE_BLOCKS.length);
      expect(blocks).toHaveLength(9);
      const utm = blocks.find((b: { key: string }) => b.key === 'utm_source');
      expect(utm).toMatchObject({
        type: 'hidden',
        defaultValue: 'direct',
      });
      expect(JSON.parse(seededRow!.themeJson)).toEqual(SHOWCASE_THEME);
      expect(JSON.parse(seededRow!.fixturesJson)).toEqual(SHOWCASE_FIXTURES);
      expect(SHOWCASE_FIXTURES).toHaveLength(2);
      const revRows = await memDb.select().from(schema.scriptRevisions);
      expect(revRows).toHaveLength(1);
    } finally {
      await mem.close();
    }
  });

  it('deduplicates legacy form_analytics_events and partial_submissions rows before creating unique indexes', async () => {
    const mem = new PGlite('memory://');
    try {
      await mem.exec(`
        CREATE TABLE forms (
          id TEXT PRIMARY KEY NOT NULL,
          slug TEXT NOT NULL UNIQUE,
          title TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          blocks_json TEXT NOT NULL,
          client_script TEXT NOT NULL DEFAULT '',
          server_script TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE form_analytics_events (
          id TEXT PRIMARY KEY NOT NULL,
          form_id TEXT NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
          session_id TEXT NOT NULL,
          event_type TEXT NOT NULL,
          step_index INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL
        );

        CREATE TABLE partial_submissions (
          id TEXT PRIMARY KEY NOT NULL,
          form_id TEXT NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
          session_id TEXT NOT NULL,
          step_index INTEGER NOT NULL DEFAULT 0,
          values_json TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          created_at TEXT NOT NULL
        );

        INSERT INTO forms (id, slug, title, description, blocks_json, created_at, updated_at)
        VALUES ('f-legacy', 'legacy-form', 'Legacy Form', '', '[]', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');

        INSERT INTO form_analytics_events (id, form_id, session_id, event_type, step_index, created_at)
        VALUES
          ('ev-later', 'f-legacy', 'sess-1', 'step_view', 0, '2026-01-01T00:05:00.000Z'),
          ('ev-first-b', 'f-legacy', 'sess-1', 'step_view', 0, '2026-01-01T00:01:00.000Z'),
          ('ev-first-a', 'f-legacy', 'sess-1', 'step_view', 0, '2026-01-01T00:01:00.000Z'),
          ('ev-other-step', 'f-legacy', 'sess-1', 'step_view', 1, '2026-01-01T00:02:00.000Z');

        INSERT INTO partial_submissions (id, form_id, session_id, step_index, values_json, updated_at, created_at)
        VALUES
          ('ps-old', 'f-legacy', 'sess-1', 0, '{"step":0}', '2026-01-01T00:01:00.000Z', '2026-01-01T00:01:00.000Z'),
          ('ps-new-a', 'f-legacy', 'sess-1', 1, '{"step":"a"}', '2026-01-01T00:05:00.000Z', '2026-01-01T00:01:00.000Z'),
          ('ps-new-b', 'f-legacy', 'sess-1', 2, '{"step":"b"}', '2026-01-01T00:05:00.000Z', '2026-01-01T00:01:00.000Z'),
          ('ps-other-sess', 'f-legacy', 'sess-2', 0, '{"step":0}', '2026-01-01T00:02:00.000Z', '2026-01-01T00:02:00.000Z');
      `);

      await initSchema(async (statement) => {
        await mem.exec(statement);
      });
      await initSchema(async (statement) => {
        await mem.exec(statement);
      });

      const eventsRes = await mem.query<{ id: string }>(
        'SELECT id FROM form_analytics_events ORDER BY id ASC'
      );
      expect(eventsRes.rows.map((r) => r.id)).toEqual([
        'ev-first-a',
        'ev-other-step',
      ]);

      const partialsRes = await mem.query<{ id: string }>(
        'SELECT id FROM partial_submissions ORDER BY id ASC'
      );
      expect(partialsRes.rows.map((r) => r.id)).toEqual([
        'ps-new-b',
        'ps-other-sess',
      ]);
    } finally {
      await mem.close();
    }
  });

  it('initializes PGlite in test mode and idempotently seeds the showcase form', async () => {
    await ensureSeeded();
    await ensureSeeded();

    expect(getDbMode()).toBe('pglite');

    const showcase = await getFormBySlug(SHOWCASE_FORM_SLUG);
    expect(showcase).not.toBeNull();
    expect(showcase?.title).toBe('Event Ticket & VAT Checkout');
    expect(showcase?.slug).toBe('event-ticket-vat-checkout');
    expect(showcase?.blocks.length).toBeGreaterThanOrEqual(8);
    expect(showcase?.clientScript).toContain('function onLoad');
    expect(showcase?.clientScript).toContain('function onChange');
    expect(showcase?.clientScript).toContain('function onBeforeSubmit');
    expect(showcase?.serverScript).toContain('function onSubmit');
    expect(showcase?.theme).toBeDefined();

    const parsedJson = formJsonSchema.safeParse(showcase);
    expect(parsedJson.success).toBe(true);

    const attendeeBlock = showcase?.blocks.find((b) => b.key === 'attendees');
    expect(attendeeBlock?.type).toBe('repeater');
    expect(attendeeBlock?.children).toHaveLength(2);
    const dietaryBlock = attendeeBlock?.children?.find((c) => c.key === 'dietary');
    expect(normalizeOptions(dietaryBlock?.options)).toEqual([
      { label: 'None', value: 'None' },
      { label: 'Vegetarian', value: 'Vegetarian' },
      { label: 'Vegan', value: 'Vegan' },
      { label: 'Gluten-Free', value: 'Gluten-Free' },
    ]);
  });

  it('validates Zod schemas (new block types & theme) and supports CRUD, duplicateForm, and deleteSubmission', async () => {
    const validTheme = formThemeSchema.parse({
      cover: 'preset:sage',
      icon: '🧪',
      accentColor: '#0F766E',
      submitLabel: 'Send response',
    });

    expect(
      formThemeSchema.safeParse({ cover: 'javascript:alert(1)' }).success
    ).toBe(false);

    const validInput = formInputSchema.parse({
      title: 'Smoke Test Form',
      description: 'Temporary verification form',
      theme: validTheme,
      blocks: [
        blockSchema.parse({
          id: 'blk-1',
          key: 'name',
          type: 'text',
          label: 'Name',
          required: true,
        }),
        blockSchema.parse({
          id: 'blk-2',
          key: 'sep',
          type: 'divider',
          label: '',
        }),
        blockSchema.parse({
          id: 'blk-3',
          key: 'bio',
          type: 'textarea',
          label: 'Bio',
          placeholder: 'Tell us more',
        }),
        blockSchema.parse({
          id: 'blk-4',
          key: 'eventDate',
          type: 'date',
          label: 'Event Date',
        }),
        blockSchema.parse({
          id: 'blk-5',
          key: 'score',
          type: 'rating',
          label: 'Score',
        }),
        blockSchema.parse({
          id: 'blk-6',
          key: 'campaign',
          type: 'hidden',
          label: 'Campaign',
          defaultValue: 'launch',
        }),
      ],
    });

    const created = await createForm(validInput);
    const idsToClean = [created.id];

    try {
      expect(created.id).toBeTruthy();
      expect(created.slug).toBe('smoke-test-form');
      expect(created.theme).toEqual(validTheme);
      expect(created.blocks).toHaveLength(6);

      const fetched = await getFormById(created.id);
      expect(fetched?.title).toBe('Smoke Test Form');
      expect(fetched?.theme).toEqual(validTheme);

      const updatePayload = formUpdateSchema.parse({
        title: 'Smoke Test Form Updated',
        theme: { ...validTheme, accentColor: '#0070D7', submitLabel: 'Save' },
      });
      const updated = await updateForm(created.id, updatePayload);
      expect(updated?.title).toBe('Smoke Test Form Updated');
      expect(updated?.theme.accentColor).toBe('#0070D7');
      expect(updated?.theme.submitLabel).toBe('Save');

      // Duplicate form clones title, blocks, scripts, theme, and unique slug
      const copy1 = await duplicateForm(created.id);
      expect(copy1).not.toBeNull();
      idsToClean.push(copy1!.id);
      expect(copy1?.id).not.toBe(created.id);
      expect(copy1?.title).toBe('Smoke Test Form Updated (Copy)');
      expect(copy1?.slug).not.toBe(created.slug);
      expect(copy1?.blocks).toEqual(updated?.blocks);
      expect(copy1?.theme).toEqual(updated?.theme);

      const copy2 = await duplicateForm(created.id);
      expect(copy2).not.toBeNull();
      idsToClean.push(copy2!.id);
      expect(copy2?.slug).not.toBe(copy1?.slug);

      expect(await duplicateForm('non-existent-form-id')).toBeNull();

      // Submissions & deleteSubmission
      const sub1 = await createSubmission({
        formId: created.id,
        values: { name: 'Grace Hopper', score: 5, campaign: 'launch' },
        serverOutput: { ok: true, greeting: 'Hello Grace' },
      });
      const sub2 = await createSubmission({
        formId: created.id,
        values: { name: 'Ada Lovelace', score: 4 },
        serverOutput: { ok: true },
      });
      expect(sub1.formId).toBe(created.id);
      expect(sub1.serverOutput).toEqual({ ok: true, greeting: 'Hello Grace' });

      expect(await listSubmissionsByFormId(created.id)).toHaveLength(2);

      // Cannot delete submission under a mismatched formId
      expect(await deleteSubmission(copy1!.id, sub1.id)).toBe(false);
      expect(await listSubmissionsByFormId(created.id)).toHaveLength(2);

      // Deleting under the owning formId succeeds
      expect(await deleteSubmission(created.id, sub1.id)).toBe(true);
      expect(await deleteSubmission(created.id, sub1.id)).toBe(false);

      const remainingSubs = await listSubmissionsByFormId(created.id);
      expect(remainingSubs).toHaveLength(1);
      expect(remainingSubs[0]?.id).toBe(sub2.id);

      const allForms = await listFormsWithCounts();
      const entry = allForms.find((f) => f.id === created.id);
      expect(entry?.submissionCount).toBe(1);
      expect(entry?.theme.icon).toBe('🧪');
    } finally {
      for (const id of idsToClean) {
        await deleteForm(id);
      }
      expect(await getFormById(created.id)).toBeNull();
      expect(await listSubmissionsByFormId(created.id)).toHaveLength(0);
    }
  });

  it('persists fixtures and scriptConfig (with encrypted secrets), strips secrets in getPublicFormBySlug & formJsonSchema, and snapshots script revisions', async () => {
    const prevEncKey = process.env.PERGUNTA_ENCRYPTION_KEY;
    process.env.PERGUNTA_ENCRYPTION_KEY = 'test-db-encryption-key-32-bytes!';

    const created = await createForm({
      title: 'Revision & Secrets Form',
      description: '',
      blocks: [],
      clientScript: 'function onLoad() { console.log("v1"); }',
      serverScript: 'function onSubmit() { return { v: 1 }; }',
      fixtures: [
        {
          id: 'f1',
          name: 'Happy path',
          values: { name: 'Ada' },
          expectBlocked: false,
        },
      ],
      scriptConfig: {
        allowedDomains: ['api.example.com'],
        secrets: { WEBHOOK_KEY: 'super-secret-value' },
      },
    });

    try {
      expect(created.fixtures).toHaveLength(1);
      expect(created.scriptConfig).toEqual({
        allowedDomains: ['api.example.com'],
        secrets: { WEBHOOK_KEY: 'super-secret-value' },
      });

      // Public lookup strips secrets & allowedDomains
      const pub = await getPublicFormBySlug(created.slug);
      expect(pub).not.toBeNull();
      expect(pub?.scriptConfig).toEqual({ allowedDomains: [], secrets: {} });

      // formJsonSchema strips raw secrets
      const exported = formJsonSchema.parse(created);
      expect(exported.scriptConfig).toEqual({ allowedDomains: ['api.example.com'] });
      expect('secrets' in (exported.scriptConfig ?? {})).toBe(false);

      // Initial revision was created on createForm
      expect(await listScriptRevisions(created.id)).toHaveLength(1);

      // Non-script update does NOT create a new revision
      await updateForm(created.id, { title: 'Renamed Only' });
      expect(await listScriptRevisions(created.id)).toHaveLength(1);

      // Client script edit creates revision #2
      await updateForm(created.id, {
        clientScript: 'function onLoad() { console.log("v2"); }',
      });
      const revsAfterClient = await listScriptRevisions(created.id);
      expect(revsAfterClient).toHaveLength(2);
      expect(revsAfterClient[0]?.clientScript).toContain('v2');
      expect(revsAfterClient[0]?.note).toContain('client.js');

      // Server script edit creates revision #3
      await updateForm(created.id, {
        serverScript: 'function onSubmit() { return { v: 2 }; }',
      });
      const revsAfterServer = await listScriptRevisions(created.id);
      expect(revsAfterServer).toHaveLength(3);
      expect(revsAfterServer[0]?.serverScript).toContain('v: 2');
      expect(revsAfterServer[0]?.note).toContain('server.js');
    } finally {
      await deleteForm(created.id);
      expect(await listScriptRevisions(created.id)).toHaveLength(0);
      if (prevEncKey === undefined) {
        delete process.env.PERGUNTA_ENCRYPTION_KEY;
      } else {
        process.env.PERGUNTA_ENCRYPTION_KEY = prevEncKey;
      }
    }
  });

  it('supports form_kv CRUD & atomic kvIncr, webhook_deliveries persistence, cascade deletes, and expanded 27-block / FormTheme Zod schemas', async () => {
    const proTheme = formThemeSchema.parse({
      cover: 'preset:ink',
      icon: '⚡',
      accentColor: '#191919',
      submitLabel: 'Reserve',
      layout: 'split',
      font: 'serif',
      colorMode: 'dark',
    });
    expect(proTheme).toMatchObject({
      layout: 'split',
      font: 'serif',
      colorMode: 'dark',
    });

    const proBlock = blockSchema.parse({
      id: 'sec-1',
      key: 'billing',
      type: 'section',
      label: 'Billing',
      collapsible: true,
      defaultCollapsed: false,
      children: [
        {
          id: 'fld-1',
          key: 'amount',
          type: 'slider',
          label: 'Amount',
          prefix: '€',
          suffix: '/mo',
          min: 10,
          max: 500,
          step: 10,
          minLabel: 'Low',
          maxLabel: 'High',
          rowId: 'row-1',
        },
        {
          id: 'fld-2',
          key: 'city',
          type: 'combobox',
          label: 'City',
          actionName: 'searchCities',
          debounceMs: 250,
          allowOther: true,
        },
        {
          id: 'fld-3',
          key: 'attachment',
          type: 'file',
          label: 'Attachment',
          accept: '.pdf,.png',
          maxFileSizeMb: 5,
        },
        {
          id: 'fld-4',
          key: 'banner',
          type: 'callout',
          label: 'Notice',
          calloutTone: 'warning',
          calloutIcon: '⚠️',
        },
        {
          id: 'fld-5',
          key: 'frame',
          type: 'embed',
          label: 'Calendar',
          mediaUrl: 'https://example.com/embed',
          embedHeight: 420,
        },
      ],
    });
    expect(proBlock.children).toHaveLength(5);

    const created = await createForm({
      title: 'KV & Deliveries Test Form',
      description: '',
      blocks: [proBlock],
      clientScript: '',
      serverScript: '',
      theme: proTheme,
    });

    try {
      // KV CRUD & atomic incr
      expect(await kvGet(created.id, 'seats_left')).toBeUndefined();
      const setRes = await kvSet(created.id, 'seats_left', 12);
      expect(setRes.key).toBe('seats_left');
      expect(setRes.value).toBe(12);
      expect(await kvGet(created.id, 'seats_left')).toBe(12);

      expect(await kvIncr(created.id, 'seats_left', -2)).toBe(10);
      expect(await kvIncr(created.id, 'invoice_seq')).toBe(1);
      expect(await kvIncr(created.id, 'invoice_seq', 4)).toBe(5);
      await kvSet(created.id, 'meta:cohort', { name: 'Spring', active: true });

      expect((await kvList(created.id)).map((e) => e.key)).toEqual([
        'invoice_seq',
        'meta:cohort',
        'seats_left',
      ]);
      expect(await kvList(created.id, 'meta:')).toHaveLength(1);
      expect(await kvGet(created.id, 'meta:cohort')).toEqual({
        name: 'Spring',
        active: true,
      });

      expect(await kvDelete(created.id, 'meta:cohort')).toBe(true);
      expect(await kvDelete(created.id, 'meta:cohort')).toBe(false);
      expect(await kvGet(created.id, 'meta:cohort')).toBeUndefined();

      // Webhook deliveries CRUD
      const d1 = await createWebhookDelivery({
        formId: created.id,
        submissionId: null,
        url: 'https://hooks.example.com/events',
        payload: { event: 'form.submitted', seat: 1 },
        signature: 'sha256=abc123',
        statusCode: 200,
        ok: true,
        attempts: 1,
        durationMs: 42.5,
        responsePreview: '{"received":true}',
        error: null,
        createdAt: '2026-01-01T00:00:01.000Z',
      });
      const d2 = await createWebhookDelivery({
        formId: created.id,
        submissionId: 'sub-42',
        url: 'https://hooks.example.com/events',
        payload: { event: 'form.submitted', seat: 2 },
        signature: 'sha256=def456',
        statusCode: 503,
        ok: false,
        attempts: 3,
        durationMs: 320,
        responsePreview: 'Unavailable',
        error: 'HTTP 503',
        createdAt: '2026-01-01T00:00:02.000Z',
      });

      const list = await listWebhookDeliveries(created.id);
      expect(list).toHaveLength(2);
      expect(list[0]?.id).toBe(d2.id);
      expect(list[1]?.id).toBe(d1.id);

      const fetched = await getWebhookDeliveryById(created.id, d2.id);
      expect(fetched).toMatchObject({
        id: d2.id,
        submissionId: 'sub-42',
        ok: false,
        statusCode: 503,
        attempts: 3,
        error: 'HTTP 503',
      });
      expect(await getWebhookDeliveryById('other-form', d2.id)).toBeNull();
    } finally {
      await deleteForm(created.id);
      expect(await kvList(created.id)).toHaveLength(0);
      expect(await listWebhookDeliveries(created.id)).toHaveLength(0);
    }
  });

  it('scopes listFormsWithCounts by ownerId and provisions starter forms per Auth0 user', async () => {
    const userA = `auth0|db-test-a-${Date.now()}`;
    const userB = `auth0|db-test-b-${Date.now()}`;
    const createdIds: string[] = [];

    try {
      const formA = await createForm(
        {
          title: 'Owner A Form',
          description: '',
          blocks: [{ id: 'b1', key: 'name', type: 'text', label: 'Name' }],
          clientScript: '',
          serverScript: '',
        },
        { ownerId: userA }
      );
      createdIds.push(formA.id);
      expect(formA.ownerId).toBe(userA);

      await ensureUserHasStarterForm(userB);
      const userBForms = await listFormsWithCounts(userB);
      expect(userBForms.length).toBeGreaterThanOrEqual(1);
      for (const f of userBForms) {
        expect(f.ownerId).toBe(userB);
        if (f.id !== formA.id) {
          createdIds.push(f.id);
        }
      }

      const userAForms = await listFormsWithCounts(userA);
      expect(userAForms.some((f) => f.id === formA.id)).toBe(true);
      expect(userAForms.every((f) => f.ownerId === userA)).toBe(true);
      expect(userBForms.some((f) => f.id === formA.id)).toBe(false);
    } finally {
      for (const id of createdIds) {
        await deleteForm(id);
      }
    }
  });
});
