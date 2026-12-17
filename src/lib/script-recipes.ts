export interface ScriptRecipe {
  id: string;
  mode: 'client' | 'server';
  title: string;
  description: string;
  code: string;
}

export const SCRIPT_RECIPES: ScriptRecipe[] = [
  {
    id: 'client-eu-vat-validator',
    mode: 'client',
    title: 'EU VAT validator',
    description:
      'Validate EU VAT numbers live on change and block submit when an invoice is requested with an invalid format.',
    code: `const VAT_REGEX = /^[A-Z]{2}[0-9A-Z]{8,12}$/i;

function validateVat(form) {
  if (form.values.needInvoice === true) {
    const vat = String(form.values.vatNumber || '').trim();
    if (!VAT_REGEX.test(vat)) {
      form.setError('vatNumber', 'Invalid EU VAT format (e.g. BE0123456789)');
      return false;
    }
  }
  form.setError('vatNumber', null);
  return true;
}

function onChange(fieldKey, value, form) {
  if (fieldKey === 'vatNumber' || fieldKey === 'needInvoice') {
    validateVat(form);
  }
}

function onBeforeSubmit(form) {
  return validateVat(form);
}`,
  },
  {
    id: 'client-coupon-hint-toast',
    mode: 'client',
    title: 'Coupon code + hint + toast',
    description:
      'Apply promo codes dynamically, show an inline savings hint, and fire a confirmation toast.',
    code: `const COUPONS = {
  WELCOME10: 10,
  EARLYBIRD20: 20,
  VIP30: 30,
};

function onChange(fieldKey, value, form) {
  if (fieldKey !== 'couponCode') return;
  const code = String(value || '').trim().toUpperCase();
  if (!code) {
    form.setHint('couponCode', null);
    form.setError('couponCode', null);
    return;
  }
  const discount = COUPONS[code];
  if (discount) {
    form.setError('couponCode', null);
    form.setHint('couponCode', discount + '% discount applied!');
    form.toast('Promo code ' + code + ' applied (' + discount + '% off)', 'success');
  } else {
    form.setHint('couponCode', null);
    form.setError('couponCode', 'Unknown promo code');
    form.toast('Promo code "' + code + '" was not recognized', 'warning');
  }
}`,
  },
  {
    id: 'client-dependent-dropdown',
    mode: 'client',
    title: 'Dependent dropdown (setOptions)',
    description:
      'Cascade a secondary select field based on the selected country or category.',
    code: `const CITIES_BY_COUNTRY = {
  Belgium: ['Brussels', 'Antwerp', 'Ghent', 'Leuven'],
  Netherlands: ['Amsterdam', 'Rotterdam', 'Utrecht'],
  France: ['Paris', 'Lyon', 'Marseille'],
};

function onChange(fieldKey, value, form) {
  if (fieldKey === 'country') {
    const cities = CITIES_BY_COUNTRY[String(value)] || [];
    form.setOptions('city', cities);
    form.setValue('city', cities[0] || '');
    form.setDisabled('city', cities.length === 0);
  }
}`,
  },
  {
    id: 'client-dynamic-hidden-required',
    mode: 'client',
    title: 'Dynamic setHidden & setRequired',
    description:
      'Show/hide company billing fields and toggle their required state dynamically from a checkbox.',
    code: `function syncInvoiceFields(form) {
  const needsInvoice = form.values.needInvoice === true;
  form.setHidden('vatNumber', !needsInvoice);
  form.setRequired('vatNumber', needsInvoice);
  if (!needsInvoice) {
    form.setError('vatNumber', null);
  }
}

function onLoad(form) {
  syncInvoiceFields(form);
}

function onChange(fieldKey, value, form) {
  if (fieldKey === 'needInvoice') {
    syncInvoiceFields(form);
  }
}`,
  },
  {
    id: 'client-async-loading-lookup',
    mode: 'client',
    title: 'Async loading lookup (sleep + setLoading)',
    description:
      'Demonstrate async client hooks with loading indicators, simulated debounce via sleep(), hints, and toasts.',
    code: `async function onChange(fieldKey, value, form) {
  if (fieldKey !== 'vatNumber') return;
  const normalized = String(value || '').trim().toUpperCase();
  if (normalized.length < 4) {
    form.setHint('vatNumber', null);
    return;
  }

  form.setLoading('vatNumber', true);
  form.setHint('vatNumber', 'Checking VAT registry...');
  await sleep(450);

  if (/^[A-Z]{2}[0-9A-Z]{8,12}$/.test(normalized)) {
    form.setError('vatNumber', null);
    form.setHint('vatNumber', 'Verified EU VAT format (' + normalized.slice(0, 2) + ')');
    form.toast('VAT number format verified', 'success');
  } else {
    form.setHint('vatNumber', null);
    form.setError('vatNumber', 'Invalid EU VAT format');
  }
  form.setLoading('vatNumber', false);
}`,
  },
  {
    id: 'address-lookup-action',
    mode: 'client',
    title: 'Live address lookup (form.callAction)',
    description:
      'Call a named server action on postal code change with live loading spinners, hints, and auto-filled city/state fields.',
    code: `async function onChange(fieldKey, value, form) {
  if (fieldKey !== 'postalCode' && fieldKey !== 'country') return;
  const postalCode = String(form.values.postalCode || '').trim();
  const country = String(form.values.country || 'us').trim().toLowerCase();

  if (postalCode.length < 4) {
    form.setHint('postalCode', null);
    form.setError('postalCode', null);
    return;
  }

  form.setLoading('postalCode', true);
  form.setError('postalCode', null);
  form.setHint('postalCode', 'Looking up postal code...');

  try {
    const result = await form.callAction('lookupPostalCode', {
      postalCode,
      country,
    });
    form.setValue('city', result.city || '');
    form.setValue('state', result.state || '');
    form.setHint(
      'postalCode',
      'Matched ' + result.city + (result.state ? ', ' + result.state : '')
    );
    form.toast('Address matched: ' + result.city, 'success');
  } catch (err) {
    form.setHint('postalCode', null);
    form.setError(
      'postalCode',
      (err && err.message) || 'Postal code not found'
    );
  } finally {
    form.setLoading('postalCode', false);
  }
}`,
  },
  {
    id: 'client-blur-debounced-validation',
    mode: 'client',
    title: 'Blur Validation + onDebouncedChange',
    description:
      'Validate email format on blur, debounce live server lookups with onDebouncedChange, and guide focus on errors.',
    code: `const EMAIL_REGEX = /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/;

function onBlur(fieldKey, value, form) {
  if (fieldKey === 'email') {
    const trimmed = String(value || '').trim();
    if (trimmed && !EMAIL_REGEX.test(trimmed)) {
      form.setError('email', 'Please enter a valid work email address.');
    } else {
      form.setError('email', null);
    }
  }
}

async function onDebouncedChange(fieldKey, value, form) {
  if (fieldKey !== 'companyDomain') return;
  const domain = String(value || '').trim().toLowerCase();
  if (domain.length < 3) {
    form.setHint('companyDomain', null);
    return;
  }
  form.setLoading('companyDomain', true);
  try {
    const info = await form.callAction(
      'lookupDomain',
      { domain },
      { debounceMs: 300, cacheTtlMs: 30000 }
    );
    if (info && info.companyName) {
      form.setValue('companyName', info.companyName);
      form.setHint('companyDomain', 'Matched ' + info.companyName);
    }
  } catch (err) {
    form.setHint('companyDomain', null);
    console.warn('[onDebouncedChange]', err && err.message ? err.message : err);
  } finally {
    form.setLoading('companyDomain', false);
  }
}

function onStepChange(fromStep, toStep, form) {
  if (toStep > fromStep && !String(form.values.email || '').trim()) {
    form.setError('email', 'Email is required before continuing.');
    form.focus('email');
    return false;
  }
  return true;
}`,
  },
  {
    id: 'server-deterministic-reference',
    mode: 'server',
    title: 'Deterministic reference code',
    description:
      'Generate a repeatable booking or ticket reference using a fast FNV-1a hash of the submission.',
    code: `function hash8(input) {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).toUpperCase().padStart(8, '0');
}

function onSubmit({ values, formMeta }) {
  const seed = formMeta.slug + '|' + (values.email || '') + '|' + (values.contactName || '');
  const referenceCode = 'REF-' + hash8(seed);
  console.log('[onSubmit] Generated reference', referenceCode);
  return {
    message: 'Submission received!',
    referenceCode,
  };
}`,
  },
  {
    id: 'server-allowlisted-webhook',
    mode: 'server',
    title: 'Allowlisted webhook POST (ctx.fetch + ctx.secrets)',
    description:
      'Send submission data to an allowlisted external endpoint using a secret bearer token.',
    code: `async function onSubmit({ values, formMeta, ctx }) {
  const webhookUrl = 'https://hooks.example.com/ingest';
  const response = await ctx.fetch(webhookUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + (ctx.secrets.WEBHOOK_TOKEN || ''),
    },
    body: JSON.stringify({
      formSlug: formMeta.slug,
      values,
    }),
  });

  if (!response.ok) {
    throw new Error('Webhook failed with HTTP ' + response.status);
  }

  const data = await response.json();
  return {
    message: 'Synced with external webhook',
    remoteId: data.id || null,
  };
}`,
  },
  {
    id: 'server-conditional-redirect',
    mode: 'server',
    title: 'Conditional redirectUrl',
    description:
      'Route respondents to different thank-you or booking URLs based on submitted answers.',
    code: `function onSubmit({ values, formMeta }) {
  const isEnterprise =
    String(values.plan || '').toLowerCase() === 'enterprise' ||
    Number(values.seats || 0) >= 50;

  const redirectUrl = isEnterprise
    ? 'https://example.com/enterprise-onboarding'
    : 'https://example.com/thanks';

  console.log('[onSubmit] Routing', formMeta.slug, '->', redirectUrl);

  return {
    message: isEnterprise
      ? 'An enterprise specialist will meet you shortly.'
      : 'Thanks for signing up!',
    tier: isEnterprise ? 'enterprise' : 'standard',
    redirectUrl,
  };
}`,
  },
  {
    id: 'server-price-vat-calculator',
    mode: 'server',
    title: 'Price + VAT calculator',
    description:
      'Recompute authoritative subtotal, 21% VAT, and grand total on the server so totals cannot be tampered with.',
    code: `function onSubmit({ values, formMeta }) {
  const attendees = Array.isArray(values.attendees) ? values.attendees : [];
  const quantity = attendees.length > 0 ? attendees.length : Math.max(1, Number(values.quantity || 1));
  const unitPrice = 100;
  const vatRate = 0.21;

  const subtotal = Number((quantity * unitPrice).toFixed(2));
  const vatAmount = Number((subtotal * vatRate).toFixed(2));
  const total = Number((subtotal + vatAmount).toFixed(2));

  console.log('[onSubmit] Priced', quantity, 'item(s) -> EUR', total);

  return {
    message: 'Order total calculated',
    form: formMeta.title,
    quantity,
    subtotal,
    vatAmount,
    total,
  };
}`,
  },
  {
    id: 'server-actions-fetch',
    mode: 'server',
    title: 'Named server actions + ctx.fetch',
    description:
      'Expose loadCountries and lookupPostalCode actions for client.js using allowlisted ctx.fetch against api.zippopotam.us.',
    code: `const FALLBACK_POSTAL_CODES = {
  'us:90210': { city: 'Beverly Hills', state: 'California', country: 'United States' },
  'be:1000': { city: 'Brussels', state: 'Brussels-Capital', country: 'Belgium' },
  'nl:1011': { city: 'Amsterdam', state: 'North Holland', country: 'Netherlands' },
};

const actions = {
  async loadCountries(_params, ctx) {
    console.log('[action:loadCountries] Loading countries for', ctx.formMeta.slug);
    return [
      { label: 'United States', value: 'us' },
      { label: 'Belgium', value: 'be' },
      { label: 'Netherlands', value: 'nl' },
      { label: 'France', value: 'fr' },
      { label: 'Germany', value: 'de' },
    ];
  },

  async lookupPostalCode({ postalCode, country }, ctx) {
    const code = String(postalCode || '').trim();
    const cc = String(country || 'us').trim().toLowerCase();
    if (!code) {
      throw new Error('Postal code is required');
    }

    const url =
      'https://api.zippopotam.us/' +
      encodeURIComponent(cc) +
      '/' +
      encodeURIComponent(code);

    try {
      const response = await ctx.fetch(url);
      if (!response.ok) {
        throw new Error('Postal code "' + code + '" not found in ' + cc.toUpperCase());
      }
      const data = await response.json();
      const place = Array.isArray(data.places) ? data.places[0] : null;
      return {
        postalCode: data['post code'] || code,
        country: data.country || cc.toUpperCase(),
        city: place ? place['place name'] || '' : '',
        state: place ? place.state || '' : '',
      };
    } catch (err) {
      const fallback = FALLBACK_POSTAL_CODES[cc + ':' + code];
      if (fallback) {
        console.warn('[action:lookupPostalCode] Using fallback entry for', cc, code);
        return { postalCode: code, ...fallback };
      }
      throw err;
    }
  },
};`,
  },
  {
    id: 'server-kv-seat-inventory',
    mode: 'server',
    title: 'KV Seat Inventory & Sequential Invoice (ctx.kv)',
    description:
      'Track live seat inventory and generate atomic sequential invoice numbers (INV-2026-00XX) using per-form PostgreSQL KV.',
    code: `async function onSubmit({ values, ctx }) {
  const requested = Math.max(1, Number(values.seats || 1));
  const rawLeft = await ctx.kv.get('seats_left');
  const currentLeft = typeof rawLeft === 'number' ? rawLeft : 12;

  if (requested > currentLeft) {
    throw new Error('Only ' + currentLeft + ' seat(s) remaining.');
  }

  const remaining = currentLeft - requested;
  await ctx.kv.set('seats_left', remaining);
  const seq = await ctx.kv.incr('invoice_seq', 1);
  const invoiceNumber = 'INV-2026-' + String(seq).padStart(4, '0');

  console.log('[onSubmit] Issued', invoiceNumber, 'seatsRemaining=', remaining);
  return {
    message: 'Seats reserved!',
    invoiceNumber,
    seatsReserved: requested,
    seatsRemaining: remaining,
  };
}`,
  },
  {
    id: 'server-before-load-stock',
    mode: 'server',
    title: 'SSR onBeforeLoad Live Stock',
    description:
      'Hydrate live KV inventory and disable submission when sold out before the page even hits the browser.',
    code: `async function onBeforeLoad({ formMeta, urlParams, ctx }) {
  const rawLeft = await ctx.kv.get('seats_left');
  const seatsLeft = typeof rawLeft === 'number' ? rawLeft : 12;
  console.log('[onBeforeLoad]', formMeta.slug, 'seatsLeft=', seatsLeft);

  return {
    initialValues: {
      seatsLeft,
      ...(urlParams.tier ? { ticketTier: String(urlParams.tier) } : {}),
    },
    fieldOverrides:
      seatsLeft <= 0
        ? { seats: { disabled: true, hint: 'This cohort is currently sold out.' } }
        : {},
    meta: { seatsLeft },
  };
}`,
  },
  {
    id: 'server-signed-webhook',
    mode: 'server',
    title: 'Signed Webhook (ctx.webhook)',
    description:
      'Dispatch an HMAC-SHA256 signed webhook with automatic retries and persistent delivery logs.',
    code: `async function onSubmit({ values, formMeta, ctx }) {
  const delivery = await ctx.webhook(
    'https://hooks.example.com/scriptform',
    {
      event: 'form.submitted',
      formSlug: formMeta.slug,
      submittedAt: new Date().toISOString(),
      values,
    },
    {
      secret: ctx.secrets.WEBHOOK_SECRET,
      maxRetries: 2,
    }
  );

  console.log('[onSubmit] Webhook delivery', delivery.status, 'attempts=', delivery.attempts);
  return {
    message: 'Submission processed and webhook dispatched.',
    webhookOk: delivery.ok,
    webhookStatus: delivery.status,
    attempts: delivery.attempts,
  };
}`,
  },
];
