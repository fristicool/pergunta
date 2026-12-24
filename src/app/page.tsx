import type { Metadata } from 'next';
import Link from 'next/link';
import {
  ArrowRight,
  Braces,
  Check,
  CheckCircle2,
  CreditCard,
  FileText,
  Play,
  Server,
  ShieldCheck,
  Terminal,
  Users,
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

const USE_CASES = [
  {
    badge: '0% ticket fee',
    title: 'Events, Workshops & Trainings',
    description:
      'Repeatable attendee rows, atomic ctx.kv seat caps, Bancontact/iDEAL/SEPA via your own Mollie account, and automatic EU reverse-charge PDF invoices right after payment.',
    roi: '€1,000 in tickets = €0 Pergunta fee (vs €60–€90 on ticketing platforms)',
    ctaLabel: 'Try live ticket checkout →',
    href: SHOWCASE_DEMO_PATH,
  },
  {
    badge: 'Client + Dev RBAC',
    title: 'Web Agencies & Client Projects',
    description:
      'Stop spending 2–4 days coding custom Next.js or PHP payment and quote forms per client. Developers lock scripts & secrets; clients get Editor RBAC with broken-key warnings. Embed inline, popup, or drawer via /embed.js.',
    roi: 'Ship in 30 min instead of 3 days — zero Zapier hacks',
    ctaLabel: 'Explore Embed SDK & RBAC →',
    href: '/docs/embed',
  },
  {
    badge: 'Server-authoritative',
    title: 'B2B Quotes & API-Backed Intakes',
    description:
      'Live seat and tier pricing calculators, debounced ctx.fetch lookups with SSRF allowlists, EU VIES VAT verification, and HMAC-SHA256 webhooks with 1-click Replay.',
    roi: 'Server-verified totals — never trust client-side prices',
    ctaLabel: 'Inspect SaaS quote template →',
    href: '/templates/saas-quote',
  },
];

const CAPABILITIES = [
  {
    icon: CreditCard,
    title: 'Native Mollie & Stripe payments (0% fee)',
    description:
      'Accept iDEAL, Bancontact, SEPA, and cards straight to your own Mollie or Stripe account with server-authoritative pricing and zero Pergunta transaction fee. Test keys work free on Free Cloud.',
  },
  {
    icon: FileText,
    title: 'EU VIES VAT & automatic PDF invoices',
    description:
      'Validate EU VAT numbers live via ctx.vies, calculate 21% VAT or reverse-charge totals, generate A4 PDF invoices/receipts automatically, and email them with delivery logs and 1-click retry.',
  },
  {
    icon: Braces,
    title: '28 blocks, /slash canvas & Embed SDK',
    description:
      'Repeater rows, computed formulas, multi-column rows, collapsible sections, step wizards, signature pads, and file uploads. Embed inline with auto-height, popup modal, or drawer via /embed.js.',
  },
  {
    icon: ShieldCheck,
    title: 'Isolated QuickJS WASM + ctx.kv state',
    description:
      'Run onBeforeLoad, onBeforePay, Named Server Actions, and onSubmit inside a 32 MB QuickJS-NG WebAssembly isolate with persistent SQL/PG ctx.kv inventory and DNS/redirect SSRF defense.',
  },
  {
    icon: Users,
    title: 'Team RBAC (Clients/Ops vs. Developers)',
    description:
      'Let clients and ops teams edit copy safely on the /slash canvas while developers lock scripts, API secrets, and payment keys — with automatic warnings if an edit breaks a script reference.',
  },
  {
    icon: Terminal,
    title: 'DevTools, @pergunta/cli & HMAC webhooks',
    description:
      'Debug live state at ?debug=1 with a REPL and dry-run fixtures, manage forms as Git-tested JSON with @pergunta/cli, and deliver X-Pergunta-Signature HMAC-SHA256 webhooks with 1-click Replay.',
  },
];

const PRICING_PREVIEW_TIERS = [
  {
    name: 'Free',
    price: '€0',
    period: '/mo · EU Cloud',
    badge: 'No credit card',
    highlighted: false,
    bullets: [
      'Unlimited forms · 250 submissions/month',
      'Test-mode Mollie & Stripe + PDF invoice download',
      '28 blocks, QuickJS WASM, ctx.kv & @pergunta/cli',
    ],
    ctaLabel: 'Start free',
    href: '/dashboard',
  },
  {
    name: 'Pro',
    price: '€29',
    period: '/mo · EU Cloud',
    badge: 'Most popular',
    highlighted: true,
    bullets: [
      'Live Mollie & Stripe payments (0% extra fee)',
      'Auto-emailed EU reverse-charge PDF invoices',
      '5,000 submissions/mo · hide branding · 3 workspaces',
    ],
    ctaLabel: 'Upgrade to Pro',
    href: '/dashboard?view=billing&plan=pro',
  },
  {
    name: 'Team',
    price: '€79',
    period: '/mo · EU Cloud',
    badge: 'Agencies & EU teams',
    highlighted: false,
    bullets: [
      'Unlimited client workspaces & Ops/Dev RBAC',
      '25,000 submissions/mo · broken script-key warnings',
      'Signed GDPR DPA, SSO/OIDC & priority support',
    ],
    ctaLabel: 'Upgrade to Team',
    href: '/dashboard?view=billing&plan=team',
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
            <div className="max-w-[820px]">
              <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-[#EBE9E4] bg-[#FAF9F7] px-3 py-1 text-[12px] font-medium text-[#787774]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#E04826]" />
                <span>EU Cloud &amp; MIT Self-Hosted · 0% Payment Fee · GDPR-Ready</span>
              </div>

              <h1 className="text-[40px] font-bold leading-[1.08] tracking-[-0.035em] text-[#191919] sm:text-[54px]">
                Paid forms, EU VAT invoices &amp; real code — in one builder.
              </h1>

              <p className="mt-5 max-w-[690px] text-[17px] leading-[1.6] text-[#55534E] sm:text-[18px]">
                Combine a Notion-simple <code className="rounded bg-[#EFEFEE] px-1.5 py-0.5 font-mono text-[15px] text-[#37352F]">/slash</code> editor with native Mollie (iDEAL, Bancontact, SEPA) &amp; Stripe payments at 0% extra fee, live EU VIES VAT validation &amp; reverse-charge PDF invoices, persistent seat limits (<code className="rounded bg-[#EFEFEE] px-1.5 py-0.5 font-mono text-[15px] text-[#37352F]">ctx.kv</code>), client/dev RBAC, and isolated QuickJS WASM scripts — without fragile Zapier chains or 3 days of custom boilerplate.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Link
                  href="/dashboard"
                  className="inline-flex h-10 items-center gap-2 rounded-md bg-[#191919] px-5 text-[14px] font-medium text-white transition-colors hover:bg-[#2F2F2F]"
                >
                  <span>Start free</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>

                <Link
                  href={SHOWCASE_DEMO_PATH}
                  className="inline-flex h-10 items-center gap-2 rounded-md border border-[#DCDAD3] bg-white px-4 text-[14px] font-medium text-[#37352F] transition-colors hover:bg-[#F5F5F4]"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>Try live VAT &amp; ticket demo</span>
                </Link>

                <Link
                  href="/pricing"
                  className="inline-flex h-10 items-center gap-2 rounded-md px-3.5 text-[14px] font-medium text-[#787774] transition-colors hover:bg-[#F5F5F4] hover:text-[#37352F]"
                >
                  <span>Pricing (€0–€79)</span>
                </Link>
              </div>

              <p className="mt-3.5 text-[13px] text-[#787774]">
                Free EU Cloud (no credit card) · Test Mollie &amp; Stripe keys included · Or self-host 100% free under MIT
              </p>

              <dl className="mt-10 grid max-w-[740px] grid-cols-2 gap-4 border-t border-[#EBE9E4] pt-6 sm:grid-cols-4">
                <div>
                  <dt className="text-[11.5px] uppercase tracking-[0.06em] text-[#9B9A97]">
                    Payment Fee
                  </dt>
                  <dd className="mt-0.5 text-[20px] font-semibold text-[#191919]">
                    0% extra
                  </dd>
                  <dd className="mt-0.5 text-[12px] text-[#787774]">
                    Mollie &amp; Stripe BYO keys
                  </dd>
                </div>
                <div>
                  <dt className="text-[11.5px] uppercase tracking-[0.06em] text-[#9B9A97]">
                    EU Billing
                  </dt>
                  <dd className="mt-0.5 text-[20px] font-semibold text-[#191919]">
                    VIES + PDF
                  </dd>
                  <dd className="mt-0.5 text-[12px] text-[#787774]">
                    Auto reverse-charge invoices
                  </dd>
                </div>
                <div>
                  <dt className="text-[11.5px] uppercase tracking-[0.06em] text-[#9B9A97]">
                    Server Sandbox
                  </dt>
                  <dd className="mt-0.5 text-[20px] font-semibold text-[#191919]">
                    QuickJS WASM
                  </dd>
                  <dd className="mt-0.5 text-[12px] text-[#787774]">
                    32 MB isolate + ctx.kv
                  </dd>
                </div>
                <div>
                  <dt className="text-[11.5px] uppercase tracking-[0.06em] text-[#9B9A97]">
                    Deployment
                  </dt>
                  <dd className="mt-0.5 text-[20px] font-semibold text-[#191919]">
                    EU Cloud / MIT
                  </dd>
                  <dd className="mt-0.5 text-[12px] text-[#787774]">
                    €0–€79/mo or free self-host
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        </section>

        {/* 3 High-Value Flows */}
        <section className="border-b border-[#EBE9E4] bg-white">
          <div className="mx-auto max-w-[1160px] px-5 py-16 sm:px-6 sm:py-20">
            <div className="max-w-[680px]">
              <h2 className="text-[28px] font-bold tracking-[-0.025em] text-[#191919]">
                Built for the 3 flows Tally &amp; Typeform can’t handle
              </h2>
              <p className="mt-2 text-[15px] text-[#787774]">
                No fragile webhook chains, no extra ticketing commissions, and no
                rebuilding checkout boilerplate for every client project.
              </p>
            </div>

            <div className="mt-9 grid grid-cols-1 gap-5 lg:grid-cols-3">
              {USE_CASES.map((item) => (
                <div
                  key={item.title}
                  className="flex flex-col justify-between rounded-xl border border-[#EBE9E4] bg-[#FAF9F7] p-6"
                >
                  <div>
                    <span className="inline-flex rounded-full border border-[#F9CFC4] bg-[#FEF3F0] px-2.5 py-0.5 text-[11px] font-medium text-[#E04826]">
                      {item.badge}
                    </span>
                    <h3 className="mt-3.5 text-[18px] font-semibold text-[#191919]">
                      {item.title}
                    </h3>
                    <p className="mt-2 text-[14px] leading-[1.6] text-[#55534E]">
                      {item.description}
                    </p>
                  </div>

                  <div className="mt-5 space-y-3 border-t border-[#EBE9E4] pt-4">
                    <div className="rounded-md border border-[#EBE9E4] bg-white px-3 py-2 text-[12.5px] font-medium text-[#191919]">
                      {item.roi}
                    </div>
                    <Link
                      href={item.href}
                      className="inline-flex text-[13.5px] font-medium text-[#E04826] hover:underline"
                    >
                      {item.ctaLabel}
                    </Link>
                  </div>
                </div>
              ))}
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
                      <span className="text-[#787774]">1. Attendees (repeater)</span>
                      <span className="font-mono text-[12.5px] font-semibold text-[#191919]">
                        2 rows · €242.00 incl. 21% VAT
                      </span>
                    </div>
                    <div className="rounded-md border border-[#F9CFC4] bg-[#FEF3F0] px-3 py-2 text-[12.5px] text-[#B83214]">
                      <div className="flex items-center gap-1.5 font-medium">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        <span>2. EU VIES VAT verified: BE0123456789 · Reverse-charge ready</span>
                      </div>
                    </div>
                    <div className="flex items-center justify-between rounded-md border border-[#EBE9E4] bg-[#FAF9F7] px-3 py-2">
                      <span className="text-[#787774]">3. Mollie / Stripe checkout</span>
                      <span className="text-[12.5px] font-medium text-[#191919]">
                        iDEAL · Bancontact · Card · 0% fee
                      </span>
                    </div>
                    <div className="flex items-center justify-between rounded-md border border-[#B7E0D2] bg-[#EDF7F3] px-3 py-2 text-[12.5px] text-[#0F766E]">
                      <span className="font-medium">4. A4 PDF invoice emailed</span>
                      <span className="font-mono font-semibold">INV-2026-0042.pdf</span>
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

        {/* Compact Pricing Preview */}
        <section className="border-b border-[#EBE9E4] bg-white">
          <div className="mx-auto max-w-[1160px] px-5 py-16 sm:px-6 sm:py-20">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
              <div>
                <h2 className="text-[28px] font-bold tracking-[-0.025em] text-[#191919]">
                  Simple EU Cloud pricing — 0% payment fee
                </h2>
                <p className="mt-2 max-w-[600px] text-[15px] text-[#787774]">
                  Test Mollie &amp; Stripe checkouts free on Free Cloud. Upgrade
                  only when you go live, or self-host the entire platform free
                  under MIT.
                </p>
              </div>
              <Link
                href="/pricing"
                className="inline-flex items-center gap-1 text-[13.5px] font-medium text-[#E04826] hover:underline"
              >
                <span>Compare all plans</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            <div className="mt-8 grid grid-cols-1 gap-5 lg:grid-cols-3">
              {PRICING_PREVIEW_TIERS.map((tier) => (
                <div
                  key={tier.name}
                  className={`flex flex-col justify-between rounded-xl border p-6 ${
                    tier.highlighted
                      ? 'border-[#F9CFC4] bg-[#FAF9F7]'
                      : 'border-[#EBE9E4] bg-white'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-[18px] font-semibold text-[#191919]">
                        {tier.name}
                      </h3>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                          tier.highlighted
                            ? 'bg-[#FEF3F0] text-[#E04826]'
                            : 'bg-[#F4F2EE] text-[#787774]'
                        }`}
                      >
                        {tier.badge}
                      </span>
                    </div>
                    <div className="mt-4 flex items-baseline gap-1.5">
                      <span className="text-[32px] font-bold tracking-[-0.03em] text-[#191919]">
                        {tier.price}
                      </span>
                      <span className="text-[13px] text-[#787774]">
                        {tier.period}
                      </span>
                    </div>
                    <ul className="mt-5 space-y-2 border-t border-[#EBE9E4] pt-4 text-[13.5px] text-[#37352F]">
                      {tier.bullets.map((bullet) => (
                        <li key={bullet} className="flex items-start gap-2">
                          <Check
                            className={`mt-0.5 h-4 w-4 shrink-0 ${
                              tier.highlighted
                                ? 'text-[#E04826]'
                                : 'text-[#787774]'
                            }`}
                          />
                          <span>{bullet}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <Link
                    href={tier.href}
                    className={`mt-6 flex h-9 w-full items-center justify-center gap-1.5 rounded-md text-[13.5px] font-medium transition-colors ${
                      tier.highlighted
                        ? 'bg-[#191919] text-white hover:bg-[#2F2F2F]'
                        : 'border border-[#DCDAD3] bg-white text-[#191919] hover:bg-[#FAF9F7]'
                    }`}
                  >
                    <span>{tier.ctaLabel}</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              ))}
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#EBE9E4] bg-[#FAF9F7] px-5 py-3.5 text-[13.5px] text-[#55534E]">
              <div className="flex items-center gap-2">
                <Server className="h-4 w-4 shrink-0 text-[#E04826]" />
                <span>
                  <strong className="text-[#191919]">
                    Or self-host 100% of Pro &amp; Team free under MIT
                  </strong>{' '}
                  — Docker Compose or Coolify, zero license keys, unlimited
                  submissions.
                </span>
              </div>
              <div className="flex items-center gap-4 text-[13px] font-medium">
                <Link
                  href="/docs/self-hosting"
                  className="text-[#E04826] hover:underline"
                >
                  Self-hosting guide →
                </Link>
                <Link
                  href="/pricing"
                  className="text-[#37352F] hover:text-[#E04826]"
                >
                  Full pricing →
                </Link>
              </div>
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
                Build your first paid EU form in minutes
              </h3>
              <p className="mx-auto mt-2 max-w-[500px] text-[14.5px] text-[#787774]">
                Start free on EU Cloud with no credit card — test-mode Mollie
                &amp; Stripe checkouts and EU VAT PDF invoices are included so
                you can try the full flow before upgrading.
              </p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <Link
                  href="/dashboard"
                  className="inline-flex h-10 items-center gap-2 rounded-md bg-[#191919] px-5 text-[14px] font-medium text-white hover:bg-[#2F2F2F]"
                >
                  <span>Start free</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  href={SHOWCASE_DEMO_PATH}
                  className="inline-flex h-10 items-center rounded-md border border-[#DCDAD3] bg-white px-4 text-[14px] font-medium text-[#37352F] hover:bg-[#F5F5F4]"
                >
                  Try live VAT &amp; ticket demo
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
