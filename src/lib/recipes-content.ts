import type { DocBlockContent } from './docs-content';

export interface RecipeArticle {
  slug: string;
  path: string;
  title: string;
  shortTitle: string;
  description: string;
  useCase: string;
  readingTime: string;
  publishedAt: string;
  keywords: string[];
  relatedTemplateSlug?: string;
  sections: Array<{
    id: string;
    heading: string;
    blocks: DocBlockContent[];
  }>;
}

export const RECIPE_ARTICLES: RecipeArticle[] = [
  {
    slug: 'eu-vat-validation',
    path: '/docs/recipes/eu-vat-validation',
    title: 'EU VAT Number Validation & Live 21% VAT Calculation in a Form',
    shortTitle: 'EU VAT validation',
    description:
      'Build a B2B checkout form with repeatable attendee rows, live 21% VAT calculation, conditional EU VAT input using visibleIf, client.js format validation, and authoritative server-side totals.',
    useCase: 'Commerce & B2B Checkout',
    readingTime: '4 min read',
    publishedAt: '2026-12-18',
    keywords: [
      'EU VAT validation form',
      '21% VAT calculator form',
      'conditional VAT field visibleIf',
      'B2B ticket checkout form',
    ],
    relatedTemplateSlug: 'event-ticket-vat',
    sections: [
      {
        id: 'overview',
        heading: 'What we are building',
        blocks: [
          {
            kind: 'p',
            text: 'This recipe matches Pergunta’s live showcase form (/f/event-ticket-vat-checkout). Attendees are captured inside a repeater block, the computed field recalculates subtotal + 21% VAT live, toggling "Need a VAT invoice?" reveals the VAT field via visibleIf, client.js validates EU VAT prefixes, and server.js recomputes the total authoritatively with a deterministic booking reference.',
          },
        ],
      },
      {
        id: 'schema',
        heading: '1. Configure repeater, computed total, and visibleIf',
        blocks: [
          {
            kind: 'code',
            language: 'json',
            filename: 'blocks.json',
            code: `[
  {
    "id": "blk-attendees",
    "key": "attendees",
    "type": "repeater",
    "label": "Attendees",
    "children": [
      { "id": "att-name", "key": "name", "type": "text", "label": "Full Name", "required": true },
      { "id": "att-diet", "key": "dietary", "type": "select", "label": "Dietary", "options": ["None", "Vegetarian", "Vegan"] }
    ]
  },
  {
    "id": "blk-total",
    "key": "totalWithVat",
    "type": "computed",
    "label": "Total (incl. 21% VAT)",
    "expression": "(((values.attendees || []).length * 100) * 1.21).toFixed(2)",
    "placeholder": "€{{ values.totalWithVat || '0.00' }}"
  },
  {
    "id": "blk-need-invoice",
    "key": "needInvoice",
    "type": "checkbox",
    "label": "Need a company VAT invoice?"
  },
  {
    "id": "blk-vat-number",
    "key": "vatNumber",
    "type": "text",
    "label": "Company VAT Number",
    "placeholder": "BE0123456789",
    "visibleIf": "values.needInvoice === true"
  }
]`,
          },
        ],
      },
      {
        id: 'client',
        heading: '2. Validate EU VAT format in client.js',
        blocks: [
          {
            kind: 'code',
            language: 'javascript',
            filename: 'client.js',
            code: `const EU_VAT_REGEX = /^(AT|BE|BG|CY|CZ|DE|DK|EE|EL|ES|FI|FR|HR|HU|IE|IT|LT|LU|LV|MT|NL|PL|PT|RO|SE|SI|SK)[A-Z0-9]{8,12}$/;

function validateVat(form) {
  if (!form.values.needInvoice) {
    form.setError('vatNumber', null);
    return true;
  }
  const raw = String(form.values.vatNumber || '').replace(/\\s+/g, '').toUpperCase();
  if (!raw || !EU_VAT_REGEX.test(raw)) {
    form.setError('vatNumber', 'Enter a valid EU VAT number (e.g. BE0123456789).');
    return false;
  }
  form.setError('vatNumber', null);
  return true;
}

function onChange(fieldKey, _value, form) {
  if (fieldKey === 'vatNumber' || fieldKey === 'needInvoice') {
    validateVat(form);
  }
}

function onBeforeSubmit(form) {
  return validateVat(form);
}`,
          },
        ],
      },
      {
        id: 'server',
        heading: '3. Recompute total & generate booking code in server.js',
        blocks: [
          {
            kind: 'code',
            language: 'javascript',
            filename: 'server.js',
            code: `function hash8(input) {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).toUpperCase().padStart(8, '0');
}

function onSubmit({ values, formMeta }) {
  const count = Array.isArray(values.attendees) ? values.attendees.length : 0;
  const subtotal = count * 100;
  const vatAmount = Number((subtotal * 0.21).toFixed(2));
  const total = Number((subtotal + vatAmount).toFixed(2));
  const referenceCode = 'PG-' + hash8([formMeta.slug, values.email, count, values.vatNumber || ''].join('|'));

  return {
    message: 'Registration confirmed!',
    referenceCode,
    attendeeCount: count,
    subtotal,
    vatAmount,
    total,
  };
}`,
          },
        ],
      },
    ],
  },
  {
    slug: 'live-postal-code-autocomplete',
    path: '/docs/recipes/live-postal-code-autocomplete',
    title: 'Live Postal Code & Address Autocomplete with Async Combobox & Server Actions',
    shortTitle: 'Postal code autocomplete',
    description:
      'Fetch external address APIs safely from a form using Named Server Actions, allowlisted ctx.fetch(), and debounced/cached form.callAction() calls — without exposing API keys in the browser.',
    useCase: 'External API Lookup',
    readingTime: '4 min read',
    publishedAt: '2026-12-18',
    keywords: [
      'postal code autocomplete form',
      'async combobox form builder',
      'call external API from form',
      'ctx.fetch allowlist',
    ],
    relatedTemplateSlug: 'address-lookup',
    sections: [
      {
        id: 'why-server-action',
        heading: 'Why route address lookups through a Server Action?',
        blocks: [
          {
            kind: 'p',
            text: 'Calling third-party geocoding or postal APIs directly from browser JavaScript triggers CORS errors and exposes API keys. In Pergunta, client.js calls form.callAction() with built-in debounce and caching, and the server executes ctx.fetch() inside the isolated QuickJS WebAssembly sandbox restricted to your form’s allowedDomains list.',
          },
        ],
      },
      {
        id: 'allowlist',
        heading: '1. Allowlist the API domain',
        blocks: [
          {
            kind: 'p',
            text: 'In the builder’s Scripts drawer → Settings, add api.zippopotam.us (or your own geocoding provider) to Allowed Domains. All other outbound hostnames and private IP ranges remain blocked.',
          },
        ],
      },
      {
        id: 'server-action',
        heading: '2. Define Named Server Actions in server.js',
        blocks: [
          {
            kind: 'code',
            language: 'javascript',
            filename: 'server.js',
            code: `const actions = {
  async listCountries() {
    return [
      { label: 'Belgium', value: 'be' },
      { label: 'Netherlands', value: 'nl' },
      { label: 'France', value: 'fr' },
      { label: 'United States', value: 'us' },
    ];
  },

  async lookupPostalCode(params, ctx) {
    const country = encodeURIComponent(String(params.country || 'be').toLowerCase());
    const postalCode = encodeURIComponent(String(params.postalCode || '').trim());
    if (!postalCode) return null;

    const res = await ctx.fetch('https://api.zippopotam.us/' + country + '/' + postalCode);
    if (!res.ok) return null;
    const data = await res.json();
    const place = data.places && data.places[0];
    if (!place) return null;

    return {
      city: place['place name'],
      state: place['state'] || place['state abbreviation'] || '',
    };
  },
};`,
          },
        ],
      },
      {
        id: 'client-hook',
        heading: '3. Hydrate countries and auto-fill city with debounce + cache',
        blocks: [
          {
            kind: 'code',
            language: 'javascript',
            filename: 'client.js',
            code: `async function onLoad(form) {
  const countries = await form.callAction('listCountries', {}, { cacheTtlMs: 300000 });
  if (Array.isArray(countries)) {
    form.setOptions('country', countries);
  }
}

async function onChange(fieldKey, _value, form) {
  if (fieldKey !== 'postalCode' && fieldKey !== 'country') return;
  const postalCode = String(form.values.postalCode || '').trim();
  if (postalCode.length < 4) return;

  form.setLoading('city', true);
  try {
    const result = await form.callAction(
      'lookupPostalCode',
      { country: form.values.country || 'be', postalCode },
      { debounceMs: 300, cacheTtlMs: 60000 }
    );
    if (result && result.city) {
      form.setValue('city', result.city);
      form.setHint('postalCode', 'Matched: ' + result.city);
      form.setError('postalCode', null);
    } else {
      form.setHint('postalCode', null);
      form.setError('postalCode', 'No city found for that postal code.');
    }
  } finally {
    form.setLoading('city', false);
  }
}`,
          },
        ],
      },
    ],
  },
  {
    slug: 'ticket-seat-inventory-kv',
    path: '/docs/recipes/ticket-seat-inventory-kv',
    title: 'Real-Time Ticket Seat Inventory & Sequential Invoice Numbers with Persistent KV',
    shortTitle: 'Seat inventory with KV',
    description:
      'Use Pergunta’s built-in ctx.kv store and SSR onBeforeLoad hook to show live remaining seats with zero loading flash, prevent overselling, and generate sequential INV-2026-XXXX invoice IDs.',
    useCase: 'Stateful Mini-Apps',
    readingTime: '4 min read',
    publishedAt: '2026-12-18',
    keywords: [
      'form seat inventory KV',
      'sequential invoice number form',
      'prevent overselling form',
      'onBeforeLoad SSR form',
    ],
    relatedTemplateSlug: 'pro-workshop-checkout',
    sections: [
      {
        id: 'overview',
        heading: 'Zero external database for stateful forms',
        blocks: [
          {
            kind: 'p',
            text: 'Every Pergunta form includes a persistent per-form key-value namespace backed by PostgreSQL (or PGlite locally). Combine onBeforeLoad() with ctx.kv.incr() to ship real ticket inventory counters, single-use promo codes, and sequential invoice numbering with zero extra infrastructure.',
          },
        ],
      },
      {
        id: 'server-code',
        heading: 'Complete server.js implementation',
        blocks: [
          {
            kind: 'code',
            language: 'javascript',
            filename: 'server.js',
            code: `const WORKSHOP_CAPACITY = 40;

async function onBeforeLoad({ ctx }) {
  const sold = Number((await ctx.kv.get('seats_sold')) || 0);
  const remaining = Math.max(0, WORKSHOP_CAPACITY - sold);

  return {
    initialValues: {
      seatsRemaining: remaining,
    },
    fieldOverrides: {
      seats: {
        hint: remaining > 0 ? remaining + ' seat(s) left' : 'Sold out — join waitlist',
      },
    },
  };
}

async function onSubmit({ values, ctx }) {
  const requested = Math.max(1, Number(values.seats || 1));
  const sold = Number((await ctx.kv.get('seats_sold')) || 0);

  if (sold + requested > WORKSHOP_CAPACITY) {
    throw new Error(
      'Only ' + Math.max(0, WORKSHOP_CAPACITY - sold) + ' seat(s) remaining.'
    );
  }

  const newSold = await ctx.kv.incr('seats_sold', requested);
  const invoiceSeq = await ctx.kv.incr('invoice_seq', 1);
  const invoiceNumber = 'INV-2026-' + String(invoiceSeq).padStart(4, '0');

  return {
    message: 'Reserved ' + requested + ' seat(s)!',
    invoiceNumber,
    seatsRemainingAfterOrder: Math.max(0, WORKSHOP_CAPACITY - newSold),
  };
}`,
          },
          {
            kind: 'note',
            tone: 'info',
            title: 'Safe dry-run testing',
            text: 'When running fixtures inside Form DevTools, ctx.kv runs in an isolated in-memory clone — testing your onSubmit handler will never increment your real invoice_seq or decrement live workshop seats.',
          },
        ],
      },
    ],
  },
  {
    slug: 'signed-webhooks-with-retries',
    path: '/docs/recipes/signed-webhooks-with-retries',
    title: 'HMAC-SHA256 Signed Form Webhooks with Automatic Retries & Verification',
    shortTitle: 'Signed webhooks',
    description:
      'Dispatch HMAC-SHA256 signed webhooks from Pergunta onSubmit handlers using ctx.webhook(), verify X-Pergunta-Signature in Node.js or Python, inspect delivery logs, and replay failed requests.',
    useCase: 'Integrations & Security',
    readingTime: '5 min read',
    publishedAt: '2026-12-18',
    keywords: [
      'HMAC-SHA256 webhook verification',
      'X-Pergunta-Signature',
      'form webhook retries replay',
      'Node.js Python webhook verify',
    ],
    sections: [
      {
        id: 'sender',
        heading: '1. Dispatch the signed webhook from server.js',
        blocks: [
          {
            kind: 'p',
            text: 'Add your destination domain (e.g. hooks.example.com) to Allowed Domains and store WEBHOOK_SECRET under Encrypted Secrets (encrypted at rest via AES-256-GCM). Then call ctx.webhook() inside onSubmit().',
          },
          {
            kind: 'code',
            language: 'javascript',
            filename: 'server.js',
            code: `async function onSubmit({ values, formMeta, ctx }) {
  const delivery = await ctx.webhook(
    'https://hooks.example.com/pergunta',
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

  return {
    message: 'Submission received.',
    webhookDelivered: delivery.ok,
    webhookStatus: delivery.statusCode,
    attempts: delivery.attempts,
  };
}`,
          },
        ],
      },
      {
        id: 'verify-node',
        heading: '2. Verify X-Pergunta-Signature in Node.js (Next.js / Express)',
        blocks: [
          {
            kind: 'code',
            language: 'javascript',
            filename: 'route.ts',
            code: `import crypto from 'node:crypto';

export async function POST(request) {
  const rawBody = await request.text();
  const sig = request.headers.get('x-pergunta-signature') || '';
  const secret = process.env.PERGUNTA_WEBHOOK_SECRET || '';

  const expected =
    'sha256=' +
    crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return new Response('Invalid signature', { status: 401 });
  }

  const payload = JSON.parse(rawBody);
  console.log('Verified submission for', payload.formSlug);
  return new Response('OK', { status: 200 });
}`,
          },
        ],
      },
      {
        id: 'verify-python',
        heading: '3. Verify X-Pergunta-Signature in Python (FastAPI / Flask)',
        blocks: [
          {
            kind: 'code',
            language: 'python',
            filename: 'webhook.py',
            code: `import hashlib
import hmac

def verify_pergunta_webhook(raw_body: bytes, signature: str, secret: str) -> bool:
    digest = hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
    expected = f"sha256={digest}"
    return hmac.compare_digest(signature or "", expected)`,
          },
        ],
      },
      {
        id: 'replay',
        heading: '4. Inspect delivery logs & 1-click Replay',
        blocks: [
          {
            kind: 'p',
            text: 'Every ctx.webhook() call persists status code, attempt count, request body, response body, and full X-Pergunta-Signature in Responses → Deliveries. When a downstream endpoint recovers from an outage, click Replay to re-send the exact signed payload.',
          },
        ],
      },
    ],
  },
];

export function getRecipeBySlug(slug: string): RecipeArticle | undefined {
  return RECIPE_ARTICLES.find((article) => article.slug === slug);
}
