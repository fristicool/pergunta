import crypto from 'node:crypto';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { count } from 'drizzle-orm';
import {
  SHOWCASE_BLOCKS,
  SHOWCASE_CLIENT_SCRIPT,
  SHOWCASE_SERVER_SCRIPT,
  SHOWCASE_THEME,
} from '@/lib/templates';
import type { ScriptFixture } from '@/lib/types';
import * as schema from './schema';

export const SHOWCASE_FORM_SLUG = 'event-ticket-vat-checkout';

export const SHOWCASE_FIXTURES: ScriptFixture[] = [
  {
    id: 'fixture-valid-eu-vat',
    name: 'Valid EU VAT (2 attendees)',
    values: {
      contactName: 'Ada Lovelace',
      email: 'ada@scriptform.dev',
      attendees: [
        { name: 'Ada Lovelace', dietary: 'None' },
        { name: 'Grace Hopper', dietary: 'Vegetarian' },
      ],
      needInvoice: true,
      vatNumber: 'BE0123456789',
      utm_source: 'direct',
    },
    expectBlocked: false,
    expectOutputKeys: ['referenceCode', 'total'],
  },
  {
    id: 'fixture-invalid-vat',
    name: 'Invalid VAT (blocked)',
    values: {
      contactName: 'Alan Turing',
      email: 'alan@scriptform.dev',
      attendees: [{ name: 'Alan Turing', dietary: 'None' }],
      needInvoice: true,
      vatNumber: 'INVALID-123',
      utm_source: 'direct',
    },
    expectBlocked: true,
    expectErrorKeys: ['vatNumber'],
  },
];

export {
  SHOWCASE_BLOCKS,
  SHOWCASE_CLIENT_SCRIPT,
  SHOWCASE_SERVER_SCRIPT,
  SHOWCASE_THEME,
};

export function buildShowcaseFormRow(): schema.NewFormRow {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    slug: SHOWCASE_FORM_SLUG,
    title: 'Event Ticket & VAT Checkout',
    description:
      'Register attendees for ScriptForm Conf 2026 with live computed VAT, repeatable attendee rows, conditional VAT validation, and deterministic booking confirmation.',
    blocksJson: JSON.stringify(SHOWCASE_BLOCKS),
    clientScript: SHOWCASE_CLIENT_SCRIPT,
    serverScript: SHOWCASE_SERVER_SCRIPT,
    themeJson: JSON.stringify(SHOWCASE_THEME),
    fixturesJson: JSON.stringify(SHOWCASE_FIXTURES),
    scriptConfigJson: JSON.stringify({ allowedDomains: [], secrets: {} }),
    createdAt: now,
    updatedAt: now,
  };
}

export function seedShowcaseFormIfEmpty(
  db: BetterSQLite3Database<typeof schema>
): boolean {
  const result = db.select({ total: count() }).from(schema.forms).get();
  if (result && result.total > 0) {
    return false;
  }

  const row = buildShowcaseFormRow();
  db.insert(schema.forms).values(row).onConflictDoNothing().run();
  db.insert(schema.scriptRevisions)
    .values({
      id: crypto.randomUUID(),
      formId: row.id,
      clientScript: row.clientScript ?? '',
      serverScript: row.serverScript ?? '',
      note: 'Initial showcase scripts',
      createdAt: row.createdAt,
    })
    .onConflictDoNothing()
    .run();
  return true;
}
