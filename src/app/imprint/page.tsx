import type { Metadata } from 'next';
import Link from 'next/link';
import { buildBreadcrumbJsonLd } from '@/lib/site';
import { JsonLd } from '@/components/marketing/JsonLd';
import { SiteFooter } from '@/components/marketing/SiteFooter';
import { SiteHeader } from '@/components/marketing/SiteHeader';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Imprint & Contact',
  description:
    'Legal notice, contact addresses, GDPR privacy contact, and security vulnerability disclosure contact for Pergunta (pergunta.eu).',
  alternates: { canonical: '/imprint' },
};

export default function ImprintPage() {
  const breadcrumbs = [
    { name: 'Home', path: '/' },
    { name: 'Imprint & Contact', path: '/imprint' },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-white text-[#37352F]">
      <JsonLd data={buildBreadcrumbJsonLd(breadcrumbs)} />
      <SiteHeader />

      <main className="mx-auto w-full max-w-[760px] flex-1 px-5 py-14 sm:px-6 sm:py-16">
        <header className="border-b border-[#EBE9E4] pb-6">
          <div className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[#9B9A97]">
            Legal Notice
          </div>
          <h1 className="mt-1.5 text-[34px] font-bold tracking-[-0.03em] text-[#191919]">
            Imprint &amp; Contact
          </h1>
          <p className="mt-2 text-[14px] text-[#787774]">
            Direct contact information for Pergunta (pergunta.eu)
          </p>
        </header>

        <div className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2">
          <div className="rounded-lg border border-[#EBE9E4] bg-[#FAF9F7] p-5">
            <h2 className="text-[14px] font-semibold text-[#191919]">
              General &amp; Sales
            </h2>
            <p className="mt-1.5 text-[14px] text-[#55534E]">
              Questions about Managed EU Cloud or agency workspaces:
            </p>
            <a
              href="mailto:hello@pergunta.eu"
              className="mt-2 inline-block font-mono text-[13px] font-medium text-[#E04826] hover:underline"
            >
              hello@pergunta.eu
            </a>
          </div>

          <div className="rounded-lg border border-[#EBE9E4] bg-[#FAF9F7] p-5">
            <h2 className="text-[14px] font-semibold text-[#191919]">
              Privacy &amp; GDPR
            </h2>
            <p className="mt-1.5 text-[14px] text-[#55534E]">
              Data processing agreements, exports, or GDPR requests:
            </p>
            <a
              href="mailto:privacy@pergunta.eu"
              className="mt-2 inline-block font-mono text-[13px] font-medium text-[#E04826] hover:underline"
            >
              privacy@pergunta.eu
            </a>
          </div>

          <div className="rounded-lg border border-[#EBE9E4] bg-[#FAF9F7] p-5">
            <h2 className="text-[14px] font-semibold text-[#191919]">
              Security Disclosure
            </h2>
            <p className="mt-1.5 text-[14px] text-[#55534E]">
              Report sandbox escapes, SSRF issues, or vulnerabilities responsibly:
            </p>
            <a
              href="mailto:security@pergunta.eu"
              className="mt-2 inline-block font-mono text-[13px] font-medium text-[#E04826] hover:underline"
            >
              security@pergunta.eu
            </a>
          </div>

          <div className="rounded-lg border border-[#EBE9E4] bg-[#FAF9F7] p-5">
            <h2 className="text-[14px] font-semibold text-[#191919]">
              Documentation &amp; Status
            </h2>
            <p className="mt-1.5 text-[14px] text-[#55534E]">
              Self-hosting guides and MIT licensing details:
            </p>
            <div className="mt-2 flex flex-wrap gap-3 text-[13px] font-medium">
              <Link href="/docs/self-hosting" className="text-[#E04826] hover:underline">
                Self-Hosting Docs
              </Link>
              <Link href="/privacy" className="text-[#787774] hover:text-[#191919]">
                Privacy
              </Link>
              <Link href="/terms" className="text-[#787774] hover:text-[#191919]">
                Terms
              </Link>
            </div>
          </div>
        </div>
        <section className="mt-6 rounded-lg border border-[#EBE9E4] bg-white p-5 text-[14px] text-[#55534E]">
          <h2 className="text-[14px] font-semibold text-[#191919]">
            Operator &amp; Legal Entity
          </h2>
          <p className="mt-2 leading-relaxed">
            <strong>{process.env.OPERATOR_LEGAL_NAME || 'Pergunta (pergunta.eu)'}</strong>
            <br />
            {process.env.OPERATOR_ADDRESS || 'European Union — full registered address & VAT ID provided on invoices and upon request at hello@pergunta.eu.'}
            {process.env.OPERATOR_VAT_ID ? (
              <>
                <br />
                VAT ID: <span className="font-mono">{process.env.OPERATOR_VAT_ID}</span>
              </>
            ) : null}
            {process.env.OPERATOR_REGISTRATION ? (
              <>
                <br />
                Registration: <span className="font-mono">{process.env.OPERATOR_REGISTRATION}</span>
              </>
            ) : null}
          </p>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
