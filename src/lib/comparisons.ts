import type { FaqItem } from './docs-content';

export interface ComparisonRow {
  capability: string;
  pergunta: string;
  tally: string;
  typeform: string;
}

export const COMPARISON_ROWS: ComparisonRow[] = [
  {
    capability: 'Notion-like /slash block editor',
    pergunta: 'Yes (28 block types + native Payment)',
    tally: 'Yes',
    typeform: 'Guided card builder',
  },
  {
    capability: 'Multi-column rows & collapsible sections',
    pergunta: 'Yes (native)',
    tally: 'Yes (columns)',
    typeform: 'Limited',
  },
  {
    capability: 'Reactive client.js hooks (onLoad, onChange, onBlur, onBeforeSubmit)',
    pergunta: 'Yes (sandboxed JS)',
    tally: 'No (visual rules only)',
    typeform: 'No (visual rules only)',
  },
  {
    capability: 'Debounced Named Server Actions (form.callAction)',
    pergunta: 'Yes (debounce + cache)',
    tally: 'No',
    typeform: 'No',
  },
  {
    capability: 'Sandboxed server-side onSubmit runtime',
    pergunta: 'Yes (QuickJS WASM, 2000ms)',
    tally: 'No (use external webhooks)',
    typeform: 'No (use external webhooks)',
  },
  {
    capability: 'Persistent per-form KV state (ctx.kv)',
    pergunta: 'Yes (built-in SQL/PG)',
    tally: 'No',
    typeform: 'No',
  },
  {
    capability: 'HMAC-SHA256 signed webhooks + retry + replay log',
    pergunta: 'Yes (X-Pergunta-Signature)',
    tally: 'Basic webhooks',
    typeform: 'Signed webhooks (no built-in replay UI)',
  },
  {
    capability: 'Form DevTools + live REPL + test fixtures',
    pergunta: 'Yes (?debug=1)',
    tally: 'No',
    typeform: 'No',
  },
  {
    capability: 'Bidirectional JSON form-as-code schema',
    pergunta: 'Yes (Zod-validated)',
    tally: 'No',
    typeform: 'REST API JSON',
  },
  {
    capability: 'Team RBAC (Editor vs Developer/Admin)',
    pergunta: 'Yes (locked scripts + broken-key warnings)',
    tally: 'Shared workspace',
    typeform: 'Enterprise tiers',
  },
  {
    capability: 'Embed SDK (inline auto-height, popup, drawer)',
    pergunta: 'Yes (/embed.js + React wrapper)',
    tally: 'Yes',
    typeform: 'Yes',
  },
  {
    capability: 'Native EU payments (Mollie iDEAL/SEPA + Stripe)',
    pergunta: 'Yes (server-authoritative)',
    tally: 'Stripe only',
    typeform: 'Stripe only',
  },
  {
    capability: 'Transactional emails + PDF receipts + replay',
    pergunta: 'Yes (Resend, Postmark, SMTP)',
    tally: 'Basic emails',
    typeform: 'Basic emails',
  },
  {
    capability: 'Self-hostable (Docker / Coolify / PostgreSQL / R2)',
    pergunta: 'Yes',
    tally: 'No (SaaS only)',
    typeform: 'No (SaaS only)',
  },
];

export interface CompetitorPage {
  slug: 'tally' | 'typeform' | 'formsort' | 'fillout' | 'custom-code';
  path: string;
  name: string;
  title: string;
  headline: string;
  description: string;
  summary: string;
  chooseCompetitorWhen: string[];
  choosePerguntaWhen: string[];
  rows: Array<{
    capability: string;
    pergunta: string;
    competitor: string;
  }>;
  codeProofTitle: string;
  codeProofDescription: string;
  codeProof: string;
  faqs: FaqItem[];
}

