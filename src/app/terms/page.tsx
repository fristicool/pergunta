import type { Metadata } from 'next';
import Link from 'next/link';
import { buildBreadcrumbJsonLd } from '@/lib/site';
import { JsonLd } from '@/components/marketing/JsonLd';
import { SiteFooter } from '@/components/marketing/SiteFooter';
import { SiteHeader } from '@/components/marketing/SiteHeader';

export const metadata: Metadata = {
  title: 'Terms of Service',
  description:
    'Terms of Service for Pergunta (pergunta.eu) covering MIT self-hosted usage, commercial Pro & Managed EU Cloud plans, and acceptable use for form scripts and webhooks.',
  alternates: { canonical: '/terms' },
};

export default function TermsPage() {
  const breadcrumbs = [
    { name: 'Home', path: '/' },
    { name: 'Terms of Service', path: '/terms' },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-white text-[#37352F]">
      <JsonLd data={buildBreadcrumbJsonLd(breadcrumbs)} />
      <SiteHeader />

      <main className="mx-auto w-full max-w-[760px] flex-1 px-5 py-14 sm:px-6 sm:py-16">
        <header className="border-b border-[#EBE9E4] pb-6">
          <div className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[#9B9A97]">
            Legal
          </div>
          <h1 className="mt-1.5 text-[34px] font-bold tracking-[-0.03em] text-[#191919]">
            Terms of Service
          </h1>
          <p className="mt-2 text-[14px] text-[#787774]">
            Last updated: December 19, 2026
          </p>
        </header>

        <article className="mt-8 space-y-8 text-[15px] leading-[1.7] text-[#37352F]">
          <section className="space-y-3">
            <h2 className="text-[20px] font-semibold text-[#191919]">
              1. Scope &amp; Licensing
            </h2>
            <p>
              Pergunta&apos;s self-hosted codebase is released in full under the{' '}
              <strong>MIT License</strong> (see repository <code>LICENSE</code>) with no license
              keys or artificial limits. Optional Managed EU Cloud hosting subscriptions are
              governed by these Terms and your selected plan on{' '}
              <Link href="/pricing" className="text-[#E04826] hover:underline">/pricing</Link>.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-[20px] font-semibold text-[#191919]">
              2. Acceptable Use for Forms, Scripts &amp; Webhooks
            </h2>
            <ul className="list-disc space-y-1.5 pl-5">
              <li>Do not use Pergunta to collect phishing credentials, malware, or unlawful content.</li>
              <li>Do not attempt to bypass the QuickJS WASM sandbox, rate limits, or SSRF protections.</li>
              <li>You are responsible for obtaining lawful consent from respondents and verifying outbound webhook destinations you configure.</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-[20px] font-semibold text-[#191919]">
              3. Data Ownership
            </h2>
            <p>
              You retain 100% ownership of your form schemas, custom <code>client.js</code> and{' '}
              <code>server.js</code> code, uploaded files, and collected respondent submissions.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-[20px] font-semibold text-[#191919]">
              4. Warranty &amp; Liability
            </h2>
            <p>
              The MIT-licensed software is provided &ldquo;as is&rdquo; without warranty under the
              MIT License. For Managed EU Cloud subscriptions, plans renew monthly and may be
              canceled at any time before the next billing date. To the maximum extent permitted
              by applicable EU law, aggregate liability for paid Cloud plans is limited to fees
              paid in the preceding 12 months. These Terms are governed by the laws of the EU
              member state of the operator&apos;s establishment (see{' '}
              <Link href="/imprint" className="text-[#E04826] hover:underline">/imprint</Link>).
              Questions? Contact{' '}
              <a
                href="mailto:hello@pergunta.eu"
                className="font-medium text-[#E04826] hover:underline"
              >
                hello@pergunta.eu
              </a>
              .
            </p>
          </section>
        </article>
      </main>

      <SiteFooter />
    </div>
  );
}
