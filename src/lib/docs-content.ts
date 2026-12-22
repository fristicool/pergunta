export type DocBlockContent =
  | { kind: 'p'; text: string }
  | { kind: 'h3'; text: string }
  | { kind: 'ul'; items: string[] }
  | { kind: 'ol'; items: string[] }
  | { kind: 'note'; tone: 'info' | 'warning'; title: string; text: string }
  | { kind: 'code'; language: string; filename?: string; code: string }
  | { kind: 'table'; headers: string[]; rows: string[][] };

export interface DocSection {
  id: string;
  heading: string;
  blocks: DocBlockContent[];
}

export interface DocPage {
  slug: string;
  path: string;
  group: 'Getting Started' | 'Reference' | 'Operations';
  navTitle: string;
  title: string;
  description: string;
  dateModified: string;
  keywords: string[];
  sections: DocSection[];
}

export interface FaqItem {
  question: string;
  answer: string;
}

export const FAQ_ITEMS: FaqItem[] = [
  {
    question: 'How is Pergunta different from Tally or Typeform?',
    answer:
      'Tally and Typeform are no-code form builders designed primarily around visual logic jumps and third-party automation glue like Zapier. Pergunta keeps the clean Notion/Tally /slash document canvas on the surface while embedding a first-class JavaScript runtime underneath: reactive client.js hooks, sandboxed QuickJS-NG WebAssembly server actions and onSubmit handlers, persistent per-form KV state, Form DevTools with a live REPL, bidirectional JSON form-as-code, and full self-hosting.',
  },
  {
    question: 'Can I run custom JavaScript and call external APIs inside forms?',
    answer:
      'Yes. Client-side hooks (onLoad, onChange, onDebouncedChange, onBlur, onStepChange, onBeforeSubmit) run in a restricted browser sandbox and call Named Server Actions through form.callAction(name, params, { debounceMs, cacheTtlMs }). External HTTP requests execute server-side through ctx.fetch() using a strict per-form domain allowlist, encrypted secrets from ctx.secrets, and built-in SSRF protection so API keys never leak to the browser.',
  },
  {
    question: 'How does Pergunta sandbox server-side form scripts?',
    answer:
      'Every onBeforeLoad, server action, and onSubmit script executes inside a fresh QuickJS-NG WebAssembly (quickjs-emscripten) runtime isolated from Node.js and the host V8 heap, with a 32 MB memory cap, 512 KB stack cap, 2000ms CPU interrupt timeout, and eval/Function disabled. Scripts cannot access process, process.env, fs, require, Buffer, or host globals. Outbound ctx.fetch() and ctx.webhook() calls enforce per-form domain allowlists, resolve DNS before connecting, block localhost, loopback, RFC 1918 private IPs, IPv4-mapped IPv6 addresses, and cloud metadata endpoints, and re-validate every HTTP redirect hop.',
  },
  {
    question: 'Can I self-host Pergunta with PostgreSQL and Cloudflare R2?',
    answer:
      'Yes. Pergunta ships with a standalone Next.js 16 Dockerfile and docker-compose.yml that run cleanly on Coolify or any Docker host. It connects to decoupled PostgreSQL via DATABASE_URL (with an automatic zero-setup PGlite WASM fallback for local development), includes built-in Better Auth backed by Postgres (email/password out of the box with zero external SaaS required, plus optional OIDC for Keycloak, Authentik, Pocket ID, Google, GitHub, or Auth0), encrypts per-form secrets with AES-256-GCM via PERGUNTA_ENCRYPTION_KEY, and stores file uploads and cover images in Cloudflare R2.',
  },
  {
    question: 'How do Pergunta webhooks verify authenticity and handle failures?',
    answer:
      'Calling ctx.webhook(url, payload, { secret, maxRetries }) signs the raw JSON request body with HMAC-SHA256 and sends X-Pergunta-Signature (formatted as sha256=<hex>), X-Pergunta-Timestamp, and X-Pergunta-Event: form.submitted headers. Transient 5xx and network failures retry automatically, every attempt is recorded in the form Responses Deliveries log, and operators can replay any delivery in one click.',
  },
  {
    question: 'Are forms stored as code or in a proprietary format?',
    answer:
      'Every Pergunta form has a strict Zod-validated JSON schema covering metadata, theme, blocks[], clientScript, serverScript, fixtures[], and allowedDomains (raw secrets are stripped on export). You can edit the live bidirectional JSON inside the Scripts & JSON drawer, version-control form definitions in Git, and roll back script changes using automatic script revisions.',
  },
];