export const COMPETITOR_PAGES: CompetitorPage[] = [
  {
    slug: 'tally',
    path: '/vs/tally',
    name: 'Tally',
    title: 'Pergunta vs Tally — Developer-First Tally Alternative',
    headline: 'Pergunta vs Tally: same /slash calm, real JavaScript underneath',
    description:
      'Honest comparison of Pergunta vs Tally for developers: /slash block editor, custom JavaScript hooks, sandboxed server-side onSubmit actions, persistent KV state, DevTools, JSON form-as-code, and self-hosting.',
    summary:
      'Tally excels as a generous, zero-setup SaaS form builder for non-technical creators. Pergunta borrows that minimalist Notion-like /slash authoring experience and adds what engineering teams usually have to bolt on with Zapier, custom Next.js routes, and external Redis databases.',
    chooseCompetitorWhen: [
      'You want a managed SaaS tool with native Stripe payments, Notion/Google Sheets sync, and zero server maintenance.',
      'Your forms only need visual conditional logic and simple calculated numbers without custom JavaScript or external API lookups.',
      'Non-technical teammates run the entire workflow without touching Git or Docker.',
    ],
    choosePerguntaWhen: [
      'You need real client.js validation (like EU VAT formats on blur), dynamic options, or debounced postal code lookups.',
      'You want server-side onSubmit logic, allowlisted ctx.fetch() calls with encrypted secrets, or persistent ctx.kv inventory/invoice counters.',
      'You prefer self-hosting on Coolify/Docker with PostgreSQL and Cloudflare R2, plus bidirectional JSON form-as-code and Form DevTools.',
    ],
    rows: COMPARISON_ROWS.map((row) => ({
      capability: row.capability,
      pergunta: row.pergunta,
      competitor: row.tally,
    })),
    codeProofTitle: 'What takes 3 SaaS tools with Tally fits in one form script in Pergunta',
    codeProofDescription:
      'Check remaining seats from persistent KV, prevent overselling, generate a sequential invoice number, and send an HMAC-signed webhook directly from onSubmit().',
    codeProof: `async function onSubmit({ values, formMeta, ctx }) {
  const qty = Math.max(1, Number(values.seats || 1));
  const sold = Number((await ctx.kv.get('seats_sold')) || 0);
  if (sold + qty > 50) throw new Error('Workshop sold out');

  await ctx.kv.incr('seats_sold', qty);
  const seq = await ctx.kv.incr('invoice_seq', 1);
  const referenceCode = 'INV-2026-' + String(seq).padStart(4, '0');

  await ctx.webhook('https://hooks.example.com/orders', {
    referenceCode,
    email: values.email,
    qty,
  }, { secret: ctx.secrets.WEBHOOK_SECRET, maxRetries: 2 });

  return { message: 'Confirmed!', referenceCode };
}`,
    faqs: [
      {
        question: 'Is Pergunta a drop-in open-source Tally alternative for developers?',
        answer:
          'Pergunta matches Tally’s clean /slash document editor, multi-column rows, and distraction-free respondent experience while targeting developer teams that need programmable client/server scripts, JSON form-as-code, DevTools, and self-hosting on Docker/Coolify + PostgreSQL.',
      },
      {
        question: 'Can I still use Pergunta without writing any JavaScript?',
        answer:
          'Yes. Simple forms, conditional visibleIf rules, repeater lists, and {{ expression }} formulas work right from the visual block canvas and inspector without opening the </> Scripts drawer.',
      },
    ],
  },
  {
    slug: 'typeform',
    path: '/vs/typeform',
    name: 'Typeform',
    title: 'Pergunta vs Typeform — Programmable Self-Hosted Alternative',
    headline: 'Pergunta vs Typeform: focused flows without SaaS lock-in',
    description:
      'Honest comparison of Pergunta vs Typeform for engineering teams: Focused one-at-a-time mode, custom JavaScript hooks, sandboxed QuickJS WASM server scripts, KV state, JSON schema, and self-hosting on PostgreSQL + R2.',
    summary:
      'Typeform pioneered polished one-question-at-a-time forms and offers a mature marketing ecosystem of CRM integrations. Pergunta provides a Focused (one-at-a-time) layout mode alongside Doc Scroll and Split Cover, while replacing rigid branching SaaS limits with real JavaScript, DevTools, and self-hosted data ownership.',
    chooseCompetitorWhen: [
      'You want turnkey marketing polish, HubSpot/Salesforce/Slack marketplace apps, and fully managed SaaS hosting.',
      'Your budget covers per-response SaaS tiers and you do not need custom server-side code or private database residency.',
      'Designers and marketers manage surveys independently with no developer involvement.',
    ],
    choosePerguntaWhen: [
      'You want full data ownership in your own PostgreSQL database and Cloudflare R2 bucket with zero per-response pricing.',
      'Your forms act like mini-apps: live API lookups, dynamic pricing recomputed server-side, atomic KV counters, and HMAC webhook retries.',
      'You want automated dry-run fixtures, a live REPL console, script revision history, and version-controlled JSON schemas.',
    ],
    rows: COMPARISON_ROWS.map((row) => ({
      capability: row.capability,
      pergunta: row.pergunta,
      competitor: row.typeform,
    })),
    codeProofTitle: 'Three layout modes — including Typeform-style Focused flow',
    codeProofDescription:
      'Switch any form between doc scroll, split cover, and focused (keyboard Enter ↵ one-at-a-time) in JSON or the builder theme panel while keeping full scripting power.',
    codeProof: `{
  "theme": {
    "layout": "focused",
    "font": "sans",
    "colorMode": "light",
    "accentColor": "#191919",
    "submitLabel": "Complete registration"
  }
}`,
    faqs: [
      {
        question: 'Does Pergunta support Typeform’s one-question-at-a-time UX?',
        answer:
          'Yes. Pergunta includes three layout modes: Doc Scroll (Tally-style), Split Cover (40% banner + 60% form), and Focused (one question at a time with keyboard Enter navigation and progress bar).',
      },
      {
        question: 'Why self-host Pergunta instead of paying per response on Typeform?',
        answer:
          'Self-hosting Pergunta on Docker/Coolify stores every form, submission, KV entry, and webhook log inside your own PostgreSQL database and keeps uploaded files private in your own Cloudflare R2 bucket — with no per-response caps or vendor lock-in.',
      },
    ],
  },
  {
    slug: 'formsort',
    path: '/vs/formsort',
    name: 'Formsort',
    title: 'Pergunta vs Formsort — Git-Tested Forms Without $279+/mo Pricing',
    headline: 'Pergunta vs Formsort: Git-tested programmable forms for every team',
    description:
      'Honest comparison of Pergunta vs Formsort: @pergunta/cli pull/push/test, staging vs production snapshots, QuickJS WASM server scripts, Mollie & Stripe payments, EU sovereignty, and MIT self-hosting vs $279+/mo SaaS.',
    summary:
      'Formsort built an impressive enterprise form studio aimed at funded healthcare and fintech teams starting at $279+/mo. Pergunta brings the same Git-tested, staging/production, team-role workflow to product teams and EU agencies — free to self-host with all Pro features under MIT, or €29–€79/mo on Pergunta EU Cloud.',
    chooseCompetitorWhen: [
      'You are an enterprise US healthcare/fintech team that specifically requires managed SOC 2 / HIPAA BAAs and dedicated solutions engineering.',
      'You prefer paying $279+/mo for a fully managed closed-source SaaS studio with custom design themes out of the box.',
    ],
    choosePerguntaWhen: [
      'You want Git-synced forms (@pergunta/cli pull/push/test), draft/publish snapshots, and Editor vs Developer RBAC without $279+/mo SaaS seats.',
      'You need EU-sovereign self-hosting on your own Coolify/Docker + PostgreSQL + Cloudflare R2 stack, with built-in Mollie (iDEAL/Bancontact/SEPA) and real-time EU VIES VAT validation.',
      'Your engineers want direct JavaScript hooks (client.js + QuickJS WASM server.js) and persistent ctx.kv instead of clicking through proprietary visual rule trees.',
    ],
    rows: [
      { capability: 'Starting price', pergunta: '€0 (MIT) / €29 EU Cloud', competitor: '$279+/mo SaaS' },
      { capability: 'Git sync & CI testing CLI', pergunta: 'Yes (@pergunta/cli)', competitor: 'Yes (managed API)' },
      { capability: 'Staging vs Production publish snapshots', pergunta: 'Yes (?staging=1)', competitor: 'Yes (environments)' },
      { capability: 'Team RBAC (Ops Editor vs Dev)', pergunta: 'Yes (Admin / Dev / Editor)', competitor: 'Yes (enterprise)' },
      { capability: 'Sandboxed server-side JS runtime', pergunta: 'Yes (QuickJS WASM)', competitor: 'External API/webhooks only' },
      { capability: 'Native EU payments (Mollie + Stripe)', pergunta: 'Yes (server-authoritative)', competitor: 'Custom integration' },
      { capability: 'EU VIES VAT & PDF reverse-charge invoices', pergunta: 'Built-in (ctx.vies + pdf-lib)', competitor: 'No' },
      { capability: 'Self-hostable (PostgreSQL + R2)', pergunta: 'Yes (Docker / Coolify)', competitor: 'No (SaaS only)' },
    ],
    codeProofTitle: 'Git-tested forms-as-code in 3 commands',
    codeProofDescription:
      'Pull form schemas and scripts into Git, validate fixtures in GitHub Actions CI, and promote drafts to production safely.',
    codeProof: `export PERGUNTA_URL="https://pergunta.eu"
export PERGUNTA_TOKEN="pg_live_..."

npx @pergunta/cli pull
npx @pergunta/cli test
npx @pergunta/cli push --publish`,
    faqs: [
      {
        question: 'How does Pergunta compare to Formsort for engineering-led teams?',
        answer:
          'Both support environment promotion, version control, and separating designers/ops from engineers. Pergunta differentiates by offering full-featured MIT self-hosting (€0) and EU Cloud plans (€29–€79/mo) instead of $279+/mo SaaS tiers, an isolated QuickJS WASM server runtime with ctx.kv, and EU-native B2B commerce (Mollie, VIES VAT, PDF invoices).',
      },
      {
        question: 'Can I preview draft changes without affecting live respondents?',
        answer:
          'Yes. Clicking Publish freezes the current form into publishedSnapshot. Live visitors at /f/[slug] continue seeing the published version while authenticated teammates inspect drafts at /f/[slug]?staging=1.',
      },
    ],
  },
  {
    slug: 'fillout',
    path: '/vs/fillout',
    name: 'Fillout',
    title: 'Pergunta vs Fillout — Real Code & Self-Hosting vs No-Code Integrations',
    headline: 'Pergunta vs Fillout: real JavaScript & EU ownership beyond no-code glue',
    description:
      'Honest comparison of Pergunta vs Fillout: QuickJS WASM server actions, persistent ctx.kv, Mollie + Stripe payments, Better Auth self-hosting, team RBAC, and privacy-first funnel analytics.',
    summary:
      'Fillout shines when your workflow centers on Airtable, Notion, HubSpot, and Salesforce databases with zero code. Pergunta is the better fit when forms need real backend logic, encrypted API secrets, EU-sovereign self-hosting, Mollie payments, and strict Editor vs Developer role separation.',
    chooseCompetitorWhen: [
      'Your ops team lives inside Airtable, Notion, HubSpot, or Google Sheets and wants instant two-way native sync without writing JavaScript.',
      'You want managed SaaS scheduling embeds and PDF visual mapping with zero self-hosting.',
    ],
    choosePerguntaWhen: [
      'Your forms require server-side API orchestration (ctx.fetch + encrypted secrets), atomic KV inventory (ctx.kv), or HMAC-signed webhooks with replay logs.',
      'You want EU B2B checkout built in: Mollie (iDEAL, Bancontact, SEPA), real-time EU VIES reverse-charge VAT validation, and auto-attached PDF invoices.',
      'You need to self-host everything inside your own PostgreSQL database and Cloudflare R2 bucket with zero per-response pricing.',
    ],
    rows: [
      { capability: 'Airtable / HubSpot native sync', pergunta: 'Via ctx.webhook() / ctx.fetch()', competitor: 'Yes (native connectors)' },
      { capability: 'Client JS hooks & async combobox', pergunta: 'Yes (sandboxed client.js)', competitor: 'Limited custom logic' },
      { capability: 'Server-side JS runtime (QuickJS WASM)', pergunta: 'Yes (32 MB isolate, 2000ms)', competitor: 'No' },
      { capability: 'Persistent per-form KV store (ctx.kv)', pergunta: 'Yes (built-in Postgres)', competitor: 'No' },
      { capability: 'Native Mollie + Stripe checkout', pergunta: 'Yes (server-authoritative)', competitor: 'Stripe only' },
      { capability: 'Built-in transactional emails + retry', pergunta: 'Yes (Resend, Postmark, SMTP)', competitor: 'Yes' },
      { capability: 'Privacy-first funnel analytics & partials', pergunta: 'Yes (Postgres, no cookies)', competitor: 'Yes (SaaS)' },
      { capability: 'Self-hostable (Docker / Coolify / MIT)', pergunta: 'Yes', competitor: 'No (SaaS only)' },
    ],
    codeProofTitle: 'Real server logic without Zapier glue',
    codeProofDescription:
      'Validate an EU VAT number live against the European Commission VIES API and apply reverse-charge VAT right inside server.js.',
    codeProof: `async function onSubmit({ values, ctx }) {
  const vat = await ctx.vies.checkVat(values.vatNumber, { sellerCountry: 'NL' });
  const subtotal = (values.seats || 1) * 49;
  const total = Number((subtotal * (1 + vat.effectiveVatRate / 100)).toFixed(2));
  return { validVat: vat.valid, reverseCharge: vat.reverseChargeEligible, vatRate: vat.effectiveVatRate, total };
}`,
    faqs: [
      {
        question: 'When should I pick Fillout over Pergunta?',
        answer:
          'Pick Fillout if your primary goal is syncing simple forms straight into Airtable, Notion, or HubSpot with no custom code and no self-hosting requirement.',
      },
      {
        question: 'Does Pergunta support Mollie and EU VAT out of the box?',
        answer:
          'Yes. Pergunta includes a native payment block supporting both Mollie (iDEAL, Bancontact, SEPA, Card) and Stripe with server-authoritative pricing, ctx.vies.checkVat() for EU reverse charge, and generated PDF invoice attachments.',
      },
    ],
  },
  {
    slug: 'custom-code',
    path: '/vs/custom-code',
    name: 'Custom Next.js Code',
    title: 'Pergunta vs Custom Next.js Forms (Cursor / Claude Code)',
    headline: 'Why use Pergunta instead of generating a Next.js form with Cursor or Claude Code?',
    description:
      'An honest answer for developers: AI coding tools can generate one bespoke React + Zod form in 10 minutes. Here is why teams use Pergunta once they maintain 5–30 production forms.',
    summary:
      'AI coding agents like Cursor and Claude Code make it effortless to scaffold a single Next.js + Zod + Postgres form. The real cost is never the first form — it is maintaining 20 forms over two years while marketing asks to reorder fields, ops needs a submission inbox with CSV export, finance wants webhook/email replay, and every checkout needs idempotent Mollie/Stripe handlers.',
    chooseCompetitorWhen: [
      'You are building a single, deeply bespoke core product workflow (like your primary SaaS onboarding wizard) that lives tightly coupled inside your main application UI.',
      'Only engineers ever touch the copy, labels, options, and validation rules, and you do not need a standalone submission inbox or replay UI.',
    ],
    choosePerguntaWhen: [
      'You manage 5–50 intake, quote, booking, checkout, or triage forms and do not want 20 bespoke API routes, migrations, and webhook handlers sprawling across your repo.',
      'Non-technical teammates (ops, marketing, clients) need to safely edit copy, blocks, themes, and email templates without opening PRs — while RBAC locks scripts, domains, and secrets for developers.',
      'You want submission storage, partial capture, funnel drop-off analytics, webhook HMAC signing + 1-click replay, PDF invoices, and Embed SDK (/embed.js) already solved once and tested in CI.',
    ],
    rows: [
      { capability: 'First simple form build time', pergunta: '2 minutes (/slash)', competitor: '5–15 minutes (AI prompt)' },
      { capability: 'Ops/Marketing edits copy without Git PR', pergunta: 'Yes (Editor role)', competitor: 'No (requires dev PR)' },
      { capability: 'Guardrails when a field key is renamed', pergunta: 'Yes (live broken-ref warning)', competitor: 'Compile-time (if typed)' },
      { capability: 'Submission inbox + CSV export + search', pergunta: 'Built-in', competitor: 'Build & maintain yourself' },
      { capability: 'Webhook HMAC signing + delivery log + 1-click replay', pergunta: 'Built-in', competitor: 'Build & maintain yourself' },
      { capability: 'Transactional email log + retry', pergunta: 'Built-in (Resend/Postmark/SMTP)', competitor: 'Build & maintain yourself' },
      { capability: 'Mollie & Stripe webhook verification + KV reserve', pergunta: 'Built-in payment block', competitor: 'Build per-form boilerplate' },
      { capability: 'Privacy-first funnel analytics & partial submissions', pergunta: 'Built-in Postgres', competitor: 'Build & maintain yourself' },
      { capability: 'Embed SDK (auto-height, popup, drawer)', pergunta: 'Built-in (/embed.js)', competitor: 'Build & maintain yourself' },
    ],
    codeProofTitle: 'You still keep Git, CI, and TypeScript discipline — without the sprawl',
    codeProofDescription:
      'Every form is pure Zod-validated JSON + client.js + server.js. Edit logic in VS Code or Cursor, run fixtures in CI, and let ops edit copy safely in the browser.',
    codeProof: `# Still use Cursor/Claude Code to write client.js & server.js!
pergunta-forms/
  eu-ticket-checkout/
    form.json       # Ops edits labels/blocks in browser
    client.js       # Engineers own hooks in Git
    server.js       # QuickJS WASM + ctx.kv + ctx.vies
    fixtures.json   # Verified via \`pergunta test\` in CI`,
    faqs: [
      {
        question: 'Can I still write form logic with Cursor or Claude Code?',
        answer:
          'Yes — that is actually the best workflow. Pull your forms with @pergunta/cli pull, write and review client.js, server.js, and fixtures.json with your AI coding tool in Git, run pergunta test in CI, and let non-technical teammates tweak labels and options safely in the visual builder.',
      },
      {
        question: 'Does Pergunta eliminate backend boilerplate for 20+ forms?',
        answer:
          'Yes. Instead of building 20 separate routes for uploads, rate limiting, Mollie/Stripe webhooks, email retries, partial saves, funnel analytics, and CSV exports, every Pergunta form inherits those production primitives automatically.',
      },
    ],
  },
];

export function getCompetitorBySlug(slug: string): CompetitorPage | undefined {
  return COMPETITOR_PAGES.find((page) => page.slug === slug);
}
