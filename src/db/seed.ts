import crypto from 'node:crypto';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { count } from 'drizzle-orm';
import type { Block } from '@/lib/types';
import * as schema from './schema';

export const SHOWCASE_FORM_SLUG = 'event-ticket-vat-checkout';

export const SHOWCASE_BLOCKS: Block[] = [
  {
    id: 'blk-heading',
    key: 'heading',
    type: 'heading',
    label: 'Event Ticket & VAT Checkout',
  },
  {
    id: 'blk-intro',
    key: 'intro',
    type: 'paragraph',
    label:
      'Register attendees for ScriptForm Conf 2026. Currently registering {{ (values.attendees || []).length }} attendee(s) at €100 + 21% VAT each.',
  },
  {
    id: 'blk-contact-name',
    key: 'contactName',
    type: 'text',
    label: 'Contact Name',
    placeholder: 'Ada Lovelace',
    required: true,
  },
  {
    id: 'blk-email',
    key: 'email',
    type: 'email',
    label: 'Billing Email',
    placeholder: 'ada@example.com',
    required: true,
  },
  {
    id: 'blk-attendees',
    key: 'attendees',
    type: 'repeater',
    label: 'Attendees',
    required: true,
    children: [
      {
        id: 'att-name',
        key: 'name',
        type: 'text',
        label: 'Attendee Name',
        placeholder: 'Full name',
        required: true,
      },
      {
        id: 'att-dietary',
        key: 'dietary',
        type: 'select',
        label: 'Dietary Preference',
        options: ['None', 'Vegetarian', 'Vegan', 'Gluten-Free'],
      },
    ],
  },
  {
    id: 'blk-total',
    key: 'totalWithVat',
    type: 'computed',
    label: 'Total (incl. 21% VAT)',
    expression:
      '((values.attendees ? values.attendees.length : 0) * 100 * 1.21).toFixed(2)',
    placeholder: "€{{ values.totalWithVat || '0.00' }}",
  },
  {
    id: 'blk-need-invoice',
    key: 'needInvoice',
    type: 'checkbox',
    label: 'I need a company VAT invoice',
  },
  {
    id: 'blk-vat-number',
    key: 'vatNumber',
    type: 'text',
    label: 'Company VAT Number',
    placeholder: 'e.g. BE0123456789',
    required: true,
    visibleIf: 'values.needInvoice === true',
  },
];

export const SHOWCASE_CLIENT_SCRIPT = `const VAT_REGEX = /^[A-Z]{2}[0-9A-Z]{8,12}$/i;

function validateVat(form) {
  if (form.values.needInvoice === true) {
    const vat = String(form.values.vatNumber || '').trim();
    if (!VAT_REGEX.test(vat)) {
      form.setError(
        'vatNumber',
        'Invalid EU VAT format (expected e.g. BE0123456789)'
      );
      return false;
    }
  }
  form.setError('vatNumber', null);
  return true;
}

function onLoad(form) {
  if (!Array.isArray(form.values.attendees) || form.values.attendees.length === 0) {
    form.setValue('attendees', [{ name: '', dietary: 'None' }]);
  }
  console.log('[onLoad] Checkout initialized');
}

function onChange(fieldKey, value, form) {
  console.log('[onChange]', fieldKey, value);
  if (fieldKey === 'vatNumber' || fieldKey === 'needInvoice') {
    validateVat(form);
  }
}

function onBeforeSubmit(form) {
  const attendees = Array.isArray(form.values.attendees)
    ? form.values.attendees
    : [];
  const namedAttendees = attendees.filter(
    (entry) => entry && String(entry.name || '').trim().length > 0
  );

  if (namedAttendees.length === 0) {
    form.setError('attendees', 'Please add at least one attendee with a name.');
    console.warn('[onBeforeSubmit] Blocked: missing attendee name');
    return false;
  }
  form.setError('attendees', null);

  if (!validateVat(form)) {
    console.warn('[onBeforeSubmit] Blocked: invalid EU VAT number');
    return false;
  }

  console.log('[onBeforeSubmit] Ready to submit', namedAttendees.length, 'attendee(s)');
  return true;
}
`;

export const SHOWCASE_SERVER_SCRIPT = `function hash8(input) {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).toUpperCase().padStart(8, '0');
}

function onSubmit({ values, formMeta }) {
  const attendees = Array.isArray(values.attendees) ? values.attendees : [];
  const attendeeCount = attendees.length;
  const subtotal = Number((attendeeCount * 100).toFixed(2));
  const vatAmount = Number((subtotal * 0.21).toFixed(2));
  const total = Number((subtotal + vatAmount).toFixed(2));

  const seed =
    formMeta.slug +
    '|' +
    (values.email || '') +
    '|' +
    attendeeCount +
    '|' +
    (values.vatNumber || '');
  const referenceCode = 'SF-' + hash8(seed);

  console.log('[onSubmit] Confirmed booking', referenceCode, 'for', attendeeCount, 'attendee(s)');

  return {
    message: 'Registration confirmed!',
    referenceCode,
    attendeeCount,
    subtotal,
    vatAmount,
    total,
    vatIncluded: true,
    vatNumber: values.needInvoice
      ? String(values.vatNumber || '').trim().toUpperCase()
      : null,
    event: formMeta.title,
  };
}
`;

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
  return true;
}
