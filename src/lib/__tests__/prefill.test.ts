import { describe, expect, it } from 'vitest';
import { applyUrlPrefill } from '@/lib/prefill';
import type { Block } from '@/lib/types';

const TEST_BLOCKS: Block[] = [
  { id: 'b-h', key: 'heading', type: 'heading', label: 'Title' },
  { id: 'b-p', key: 'intro', type: 'paragraph', label: 'Intro' },
  { id: 'b-d', key: 'div', type: 'divider', label: '' },
  { id: 'b-name', key: 'name', type: 'text', label: 'Name', defaultValue: 'Anonymous' },
  { id: 'b-notes', key: 'notes', type: 'textarea', label: 'Notes' },
  { id: 'b-email', key: 'email', type: 'email', label: 'Email' },
  { id: 'b-date', key: 'startDate', type: 'date', label: 'Start Date' },
  {
    id: 'b-plan',
    key: 'plan',
    type: 'select',
    label: 'Plan',
    options: ['Starter', 'Growth', { label: 'Enterprise Plan', value: 'enterprise' }],
    defaultValue: 'Starter',
  },
  { id: 'b-seats', key: 'seats', type: 'number', label: 'Seats', defaultValue: '3' },
  { id: 'b-rating', key: 'impact', type: 'rating', label: 'Impact' },
  { id: 'b-annual', key: 'annual', type: 'checkbox', label: 'Annual' },
  { id: 'b-utm', key: 'utm_source', type: 'hidden', label: 'UTM', defaultValue: 'direct' },
  { id: 'b-comp', key: 'total', type: 'computed', label: 'Total', expression: '0' },
  { id: 'b-rep', key: 'items', type: 'repeater', label: 'Items', children: [] },
  { id: 'b-res', key: 'debug', type: 'text', label: 'Reserved Key' },
];

