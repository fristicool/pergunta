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
    pergunta: 'Yes (27 block types)',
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
    pergunta: 'Yes (node:vm, 2000ms)',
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
    capability: 'Self-hostable (Docker / Coolify / PostgreSQL / R2)',
    pergunta: 'Yes',
    tally: 'No (SaaS only)',
    typeform: 'No (SaaS only)',
  },
];

export interface CompetitorPage {
  slug: 'tally' | 'typeform';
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
      'Honest comparison of Pergunta vs Typeform for engineering teams: Focused one-at-a-time mode, custom JavaScript hooks, sandboxed node:vm server scripts, KV state, JSON schema, and self-hosting on PostgreSQL + R2.',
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
];

export function getCompetitorBySlug(slug: string): CompetitorPage | undefined {
  return COMPETITOR_PAGES.find((page) => page.slug === slug);
}
