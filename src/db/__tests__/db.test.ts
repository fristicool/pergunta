import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ensureSeeded } from '@/db';
import {
  createForm,
  createSubmission,
  deleteForm,
  getFormById,
  getFormBySlug,
  listFormsWithCounts,
  listSubmissionsByFormId,
  updateForm,
} from '@/db/queries';
import { SHOWCASE_FORM_SLUG } from '@/db/seed';
import {
  blockSchema,
  formInputSchema,
  formJsonSchema,
  formUpdateSchema,
  normalizeOptions,
} from '@/lib/types';

describe('Database seeding, schemas, and queries', () => {
  it('creates data/scriptform.db and idempotently seeds the showcase form', () => {
    ensureSeeded();
    ensureSeeded();

    const dbPath = path.resolve(process.cwd(), 'data', 'scriptform.db');
    expect(fs.existsSync(dbPath)).toBe(true);

    const showcase = getFormBySlug(SHOWCASE_FORM_SLUG);
    expect(showcase).not.toBeNull();
    expect(showcase?.title).toBe('Event Ticket & VAT Checkout');
    expect(showcase?.slug).toBe('event-ticket-vat-checkout');
    expect(showcase?.blocks).toHaveLength(8);
    expect(showcase?.clientScript).toContain('function onLoad');
    expect(showcase?.clientScript).toContain('function onChange');
    expect(showcase?.clientScript).toContain('function onBeforeSubmit');
    expect(showcase?.serverScript).toContain('function onSubmit');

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

  it('validates Zod schemas and supports full CRUD + submission cascade', () => {
    const validInput = formInputSchema.parse({
      title: 'Smoke Test Form',
      description: 'Temporary verification form',
      blocks: [
        blockSchema.parse({
          id: 'blk-1',
          key: 'name',
          type: 'text',
          label: 'Name',
          required: true,
        }),
      ],
    });

    const created = createForm(validInput);
    try {
      expect(created.id).toBeTruthy();
      expect(created.slug).toBe('smoke-test-form');

      const fetched = getFormById(created.id);
      expect(fetched?.title).toBe('Smoke Test Form');

      const updatePayload = formUpdateSchema.parse({
        title: 'Smoke Test Form Updated',
      });
      const updated = updateForm(created.id, updatePayload);
      expect(updated?.title).toBe('Smoke Test Form Updated');

      const sub = createSubmission({
        formId: created.id,
        values: { name: 'Grace Hopper' },
        serverOutput: { ok: true, greeting: 'Hello Grace' },
      });
      expect(sub.formId).toBe(created.id);
      expect(sub.serverOutput).toEqual({ ok: true, greeting: 'Hello Grace' });

      const subs = listSubmissionsByFormId(created.id);
      expect(subs).toHaveLength(1);
      expect(subs[0]?.id).toBe(sub.id);

      const allForms = listFormsWithCounts();
      const entry = allForms.find((f) => f.id === created.id);
      expect(entry?.submissionCount).toBe(1);
    } finally {
      const deleted = deleteForm(created.id);
      expect(deleted).toBe(true);
      expect(getFormById(created.id)).toBeNull();
      expect(listSubmissionsByFormId(created.id)).toHaveLength(0);
    }
  });
});
