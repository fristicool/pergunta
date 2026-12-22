import type { Metadata } from 'next';
import Link from 'next/link';
import { buildBreadcrumbJsonLd } from '@/lib/site';
import { JsonLd } from '@/components/marketing/JsonLd';
import { SiteFooter } from '@/components/marketing/SiteFooter';
import { SiteHeader } from '@/components/marketing/SiteHeader';

export const metadata: Metadata = {
  title: 'Privacy Policy',
  description:
    'GDPR-compliant Privacy Policy for Pergunta (pergunta.eu): EU data residency, zero telemetry in self-hosted mode, encryption at rest, sub-processors, and data subject rights.',
  alternates: { canonical: '/privacy' },
};

export default function PrivacyPage() {
  const breadcrumbs = [
    { name: 'Home', path: '/' },
    { name: 'Privacy Policy', path: '/privacy' },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-white text-[#37352F]">
      <JsonLd data={buildBreadcrumbJsonLd(breadcrumbs)} />
      <SiteHeader />

      <main className="mx-auto w-full max-w-[760px] flex-1 px-5 py-14 sm:px-6 sm:py-16">
        <header className="border-b border-[#EBE9E4] pb-6">
          <div className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[#9B9A97]">
            Legal · GDPR
          </div>
          <h1 className="mt-1.5 text-[34px] font-bold tracking-[-0.03em] text-[#191919]">
            Privacy Policy
          </h1>
          <p className="mt-2 text-[14px] text-[#787774]">
            Last updated: December 19, 2026
          </p>
        </header>

        <article className="mt-8 space-y-8 text-[15px] leading-[1.7] text-[#37352F]">
          <section className="space-y-3">
            <h2 className="text-[20px] font-semibold text-[#191919]">
              1. Who is responsible for your data
            </h2>
            <p>
              This policy explains how <strong>Pergunta</strong> (<code>https://pergunta.eu</code>)
              processes personal data under the EU General Data Protection Regulation (GDPR). For
              self-hosted installations of the MIT-licensed repository, the operator deploying
              Pergunta acts as the sole data controller — Pergunta sends <strong>zero telemetry</strong>{' '}
              or analytics back to our servers.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-[20px] font-semibold text-[#191919]">
              2. Data we process on pergunta.eu
            </h2>
            <ul className="list-disc space-y-1.5 pl-5">
              <li>
                <strong>Workspace accounts:</strong> Name, email address, and salted password hash
                (stored in PostgreSQL via Better Auth) or OIDC subject identifier if SSO is enabled.
              </li>
              <li>
                <strong>Form definitions &amp; submissions:</strong> Blocks, scripts, KV entries,
                webhook delivery logs, and respondent submission payloads entered by form owners and
                respondents.
              </li>
              <li>
                <strong>Uploaded files:</strong> Stored privately inside Cloudflare R2 (or inline
                for local testing) and accessed exclusively via authenticated, short-lived presigned
                download URLs.
              </li>
              <li>
                <strong>Encrypted secrets:</strong> Per-form API tokens and webhook secrets are
                encrypted at rest using AES-256-GCM (<code>PERGUNTA_ENCRYPTION_KEY</code>).
              </li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-[20px] font-semibold text-[#191919]">
              3. Cookies, tracking &amp; fonts
            </h2>
            <p>
              Pergunta uses only strictly necessary session cookies for authenticated workspace
              access. All typography (Plus Jakarta Sans &amp; JetBrains Mono) is self-hosted — we
              do not make runtime requests to Google Fonts or load third-party advertising trackers.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-[20px] font-semibold text-[#191919]">
              4. Lawful bases, retention &amp; sub-processors
            </h2>
            <p>
              On Managed EU Cloud (<code>pergunta.eu</code>), we process account data to perform
              our contract with you (GDPR Art. 6(1)(b)), security/rate-limit logs for legitimate
              interests (Art. 6(1)(f)), and billing/VAT records for legal obligations (Art. 6(1)(c)).
              Form submissions are retained until deleted by the workspace owner or upon account
              deletion. When configured, sub-processors may include:
            </p>
            <ul className="list-disc space-y-1.5 pl-5">
              <li><strong>EU hosting &amp; PostgreSQL infrastructure</strong> (EU region) — application hosting and database storage.</li>
              <li><strong>Cloudflare R2</strong> (optional EU jurisdiction) — private file upload object storage.</li>
              <li><strong>Transactional email provider</strong> (Resend, Postmark, or customer SMTP) — owner alerts and respondent receipts.</li>
              <li><strong>Payment provider</strong> (Mollie or Stripe, customer-owned keys) — checkout processing directly to the workspace&apos;s own merchant account.</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-[20px] font-semibold text-[#191919]">
              5. Script isolation &amp; outbound data
            </h2>
            <p>
              Form server scripts run in isolated QuickJS-NG WebAssembly sandboxes. Outbound{' '}
              <code>ctx.fetch()</code> and <code>ctx.webhook()</code> calls occur only to domains
              explicitly configured by the form owner in <code>allowedDomains</code>.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-[20px] font-semibold text-[#191919]">
              6. Your GDPR rights
            </h2>
            <p>
              Under Articles 15–22 of the GDPR, you have the right to access, rectify, erase,
              restrict, or export your personal data, and to object to processing or lodge a
              complaint with your local EU supervisory authority. To exercise these rights, contact{' '}
              <a
                href="mailto:privacy@pergunta.eu"
                className="font-medium text-[#E04826] hover:underline"
              >
                privacy@pergunta.eu
              </a>
              . See also our <Link href="/imprint" className="text-[#E04826] hover:underline">Imprint &amp; Contact</Link>.
            </p>
          </section>
        </article>
      </main>

      <SiteFooter />
    </div>
  );
}
