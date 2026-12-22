import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, Check, Server } from 'lucide-react';
import {
  buildBreadcrumbJsonLd,
  buildFaqPageJsonLd,
  SITE_NAME,
  SITE_URL,
} from '@/lib/site';
import { JsonLd } from '@/components/marketing/JsonLd';
import { SiteFooter } from '@/components/marketing/SiteFooter';
import { SiteHeader } from '@/components/marketing/SiteHeader';

export const metadata: Metadata = {
  title: 'Pricing',
  description:
    'Simple EU Cloud pricing for Pergunta (Free, Pro €29/mo, Team €79/mo on pergunta.eu), plus 100% full-featured MIT self-hosting with zero license keys.',
  alternates: { canonical: '/pricing' },
};

const TIERS = [
  {
    name: 'Free',
    badge: 'EU Cloud',
    price: '€0',
    period: '/month · start in 10 seconds',
    description:
      'Build and launch programmable forms directly on pergunta.eu with zero setup and no credit card required.',
    ctaLabel: 'Start free',
    ctaHref: '/dashboard',
    highlighted: false,
    features: [
      'Unlimited forms · 250 submissions/month',
      'All 28 block types, multi-column rows & wizard steps',
      'QuickJS WASM isolated server runtime (32 MB / 2000ms)',
      'client.js hooks, ctx.kv, ctx.fetch, ctx.vies & HMAC webhooks',
      'Embed SDK (/embed.js), @pergunta/cli & DevTools REPL',
      '"Made with Pergunta" badge on public forms',
    ],
  },
  {
    name: 'Pro',
    badge: 'Most popular',
    price: '€29',
    period: '/month · EU Cloud',
    description:
      'For developers, studios, and growing products running production checkouts, intake flows, and quotes on pergunta.eu.',
    ctaLabel: 'Upgrade to Pro',
    ctaHref: '/dashboard?view=billing&plan=pro',
    highlighted: true,
    features: [
      'Everything in Free · 5,000 submissions/month',
      'Remove "Made with Pergunta" branding (hideBranding toggle)',
      'Mollie (iDEAL/Bancontact/SEPA) & Stripe blocks (0% fee)',
      'Auto-attached EU reverse-charge PDF invoices',
      'Pre-configured transactional emails & delivery replay',
      'Staging/production publish snapshots & funnel analytics',
    ],
  },
  {
    name: 'Team',
    badge: 'Agencies & EU teams',
    price: '€79',
    period: '/month · EU Cloud',
    description:
      'For product teams and agencies where ops/clients edit copy while engineers lock server logic, secrets, and CI workflows.',
    ctaLabel: 'Upgrade to Team',
    ctaHref: '/dashboard?view=billing&plan=team',
    highlighted: false,
    features: [
      'Everything in Pro · 25,000 submissions/month',
      'Unlimited workspaces & Ops/Editor vs. Developer RBAC',
      'Broken script key-reference warnings for non-dev editors',
      'Signed GDPR DPA (Data Processing Agreement)',
      'SSO / OIDC (Keycloak, Authentik, Google, GitHub, Auth0)',
      'Priority email & Slack support',
    ],
  },
];

const SELF_HOST_FEATURES = [
  'All 28 block types, QuickJS WASM sandbox & ctx.kv',
  'Team Workspaces & Ops/Editor vs. Developer RBAC',
  'Mollie / Stripe payments, EU VIES & PDF invoices',
  'Transactional emails, funnel analytics & partial saves',
  'Embed SDK (/embed.js) & @pergunta/cli CI workflows',
  'Zero license keys · unlimited forms & submissions',
];

const PRICING_FAQS = [
  {
    question: 'Why pay for Pergunta Cloud if self-hosting is MIT and includes everything?',
    answer:
      'You get the exact same full-featured codebase when you self-host under the MIT license. Teams choose Pergunta Cloud on pergunta.eu to skip running Docker, PostgreSQL, backups, SSL, Cloudflare R2, and email deliverability — and to get a signed GDPR DPA out of the box.',
  },
  {
    question: 'How do Mollie and Stripe payments work on pergunta.eu?',
    answer:
      'You connect your own Mollie or Stripe API keys once in Dashboard → Payments or right inside the Payment block inspector (with optional per-form overrides in encrypted Secrets). Keys are encrypted with AES-256-GCM, and payments go straight from your respondent to your own Mollie or Stripe account with 0% extra fee from Pergunta. On multi-tenant pergunta.eu, global operator keys are disabled so your funds and webhooks stay completely isolated.',
  },
  {
    question: 'Do I need an Auth0 account to use or self-host Pergunta?',
    answer:
      'No. Pergunta includes built-in email/password authentication via Better Auth backed directly by PostgreSQL (or PGlite locally), plus optional generic OIDC for Keycloak, Authentik, or Pocket ID. Auth0 remains an optional legacy adapter.',
  },
  {
    question: 'Is there any license key or artificial limit when I self-host?',
    answer:
      'No. The entire feature set — including RBAC workspaces, Mollie/Stripe payment blocks, PDF invoices, transactional emails, funnel analytics, and branding removal — is included in the MIT-licensed repository and Docker image.',
  },
];