export const DOCS_PAGES: DocPage[] = [
  {
    slug: 'overview',
    path: '/docs',
    group: 'Getting Started',
    navTitle: 'Overview & Lifecycle',
    title: 'Overview & Execution Lifecycle',
    description:
      'Learn Pergunta’s 60-second mental model and the exact execution order from SSR onBeforeLoad through client hooks, Named Server Actions, and sandboxed onSubmit.',
    dateModified: '2026-12-18',
    keywords: [
      'Pergunta docs',
      'programmable form lifecycle',
      'onBeforeLoad',
      'onBeforeSubmit',
      'onSubmit',
    ],
    sections: [
      {
        id: 'mental-model',
        heading: 'The 60-second mental model',
        blocks: [
          {
            kind: 'p',
            text: 'Pergunta separates a form into three clean layers that stay synchronized through a single JSON schema: a Notion/Tally-style /slash block document (27 block types), a sandboxed browser script (client.js) for instant UI reactivity, and an isolated server script (server.js) for secrets, external APIs, persistent KV state, and signed webhooks.',
          },
          {
            kind: 'table',
            headers: ['Layer', 'Where it runs', 'Primary API', 'What it owns'],
            rows: [
              [
                'Document Canvas',
                'Browser + SSR',
                '27 block types + {{ expr }}',
                'Layout, multi-column rows, sections, wizard steps, visibleIf, computed formulas',
              ],
              [
                'client.js',
                'Restricted client sandbox',
                'form.* API + 6 hooks',
                'Validation, dynamic options, field overrides, debounced callAction(), UX commands',
              ],
              [
                'server.js',
                'Isolated QuickJS WASM (2000ms)',
                'onBeforeLoad, actions, onSubmit, ctx.*',
                'Allowlisted ctx.fetch(), ctx.kv, ctx.webhook(), ctx.secrets, ctx.user, reference codes',
              ],
              [
                'DevTools & Schema',
                'Preview / ?debug=1',
                'REPL + Fixtures + JSON Sync',
                'Live state inspection, timing logs, dry-run testing, script revision history',
              ],
            ],
          },
        ],
      },
      {
        id: 'lifecycle',
        heading: 'Exact execution lifecycle',
        blocks: [
          {
            kind: 'p',
            text: 'Every published form at /f/[slug] executes hooks in a deterministic order so state hydration, validation, and server persistence stay predictable.',
          },
          {
            kind: 'code',
            language: 'text',
            filename: 'execution-order.txt',
            code: `1. onBeforeLoad({ formMeta, urlParams, ctx })   // Server SSR (runs before HTML renders)
2. URL Prefill & {{ expr }} / computed pass      // Merges query params + SSR initialValues
3. onLoad(form)                                  // Client mount (fetch initial options via callAction)
4. onChange(key, value, form)                    // Fires on every field update
   └─ onDebouncedChange(key, value, form)        // Fires after typing settles
5. onBlur(key, value, form)                      // Ideal for non-intrusive field validation
6. form.callAction(name, params, options)        // Debounced/cached RPC -> server actions[name]
7. onStepChange(fromStep, toStep, form)          // Fires when navigating page_break steps
8. onBeforeSubmit(form)                          // Return false or call form.setError() to block
9. onSubmit({ values, formMeta, ctx })           // Server QuickJS WASM -> persists submission + renders Thank You`,
          },
          {
            kind: 'note',
            tone: 'info',
            title: 'Zero loading flash on initial render',
            text: 'Because onBeforeLoad runs on the server before /f/[slug] streams HTML, live ticket stock counts, dynamic prices, and dropdown options arrive with the first byte — no client-side spinner required.',
          },
        ],
      },
      {
        id: 'architecture',
        heading: 'Where to go next',
        blocks: [
          {
            kind: 'ul',
            items: [
              'Start building in 3 minutes with Quickstart (/docs/quickstart).',
              'Explore all 27 block types and properties in Blocks Reference (/docs/blocks).',
              'Write safe {{ expr }} templates and visibleIf rules in Expressions (/docs/expressions).',
              'Master browser reactivity in Client Scripts (/docs/client-scripts).',
              'Call allowlisted APIs, use ctx.kv, and verify HMAC webhooks in Server Scripts (/docs/server-scripts).',
              'Copy working implementations from Developer Recipes (/docs/recipes).',
            ],
          },
        ],
      },
    ],
  },
  {
    slug: 'quickstart',
    path: '/docs/quickstart',
    group: 'Getting Started',
    navTitle: 'Quickstart',
    title: 'Quickstart: Build a Programmable Form in 3 Minutes',
    description:
      'Create a Pergunta form with /slash blocks, reactive computed totals, client-side validation, and a deterministic server-side onSubmit confirmation payload.',
    dateModified: '2026-12-18',
    keywords: [
      'Pergunta quickstart',
      'create programmable form',
      'slash block builder tutorial',
    ],
    sections: [
      {
        id: 'create-form',
        heading: '1. Create a form and add /slash blocks',
        blocks: [
          {
            kind: 'p',
            text: 'Open /dashboard, click + New Form, and press / inside the document canvas to insert blocks. Give each input block a clean variable key in the inspector — keys become properties on form.values and values inside server.js.',
          },
          {
            kind: 'ol',
            items: [
              'Insert a Number block with key seats and label "Team seats".',
              'Insert an Email block with key email and mark it required.',
              'Insert a Computed block with key total and expression (values.seats || 0) * 49.',
              'Insert a Paragraph block reading: Estimated total: €{{ values.total || 0 }}.',
            ],
          },
        ],
      },
      {
        id: 'add-client-script',
        heading: '2. Add reactive validation in client.js',
        blocks: [
          {
            kind: 'p',
            text: 'Toggle the </> Scripts drawer in the builder top bar and open client.js. Add an onBlur hook so errors appear when leaving the field instead of mid-typing, and an onBeforeSubmit guard.',
          },
          {
            kind: 'code',
            language: 'javascript',
            filename: 'client.js',
            code: `function onBlur(fieldKey, value, form) {
  if (fieldKey === 'seats') {
    const n = Number(value || 0);
    if (n < 1 || n > 100) {
      form.setError('seats', 'Choose between 1 and 100 seats.');
    } else {
      form.setError('seats', null);
    }
  }
}

function onBeforeSubmit(form) {
  const n = Number(form.values.seats || 0);
  if (n < 1) {
    form.setError('seats', 'At least 1 seat is required.');
    form.focus('seats');
    return false;
  }
  return true;
}`,
          },
        ],
      },
      {
        id: 'add-server-script',
        heading: '3. Compute the authoritative payload in server.js',
        blocks: [
          {
            kind: 'p',
            text: 'Never trust client-computed totals for billing or reference IDs. Switch to the server.js tab and recalculate the amount inside the isolated QuickJS WASM runtime.',
          },
          {
            kind: 'code',
            language: 'javascript',
            filename: 'server.js',
            code: `async function onSubmit({ values, formMeta, ctx }) {
  const seats = Math.max(1, Number(values.seats || 1));
  const subtotal = seats * 49;
  const orderNumber = await ctx.kv.incr('orders:seq', 1);
  const referenceCode = 'ORD-2026-' + String(orderNumber).padStart(4, '0');

  return {
    message: 'Order reserved for ' + (values.email || 'your team') + '.',
    referenceCode,
    seats,
    subtotal,
    event: formMeta.title,
  };
}`,
          },
        ],
      },
      {
        id: 'debug-with-devtools',
        heading: '4. Inspect live execution with Form DevTools',
        blocks: [
          {
            kind: 'p',
            text: 'Open your form preview or append ?debug=1 to /f/[slug]?debug=1. DevTools displays live form.values JSON, active field errors, console.log entries with millisecond execution times, an interactive REPL to test form.setValue(...) or await form.callAction(...), and the last serverScript response payload.',
          },
        ],
      },
    ],
  },
  {
    slug: 'blocks',
    path: '/docs/blocks',
    group: 'Reference',
    navTitle: 'Blocks Reference (28)',
    title: 'Blocks Reference: All 28 Block Types',
    description:
      'Complete reference for all 28 Pergunta block types including payment, repeater, computed, async combobox, section, page_break, file upload, signature pad, and hidden prefill fields.',
    dateModified: '2026-12-18',
    keywords: [
      'Pergunta block types',
      'repeater block',
      'computed form field',
      'async combobox form',
      'signature pad form',
    ],
    sections: [
      {
        id: 'content-media',
        heading: 'Content & Media blocks (6)',
        blocks: [
          {
            kind: 'table',
            headers: ['type', 'Purpose', 'Key Properties', 'Value Shape'],
            rows: [
              ['heading', 'Section title with optional {{ expr }}', 'label, visibleIf', 'Non-input'],
              ['paragraph', 'Body copy supporting {{ expr }} interpolation', 'label, visibleIf', 'Non-input'],
              ['divider', 'Subtle horizontal rule', 'visibleIf', 'Non-input'],
              ['callout', 'Tinted Notion-style banner with tone and icon', 'label, calloutTone, calloutIcon, visibleIf', 'Non-input'],
              ['markdown', 'Safe rendered Markdown with reactive {{ expr }}', 'label, visibleIf', 'Non-input'],
              ['image', 'Uploaded R2 or external image', 'mediaUrl, label', 'Non-input'],
            ],
          },
        ],
      },
      {
        id: 'layout-embed',
        heading: 'Layout, Flow & Embed blocks (3)',
        blocks: [
          {
            kind: 'table',
            headers: ['type', 'Purpose', 'Key Properties', 'Value Shape'],
            rows: [
              ['page_break', 'Splits the form into multi-step wizard pages with progress bar', 'label', 'Non-input'],
              ['section', 'Groups child blocks under one shared visibleIf rule (optionally collapsible)', 'label, collapsible, defaultCollapsed, children[], visibleIf', 'Non-input'],
              ['embed', 'Safe sandboxed iframe embed for videos, calendars, or maps', 'mediaUrl, label, embedHeight', 'Non-input'],
            ],
          },
        ],
      },
      {
        id: 'standard-inputs',
        heading: 'Standard Input blocks (5)',
        blocks: [
          {
            kind: 'table',
            headers: ['type', 'Purpose', 'Key Properties', 'Value Shape'],
            rows: [
              ['text', 'Single-line text input with optional prefix/suffix adornments', 'key, label, placeholder, prefix, suffix, required', 'string'],
              ['textarea', 'Multi-line long text input', 'key, label, placeholder, required', 'string'],
              ['number', 'Numeric input with optional min/max/step and adornments', 'key, label, min, max, step, prefix, suffix', 'number'],
              ['email', 'Email input with built-in format validation', 'key, label, placeholder, required', 'string'],
              ['date', 'Native date picker (YYYY-MM-DD)', 'key, label, required', 'string'],
            ],
          },
        ],
      },
      {
        id: 'choice-selection',
        heading: 'Choice & Selection blocks (5)',
        blocks: [
          {
            kind: 'table',
            headers: ['type', 'Purpose', 'Key Properties', 'Value Shape'],
            rows: [
              ['select', 'Classic dropdown select (supports form.setOptions)', 'key, label, options[], required', 'string'],
              ['combobox', 'Searchable select natively bound to a Named Server Action with debounce', 'key, label, actionName, debounceMs, options[]', 'string'],
              ['radio', 'Keyboard-accessible A/B/C option cards with optional Other input', 'key, label, options[], allowOther, required', 'string'],
              ['multiselect', 'Multi-select option cards storing an array of selections', 'key, label, options[], allowOther, required', 'string[]'],
              ['checkbox', 'Boolean toggle / consent checkbox', 'key, label, required', 'boolean'],
            ],
          },
        ],
      },
      {
        id: 'rating-files',
        heading: 'Rating, Sliders, Files & Signature blocks (5)',
        blocks: [
          {
            kind: 'table',
            headers: ['type', 'Purpose', 'Key Properties', 'Value Shape'],
            rows: [
              ['rating', '1–5 star rating input', 'key, label, required', 'number'],
              ['scale', 'NPS / opinion scale (e.g. 0–10) with optional endpoint labels', 'key, label, min, max, minLabel, maxLabel', 'number'],
              ['slider', 'Continuous or stepped numeric range slider', 'key, label, min, max, step, prefix, suffix', 'number'],
              ['file', 'Drag-and-drop upload (Cloudflare R2 or inline fallback) with MIME/size checks', 'key, label, accept, maxFileSizeMb, required', '{ name, size, type, key? | dataUrl? }'],
              ['signature', 'Inline HTML canvas signature pad saved as PNG', 'key, label, required', 'string (data URL) | { name, size, type, key }'],
            ],
          },
        ],
      },
      {
        id: 'advanced-logic',
        heading: 'Advanced & Logic blocks (4)',
        blocks: [
          {
            kind: 'table',
            headers: ['type', 'Purpose', 'Key Properties', 'Value Shape'],
            rows: [
              ['repeater', 'Dynamic list of repeating sub-forms (Add item / Remove row)', 'key, label, children[]', 'Array<Record<string, unknown>>'],
              ['computed', 'Read-only reactive field driven by an expression', 'key, label, expression, placeholder', 'number | string | boolean'],
              ['payment', 'Native Mollie (EU iDEAL/Bancontact/SEPA) or Stripe Checkout block with server-authoritative pricing', 'key, label, paymentProvider, currency, amountExpression, paymentDescription, reserveKvKey, reserveQuantityKey', 'Submission metadata (paymentStatus, paymentAmountCents, paymentCurrency)'],
              ['hidden', 'Hidden field hydrated from URL query params or onBeforeLoad', 'key, defaultValue', 'string | number | boolean'],
            ],
          },
          {
            kind: 'code',
            language: 'json',
            filename: 'repeater-and-computed.json',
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
  }
]`,
          },
        ],
      },
    ],
  },
  {
    slug: 'expressions',
    path: '/docs/expressions',
    group: 'Reference',
    navTitle: 'Expressions & visibleIf',
    title: 'Expressions, Interpolation & visibleIf Rules',
    description:
      'Use {{ expression }} templates inside labels, paragraphs, markdown, and callouts, write conditional visibleIf rules, and compute reactive values safely.',
    dateModified: '2026-12-18',
    keywords: [
      'visibleIf expression',
      'computed field syntax',
      'template interpolation forms',
    ],
    sections: [
      {
        id: 'interpolation',
        heading: 'Inline {{ expression }} interpolation',
        blocks: [
          {
            kind: 'p',
            text: 'Any heading, paragraph, callout, markdown block, or computed placeholder can embed double-brace JavaScript expressions. Expressions receive values (the live form state) and update immediately on every keystroke or repeater mutation.',
          },
          {
            kind: 'code',
            language: 'text',
            filename: 'label-examples.txt',
            code: `Registering {{ (values.attendees || []).length }} attendee(s) at €100 + 21% VAT each.
Subtotal: €{{ ((values.seats || 0) * 49).toFixed(2) }}
{{ values.needInvoice ? 'Invoice will be sent to ' + (values.email || 'your email') : 'No invoice requested' }}`,
          },
        ],
      },
      {
        id: 'visible-if',
        heading: 'Conditional visibility (visibleIf)',
        blocks: [
          {
            kind: 'p',
            text: 'Attach a visibleIf expression to any individual block or an entire section container. Hidden fields are excluded from required-field blocking during submission.',
          },
          {
            kind: 'code',
            language: 'javascript',
            filename: 'visible-if-examples.js',
            code: `// Show VAT number only when checkbox is enabled
values.needInvoice === true

// Show enterprise notes for large teams OR Enterprise plan
values.plan === 'Enterprise' || Number(values.seats || 0) >= 25

// Show discount callout when 3+ attendees are added
(values.attendees || []).length >= 3`,
          },
        ],
      },
      {
        id: 'sandbox-rules',
        heading: 'Client expression sandbox rules',
        blocks: [
          {
            kind: 'p',
            text: 'Expression evaluation runs inside a restricted sandbox that shadows and blocks dangerous browser globals (window, document, localStorage, sessionStorage, cookie, fetch, XMLHttpRequest, WebSocket, eval, Function, constructor escapes). Syntax or runtime errors are captured cleanly and surfaced in Form DevTools without crashing the form UI.',
          },
        ],
      },
    ],
  },
  {
    slug: 'client-scripts',
    path: '/docs/client-scripts',
    group: 'Reference',
    navTitle: 'Client Scripts (client.js)',
    title: 'Client Scripts API (client.js)',
    description:
      'Complete reference for Pergunta client.js lifecycle hooks (onLoad, onChange, onDebouncedChange, onBlur, onStepChange, onBeforeSubmit) and the reactive form.* API.',
    dateModified: '2026-12-18',
    keywords: [
      'client.js API',
      'form.callAction debounce cache',
      'onBeforeSubmit hook',
      'Pergunta client scripts',
    ],
    sections: [
      {
        id: 'hooks',
        heading: 'Available client.js lifecycle hooks',
        blocks: [
          {
            kind: 'table',
            headers: ['Hook Signature', 'When it runs', 'Notes'],
            rows: [
              ['async function onLoad(form)', 'Once when /f/[slug] mounts', 'Great for populating initial dropdowns via form.callAction()'],
              ['async function onChange(fieldKey, value, form)', 'Immediately on any field change', 'Use for instant UI toggles, derived values, and live hints'],
              ['async function onDebouncedChange(fieldKey, value, form)', 'After user pauses typing', 'Avoids spamming external lookups on every keystroke'],
              ['async function onBlur(fieldKey, value, form)', 'When a field loses focus', 'Best hook for showing format validation errors politely'],
              ['async function onStepChange(fromStep, toStep, form)', 'On multi-page wizard navigation', 'Run per-step async checks or jump with form.goToPage(n)'],
              ['async function onBeforeSubmit(form)', 'Before calling server onSubmit', 'Return false or set errors via form.setError() to block submit'],
            ],
          },
        ],
      },
      {
        id: 'form-api',
        heading: 'Complete form.* API reference',
        blocks: [
          {
            kind: 'table',
            headers: ['Property / Method', 'Description'],
            rows: [
              ['form.values', 'Read-only snapshot of current form field values keyed by block.key'],
              ['form.setValue(key, value)', 'Update a field value programmatically'],
              ['form.setOptions(key, options)', 'Replace options on select, combobox, radio, or multiselect blocks'],
              ['form.setError(key, message | null)', 'Set or clear a custom inline validation error'],
              ['form.setHidden(key, boolean)', 'Override block visibility dynamically'],
              ['form.setDisabled(key, boolean)', 'Disable or enable a field input'],
              ['form.setRequired(key, boolean)', 'Toggle whether a field is required dynamically'],
              ['form.setLabel(key, label)', 'Update a block label dynamically'],
              ['form.setHint(key, hint | null)', 'Show or clear helper text underneath a field'],
              ['form.setLoading(key, boolean)', 'Show an inline spinner while an async action runs'],
              ['form.toast(message, tone?)', 'Show a transient notification ("info" | "success" | "warning" | "error")'],
              ['form.focus(key)', 'Focus a field input (e.g. first invalid field in onBeforeSubmit)'],
              ['form.scrollTo(key)', 'Smoothly scroll the viewport to a specific block'],
              ['form.goToPage(pageNumber)', 'Jump to a specific 1-based step in a page_break wizard'],
              ['await form.callAction(name, params?, options?)', 'Invoke a Named Server Action with optional { debounceMs, cacheTtlMs }'],
            ],
          },
        ],
      },
      {
        id: 'call-action-debounce',
        heading: 'Debouncing & caching with form.callAction()',
        blocks: [
          {
            kind: 'p',
            text: 'Pass { debounceMs, cacheTtlMs } to form.callAction() to prevent API spam during fast typing and cache repeated lookups in memory.',
          },
          {
            kind: 'code',
            language: 'javascript',
            filename: 'client.js',
            code: `async function onChange(fieldKey, value, form) {
  if (fieldKey !== 'postalCode') return;
  const code = String(value || '').trim();
  if (code.length < 4) return;

  form.setLoading('city', true);
  try {
    const res = await form.callAction(
      'lookupPostalCode',
      { country: form.values.country || 'US', postalCode: code },
      { debounceMs: 300, cacheTtlMs: 60000 }
    );
    if (res && res.city) {
      form.setValue('city', res.city);
      form.setHint('postalCode', res.city + ', ' + (res.state || ''));
      form.setError('postalCode', null);
    } else {
      form.setError('postalCode', 'Postal code not found.');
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
    slug: 'server-scripts',
    path: '/docs/server-scripts',
    group: 'Reference',
    navTitle: 'Server Scripts (server.js)',
    title: 'Server Scripts API (server.js)',
    description:
      'Complete reference for Pergunta’s isolated QuickJS-NG WebAssembly server runtime: onBeforeLoad, actions, onSubmit, ctx.fetch allowlists, ctx.kv, ctx.secrets, ctx.user, and HMAC-SHA256 webhook verification in Node.js and Python.',
    dateModified: '2026-12-18',
    keywords: [
      'QuickJS WASM sandbox',
      'ctx.kv persistent store',
      'ctx.fetch domain allowlist SSRF',
      'X-Pergunta-Signature HMAC-SHA256',
      'server.js API',
    ],
    sections: [
      {
        id: 'sandbox',
        heading: 'Isolated QuickJS-NG WebAssembly runtime guarantees',
        blocks: [
          {
            kind: 'p',
            text: 'All server scripts execute inside a fresh QuickJS-NG WebAssembly (quickjs-emscripten) runtime with a completely separate memory heap from Node.js and V8. Each invocation enforces a 32 MB memory limit, 512 KB stack limit, and a CPU interrupt timeout (2000ms for onSubmit/onBeforeLoad; 4000ms for Named Server Actions, onBeforePay, and onPaymentSucceeded), disables eval and Function, and exchanges data strictly over JSON string bridges. Host globals including process, process.env, require, fs, Buffer, global, and arbitrary timers are completely inaccessible.',
          },
          {
            kind: 'ul',
            items: [
              'onBeforeLoad({ formMeta, urlParams, ctx }) runs on the server before /f/[slug] renders HTML and can return { initialValues, optionsOverrides, fieldOverrides, meta }.',
              'onBeforePay({ values, formMeta, ctx }) computes server-authoritative payment amounts ({ amountCents, currency, description, reserveKv }) before creating a Mollie or Stripe checkout.',
              'onPaymentSucceeded({ values, payment, submissionId, formMeta, ctx }) runs after a verified Mollie/Stripe webhook marks a submission paid.',
              'const actions = { async myAction(params, ctx) { ... } } defines Named Server Actions callable from client.js via form.callAction().',
              'async function onSubmit({ values, formMeta, ctx }) validates, mutates KV state, fires webhooks, and returns JSON rendered on the Thank You screen.',
            ],
          },
        ],
      },
      {
        id: 'ctx-fetch',
        heading: 'Allowlisted external HTTP with ctx.fetch()',
        blocks: [
          {
            kind: 'p',
            text: 'External API calls are blocked by default unless the hostname is explicitly listed in the form’s Allowed Domains config (wildcards like *.acme.example are supported). Pergunta blocks localhost, loopback, RFC 1918 private networks, link-local addresses, and cloud metadata IPs to prevent SSRF attacks.',
          },
          {
            kind: 'code',
            language: 'javascript',
            filename: 'server.js',
            code: `const actions = {
  async lookupPostalCode(params, ctx) {
    const country = encodeURIComponent(String(params.country || 'US').toLowerCase());
    const zip = encodeURIComponent(String(params.postalCode || '').trim());
    const res = await ctx.fetch('https://api.zippopotam.us/' + country + '/' + zip);
    if (!res.ok) return null;
    const data = await res.json();
    const place = data.places && data.places[0];
    if (!place) return null;
    return { city: place['place name'], state: place['state abbreviation'] };
  },
};`,
          },
        ],
      },
      {
        id: 'ctx-kv',
        heading: 'Persistent per-form KV store (ctx.kv)',
        blocks: [
          {
            kind: 'p',
            text: 'Every form has its own SQL-backed key-value namespace in PostgreSQL (or PGlite locally) with zero external Redis or DB setup. In dry-run mode (DevTools fixtures), writes stay isolated in memory.',
          },
          {
            kind: 'table',
            headers: ['Method', 'Description'],
            rows: [
              ['await ctx.kv.get(key)', 'Return stored JSON value or undefined when absent'],
              ['await ctx.kv.set(key, value)', 'Persist a JSON-serializable value'],
              ['await ctx.kv.incr(key, delta = 1)', 'Atomically increment and return the new numeric value'],
              ['await ctx.kv.delete(key)', 'Remove a key from the form namespace'],
              ['await ctx.kv.list(prefix?)', 'List keys matching an optional prefix'],
            ],
          },
        ],
      },
      {
        id: 'ctx-vies',
        heading: 'EU VAT validation with ctx.vies.checkVat()',
        blocks: [
          {
            kind: 'p',
            text: 'Validate EU VAT IDs directly against the European Commission VIES REST API with automatic reverse-charge calculation and seller-country rate lookup.',
          },
          {
            kind: 'code',
            language: 'javascript',
            filename: 'server.js',
            code: `const vatCheck = await ctx.vies.checkVat(values.vatNumber, { sellerCountry: 'BE' });
// Returns: { ok, valid, countryCode, vatNumber, normalized, name, address, reverseChargeEligible, effectiveVatRate }`,
          },
        ],
      },
      {
        id: 'ctx-secrets-user',
        heading: 'Encrypted secrets (ctx.secrets) & authenticated identity (ctx.user)',
        blocks: [
          {
            kind: 'p',
            text: 'Per-form secrets are encrypted at rest with AES-256-GCM using PERGUNTA_ENCRYPTION_KEY and stripped from all public endpoints and JSON exports. When a respondent is logged in via Better Auth email/password, OIDC (Keycloak, Authentik, Pocket ID), Google, GitHub, or optional Auth0, ctx.user provides a frozen object ({ sub, name, email, picture }); anonymous visitors receive null.',
          },
        ],
      },
      {
        id: 'ctx-webhook',
        heading: 'Signed webhooks (ctx.webhook) & HMAC verification',
        blocks: [
          {
            kind: 'p',
            text: 'ctx.webhook(url, payload, { secret, maxRetries, headers }) signs the raw JSON body with HMAC-SHA256, retries transient 5xx/network errors automatically, logs every delivery under Responses → Deliveries, and supports 1-click Replay.',
          },
          {
            kind: 'table',
            headers: ['Header', 'Value'],
            rows: [
              ['X-Pergunta-Signature', 'sha256=<lowercase hex HMAC-SHA256 of raw request body>'],
              ['X-Pergunta-Timestamp', 'Unix timestamp in seconds when attempt was sent'],
              ['X-Pergunta-Event', 'form.submitted'],
            ],
          },
          {
            kind: 'code',
            language: 'javascript',
            filename: 'verify-webhook.mjs',
            code: `import crypto from 'node:crypto';

export function verifyPerguntaSignature(rawBody, signatureHeader, secret) {
  if (!signatureHeader || !secret) return false;
  const expected =
    'sha256=' +
    crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');

  const a = Buffer.from(signatureHeader, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}`,
          },
          {
            kind: 'code',
            language: 'python',
            filename: 'verify_webhook.py',
            code: `import hashlib
import hmac

def verify_pergunta_signature(raw_body: bytes, signature_header: str, secret: str) -> bool:
    if not signature_header or not secret:
        return False
    digest = hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
    expected = f"sha256={digest}"
    return hmac.compare_digest(signature_header, expected)`,
          },
        ],
      },
    ],
  },
  {
    slug: 'devtools',
    path: '/docs/devtools',
    group: 'Reference',
    navTitle: 'DevTools & Testing',
    title: 'Form DevTools, REPL, Test Fixtures & Revisions',
    description:
      'Debug client and server scripts interactively using Pergunta Form DevTools (?debug=1), the live REPL console, dry-run fixtures, and script revision history.',
    dateModified: '2026-12-18',
    keywords: [
      'Form DevTools',
      'form REPL',
      'dry-run script testing',
      'script revisions',
    ],
    sections: [
      {
        id: 'opening-devtools',
        heading: 'Opening Form DevTools',
        blocks: [
          {
            kind: 'p',
            text: 'Form DevTools opens automatically in builder preview mode or whenever you append ?debug=1 to any published form URL (for example /f/event-ticket-vat-checkout?debug=1).',
          },
          {
            kind: 'ul',
            items: [
              'Live State Inspector: JSON tree of form.values and active validation errors updated on every keystroke.',
              'Execution Log: Captured console.log/warn/error entries from client.js and server.js alongside millisecond timing.',
              'Last Server Payload: Exact JSON output returned by onSubmit or Named Server Actions plus outbound request logs.',
              'Interactive REPL: Run live JavaScript snippets against the current form (e.g. form.setValue("needInvoice", true) or await form.callAction("lookupPostalCode", { postalCode: "10001" })).',
            ],
          },
        ],
      },
      {
        id: 'fixtures-dry-run',
        heading: 'Test fixtures & dry-run isolation',
        blocks: [
          {
            kind: 'p',
            text: 'Save repeatable JSON test cases (fixtures[]) on any form — including expected blocked state, expected error keys, and expected output keys. Clicking Run executes onBeforeSubmit and onSubmit via POST /api/forms/[id]/dry-run without creating a submission row or mutating live ctx.kv keys.',
          },
        ],
      },
      {
        id: 'revisions',
        heading: 'Automatic script revisions',
        blocks: [
          {
            kind: 'p',
            text: 'Every time clientScript or serverScript changes during a save, Pergunta snapshots a new revision in script_revisions. You can inspect previous script states and restore any earlier version without affecting collected submissions.',
          },
        ],
      },
    ],
  },
  {
    slug: 'json-schema',
    path: '/docs/json-schema',
    group: 'Reference',
    navTitle: 'JSON Schema',
    title: 'Form-as-Code JSON Schema Specification',
    description:
      'Complete specification of Pergunta’s bidirectional JSON schema for forms, blocks, themes, script config, and submissions.',
    dateModified: '2026-12-18',
    keywords: [
      'form as code JSON schema',
      'Pergunta schema',
      'programmable form specification',
    ],
    sections: [
      {
        id: 'form-object',
        heading: 'Top-level Form object',
        blocks: [
          {
            kind: 'code',
            language: 'json',
            filename: 'form.schema.example.json',
            code: `{
  "id": "b1f6c78d-...",
  "slug": "event-ticket-vat-checkout",
  "title": "Event Ticket & VAT Checkout",
  "description": "Register attendees with live 21% VAT calculation and booking confirmation.",
  "theme": {
    "cover": "preset:sand",
    "icon": "🎟️",
    "accentColor": "#191919",
    "submitLabel": "Complete registration",
    "layout": "doc",
    "font": "sans",
    "colorMode": "light"
  },
  "blocks": [
    { "id": "b1", "key": "email", "type": "email", "label": "Billing Email", "required": true },
    { "id": "b2", "key": "needInvoice", "type": "checkbox", "label": "Need a VAT invoice?" },
    {
      "id": "b3",
      "key": "vatNumber",
      "type": "text",
      "label": "Company VAT Number",
      "visibleIf": "values.needInvoice === true"
    }
  ],
  "clientScript": "function onChange(key, value, form) { /* ... */ }",
  "serverScript": "async function onSubmit({ values, formMeta, ctx }) { /* ... */ }",
  "scriptConfig": {
    "allowedDomains": ["api.zippopotam.us"]
  }
}`,
          },
          {
            kind: 'note',
            tone: 'warning',
            title: 'Secrets are never exported',
            text: 'When exporting a form via the JSON Sync tab or calling getPublicFormBySlug(), scriptConfig.secrets is stripped automatically so API tokens and webhook secrets never leak into client HTML or Git commits.',
          },
        ],
      },
      {
        id: 'theme-options',
        heading: 'Layout, typography & theme properties',
        blocks: [
          {
            kind: 'table',
            headers: ['Property', 'Allowed Values', 'Description'],
            rows: [
              ['layout', '"doc" | "split" | "focused"', 'Tally scroll canvas, 40/60 split cover banner, or one-at-a-time keyboard flow'],
              ['font', '"sans" | "serif" | "mono"', 'Editorial typography preset'],
              ['colorMode', '"light" | "dark"', 'Light or scoped dark canvas theme'],
              ['cover', 'preset:* | https://... | /api/uploads/asset?...', 'Built-in gradient preset or uploaded R2 image'],
              ['accentColor', 'Hex color string', 'Primary button and active focus accent'],
              ['submitLabel', 'string', 'Custom submit button copy'],
            ],
          },
        ],
      },
    ],
  },
  {
    slug: 'embed',
    path: '/docs/embed',
    group: 'Reference',
    navTitle: 'Embed SDK & Widget',
    title: 'Embeddable Form SDK & Widget (/embed.js)',
    description:
      'Embed Pergunta forms inline with auto-height resizing, inside a popup modal, or as a slide-over drawer with theme inheritance, prefill parameters, and host JS callbacks.',
    dateModified: '2026-12-19',
    keywords: [
      'embed form sdk',
      'inline iframe auto height',
      'popup modal form',
      'slide-over drawer form',
      'React form wrapper',
    ],
    sections: [
      {
        id: 'quick-embed',
        heading: 'Drop-in HTML embed modes',
        blocks: [
          {
            kind: 'p',
            text: 'Load /embed.js once per page (served with CORS enabled and zero dependencies) to mount Pergunta forms inline, in a centered popup modal, or in a right-hand slide-over drawer. Open any form’s Embed tab inside the builder for a live preview and copy-paste snippets.',
          },
          {
            kind: 'code',
            language: 'html',
            filename: 'embed.html',
            code: `<!-- Inline auto-resizing embed -->
<div
  data-pergunta-form="event-ticket-vat-checkout"
  data-pergunta-theme="auto"
  data-pergunta-min-height="480"
  data-pergunta-prefill='{"email":"ada@acme.eu"}'
></div>
<script async src="https://pergunta.eu/embed.js"></script>

<!-- Popup modal or slide-over drawer trigger -->
<button
  type="button"
  data-pergunta-open="event-ticket-vat-checkout"
  data-pergunta-mode="drawer"
  data-pergunta-theme="auto"
>
  Register now
</button>`,
          },
        ],
      },
      {
        id: 'js-api',
        heading: 'Programmatic JavaScript API (window.Pergunta)',
        blocks: [
          {
            kind: 'table',
            headers: ['Method', 'Description'],
            rows: [
              ['Pergunta.mount(target, options)', 'Mounts an inline auto-resizing iframe and returns { embedId, iframe, destroy() }.'],
              ['Pergunta.openPopup(options)', 'Opens a centered accessible modal dialog (Escape and backdrop click supported).'],
              ['Pergunta.openDrawer(options)', 'Opens a right-hand slide-over drawer (max-width 560px).'],
              ['Pergunta.close()', 'Closes the currently open popup or drawer overlay.'],
              ['Pergunta.init()', 'Re-scans the DOM for uninitialized [data-pergunta-form] and [data-pergunta-open] nodes.'],
            ],
          },
          {
            kind: 'p',
            text: 'Every method accepts slug, baseUrl, theme ("auto" | "light" | "dark"), transparent, minHeight, prefill, title, onReady, onStepChange, onSubmit, and onClose callbacks.',
          },
        ],
      },
      {
        id: 'postmessage-events',
        heading: 'Origin-checked postMessage events',
        blocks: [
          {
            kind: 'table',
            headers: ['Event type', 'Payload', 'Triggered when'],
            rows: [
              ['pergunta:ready', '{ formId, slug, totalSteps }', 'The embedded form finishes hydrating'],
              ['pergunta:resize', '{ height }', 'Content height changes (ResizeObserver)'],
              ['pergunta:stepChange', '{ fromStep, toStep, totalSteps }', 'Respondent moves between page_break steps'],
              ['pergunta:submit', '{ submissionId, slug, output }', 'Submission succeeds and returns serverOutput'],
              ['pergunta:close', '{}', 'Requests closing popup/drawer overlay'],
            ],
          },
          {
            kind: 'note',
            tone: 'info',
            title: 'Theme inheritance & reserved query params',
            text: 'When theme="auto", embed.js inspects the host page .dark class, data-theme attribute, and OS prefers-color-scheme, passing ?theme=light|dark to the iframe. The query keys embed, embedId, theme, and transparent are reserved and never leak into form prefill values.',
          },
        ],
      },
    ],
  },
  {
    slug: 'cli',
    path: '/docs/cli',
    group: 'Operations',
    navTitle: 'CLI & CI Testing',
    title: 'Forms-as-Code CLI (@pergunta/cli) & CI Testing',
    description:
      'Sync Pergunta forms with Git, run fixture tests in GitHub Actions CI, and promote drafts to production using personal Bearer API tokens.',
    dateModified: '2026-12-19',
    keywords: [
      'pergunta cli',
      'forms as code git sync',
      'ci form testing',
      'draft publish staging production',
    ],
    sections: [
      {
        id: 'commands',
        heading: 'Core CLI workflow',
        blocks: [
          {
            kind: 'p',
            text: 'Create a personal API token (POST /api/tokens) starting with pg_live_ and authenticate with PERGUNTA_TOKEN. Every form syncs cleanly into form.json (secrets stripped), client.js, server.js, and fixtures.json.',
          },
          {
            kind: 'code',
            language: 'bash',
            filename: 'terminal',
            code: `export PERGUNTA_URL="https://pergunta.eu"
export PERGUNTA_TOKEN="pg_live_..."

# 1. Pull forms into ./pergunta-forms/<slug>/
npx @pergunta/cli pull

# 2. Validate syntax and run saved fixtures against dry-run sandbox
npx @pergunta/cli test

# 3. Push updates and promote the draft snapshot to live production
npx @pergunta/cli push --publish`,
          },
        ],
      },
      {
        id: 'staging-production',
        heading: 'Staging vs. production snapshots',
        blocks: [
          {
            kind: 'p',
            text: 'Publishing freezes the current draft into publishedSnapshot. Anonymous visitors at /f/[slug] always see the last published snapshot, while authenticated workspace members can preview drafts at /f/[slug]?staging=1 before promoting.',
          },
        ],
      },
    ],
  },
  {
    slug: 'self-hosting',
    path: '/docs/self-hosting',
    group: 'Operations',
    navTitle: 'Self-Hosting (Coolify)',
    title: 'Self-Hosting Pergunta on Docker, Coolify, PostgreSQL & R2',
    description:
      'Production deployment guide for Pergunta using Dockerfile or Docker Compose on Coolify with decoupled PostgreSQL, built-in Better Auth (optional OIDC/OAuth/Auth0), AES-256-GCM encryption, Cloudflare R2, and Cloudflare Tunnel.',
    dateModified: '2026-12-18',
    keywords: [
      'self-host Pergunta',
      'Coolify form builder',
      'Docker Compose PostgreSQL form builder',
      'Cloudflare R2 uploads',
    ],
    sections: [
      {
        id: 'stack-overview',
        heading: 'Production stack overview',
        blocks: [
          {
            kind: 'p',
            text: 'Pergunta ships as a zero-native-SQLite Next.js 16 standalone container. All 11 application tables (forms, submissions, script_revisions, form_kv, webhook_deliveries, email_deliveries, workspaces, workspace_members, api_tokens, form_analytics_events, partial_submissions) and 4 Better Auth tables (user, session, account, verification) are created and seeded automatically on first boot — no manual migration step or external auth SaaS is required.',
          },
          {
            kind: 'ul',
            items: [
              'Dockerfile build pack (recommended with a separate Coolify PostgreSQL 16 database): expose port 3000 and set DATABASE_URL.',
              'Docker Compose build pack (docker-compose.yml): bundles app + postgres using internal expose (3000 & 5432) with zero host port conflicts.',
              'Local development without Postgres: omit DATABASE_URL and Pergunta runs automatically on embedded WASM PGlite at ./data/pglite.',
            ],
          },
        ],
      },
      {
        id: 'env-vars',
        heading: 'Environment variable reference',
        blocks: [
          {
            kind: 'table',
            headers: ['Variable', 'Required', 'Purpose'],
            rows: [
              ['DATABASE_URL', 'Production', 'PostgreSQL connection string (leave blank locally for PGlite)'],
              ['DATABASE_SSL', 'Optional', 'Force TLS ("true" | "false") for managed Postgres'],
              ['PERGUNTA_ENCRYPTION_KEY', 'Production', '32-byte hex key (openssl rand -hex 32) for AES-256-GCM secret encryption'],
              ['APP_BASE_URL', 'Production', 'Canonical public URL with no trailing slash (e.g. https://pergunta.eu)'],
              ['PERGUNTA_AUTH_SECRET', 'Production', '32-byte hex secret (openssl rand -hex 32) for Better Auth sessions'],
              ['AUTH_DISABLE_PASSWORD', 'Optional', 'Set to "true" to disable email/password login (SSO only)'],
              ['AUTH_DISABLE_SIGNUP', 'Optional', 'Set to "true" to disable open self-service account registration'],
              ['PERGUNTA_MULTI_TENANT', 'Optional', 'Set to "true" on multi-tenant SaaS so host payment/email env keys are never shared'],
              ['PERGUNTA_ALLOW_PRIVATE_FETCH', 'Optional', 'Trusted dev only — allows outbound fetch/SMTP to private/loopback IPs'],
              ['DATABASE_POOL_MAX', 'Optional', 'PostgreSQL connection pool max size (default 10)'],
              ['TRUST_PROXY', 'Optional', 'Trust reverse-proxy IP headers for rate limiting (default true)'],
              ['AUTH_OIDC_NAME', 'OIDC (optional)', 'Button label for your generic OIDC provider (e.g. Company SSO)'],
              ['AUTH_OIDC_ISSUER', 'OIDC (optional)', 'OIDC issuer base URL (Pergunta appends /.well-known/openid-configuration)'],
              ['AUTH_OIDC_CLIENT_ID', 'OIDC (optional)', 'OIDC Client ID'],
              ['AUTH_OIDC_CLIENT_SECRET', 'OIDC (optional)', 'OIDC Client Secret'],
              ['AUTH_GOOGLE_CLIENT_ID', 'Google (optional)', 'Google OAuth Client ID (pair with AUTH_GOOGLE_CLIENT_SECRET)'],
              ['AUTH_GITHUB_CLIENT_ID', 'GitHub (optional)', 'GitHub OAuth Client ID (pair with AUTH_GITHUB_CLIENT_SECRET)'],
              ['AUTH0_*', 'Legacy Auth0 (optional)', 'Optional legacy Auth0 v4 vars (AUTH0_DOMAIN, CLIENT_ID, CLIENT_SECRET, SECRET)'],
              ['R2_ACCOUNT_ID', 'R2 (optional)', 'Cloudflare account ID (or full S3 endpoint URL)'],
              ['R2_ENDPOINT', 'R2 (optional)', 'Optional explicit endpoint override (e.g. EU jurisdiction)'],
              ['R2_ACCESS_KEY_ID', 'R2 (optional)', 'R2 API token Access Key ID'],
              ['R2_SECRET_ACCESS_KEY', 'R2 (optional)', 'R2 API token Secret Access Key'],
              ['R2_BUCKET_NAME', 'R2 (optional)', 'Bucket name (e.g. pergunta-uploads)'],
              ['R2_PUBLIC_BASE_URL', 'R2 (optional)', 'Optional public CDN domain for cover & image blocks'],
              ['EMAIL_FROM', 'Email (optional)', 'Default From header for transactional notifications & receipts'],
              ['RESEND_API_KEY', 'Email (optional)', 'Resend API key for owner alerts and respondent receipts'],
              ['POSTMARK_SERVER_TOKEN', 'Email (optional)', 'Postmark Server Token (alternative to Resend/SMTP)'],
              ['SMTP_HOST / PORT / USER / PASS', 'Email (optional)', 'Generic SMTP transport via Nodemailer'],
              ['MOLLIE_API_KEY', 'Payments (optional)', 'Mollie API key for EU iDEAL / Bancontact / SEPA / Card'],
              ['STRIPE_SECRET_KEY / WEBHOOK_SECRET', 'Payments (optional)', 'Stripe Checkout secret key and webhook signing secret'],
            ],
          },
        ],
      },
      {
        id: 'r2-cors',
        heading: 'Cloudflare R2 storage & same-origin fallback',
        blocks: [
          {
            kind: 'p',
            text: 'Builder cover/image uploads post through same-origin /api/uploads/direct to avoid browser CORS errors. Respondent file and signature uploads attempt direct presigned PUT to R2 first and automatically fall back to same-origin /api/forms/[id]/uploads/direct if CORS blocks the browser request. Add your origin with PUT and Content-Type allowed in R2 Settings → CORS Policy for optimal direct-to-R2 throughput.',
          },
        ],
      },
      {
        id: 'health-check',
        heading: 'Health check verification',
        blocks: [
          {
            kind: 'p',
            text: 'Point Coolify’s health check to GET /api/health (expected HTTP 200). A healthy production container returns:',
          },
          {
            kind: 'code',
            language: 'json',
            filename: 'GET /api/health',
            code: `{
  "ok": true,
  "db": "postgres",
  "latencyMs": 3,
  "authMode": "better-auth",
  "betterAuthEnabled": true,
  "authProviders": {
    "emailPassword": true,
    "oidc": {
      "enabled": false,
      "name": "SSO (OIDC)",
      "providerId": "oidc"
    },
    "google": false,
    "github": false,
    "auth0": false
  },
  "auth0Configured": false,
  "r2Configured": true,
  "encryptionEnabled": true
}`,
          },
        ],
      },
    ],
  },
];

export function getDocPageBySlug(slug: string): DocPage | undefined {
  return DOCS_PAGES.find((page) => page.slug === slug);
}

export function getDocsSidebarGroups() {
  const groups: Array<{
    label: DocPage['group'];
    items: DocPage[];
  }> = [
    { label: 'Getting Started', items: [] },
    { label: 'Reference', items: [] },
    { label: 'Operations', items: [] },
  ];
  for (const page of DOCS_PAGES) {
    const group = groups.find((g) => g.label === page.group);
    group?.items.push(page);
  }
  return groups;
}
