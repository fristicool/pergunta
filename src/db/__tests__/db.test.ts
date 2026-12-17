import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { describe, expect, it } from 'vitest';
import { ensureSeeded, initSchema } from '@/db';
import {
  createForm,
  createSubmission,
  createWebhookDelivery,
  deleteForm,
  deleteSubmission,
  duplicateForm,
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
  it('migrates legacy databases missing theme_json idempotently and seeds fresh showcase with utm_source + theme', () => {
    const mem = new Database(':memory:');
    try {
      // Simulate pre-upgrade database without theme_json column
      mem.exec(`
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

      initSchema(mem);
      initSchema(mem); // idempotent second run

      const cols = mem
        .prepare('PRAGMA table_info(forms)')
        .all() as Array<{ name: string }>;
      expect(cols.some((c) => c.name === 'theme_json')).toBe(true);
      expect(cols.some((c) => c.name === 'fixtures_json')).toBe(true);
      expect(cols.some((c) => c.name === 'script_config_json')).toBe(true);

      const tables = mem
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
        .all() as Array<{ name: string }>;
      expect(tables.some((t) => t.name === 'script_revisions')).toBe(true);
      expect(tables.some((t) => t.name === 'form_kv')).toBe(true);
      expect(tables.some((t) => t.name === 'webhook_deliveries')).toBe(true);

      const memDb = drizzle(mem, { schema });
      expect(seedShowcaseFormIfEmpty(memDb)).toBe(true);
      expect(seedShowcaseFormIfEmpty(memDb)).toBe(false);

      const seededRow = memDb.select().from(schema.forms).get();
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
      const revRows = memDb.select().from(schema.scriptRevisions).all();
      expect(revRows).toHaveLength(1);
    } finally {
      mem.close();
    }
  });

  it('creates data/scriptform.db and idempotently seeds the showcase form', () => {
    ensureSeeded();
    ensureSeeded();

    const dbPath = path.resolve(process.cwd(), 'data', 'scriptform.db');
    expect(fs.existsSync(dbPath)).toBe(true);

    const showcase = getFormBySlug(SHOWCASE_FORM_SLUG);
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

  it('validates Zod schemas (new block types & theme) and supports CRUD, duplicateForm, and deleteSubmission', () => {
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

    const created = createForm(validInput);
    const idsToClean = [created.id];

    try {
      expect(created.id).toBeTruthy();
      expect(created.slug).toBe('smoke-test-form');
      expect(created.theme).toEqual(validTheme);
      expect(created.blocks).toHaveLength(6);

      const fetched = getFormById(created.id);
      expect(fetched?.title).toBe('Smoke Test Form');
      expect(fetched?.theme).toEqual(validTheme);

      const updatePayload = formUpdateSchema.parse({
        title: 'Smoke Test Form Updated',
        theme: { ...validTheme, accentColor: '#0070D7', submitLabel: 'Save' },
      });
      const updated = updateForm(created.id, updatePayload);
      expect(updated?.title).toBe('Smoke Test Form Updated');
      expect(updated?.theme.accentColor).toBe('#0070D7');
      expect(updated?.theme.submitLabel).toBe('Save');

      // Duplicate form clones title, blocks, scripts, theme, and unique slug
      const copy1 = duplicateForm(created.id);
      expect(copy1).not.toBeNull();
      idsToClean.push(copy1!.id);
      expect(copy1?.id).not.toBe(created.id);
      expect(copy1?.title).toBe('Smoke Test Form Updated (Copy)');
      expect(copy1?.slug).not.toBe(created.slug);
      expect(copy1?.blocks).toEqual(updated?.blocks);
      expect(copy1?.theme).toEqual(updated?.theme);

      const copy2 = duplicateForm(created.id);
      expect(copy2).not.toBeNull();
      idsToClean.push(copy2!.id);
      expect(copy2?.slug).not.toBe(copy1?.slug);

      expect(duplicateForm('non-existent-form-id')).toBeNull();

      // Submissions & deleteSubmission
      const sub1 = createSubmission({
        formId: created.id,
        values: { name: 'Grace Hopper', score: 5, campaign: 'launch' },
        serverOutput: { ok: true, greeting: 'Hello Grace' },
      });
      const sub2 = createSubmission({
        formId: created.id,
        values: { name: 'Ada Lovelace', score: 4 },
        serverOutput: { ok: true },
      });
      expect(sub1.formId).toBe(created.id);
      expect(sub1.serverOutput).toEqual({ ok: true, greeting: 'Hello Grace' });

      expect(listSubmissionsByFormId(created.id)).toHaveLength(2);

      // Cannot delete submission under a mismatched formId
      expect(deleteSubmission(copy1!.id, sub1.id)).toBe(false);
      expect(listSubmissionsByFormId(created.id)).toHaveLength(2);

      // Deleting under the owning formId succeeds
      expect(deleteSubmission(created.id, sub1.id)).toBe(true);
      expect(deleteSubmission(created.id, sub1.id)).toBe(false);

      const remainingSubs = listSubmissionsByFormId(created.id);
      expect(remainingSubs).toHaveLength(1);
      expect(remainingSubs[0]?.id).toBe(sub2.id);

      const allForms = listFormsWithCounts();
      const entry = allForms.find((f) => f.id === created.id);
      expect(entry?.submissionCount).toBe(1);
      expect(entry?.theme.icon).toBe('🧪');
    } finally {
      for (const id of idsToClean) {
        deleteForm(id);
      }
      expect(getFormById(created.id)).toBeNull();
      expect(listSubmissionsByFormId(created.id)).toHaveLength(0);
    }
  });

  it('persists fixtures and scriptConfig, strips secrets in getPublicFormBySlug & formJsonSchema, and snapshots script revisions', () => {
    const created = createForm({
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
      const pub = getPublicFormBySlug(created.slug);
      expect(pub).not.toBeNull();
      expect(pub?.scriptConfig).toEqual({ allowedDomains: [], secrets: {} });

      // formJsonSchema strips raw secrets
      const exported = formJsonSchema.parse(created);
      expect(exported.scriptConfig).toEqual({ allowedDomains: ['api.example.com'] });
      expect('secrets' in (exported.scriptConfig ?? {})).toBe(false);

      // Initial revision was created on createForm
      expect(listScriptRevisions(created.id)).toHaveLength(1);

      // Non-script update does NOT create a new revision
      updateForm(created.id, { title: 'Renamed Only' });
      expect(listScriptRevisions(created.id)).toHaveLength(1);

      // Client script edit creates revision #2
      updateForm(created.id, {
        clientScript: 'function onLoad() { console.log("v2"); }',
      });
      const revsAfterClient = listScriptRevisions(created.id);
      expect(revsAfterClient).toHaveLength(2);
      expect(revsAfterClient[0]?.clientScript).toContain('v2');
      expect(revsAfterClient[0]?.note).toContain('client.js');

      // Server script edit creates revision #3
      updateForm(created.id, {
        serverScript: 'function onSubmit() { return { v: 2 }; }',
      });
      const revsAfterServer = listScriptRevisions(created.id);
      expect(revsAfterServer).toHaveLength(3);
      expect(revsAfterServer[0]?.serverScript).toContain('v: 2');
      expect(revsAfterServer[0]?.note).toContain('server.js');
    } finally {
      deleteForm(created.id);
      expect(listScriptRevisions(created.id)).toHaveLength(0);
    }
  });

  it('supports form_kv CRUD & atomic kvIncr, webhook_deliveries persistence, cascade deletes, and expanded 27-block / FormTheme Zod schemas', () => {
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

    const created = createForm({
      title: 'KV & Deliveries Test Form',
      description: '',
      blocks: [proBlock],
      clientScript: '',
      serverScript: '',
      theme: proTheme,
    });

    try {
      // KV CRUD & atomic incr
      expect(kvGet(created.id, 'seats_left')).toBeUndefined();
      const setRes = kvSet(created.id, 'seats_left', 12);
      expect(setRes.key).toBe('seats_left');
      expect(setRes.value).toBe(12);
      expect(kvGet(created.id, 'seats_left')).toBe(12);

      expect(kvIncr(created.id, 'seats_left', -2)).toBe(10);
      expect(kvIncr(created.id, 'invoice_seq')).toBe(1);
      expect(kvIncr(created.id, 'invoice_seq', 4)).toBe(5);
      kvSet(created.id, 'meta:cohort', { name: 'Spring', active: true });

      expect(kvList(created.id).map((e) => e.key)).toEqual([
        'invoice_seq',
        'meta:cohort',
        'seats_left',
      ]);
      expect(kvList(created.id, 'meta:')).toHaveLength(1);
      expect(kvGet(created.id, 'meta:cohort')).toEqual({
        name: 'Spring',
        active: true,
      });

      expect(kvDelete(created.id, 'meta:cohort')).toBe(true);
      expect(kvDelete(created.id, 'meta:cohort')).toBe(false);
      expect(kvGet(created.id, 'meta:cohort')).toBeUndefined();

      // Webhook deliveries CRUD
      const d1 = createWebhookDelivery({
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
      });
      const d2 = createWebhookDelivery({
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
      });

      const list = listWebhookDeliveries(created.id);
      expect(list).toHaveLength(2);
      expect(list[0]?.id).toBe(d2.id);
      expect(list[1]?.id).toBe(d1.id);

      const fetched = getWebhookDeliveryById(created.id, d2.id);
      expect(fetched).toMatchObject({
        id: d2.id,
        submissionId: 'sub-42',
        ok: false,
        statusCode: 503,
        attempts: 3,
        error: 'HTTP 503',
      });
      expect(getWebhookDeliveryById('other-form', d2.id)).toBeNull();
    } finally {
      deleteForm(created.id);
      expect(kvList(created.id)).toHaveLength(0);
      expect(listWebhookDeliveries(created.id)).toHaveLength(0);
    }
  });
});