const COMPARE_ROWS = [
  ['Hosting & Ops', 'EU Cloud (managed)', 'EU Cloud (managed)', 'EU Cloud (managed)', 'Your Docker / Coolify'],
  ['License', 'SaaS', 'SaaS', 'SaaS', 'MIT (Free forever)'],
  ['Submissions / month', '250', '5,000', '25,000', 'Unlimited'],
  ['28 Blocks & QuickJS WASM', 'Included', 'Included', 'Included', 'Included'],
  ['Embed SDK & @pergunta/cli', 'Included', 'Included', 'Included', 'Included'],
  ['Remove "Made with Pergunta"', '—', 'Included', 'Included', 'Included'],
  ['Mollie / Stripe (BYO key, 0% fee)', '—', 'Included', 'Included', 'Included'],
  ['PDF Invoices & Email Delivery', '—', 'Included (pre-configured)', 'Included (pre-configured)', 'Included (BYO SMTP/API)'],
  ['Staging Publish & Funnel Analytics', '—', 'Included', 'Included', 'Included'],
  ['Team RBAC (Editor vs Dev)', '—', '—', 'Included', 'Included'],
  ['Signed GDPR DPA & Backups', 'EU hosted', 'EU hosted', 'Included', 'Self-managed'],
];

export default function PricingPage() {
  const breadcrumbs = [
    { name: 'Home', path: '/' },
    { name: 'Pricing', path: '/pricing' },
  ];

  const offersJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: SITE_NAME,
    url: `${SITE_URL}/pricing`,
    applicationCategory: 'DeveloperApplication',
    offers: [
      {
        '@type': 'Offer',
        name: 'Pergunta Cloud Free',
        price: '0',
        priceCurrency: 'EUR',
      },
      {
        '@type': 'Offer',
        name: 'Pergunta Cloud Pro',
        price: '29',
        priceCurrency: 'EUR',
      },
      {
        '@type': 'Offer',
        name: 'Pergunta Cloud Team',
        price: '79',
        priceCurrency: 'EUR',
      },
      {
        '@type': 'Offer',
        name: 'Self-Hosted (MIT)',
        price: '0',
        priceCurrency: 'EUR',
      },
    ],
  };

  return (
    <div className="flex min-h-screen flex-col bg-white text-[#37352F]">
      <JsonLd data={buildBreadcrumbJsonLd(breadcrumbs)} />
      <JsonLd data={offersJsonLd} />
      <JsonLd data={buildFaqPageJsonLd(PRICING_FAQS)} />

      <SiteHeader />

      <main className="mx-auto w-full max-w-[1160px] flex-1 px-5 py-14 sm:px-6 sm:py-20">
        <header className="mx-auto max-w-[680px] text-center">
          <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-[#EBE9E4] bg-[#FAF9F7] px-3 py-1 text-[12px] font-medium text-[#787774]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#E04826]" />
            <span>EU Cloud on pergunta.eu · Or self-host free under MIT</span>
          </div>
          <h1 className="text-[38px] font-bold leading-[1.1] tracking-[-0.03em] text-[#191919] sm:text-[48px]">
            Simple pricing. Own your data.
          </h1>
          <p className="mt-4 text-[16.5px] leading-[1.6] text-[#55534E]">
            Run on managed EU infrastructure at pergunta.eu with zero DevOps, or
            deploy the exact same full-featured codebase on your own server
            under the MIT license.
          </p>
        </header>

        <div className="mt-12 grid grid-cols-1 gap-6 lg:grid-cols-3">
          {TIERS.map((tier) => (
            <div
              key={tier.name}
              className={`flex flex-col justify-between rounded-xl border p-7 ${
                tier.highlighted
                  ? 'border-[#F9CFC4] bg-[#FAF9F7]'
                  : 'border-[#EBE9E4] bg-white'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-[19px] font-semibold text-[#191919]">
                    {tier.name}
                  </h2>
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

                <div className="mt-5 flex items-baseline gap-2">
                  <span className="text-[36px] font-bold tracking-[-0.03em] text-[#191919]">
                    {tier.price}
                  </span>
                  <span className="text-[13px] text-[#787774]">
                    {tier.period}
                  </span>
                </div>

                <p className="mt-3 text-[14px] leading-relaxed text-[#55534E]">
                  {tier.description}
                </p>

                <ul className="mt-6 space-y-2.5 border-t border-[#EBE9E4] pt-6 text-[13.5px] text-[#37352F]">
                  {tier.features.map((feat) => (
                    <li key={feat} className="flex items-start gap-2.5">
                      <Check
                        className={`mt-0.5 h-4 w-4 shrink-0 ${
                          tier.highlighted ? 'text-[#E04826]' : 'text-[#787774]'
                        }`}
                      />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-8">
                <Link
                  href={tier.ctaHref}
                  className={`flex h-10 w-full items-center justify-center gap-2 rounded-md text-[14px] font-medium transition-colors ${
                    tier.highlighted
                      ? 'bg-[#191919] text-white hover:bg-[#2F2F2F]'
                      : 'border border-[#DCDAD3] bg-white text-[#191919] hover:bg-[#FAF9F7]'
                  }`}
                >
                  <span>{tier.ctaLabel}</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>
          ))}
        </div>

        {/* Full-Featured Self-Hosted MIT Banner */}
        <section className="mt-8 rounded-xl border border-[#EBE9E4] bg-[#FAF9F7] p-7 sm:p-8">
          <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
            <div className="max-w-[540px]">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#F9CFC4] bg-[#FEF3F0] px-2.5 py-0.5 text-[11px] font-medium text-[#E04826]">
                <Server className="h-3 w-3" />
                <span>Self-Hosted · MIT License · €0 forever</span>
              </div>
              <h2 className="mt-3 text-[22px] font-bold tracking-[-0.02em] text-[#191919]">
                Prefer your own server? Self-host the full Pro platform for free.
              </h2>
              <p className="mt-2 text-[14px] leading-relaxed text-[#55534E]">
                Every feature in Pergunta Pro and Team is included under the MIT
                license with zero license keys or per-response caps. Deploy on
                Docker or Coolify with PostgreSQL and Cloudflare R2 in minutes.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-2 text-[13px] text-[#37352F] sm:grid-cols-2 lg:min-w-[420px]">
              {SELF_HOST_FEATURES.map((feat) => (
                <div key={feat} className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#E04826]" />
                  <span>{feat}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-[#EBE9E4] pt-5">
            <Link
              href="/docs/self-hosting"
              className="inline-flex h-9 items-center gap-2 rounded-md bg-[#191919] px-4 text-[13.5px] font-medium text-white transition-colors hover:bg-[#2F2F2F]"
            >
              <span>Self-hosting guide</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <a
              href="https://github.com/fristicool/pergunta"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-9 items-center gap-2 rounded-md border border-[#DCDAD3] bg-white px-4 text-[13.5px] font-medium text-[#191919] transition-colors hover:bg-[#F5F5F4]"
            >
              <span>View on GitHub</span>
            </a>
          </div>
        </section>

        <section className="mt-16">
          <h2 className="text-[24px] font-bold tracking-[-0.02em] text-[#191919]">
            Compare plans
          </h2>
          <div className="mt-6 overflow-x-auto rounded-lg border border-[#EBE9E4]">
            <table className="w-full min-w-[720px] border-collapse text-left text-[13.5px]">
              <thead>
                <tr className="border-b border-[#EBE9E4] bg-[#FAF9F7]">
                  <th className="px-4 py-3 text-[12px] font-semibold uppercase tracking-[0.04em] text-[#787774]">
                    Feature
                  </th>
                  <th className="px-4 py-3 text-[12px] font-semibold uppercase tracking-[0.04em] text-[#191919]">
                    Free (Cloud)
                  </th>
                  <th className="px-4 py-3 text-[12px] font-semibold uppercase tracking-[0.04em] text-[#E04826]">
                    Pro (Cloud)
                  </th>
                  <th className="px-4 py-3 text-[12px] font-semibold uppercase tracking-[0.04em] text-[#191919]">
                    Team (Cloud)
                  </th>
                  <th className="px-4 py-3 text-[12px] font-semibold uppercase tracking-[0.04em] text-[#191919]">
                    Self-Hosted (MIT)
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EBE9E4]">
                {COMPARE_ROWS.map((row) => (
                  <tr key={row[0]}>
                    <td className="px-4 py-3 font-medium text-[#37352F]">
                      {row[0]}
                    </td>
                    <td className="px-4 py-3 text-[#55534E]">{row[1]}</td>
                    <td className="px-4 py-3 font-medium text-[#191919]">
                      {row[2]}
                    </td>
                    <td className="px-4 py-3 text-[#55534E]">{row[3]}</td>
                    <td className="px-4 py-3 font-medium text-[#191919]">
                      {row[4]}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="mx-auto mt-16 max-w-[780px]">
          <h2 className="text-[24px] font-bold tracking-[-0.02em] text-[#191919]">
            Pricing FAQ
          </h2>
          <dl className="mt-6 divide-y divide-[#EBE9E4] border-y border-[#EBE9E4]">
            {PRICING_FAQS.map((item) => (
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
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
