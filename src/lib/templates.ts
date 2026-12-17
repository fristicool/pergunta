import type { Block, FormInput, FormTheme } from './types';

export interface FormTemplate {
  id: string;
  name: string;
  category: string;
  description: string;
  icon: string;
  highlights: string[];
  form: Omit<FormInput, 'slug'> & { slugPrefix: string };
}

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
  {
    id: 'blk-utm-source',
    key: 'utm_source',
    type: 'hidden',
    label: 'UTM Source',
    defaultValue: 'direct',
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

export const SHOWCASE_THEME: FormTheme = {
  icon: '🎟️',
  accentColor: '#191919',
  submitLabel: 'Complete registration',
};

const SAAS_QUOTE_BLOCKS: Block[] = [
  {
    id: 'blk-saas-heading',
    key: 'heading',
    type: 'heading',
    label: 'SaaS Pricing Quote Calculator',
  },
  {
    id: 'blk-saas-intro',
    key: 'intro',
    type: 'paragraph',
    label:
      'Configure your workspace plan and seat count. Selecting annual billing applies an instant 20% discount to your {{ values.plan || "Growth" }} quote.',
  },
  {
    id: 'blk-saas-company',
    key: 'companyName',
    type: 'text',
    label: 'Company Name',
    placeholder: 'Acme Corp',
    required: true,
  },
  {
    id: 'blk-saas-email',
    key: 'workEmail',
    type: 'email',
    label: 'Work Email',
    placeholder: 'finance@acme.com',
    required: true,
  },
  {
    id: 'blk-saas-divider',
    key: 'divider_pricing',
    type: 'divider',
    label: 'Plan Configuration',
  },
  {
    id: 'blk-saas-plan',
    key: 'plan',
    type: 'select',
    label: 'Plan Tier',
    options: ['Starter', 'Growth', 'Enterprise'],
    defaultValue: 'Growth',
    required: true,
  },
  {
    id: 'blk-saas-seats',
    key: 'seats',
    type: 'number',
    label: 'Team Seats',
    placeholder: '5',
    defaultValue: '5',
    required: true,
  },
  {
    id: 'blk-saas-annual',
    key: 'annualBilling',
    type: 'checkbox',
    label: 'Annual billing (save 20%)',
  },
  {
    id: 'blk-saas-monthly-total',
    key: 'monthlyTotal',
    type: 'computed',
    label: 'Estimated Monthly Total',
    expression:
      "((values.plan === 'Enterprise' ? 149 : values.plan === 'Growth' ? 69 : 29) * Math.max(1, Number(values.seats || 0)) * (values.annualBilling ? 0.8 : 1)).toFixed(2)",
    placeholder: "${{ values.monthlyTotal || '0.00' }} / month",
  },
  {
    id: 'blk-saas-annual-total',
    key: 'annualTotal',
    type: 'computed',
    label: 'Estimated Annual Total',
    expression: '(Number(values.monthlyTotal || 0) * 12).toFixed(2)',
    placeholder: "${{ values.annualTotal || '0.00' }} / year",
  },
  {
    id: 'blk-saas-enterprise-notes',
    key: 'enterpriseNotes',
    type: 'textarea',
    label: 'Custom Enterprise Requirements',
    placeholder: 'SSO / SAML, custom SLA, data residency, security review...',
    visibleIf: "values.plan === 'Enterprise'",
  },
];

const SAAS_QUOTE_CLIENT_SCRIPT = `const TIER_RATES = {
  Starter: 29,
  Growth: 69,
  Enterprise: 149,
};

function validateSeats(form) {
  const seats = Number(form.values.seats);
  if (!Number.isFinite(seats) || seats < 1) {
    form.setError('seats', 'Please enter at least 1 seat.');
    return false;
  }
  form.setError('seats', null);
  return true;
}

function onLoad(form) {
  if (!form.values.plan) {
    form.setValue('plan', 'Growth');
  }
  if (!form.values.seats) {
    form.setValue('seats', 5);
  }
  console.log('[onLoad] SaaS quote initialized', form.values.plan);
}

function onChange(fieldKey, value, form) {
  const plan = String(form.values.plan || 'Starter');
  const rate = TIER_RATES[plan] || 29;
  const billing = form.values.annualBilling ? 'annual (-20%)' : 'monthly';
  console.log('[onChange] Quote tier:', plan, '$' + rate + '/seat', billing);
  if (fieldKey === 'seats') {
    validateSeats(form);
  }
}

function onBeforeSubmit(form) {
  if (!validateSeats(form)) {
    console.warn('[onBeforeSubmit] Blocked: invalid seat count');
    return false;
  }
  return true;
}
`;

const SAAS_QUOTE_SERVER_SCRIPT = `function hash8(input) {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).toUpperCase().padStart(8, '0');
}

function onSubmit({ values, formMeta }) {
  const plan = String(values.plan || 'Starter');
  const unitPrice = plan === 'Enterprise' ? 149 : plan === 'Growth' ? 69 : 29;
  const seats = Math.max(1, Number(values.seats || 1));
  const annualBilling = values.annualBilling === true;
  const discountPercent = annualBilling ? 20 : 0;
  const monthlyTotal = Number(
    (unitPrice * seats * (annualBilling ? 0.8 : 1)).toFixed(2)
  );
  const annualTotal = Number((monthlyTotal * 12).toFixed(2));

  const seed =
    formMeta.slug +
    '|' +
    (values.workEmail || '') +
    '|' +
    plan +
    '|' +
    seats +
    '|' +
    String(annualBilling);
  const quoteReference = 'QT-' + hash8(seed);

  console.log('[onSubmit] Generated quote', quoteReference, plan, seats);

  return {
    message: 'Your custom pricing quote is ready.',
    quoteReference,
    plan,
    seats,
    unitPrice,
    annualBilling,
    discountPercent,
    monthlyTotal,
    annualTotal,
    enterpriseNotes:
      plan === 'Enterprise' ? String(values.enterpriseNotes || '').trim() : null,
  };
}
`;

const BUG_TRIAGE_BLOCKS: Block[] = [
  {
    id: 'blk-bug-heading',
    key: 'heading',
    type: 'heading',
    label: 'Bug Report & Triage Intake',
  },
  {
    id: 'blk-bug-intro',
    key: 'intro',
    type: 'paragraph',
    label:
      'Report an issue to engineering. High-impact reports (4–5) are automatically flagged for expedited triage.',
  },
  {
    id: 'blk-bug-title',
    key: 'title',
    type: 'text',
    label: 'Issue Title',
    placeholder: 'Short, specific summary of the bug',
    required: true,
  },
  {
    id: 'blk-bug-steps',
    key: 'steps',
    type: 'textarea',
    label: 'Steps to Reproduce',
    placeholder: '1. Navigate to...\n2. Click...\n3. Observe...',
    required: true,
  },
  {
    id: 'blk-bug-impact',
    key: 'impact',
    type: 'rating',
    label: 'User Impact (1 = Minor, 5 = Blocker)',
    required: true,
  },
  {
    id: 'blk-bug-priority',
    key: 'priority',
    type: 'computed',
    label: 'Computed Triage Priority',
    expression:
      "Number(values.impact || 0) >= 5 ? 'P0 — Critical (2h SLA)' : Number(values.impact || 0) >= 4 ? 'P1 — High (8h SLA)' : Number(values.impact || 0) >= 3 ? 'P2 — Normal (24h SLA)' : Number(values.impact || 0) >= 1 ? 'P3 — Low (72h SLA)' : 'Select impact rating'",
    placeholder: "{{ values.priority || 'Select impact rating' }}",
  },
  {
    id: 'blk-bug-first-observed',
    key: 'firstObserved',
    type: 'date',
    label: 'First Observed Date',
  },
  {
    id: 'blk-bug-app-version',
    key: 'appVersion',
    type: 'hidden',
    label: 'App Version',
    defaultValue: '1.0.0',
  },
  {
    id: 'blk-bug-source',
    key: 'source',
    type: 'hidden',
    label: 'Report Source',
    defaultValue: 'web',
  },
];

const BUG_TRIAGE_CLIENT_SCRIPT = `function onLoad(form) {
  console.log(
    '[onLoad] Bug triage intake ready (appVersion=' +
      (form.values.appVersion || 'unknown') +
      ', source=' +
      (form.values.source || 'web') +
      ')'
  );
}

function onChange(fieldKey, value, form) {
  if (fieldKey === 'impact') {
    const rating = Number(value || 0);
    if (rating >= 4) {
      const label = rating >= 5 ? 'P0 Critical' : 'P1 High';
      console.warn(
        '[onChange] High-priority bug flagged (' +
          label +
          ', impact=' +
          rating +
          '/5): immediate triage alert enabled.'
      );
    } else if (rating > 0) {
      console.log('[onChange] Standard triage impact recorded:', rating);
    }
  }
}

function onBeforeSubmit(form) {
  const impact = Number(form.values.impact || 0);
  if (!Number.isFinite(impact) || impact < 1 || impact > 5) {
    form.setError('impact', 'Please select an impact rating between 1 and 5.');
    return false;
  }
  form.setError('impact', null);
  return true;
}
`;

const BUG_TRIAGE_SERVER_SCRIPT = `function hash8(input) {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).toUpperCase().padStart(8, '0');
}

function onSubmit({ values, formMeta }) {
  const title = String(values.title || '').trim();
  const impact = Math.min(5, Math.max(1, Math.round(Number(values.impact || 1))));

  let priority = 'P3';
  let sla = '72 hours';
  if (impact >= 5) {
    priority = 'P0';
    sla = '2 hours';
  } else if (impact === 4) {
    priority = 'P1';
    sla = '8 hours';
  } else if (impact === 3) {
    priority = 'P2';
    sla = '24 hours';
  }

  const seed =
    formMeta.slug +
    '|' +
    title +
    '|' +
    impact +
    '|' +
    (values.appVersion || '') +
    '|' +
    (values.firstObserved || '');
  const triageId = 'BUG-' + hash8(seed);

  console.log('[onSubmit] Triaged', triageId, priority, 'SLA:', sla);

  return {
    message: 'Bug report triaged and queued for engineering.',
    triageId,
    priority,
    sla,
    impact,
    title,
    firstObserved: values.firstObserved || null,
    appVersion: values.appVersion || '1.0.0',
    source: values.source || 'web',
  };
}
`;

const ADDRESS_LOOKUP_BLOCKS: Block[] = [
  {
    id: 'blk-addr-heading',
    key: 'heading',
    type: 'heading',
    label: 'Live Address & API Lookup',
  },
  {
    id: 'blk-addr-intro',
    key: 'intro',
    type: 'paragraph',
    label:
      'Select a country and enter a postal code (try 90210 for US or 1000 for Belgium) to auto-fill city and state via a sandboxed server action.',
  },
  {
    id: 'blk-addr-country',
    key: 'country',
    type: 'select',
    label: 'Country',
    options: [],
    defaultValue: 'us',
    required: true,
  },
  {
    id: 'blk-addr-postal',
    key: 'postalCode',
    type: 'text',
    label: 'Postal Code',
    placeholder: 'e.g. 90210 or 1000',
    required: true,
  },
  {
    id: 'blk-addr-city',
    key: 'city',
    type: 'text',
    label: 'City',
    placeholder: 'Auto-filled from postal code',
    required: true,
  },
  {
    id: 'blk-addr-state',
    key: 'state',
    type: 'text',
    label: 'State / Region',
    placeholder: 'Auto-filled from postal code',
  },
  {
    id: 'blk-addr-street',
    key: 'street',
    type: 'text',
    label: 'Street Address',
    placeholder: '123 Rodeo Drive',
    required: true,
  },
  {
    id: 'blk-addr-notes',
    key: 'notes',
    type: 'textarea',
    label: 'Delivery Notes',
    placeholder: 'Apartment, gate code, or special instructions...',
  },
];

const ADDRESS_LOOKUP_CLIENT_SCRIPT = `async function onLoad(form) {
  form.setLoading('country', true);
  try {
    const countries = await form.callAction('loadCountries');
    if (Array.isArray(countries) && countries.length > 0) {
      form.setOptions('country', countries);
      if (!form.values.country) {
        form.setValue('country', countries[0].value || 'us');
      }
    }
    form.setHint('postalCode', 'Enter a postal code to auto-fill city and state.');
    console.log('[onLoad] Loaded', Array.isArray(countries) ? countries.length : 0, 'countries');
  } catch (err) {
    console.warn('[onLoad] Failed to load countries:', err && err.message ? err.message : err);
    form.toast('Could not load country list', 'warning');
  } finally {
    form.setLoading('country', false);
  }
}

async function onChange(fieldKey, value, form) {
  if (fieldKey !== 'postalCode' && fieldKey !== 'country') {
    return;
  }

  const postalCode = String(form.values.postalCode || '').trim();
  const country = String(form.values.country || 'us').trim().toLowerCase();

  if (postalCode.length < 4) {
    form.setError('postalCode', null);
    form.setHint('postalCode', 'Enter at least 4 characters to look up your address.');
    return;
  }

  form.setLoading('postalCode', true);
  form.setError('postalCode', null);
  form.setHint('postalCode', 'Looking up ' + postalCode + ' (' + country.toUpperCase() + ')...');

  try {
    const match = await form.callAction('lookupPostalCode', {
      postalCode,
      country,
    });
    if (match && match.city) {
      form.setValue('city', match.city);
    }
    if (match && typeof match.state === 'string') {
      form.setValue('state', match.state);
    }
    const summary = [match && match.city, match && match.state]
      .filter(Boolean)
      .join(', ');
    form.setHint('postalCode', summary ? 'Verified: ' + summary : 'Postal code verified');
    if (summary) {
      form.toast('Matched ' + summary, 'success');
    }
    console.log('[onChange] Postal lookup matched:', summary);
  } catch (err) {
    const msg = err && err.message ? err.message : 'Postal code lookup failed';
    form.setHint('postalCode', null);
    form.setError('postalCode', msg);
    form.toast(msg, 'warning');
  } finally {
    form.setLoading('postalCode', false);
  }
}

function onBeforeSubmit(form) {
  const postalCode = String(form.values.postalCode || '').trim();
  const city = String(form.values.city || '').trim();
  const street = String(form.values.street || '').trim();

  let valid = true;
  if (!postalCode) {
    form.setError('postalCode', 'Postal code is required.');
    valid = false;
  }
  if (!city) {
    form.setError('city', 'City is required.');
    valid = false;
  }
  if (!street) {
    form.setError('street', 'Street address is required.');
    valid = false;
  }
  return valid;
}
`;

const ADDRESS_LOOKUP_SERVER_SCRIPT = `function hash8(input) {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).toUpperCase().padStart(8, '0');
}

const SUPPORTED_COUNTRIES = [
  { label: 'United States', value: 'us' },
  { label: 'Belgium', value: 'be' },
  { label: 'Netherlands', value: 'nl' },
  { label: 'France', value: 'fr' },
  { label: 'Germany', value: 'de' },
  { label: 'United Kingdom', value: 'gb' },
  { label: 'Canada', value: 'ca' },
];

const actions = {
  async loadCountries(_params, ctx) {
    console.log('[action:loadCountries] Serving countries for', ctx.formMeta.slug);
    return SUPPORTED_COUNTRIES;
  },

  async lookupPostalCode({ postalCode, country }, ctx) {
    const code = String(postalCode || '').trim();
    const cc = String(country || 'us').trim().toLowerCase();
    if (!code) {
      throw new Error('Please enter a postal code.');
    }

    const url =
      'https://api.zippopotam.us/' +
      encodeURIComponent(cc) +
      '/' +
      encodeURIComponent(code);

    console.log('[action:lookupPostalCode] Fetching', url);
    const response = await ctx.fetch(url);
    if (!response.ok) {
      throw new Error(
        'Postal code "' + code + '" was not found for ' + cc.toUpperCase()
      );
    }

    const data = await response.json();
    const place =
      Array.isArray(data.places) && data.places.length > 0
        ? data.places[0]
        : null;

    return {
      postalCode: data['post code'] || code,
      country: data.country || cc.toUpperCase(),
      countryCode: cc,
      city: place ? place['place name'] || '' : '',
      state: place ? place.state || '' : '',
    };
  },
};

function onSubmit({ values, formMeta }) {
  const country = String(values.country || 'us').trim().toLowerCase();
  const postalCode = String(values.postalCode || '').trim();
  const city = String(values.city || '').trim();
  const state = String(values.state || '').trim();
  const street = String(values.street || '').trim();
  const notes = String(values.notes || '').trim();

  const seed =
    formMeta.slug +
    '|' +
    country +
    '|' +
    postalCode +
    '|' +
    city +
    '|' +
    street;
  const confirmationCode = 'ADDR-' + hash8(seed);

  console.log('[onSubmit] Confirmed address', confirmationCode, city, postalCode);

  return {
    message: 'Address verified and saved!',
    confirmationCode,
    country: country.toUpperCase(),
    postalCode,
    city,
    state: state || null,
    street,
    notes: notes || null,
    form: formMeta.title,
  };
}
`;

const PRO_WORKSHOP_BLOCKS: Block[] = [
  {
    id: 'blk-wk-heading',
    key: 'heading',
    type: 'heading',
    label: 'Pro Workshop Registration',
  },
  {
    id: 'blk-wk-banner',
    key: 'inventoryBanner',
    type: 'callout',
    label:
      "Live cohort availability: {{ values.seatsLeft ?? '...' }} seats remaining. Pricing updates dynamically as you configure your pass.",
    calloutTone: 'info',
    calloutIcon: '⚡',
  },
  {
    id: 'blk-wk-seats-left',
    key: 'seatsLeft',
    type: 'hidden',
    label: 'Seats Left',
    defaultValue: '12',
  },
  {
    id: 'blk-wk-first-name',
    key: 'firstName',
    type: 'text',
    label: 'First Name',
    placeholder: 'Ada',
    required: true,
    rowId: 'row-name',
  },
  {
    id: 'blk-wk-last-name',
    key: 'lastName',
    type: 'text',
    label: 'Last Name',
    placeholder: 'Lovelace',
    required: true,
    rowId: 'row-name',
  },
  {
    id: 'blk-wk-email',
    key: 'email',
    type: 'email',
    label: 'Work Email',
    placeholder: 'ada@example.com',
    required: true,
  },
  {
    id: 'blk-wk-tier',
    key: 'ticketTier',
    type: 'radio',
    label: 'Ticket Tier',
    options: [
      { label: 'Standard Pass (€199 / seat)', value: 'standard' },
      { label: 'VIP Workshop Pass (€349 / seat)', value: 'vip' },
    ],
    defaultValue: 'standard',
    required: true,
  },
  {
    id: 'blk-wk-seats',
    key: 'seats',
    type: 'slider',
    label: 'Seats to Reserve',
    min: 1,
    max: 5,
    step: 1,
    minLabel: '1 seat',
    maxLabel: '5 seats',
    defaultValue: '1',
    required: true,
  },
  {
    id: 'blk-wk-total',
    key: 'orderTotal',
    type: 'computed',
    label: 'Estimated Workshop Total',
    prefix: '€',
    expression:
      "((values.ticketTier === 'vip' ? 349 : 199) * Math.max(1, Number(values.seats || 1))).toFixed(2)",
    placeholder: "€{{ values.orderTotal || '199.00' }}",
  },
  {
    id: 'blk-wk-page2',
    key: 'step_details_waiver',
    type: 'page_break',
    label: 'Step 2: Details & Waiver',
  },
  {
    id: 'blk-wk-need-billing',
    key: 'needCompanyBilling',
    type: 'checkbox',
    label: 'I need a company VAT invoice',
  },
  {
    id: 'blk-wk-billing-section',
    key: 'billingSection',
    type: 'section',
    label: 'Company Billing Details',
    collapsible: true,
    defaultCollapsed: false,
    visibleIf: 'values.needCompanyBilling === true',
    children: [
      {
        id: 'blk-wk-company',
        key: 'companyName',
        type: 'text',
        label: 'Company Name',
        placeholder: 'Analytical Engines Ltd.',
        required: true,
      },
      {
        id: 'blk-wk-vat',
        key: 'vatNumber',
        type: 'text',
        label: 'EU VAT Number',
        placeholder: 'e.g. BE0123456789',
        required: true,
      },
    ],
  },
  {
    id: 'blk-wk-scale',
    key: 'experienceScore',
    type: 'scale',
    label: 'Prior Scripting & Automation Experience (0–10)',
    min: 0,
    max: 10,
    minLabel: 'Newcomer',
    maxLabel: 'Expert',
    defaultValue: '7',
  },
  {
    id: 'blk-wk-signature',
    key: 'waiverSignature',
    type: 'signature',
    label: 'Workshop Participation Waiver Signature',
    required: true,
  },
  {
    id: 'blk-wk-summary',
    key: 'reservationSummary',
    type: 'markdown',
    label: [
      '### Reservation Summary',
      '',
      '| Field | Value |',
      '| --- | --- |',
      '| Attendee | **{{ values.firstName || "Guest" }} {{ values.lastName || "" }}** |',
      '| Ticket Tier | `{{ values.ticketTier || "standard" }}` |',
      '| Seats | {{ values.seats || 1 }} of {{ values.seatsLeft ?? 12 }} left |',
      '| Estimated Total | **€{{ values.orderTotal || "199.00" }}** |',
    ].join('\n'),
  },
];

const PRO_WORKSHOP_CLIENT_SCRIPT = `const VAT_REGEX = /^[A-Z]{2}[0-9A-Z]{8,12}$/i;
const EMAIL_REGEX = /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/;

function onLoad(form) {
  if (!form.values.ticketTier) {
    form.setValue('ticketTier', 'standard');
  }
  if (!form.values.seats) {
    form.setValue('seats', 1);
  }
  console.log('[onLoad] Pro Workshop wizard ready, seatsLeft=', form.values.seatsLeft);
}

function onBlur(fieldKey, value, form) {
  if (fieldKey === 'email') {
    const trimmed = String(value || '').trim();
    if (trimmed && !EMAIL_REGEX.test(trimmed)) {
      form.setError('email', 'Please enter a valid work email address.');
    } else {
      form.setError('email', null);
    }
  }
  if (fieldKey === 'vatNumber' && form.values.needCompanyBilling === true) {
    const vat = String(value || '').trim();
    if (!VAT_REGEX.test(vat)) {
      form.setError('vatNumber', 'Invalid EU VAT format (e.g. BE0123456789)');
    } else {
      form.setError('vatNumber', null);
    }
  }
}

function onStepChange(fromStep, toStep, form) {
  if (toStep <= fromStep) return true;

  const first = String(form.values.firstName || '').trim();
  const last = String(form.values.lastName || '').trim();
  const email = String(form.values.email || '').trim();
  const seats = Math.max(1, Number(form.values.seats || 1));
  const seatsLeft = Number(form.values.seatsLeft ?? 12);

  if (!first) {
    form.setError('firstName', 'First name is required.');
    form.focus('firstName');
    return false;
  }
  form.setError('firstName', null);

  if (!last) {
    form.setError('lastName', 'Last name is required.');
    form.focus('lastName');
    return false;
  }
  form.setError('lastName', null);

  if (!EMAIL_REGEX.test(email)) {
    form.setError('email', 'Enter a valid email to proceed.');
    form.focus('email');
    return false;
  }
  form.setError('email', null);

  if (Number.isFinite(seatsLeft) && seats > seatsLeft) {
    form.setError('seats', 'Only ' + seatsLeft + ' seat(s) remaining.');
    form.toast('Requested seats exceed live inventory', 'warning');
    return false;
  }
  form.setError('seats', null);
  return true;
}

function onBeforeSubmit(form) {
  if (form.values.needCompanyBilling === true) {
    const company = String(form.values.companyName || '').trim();
    const vat = String(form.values.vatNumber || '').trim();
    if (!company) {
      form.setError('companyName', 'Company name is required for billing.');
      form.focus('companyName');
      return false;
    }
    if (!VAT_REGEX.test(vat)) {
      form.setError('vatNumber', 'Invalid EU VAT format (e.g. BE0123456789)');
      form.focus('vatNumber');
      return false;
    }
    form.setError('companyName', null);
    form.setError('vatNumber', null);
  }

  if (!String(form.values.waiverSignature || '').trim()) {
    form.setError('waiverSignature', 'Please sign the participation waiver.');
    form.scrollTo('waiverSignature');
    return false;
  }
  form.setError('waiverSignature', null);
  return true;
}
`;

const PRO_WORKSHOP_SERVER_SCRIPT = `async function onBeforeLoad({ formMeta, ctx }) {
  const stored = await ctx.kv.get('seats_left');
  const seatsLeft = typeof stored === 'number' ? stored : 12;
  console.log('[onBeforeLoad]', formMeta.slug, 'seats_left=', seatsLeft);

  return {
    initialValues: {
      seatsLeft,
    },
    fieldOverrides:
      seatsLeft <= 0
        ? { seats: { disabled: true, hint: 'Sold out — join the waitlist!' } }
        : {},
    meta: {
      seatsLeft,
    },
  };
}

async function onSubmit({ values, formMeta, ctx }) {
  const tier = values.ticketTier === 'vip' ? 'vip' : 'standard';
  const unitPrice = tier === 'vip' ? 349 : 199;
  const seats = Math.max(1, Math.min(5, Math.round(Number(values.seats || 1))));

  const storedLeft = await ctx.kv.get('seats_left');
  const currentLeft = typeof storedLeft === 'number' ? storedLeft : 12;
  if (seats > currentLeft) {
    throw new Error('Only ' + currentLeft + ' seat(s) remaining in this cohort.');
  }

  const seatsRemaining = currentLeft - seats;
  await ctx.kv.set('seats_left', seatsRemaining);
  const seq = await ctx.kv.incr('invoice_seq', 1);
  const invoiceNumber = 'INV-2026-' + String(seq).padStart(4, '0');
  const total = Number((unitPrice * seats).toFixed(2));

  console.log(
    '[onSubmit] Reserved',
    seats,
    tier,
    'seat(s) ->',
    invoiceNumber,
    'remaining=',
    seatsRemaining
  );

  return {
    message: 'Workshop seats reserved!',
    invoiceNumber,
    attendee: [values.firstName, values.lastName].filter(Boolean).join(' '),
    email: values.email || null,
    ticketTier: tier,
    seatsReserved: seats,
    seatsRemaining,
    total,
    companyBilling: values.needCompanyBilling === true
      ? {
          companyName: String(values.companyName || '').trim(),
          vatNumber: String(values.vatNumber || '').trim().toUpperCase(),
        }
      : null,
    experienceScore: Number(values.experienceScore ?? 0),
    form: formMeta.title,
  };
}
`;

export const FORM_TEMPLATES: FormTemplate[] = [
  {
    id: 'blank',
    name: 'Blank Form',
    category: 'Starter',
    description:
      'A clean document canvas with a heading and short text field, ready for slash commands and custom scripts.',
    icon: '📄',
    highlights: ['Clean document canvas', 'Empty hooks ready for code'],
    form: {
      slugPrefix: 'untitled-form',
      title: 'Untitled Form',
      description: '',
      blocks: [
        {
          id: 'blk-heading',
          key: 'heading',
          type: 'heading',
          label: 'Untitled Form',
        },
        {
          id: 'blk-name',
          key: 'name',
          type: 'text',
          label: 'Your Name',
          placeholder: 'Type your answer...',
          required: true,
        },
      ],
      clientScript: '',
      serverScript: '',
      theme: {
        accentColor: '#191919',
        submitLabel: 'Submit',
      },
    },
  },
  {
    id: 'event-ticket-vat',
    name: 'Event Ticket & VAT Checkout',
    category: 'Commerce',
    description:
      'Repeatable attendee list with live 21% VAT calculation, conditional EU VAT validation, URL UTM tracking, and booking references.',
    icon: '🎟️',
    highlights: [
      'Repeater + live computed VAT',
      'Conditional EU VAT validation',
      'Hidden UTM prefill + SF-ref ID',
    ],
    form: {
      slugPrefix: 'event-ticket-vat-checkout',
      title: 'Event Ticket & VAT Checkout',
      description:
        'Register attendees for ScriptForm Conf 2026 with live computed VAT, repeatable attendee rows, conditional VAT validation, and deterministic booking confirmation.',
      blocks: SHOWCASE_BLOCKS,
      clientScript: SHOWCASE_CLIENT_SCRIPT,
      serverScript: SHOWCASE_SERVER_SCRIPT,
      theme: {
        cover: 'preset:sand',
        icon: '🎟️',
        accentColor: '#191919',
        submitLabel: 'Complete registration',
      },
    },
  },
  {
    id: 'saas-quote',
    name: 'SaaS Pricing Quote Calculator',
    category: 'Sales',
    description:
      'Interactive seat & plan estimator with live 20% annual billing discount, conditional enterprise notes, and deterministic quote IDs.',
    icon: '💼',
    highlights: [
      'Live monthly & annual formulas',
      'Conditional Enterprise notes',
      'Deterministic QT-XXXXXXXX ID',
    ],
    form: {
      slugPrefix: 'saas-pricing-quote',
      title: 'SaaS Pricing Quote Calculator',
      description:
        'Estimate monthly and annual workspace pricing with live discount formulas and instant quote generation.',
      blocks: SAAS_QUOTE_BLOCKS,
      clientScript: SAAS_QUOTE_CLIENT_SCRIPT,
      serverScript: SAAS_QUOTE_SERVER_SCRIPT,
      theme: {
        cover: 'preset:sky',
        icon: '💼',
        accentColor: '#0070D7',
        submitLabel: 'Request quote',
      },
    },
  },
  {
    id: 'bug-triage',
    name: 'Bug Report & Triage Intake',
    category: 'Engineering',
    description:
      'Structured bug report with 1–5 impact rating, date picker, hidden app metadata for URL prefill, and automated SLA assignment.',
    icon: '🐞',
    highlights: [
      '1–5 impact rating + priority',
      'Hidden appVersion & source prefill',
      'Deterministic BUG-XXXXXXXX & SLA',
    ],
    form: {
      slugPrefix: 'bug-report-triage',
      title: 'Bug Report & Triage Intake',
      description:
        'Collect reproducible bug reports with automated priority warnings, URL-prefilled environment metadata, and instant triage SLAs.',
      blocks: BUG_TRIAGE_BLOCKS,
      clientScript: BUG_TRIAGE_CLIENT_SCRIPT,
      serverScript: BUG_TRIAGE_SERVER_SCRIPT,
      theme: {
        cover: 'preset:rose',
        icon: '🐞',
        accentColor: '#BE185D',
        submitLabel: 'Submit bug report',
      },
    },
  },
  {
    id: 'address-lookup',
    name: 'Live Address & API Lookup',
    category: 'Developer',
    description:
      'Dynamic country loading on mount and live postal code lookup via form.callAction() through the server allowlisted ctx.fetch sandbox.',
    icon: '📍',
    highlights: [
      'onLoad dynamic options via callAction',
      'Live Zippopotam.us postal lookup',
      'Deterministic ADDR-XXXXXXXX confirmation',
    ],
    form: {
      slugPrefix: 'live-address-lookup',
      title: 'Live Address & API Lookup',
      description:
        'Look up city and state in real time from a postal code using Named Server Actions and allowlisted ctx.fetch.',
      blocks: ADDRESS_LOOKUP_BLOCKS,
      clientScript: ADDRESS_LOOKUP_CLIENT_SCRIPT,
      serverScript: ADDRESS_LOOKUP_SERVER_SCRIPT,
      scriptConfig: {
        allowedDomains: ['api.zippopotam.us'],
        secrets: {},
      },
      theme: {
        cover: 'preset:sage',
        icon: '📍',
        accentColor: '#0F766E',
        submitLabel: 'Confirm address',
      },
    },
  },
  {
    id: 'pro-workshop-checkout',
    name: 'Pro Workshop Wizard (KV + Multi-Step)',
    category: 'Pro',
    description:
      'Multi-step workshop wizard featuring 2-column rows, SSR onBeforeLoad live KV inventory, collapsible billing section, slider, scale, signature pad, and atomic sequential invoices.',
    icon: '⚡',
    highlights: [
      'SSR onBeforeLoad + persistent KV seats',
      'Multi-step wizard + 2-column row + collapsible section',
      'Radio cards, slider, scale, signature & markdown summary',
    ],
    form: {
      slugPrefix: 'pro-workshop-wizard',
      title: 'Pro Workshop Wizard (KV + Multi-Step)',
      description:
        'Reserve workshop seats with live KV inventory hydration, multi-step validation, collapsible billing section, waiver signature, and sequential INV-2026 invoice numbers.',
      blocks: PRO_WORKSHOP_BLOCKS,
      clientScript: PRO_WORKSHOP_CLIENT_SCRIPT,
      serverScript: PRO_WORKSHOP_SERVER_SCRIPT,
      theme: {
        layout: 'doc',
        font: 'sans',
        accentColor: '#191919',
        submitLabel: 'Reserve seats',
      },
    },
  },
];

export function getTemplateById(id: string): FormTemplate | undefined {
  return FORM_TEMPLATES.find((template) => template.id === id);
}