describe('applyUrlPrefill', () => {
  it('seeds defaultValue for hidden and input blocks when unset without mutating baseValues', () => {
    const baseValues: Record<string, unknown> = {
      name: '',
      plan: '',
      seats: '',
      utm_source: '',
    };

    const { values, prefilledKeys } = applyUrlPrefill(TEST_BLOCKS, baseValues, {});

    expect(values).toEqual({
      name: 'Anonymous',
      plan: 'Starter',
      seats: 3,
      utm_source: 'direct',
    });
    expect(prefilledKeys).toEqual([]);
    // Original object untouched
    expect(baseValues.utm_source).toBe('');
  });

  it('preserves existing non-empty baseValues over defaultValue when no URL param is given', () => {
    const { values, prefilledKeys } = applyUrlPrefill(
      TEST_BLOCKS,
      { name: 'Ada', utm_source: 'newsletter', seats: 10 },
      {}
    );

    expect(values.name).toBe('Ada');
    expect(values.utm_source).toBe('newsletter');
    expect(values.seats).toBe(10);
    expect(values.plan).toBe('Starter');
    expect(prefilledKeys).toEqual([]);
  });

  it('coerces all supported block types from URL query params and tracks prefilledKeys', () => {
    const { values, prefilledKeys } = applyUrlPrefill(
      TEST_BLOCKS,
      { annual: false },
      {
        name: 'Grace Hopper',
        notes: 'Line 1\nLine 2',
        email: ' grace@navy.mil ',
        startDate: '2026-06-15',
        plan: 'enterprise plan',
        seats: '12',
        impact: '4',
        annual: 'yes',
        utm_source: 'twitter',
      }
    );

    expect(values).toMatchObject({
      name: 'Grace Hopper',
      notes: 'Line 1\nLine 2',
      email: 'grace@navy.mil',
      startDate: '2026-06-15',
      plan: 'enterprise',
      seats: 12,
      impact: 4,
      annual: true,
      utm_source: 'twitter',
    });

    expect(prefilledKeys).toEqual([
      'name',
      'notes',
      'email',
      'startDate',
      'plan',
      'seats',
      'impact',
      'annual',
      'utm_source',
    ]);
  });

  it('coerces checkbox truthy and falsy tokens accurately and ignores invalid values', () => {
    for (const truthy of ['true', 'TRUE', '1', 'yes', 'Yes']) {
      const res = applyUrlPrefill(TEST_BLOCKS, {}, { annual: truthy });
      expect(res.values.annual).toBe(true);
      expect(res.prefilledKeys).toContain('annual');
    }

    for (const falsy of ['false', 'FALSE', '0', 'no', 'No']) {
      const res = applyUrlPrefill(TEST_BLOCKS, { annual: true }, { annual: falsy });
      expect(res.values.annual).toBe(false);
      expect(res.prefilledKeys).toContain('annual');
    }

    const invalid = applyUrlPrefill(TEST_BLOCKS, { annual: false }, { annual: 'maybe' });
    expect(invalid.values.annual).toBe(false);
    expect(invalid.prefilledKeys).not.toContain('annual');
  });

  it('ignores reserved params, unknown keys, non-input blocks, and invalid numeric/rating/select values', () => {
    const { values, prefilledKeys } = applyUrlPrefill(
      TEST_BLOCKS,
      { total: 100, items: [] },
      {
        debug: '1',
        preview: 'true',
        embed: '1',
        unknownKey: 'foo',
        heading: 'Hacked',
        total: '999',
        items: 'bad',
        seats: 'not-a-number',
        impact: '9',
        plan: 'NonExistentPlan',
      }
    );

    expect(values.debug).toBeUndefined();
    expect(values.preview).toBeUndefined();
    expect(values.embed).toBeUndefined();
    expect(values.unknownKey).toBeUndefined();
    expect(values.heading).toBeUndefined();
    expect(values.total).toBe(100);
    expect(values.items).toEqual([]);
    // Falls back to defaultValue since URL param was invalid
    expect(values.seats).toBe(3);
    expect(values.impact).toBeUndefined();
    expect(values.plan).toBe('Starter');
    expect(prefilledKeys).toEqual([]);
  });

  it('uses the first value when a query parameter is passed as an array', () => {
    const { values, prefilledKeys } = applyUrlPrefill(
      TEST_BLOCKS,
      {},
      {
        utm_source: ['linkedin', 'github'],
        seats: ['8', '20'],
      }
    );

    expect(values.utm_source).toBe('linkedin');
    expect(values.seats).toBe(8);
    expect(prefilledKeys).toEqual(['seats', 'utm_source']);
  });

  it('traverses section children and coerces combobox, radio, multiselect, slider, and scale blocks', () => {
    const proBlocks: Block[] = [
      {
        id: 'b-radio',
        key: 'tier',
        type: 'radio',
        label: 'Tier',
        options: [
          { label: 'Standard Pass', value: 'standard' },
          { label: 'VIP Pass', value: 'vip' },
        ],
        defaultValue: 'standard',
      },
      {
        id: 'b-combo',
        key: 'city',
        type: 'combobox',
        label: 'City',
        options: ['Brussels', 'Amsterdam'],
      },
      {
        id: 'b-multi',
        key: 'topics',
        type: 'multiselect',
        label: 'Topics',
        options: ['Engine', 'UI', 'SQLite'],
      },
      {
        id: 'b-slider',
        key: 'budget',
        type: 'slider',
        label: 'Budget',
        min: 10,
        max: 100,
        defaultValue: '25',
      },
      {
        id: 'b-scale',
        key: 'nps',
        type: 'scale',
        label: 'NPS',
        min: 0,
        max: 10,
      },
      {
        id: 'b-section',
        key: 'billingSection',
        type: 'section',
        label: 'Billing',
        collapsible: true,
        children: [
          {
            id: 'b-company',
            key: 'companyName',
            type: 'text',
            label: 'Company',
            defaultValue: 'DefaultCo',
          },
          {
            id: 'b-vat',
            key: 'vatNumber',
            type: 'text',
            label: 'VAT',
          },
        ],
      },
    ];

    const { values, prefilledKeys } = applyUrlPrefill(
      proBlocks,
      {},
      {
        tier: 'vip pass',
        city: 'Antwerp', // combobox allows arbitrary trimmed strings
        topics: 'engine, SQLite, unknownTopic',
        budget: '75',
        nps: '9',
        vatNumber: 'BE0123456789',
      }
    );

    expect(values).toMatchObject({
      tier: 'vip',
      city: 'Antwerp',
      topics: ['Engine', 'SQLite'],
      budget: 75,
      nps: 9,
      companyName: 'DefaultCo',
      vatNumber: 'BE0123456789',
    });
    expect(prefilledKeys).toEqual([
      'tier',
      'city',
      'topics',
      'budget',
      'nps',
      'vatNumber',
    ]);

    // Out-of-bounds slider and scale values are rejected cleanly
    const outOfRange = applyUrlPrefill(
      proBlocks,
      {},
      { budget: '500', nps: '15' }
    );
    expect(outOfRange.values.budget).toBe(25); // kept defaultValue
    expect(outOfRange.values.nps).toBeUndefined();
    expect(outOfRange.prefilledKeys).toEqual([]);
  });
});
