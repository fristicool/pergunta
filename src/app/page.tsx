import type { Metadata } from 'next';
import Link from 'next/link';
import {
  ArrowRight,
  BookOpen,
  Braces,
  CheckCircle2,
  Code2,
  Database,
  Play,
  ShieldCheck,
  Terminal,
  Webhook,
} from 'lucide-react';
import { COMPARISON_ROWS } from '@/lib/comparisons';
import { FAQ_ITEMS } from '@/lib/docs-content';
import { RECIPE_ARTICLES } from '@/lib/recipes-content';
import {
  JSON_LD_ORGANIZATION,
  JSON_LD_SOFTWARE_APPLICATION,
  SHOWCASE_DEMO_PATH,
  SITE_DEFINITION,
  SITE_DESCRIPTION,
  SITE_TITLE_DEFAULT,
  buildFaqPageJsonLd,
} from '@/lib/site';
import { FORM_TEMPLATES } from '@/lib/templates';
import { JsonLd } from '@/components/marketing/JsonLd';
import { SiteFooter } from '@/components/marketing/SiteFooter';
import { SiteHeader } from '@/components/marketing/SiteHeader';

export const metadata: Metadata = {
  title: {
    absolute: SITE_TITLE_DEFAULT,
  },
  description: SITE_DESCRIPTION,
  alternates: {
    canonical: '/',
  },
};

const CAPABILITIES = [
  {
    icon: Braces,
    title: '28 block types + /slash canvas',
    description:
      'Repeater rows, computed formulas, async combobox, collapsible sections, page_break step wizards, radio/multiselect cards, slider, NPS scale, file upload, signature pad, markdown, callouts, and hidden prefill fields.',
  },
  {
    icon: Code2,
    title: 'Sandboxed client.js hooks',
    description:
      'Write onLoad, onChange, onDebouncedChange, onBlur, onStepChange, and onBeforeSubmit hooks with form.setValue, setOptions, setError, focus, scrollTo, goToPage, and debounced/cached form.callAction().',
  },
  {
    icon: ShieldCheck,
    title: 'Isolated QuickJS WASM runtime',
    description:
      'Run onBeforeLoad, Named Server Actions, and onSubmit inside a fresh QuickJS-NG WebAssembly isolate (32 MB memory, 512 KB stack, CPU interrupt timeout) with DNS rebinding & redirect SSRF defense.',
  },
  {
    icon: Database,
    title: 'Persistent ctx.kv state',
    description:
      'Built-in SQL/PostgreSQL key-value store (ctx.kv.get, set, incr, delete, list) for live seat inventory, sequential invoice numbers, single-use coupon codes, and duplicate-submission guards.',
  },
  {
    icon: Webhook,
    title: 'HMAC-SHA256 signed webhooks',
    description:
      'ctx.webhook() signs payloads with X-Pergunta-Signature, retries transient 5xx failures automatically, encrypts secrets with AES-256-GCM at rest, logs deliveries, and supports 1-click Replay.',
  },
  {
    icon: Terminal,
    title: 'Form DevTools, REPL & JSON sync',
    description:
      'Inspect live form.values and errors at ?debug=1, view console logs with ms timing, execute REPL expressions, run isolated dry-run test fixtures, restore script revisions, and sync forms as JSON.',
  },
];

const HERO_SNIPPET = `// client.js — reactive EU VAT validation + debounced API lookup
async function onChange(fieldKey, value, form) {
  if (fieldKey === 'vatNumber' && form.values.needInvoice) {
    const valid = /^[A-Z]{2}[A-Z0-9]{8,12}$/.test(String(value || '').toUpperCase());
    form.setError('vatNumber', valid ? null : 'Enter a valid EU VAT number');
  }
}

// server.js — isolated QuickJS WASM onSubmit with persistent ctx.kv
async function onSubmit({ values, ctx }) {
  const count = (values.attendees || []).length;
  const total = Number((count * 100 * 1.21).toFixed(2));
  const seq = await ctx.kv.incr('booking_seq', 1);
  return { referenceCode: 'PG-' + String(seq).padStart(6, '0'), total };
}`;

export default function HomePage() {
  const showcaseTemplates = FORM_TEMPLATES.filter((t) => t.id !== 'blank');

  return (
    <div className="flex min-h-screen flex-col bg-white text-[#37352F]">
      <JsonLd data={JSON_LD_ORGANIZATION} />
      <JsonLd data={JSON_LD_SOFTWARE_APPLICATION} />
      <JsonLd data={buildFaqPageJsonLd(FAQ_ITEMS)} />

      <SiteHeader />

      <main className="flex-1">
        {/* Hero */}
        <section className="border-b border-[#EBE9E4] bg-white">
          <div className="mx-auto max-w-[1160px] px-5 pb-16 pt-16 sm:px-6 sm:pb-20 sm:pt-20">
            <div className="max-w-[780px]">
              <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-[#EBE9E4] bg-[#FAF9F7] px-3 py-1 text-[12px] font-medium text-[#787774]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#E04826]" />
                <span>Self-hostable · Next.js 16 + PostgreSQL + Cloudflare R2</span>
              </div>

              <h1 className="text-[40px] font-bold leading-[1.08] tracking-[-0.035em] text-[#191919] sm:text-[54px]">
                The programmable form platform for teams.
              </h1>

              <p className="mt-5 max-w-[680px] text-[17px] leading-[1.6] text-[#55534E] sm:text-[18px]">
                {SITE_DEFINITION}
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Link
                  href="/dashboard"
                  className="inline-flex h-10 items-center gap-2 rounded-md bg-[#191919] px-5 text-[14px] font-medium text-white transition-colors hover:bg-[#2F2F2F]"
                >
                  <span>Start building</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>

                <Link
                  href={SHOWCASE_DEMO_PATH}
                  className="inline-flex h-10 items-center gap-2 rounded-md border border-[#DCDAD3] bg-white px-4 text-[14px] font-medium text-[#37352F] transition-colors hover:bg-[#F5F5F4]"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>Try live demo</span>
                </Link>

                <Link
                  href="/docs"
                  className="inline-flex h-10 items-center gap-2 rounded-md px-3.5 text-[14px] font-medium text-[#787774] transition-colors hover:bg-[#F5F5F4] hover:text-[#37352F]"
                >
                  <BookOpen className="h-4 w-4" />
                  <span>Read docs</span>
                </Link>
              </div>

              <dl className="mt-10 grid max-w-[680px] grid-cols-2 gap-4 border-t border-[#EBE9E4] pt-6 sm:grid-cols-4">
                <div>
                  <dt className="text-[11.5px] uppercase tracking-[0.06em] text-[#9B9A97]">
                    Blocks
                  </dt>
                  <dd className="mt-0.5 text-[20px] font-semibold text-[#191919]">
                    28 types
                  </dd>
                </div>
                <div>
                  <dt className="text-[11.5px] uppercase tracking-[0.06em] text-[#9B9A97]">
                    Server Sandbox
                  </dt>
                  <dd className="mt-0.5 text-[20px] font-semibold text-[#191919]">
                    QuickJS WASM
                  </dd>
                </div>
                <div>
                  <dt className="text-[11.5px] uppercase tracking-[0.06em] text-[#9B9A97]">
                    Webhooks
                  </dt>
                  <dd className="mt-0.5 text-[20px] font-semibold text-[#191919]">
                    HMAC-256
                  </dd>
                </div>
                <div>
                  <dt className="text-[11.5px] uppercase tracking-[0.06em] text-[#9B9A97]">
                    Database
                  </dt>
                  <dd className="mt-0.5 text-[20px] font-semibold text-[#191919]">
                    PostgreSQL
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        </section>

        {/* Code + Live Form Split Section */}
        <section className="border-b border-[#EBE9E4] bg-[#FAF9F7]">
          <div className="mx-auto max-w-[1160px] px-5 py-16 sm:px-6 sm:py-20">
            <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div>
                <h2 className="text-[28px] font-bold tracking-[-0.025em] text-[#191919]">
                  Simple document canvas on top. Real code underneath.
                </h2>
                <p className="mt-2 max-w-[600px] text-[15px] text-[#787774]">
                  Toggle the <code className="rounded bg-[#EFEFEE] px-1.5 py-0.5 font-mono text-[13px] text-[#37352F]">&lt;/&gt; Scripts</code> drawer whenever visual rules aren’t enough.
                </p>
              </div>
              <Link
                href={`${SHOWCASE_DEMO_PATH}?debug=1`}
                className="inline-flex items-center gap-1.5 text-[13.5px] font-medium text-[#E04826] hover:underline"
              >
                <span>Open live form with DevTools</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="overflow-hidden rounded-xl border border-[#2A2A28] bg-[#191918] lg:col-span-7">
                <div className="flex items-center justify-between border-b border-[#2A2A28] px-4 py-2.5 text-[12px] font-mono text-[#A8A7A2]">
                  <span>client.js · server.js</span>
                  <span className="text-[#7C7B76]">QuickJS WASM · 32 MB · 2000ms</span>
                </div>
                <pre className="overflow-x-auto p-5 font-mono text-[12.5px] leading-[1.7] text-[#ECEBE8]">
                  <code>{HERO_SNIPPET}</code>
                </pre>
              </div>

              <div className="flex flex-col justify-between rounded-xl border border-[#EBE9E4] bg-white p-6 lg:col-span-5">
                <div className="space-y-4">
                  <div className="flex items-center justify-between border-b border-[#EBE9E4] pb-3">
                    <div>
                      <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#9B9A97]">
                        Live Form Output
                      </div>
                      <div className="text-[15px] font-semibold text-[#191919]">
                        Event Ticket &amp; VAT Checkout
                      </div>
                    </div>
                    <span className="rounded-full bg-[#FEF3F0] px-2.5 py-0.5 text-[11.5px] font-medium text-[#E04826]">
                      Live
                    </span>
                  </div>

                  <div className="space-y-2.5 text-[13.5px]">
                    <div className="flex items-center justify-between rounded-md border border-[#EBE9E4] bg-[#FAF9F7] px-3 py-2">
                      <span className="text-[#787774]">Attendees (repeater)</span>
                      <span className="font-medium text-[#191919]">2 rows</span>
                    </div>
                    <div className="flex items-center justify-between rounded-md border border-[#EBE9E4] bg-[#FAF9F7] px-3 py-2">
                      <span className="text-[#787774]">Total (incl. 21% VAT)</span>
                      <span className="font-mono font-semibold text-[#191919]">€242.00</span>
                    </div>
                    <div className="rounded-md border border-[#F9CFC4] bg-[#FEF3F0] px-3 py-2 text-[12.5px] text-[#B83214]">
                      <div className="flex items-center gap-1.5 font-medium">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>EU VAT verified: BE0123456789</span>
                      </div>
                    </div>
                    <div className="rounded-md border border-[#EBE9E4] bg-[#191918] px-3 py-2.5 font-mono text-[12px] text-[#ECEBE8]">
                      {`{ "referenceCode": "PG-000042", "total": 242 }`}
                    </div>
                  </div>
                </div>

                <div className="mt-5 flex items-center justify-between border-t border-[#EBE9E4] pt-4 text-[13px]">
                  <Link
                    href="/docs/recipes/eu-vat-validation"
                    className="font-medium text-[#37352F] hover:text-[#E04826]"
                  >
                    Read VAT recipe →
                  </Link>
                  <Link
                    href={SHOWCASE_DEMO_PATH}
                    className="font-medium text-[#E04826] hover:underline"
                  >
                    Try it live →
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Fact-Dense Capability Breakdown */}
        <section className="border-b border-[#EBE9E4] bg-white">
          <div className="mx-auto max-w-[1160px] px-5 py-16 sm:px-6 sm:py-20">
            <h2 className="text-[28px] font-bold tracking-[-0.025em] text-[#191919]">
              Everything developers rebuild around SaaS form tools
            </h2>
            <p className="mt-2 max-w-[640px] text-[15px] text-[#787774]">
              Ship interactive calculators, stateful booking flows, and validated
              API-backed intakes inside one self-hostable app.
            </p>

            <div className="mt-10 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {CAPABILITIES.map((cap) => {
                const Icon = cap.icon;
                return (
                  <div
                    key={cap.title}
                    className="rounded-lg border border-[#EBE9E4] bg-white p-5 transition-colors hover:border-[#DCDAD3]"
                  >
                    <div className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#EBE9E4] bg-[#FAF9F7] text-[#191919]">
                      <Icon className="h-4 w-4" />
                    </div>
                    <h3 className="mt-3.5 text-[15.5px] font-semibold text-[#191919]">
                      {cap.title}
                    </h3>
                    <p className="mt-1.5 text-[13.5px] leading-[1.6] text-[#787774]">
                      {cap.description}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Templates Preview */}
        <section className="border-b border-[#EBE9E4] bg-[#FAF9F7]">
          <div className="mx-auto max-w-[1160px] px-5 py-16 sm:px-6 sm:py-20">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
              <div>
                <h2 className="text-[28px] font-bold tracking-[-0.025em] text-[#191919]">
                  Production templates with real scripts
                </h2>
                <p className="mt-2 text-[15px] text-[#787774]">
                  Inspect the full block JSON, client hooks, and server actions
                  behind every built-in template.
                </p>
              </div>
              <Link
                href="/templates"
                className="inline-flex items-center gap-1 text-[13.5px] font-medium text-[#E04826] hover:underline"
              >
                <span>View all templates</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            <div className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {showcaseTemplates.map((template) => (
                <Link
                  key={template.id}
                  href={`/templates/${template.id}`}
                  className="group flex flex-col justify-between rounded-lg border border-[#EBE9E4] bg-white p-5 transition-colors hover:border-[#37352F]"
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-xl" aria-hidden="true">
                        {template.icon}
                      </span>
                      <span className="rounded bg-[#F5F5F4] px-2 py-0.5 text-[11px] font-medium text-[#787774]">
                        {template.category}
                      </span>
                    </div>
                    <h3 className="mt-3 text-[15.5px] font-semibold text-[#191919] group-hover:text-[#E04826]">
                      {template.name}
                    </h3>
                    <p className="mt-1.5 text-[13.5px] leading-relaxed text-[#787774]">
                      {template.description}
                    </p>
                  </div>
                  <div className="mt-4 text-[12.5px] font-medium text-[#37352F]">
                    Inspect schema &amp; scripts →
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </section>

        {/* Honest Comparison Table */}
        <section className="border-b border-[#EBE9E4] bg-white">
          <div className="mx-auto max-w-[1160px] px-5 py-16 sm:px-6 sm:py-20">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
              <div>
                <h2 className="text-[28px] font-bold tracking-[-0.025em] text-[#191919]">
                  Pergunta vs Tally vs Typeform
                </h2>
                <p className="mt-2 max-w-[620px] text-[15px] text-[#787774]">
                  Tally and Typeform are great managed SaaS products for no-code
                  teams. Pergunta is built for developers who want real code,
                  DevTools, and self-hosted PostgreSQL ownership.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[13.5px] font-medium">
                <Link href="/vs/tally" className="text-[#E04826] hover:underline">
                  vs Tally →
                </Link>
                <Link href="/vs/typeform" className="text-[#E04826] hover:underline">
                  vs Typeform →
                </Link>
                <Link href="/vs/formsort" className="text-[#E04826] hover:underline">
                  vs Formsort →
                </Link>
                <Link href="/vs/fillout" className="text-[#E04826] hover:underline">
                  vs Fillout →
                </Link>
                <Link href="/vs/custom-code" className="text-[#E04826] hover:underline">
                  vs Custom Code →
                </Link>
              </div>
            </div>

            <div className="mt-8 overflow-x-auto rounded-lg border border-[#EBE9E4]">
              <table className="w-full min-w-[640px] border-collapse text-left text-[13.5px]">
                <thead>
                  <tr className="border-b border-[#EBE9E4] bg-[#FAF9F7]">
                    <th className="px-4 py-3 text-[12px] font-semibold uppercase tracking-[0.04em] text-[#787774]">
                      Capability
                    </th>
                    <th className="px-4 py-3 text-[12px] font-semibold uppercase tracking-[0.04em] text-[#191919]">
                      Pergunta
                    </th>
                    <th className="px-4 py-3 text-[12px] font-semibold uppercase tracking-[0.04em] text-[#787774]">
                      Tally
                    </th>
                    <th className="px-4 py-3 text-[12px] font-semibold uppercase tracking-[0.04em] text-[#787774]">
                      Typeform
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EBE9E4]">
                  {COMPARISON_ROWS.map((row) => (
                    <tr key={row.capability}>
                      <td className="px-4 py-3 font-medium text-[#37352F]">
                        {row.capability}
                      </td>
                      <td className="px-4 py-3 font-medium text-[#191919]">
                        {row.pergunta}
                      </td>
                      <td className="px-4 py-3 text-[#787774]">{row.tally}</td>
                      <td className="px-4 py-3 text-[#787774]">{row.typeform}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Recipes Strip */}
        <section className="border-b border-[#EBE9E4] bg-[#FAF9F7]">
          <div className="mx-auto max-w-[1160px] px-5 py-16 sm:px-6 sm:py-20">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
              <div>
                <h2 className="text-[28px] font-bold tracking-[-0.025em] text-[#191919]">
                  Copy-paste developer recipes
                </h2>
                <p className="mt-2 text-[15px] text-[#787774]">
                  Practical guides with complete client.js, server.js, and
                  webhook verification code.
                </p>
              </div>
              <Link
                href="/docs/recipes"
                className="text-[13.5px] font-medium text-[#E04826] hover:underline"
              >
                Browse all recipes →
              </Link>
            </div>

            <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2">
              {RECIPE_ARTICLES.map((recipe) => (
                <Link
                  key={recipe.slug}
                  href={recipe.path}
                  className="rounded-lg border border-[#EBE9E4] bg-white p-5 transition-colors hover:border-[#37352F]"
                >
                  <div className="text-[11.5px] font-medium text-[#9B9A97]">
                    {recipe.useCase} · {recipe.readingTime}
                  </div>
                  <h3 className="mt-1.5 text-[15.5px] font-semibold text-[#191919]">
                    {recipe.title}
                  </h3>
                  <p className="mt-1.5 text-[13.5px] leading-relaxed text-[#787774]">
                    {recipe.description}
                  </p>
                </Link>
              ))}
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section className="bg-white">
          <div className="mx-auto max-w-[820px] px-5 py-16 sm:px-6 sm:py-20">
            <h2 className="text-[28px] font-bold tracking-[-0.025em] text-[#191919]">
              Frequently asked questions
            </h2>
            <dl className="mt-8 divide-y divide-[#EBE9E4] border-y border-[#EBE9E4]">
              {FAQ_ITEMS.map((item) => (
                <div key={item.question} className="py-5">
                  <dt className="text-[15.5px] font-semibold text-[#191919]">
                    {item.question}
                  </dt>
                  <dd className="mt-2 text-[14.5px] leading-[1.7] text-[#55534E]">
                    {item.answer}
                  </dd>
                </div>
              ))}
            </dl>

            <div className="mt-12 rounded-xl border border-[#EBE9E4] bg-[#FAF9F7] p-7 text-center">
              <h3 className="text-[22px] font-bold tracking-[-0.02em] text-[#191919]">
                Ready to build your first programmable form?
              </h3>
              <p className="mx-auto mt-2 max-w-[460px] text-[14.5px] text-[#787774]">
                Launch the builder or test our seeded Event Ticket &amp; VAT
                Checkout form with Form DevTools enabled.
              </p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <Link
                  href="/dashboard"
                  className="inline-flex h-10 items-center gap-2 rounded-md bg-[#191919] px-5 text-[14px] font-medium text-white hover:bg-[#2F2F2F]"
                >
                  <span>Open dashboard</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  href="/docs/quickstart"
                  className="inline-flex h-10 items-center rounded-md border border-[#DCDAD3] bg-white px-4 text-[14px] font-medium text-[#37352F] hover:bg-[#F5F5F4]"
                >
                  3-minute quickstart
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
