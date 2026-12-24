import type { Metadata } from 'next';
import Link from 'next/link';
import { buildBreadcrumbJsonLd } from '@/lib/site';
import { JsonLd } from '@/components/marketing/JsonLd';
import { SiteFooter } from '@/components/marketing/SiteFooter';
import { SiteHeader } from '@/components/marketing/SiteHeader';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Data Processing Agreement (GDPR Art. 28)',
  description:
    'Standard GDPR Article 28 Data Processing Agreement (DPA) for Pergunta Cloud (pergunta.eu) workspaces and Team plans.',
  alternates: { canonical: '/dpa' },
};

export default function DpaPage() {
  const breadcrumbs = [
    { name: 'Home', path: '/' },
    { name: 'Data Processing Agreement', path: '/dpa' },
  ];
  const operatorName =
    process.env.OPERATOR_LEGAL_NAME || 'Pergunta (pergunta.eu)';
  const operatorAddress =
    process.env.OPERATOR_ADDRESS ||
    'European Union — full registered address & VAT ID provided on executed copies and invoices.';

  return (
    <div className="flex min-h-screen flex-col bg-white text-[#37352F]">
      <JsonLd data={buildBreadcrumbJsonLd(breadcrumbs)} />
      <SiteHeader />

      <main className="mx-auto w-full max-w-[760px] flex-1 px-5 py-14 sm:px-6 sm:py-16">
        <header className="border-b border-[#EBE9E4] pb-6">
          <div className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[#9B9A97]">
            Legal · GDPR Art. 28
          </div>
          <h1 className="mt-1.5 text-[34px] font-bold tracking-[-0.03em] text-[#191919]">
            Data Processing Agreement
          </h1>
          <p className="mt-2 text-[14px] text-[#787774]">
            Last updated: December 22, 2026
          </p>
        </header>

        <article className="mt-8 space-y-8 text-[15px] leading-[1.7] text-[#37352F]">
          <section className="space-y-3">
            <h2 className="text-[20px] font-semibold text-[#191919]">
              1. Parties &amp; Roles
            </h2>
            <p>
              For Managed EU Cloud workspaces hosted on{' '}
              <code>https://pergunta.eu</code>, the customer acts as the{' '}
              <strong>Data Controller</strong> (or upstream processor) for
              respondent submission data, and <strong>{operatorName}</strong>{' '}
              ({operatorAddress}) acts as the <strong>Data Processor</strong>{' '}
              under Article 28 of Regulation (EU) 2016/679 (GDPR). For
              self-hosted MIT deployments, Pergunta does not process any
              personal data on your behalf.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-[20px] font-semibold text-[#191919]">
              2. Subject Matter, Duration &amp; Categories of Data
            </h2>
            <ul className="list-disc space-y-1.5 pl-5">
              <li>
                <strong>Subject matter:</strong> Provision, hosting, storage,
                and delivery of programmable web forms, webhooks, PDF receipts,
                and optional transactional email workflows.
              </li>
              <li>
                <strong>Duration:</strong> For the term of the active Cloud
                workspace agreement and until deletion of workspace data.
              </li>
              <li>
                <strong>Data subjects:</strong> Authorized workspace users and
                form respondents.
              </li>
              <li>
                <strong>Categories of personal data:</strong> Names, email
                addresses, form field responses, uploaded files, invoice/VAT
                details, and technical security/rate-limit metadata.
              </li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-[20px] font-semibold text-[#191919]">
              3. Technical &amp; Organizational Measures (TOMs)
            </h2>
            <ul className="list-disc space-y-1.5 pl-5">
              <li>
                <strong>Isolation:</strong> User-defined server scripts run
                inside QuickJS-NG WebAssembly sandboxes with hard memory (32 MB)
                and CPU interrupt limits, plus DNS/redirect SSRF blocking.
              </li>
              <li>
                <strong>Encryption:</strong> TLS in transit and AES-256-GCM
                encryption at rest for workspace payment keys and per-form
                secrets.
              </li>
              <li>
                <strong>Access control:</strong> Workspace-level RBAC (Admin,
                Developer, Editor), least-privilege secret stripping, and scoped
                API tokens stored as SHA-256 hashes.
              </li>
              <li>
                <strong>Minimal cookies &amp; zero ad tracking:</strong>{' '}
                Strictly necessary session cookies only; self-hosted web fonts.
              </li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-[20px] font-semibold text-[#191919]">
              4. Sub-processors
            </h2>
            <p>
              Depending on the features configured by the Controller, Pergunta
              Cloud may engage the following sub-processors:
            </p>
            <ul className="list-disc space-y-1.5 pl-5">
              <li>EU cloud hosting &amp; managed PostgreSQL infrastructure.</li>
              <li>Cloudflare R2 (object storage for form file uploads).</li>
              <li>Stripe (subscription billing for Pergunta Cloud plans).</li>
              <li>
                Optional customer-connected processors (Mollie, Stripe Checkout,
                Resend, Postmark, or customer-specified SMTP/webhooks).
              </li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-[20px] font-semibold text-[#191919]">
              5. Assistance, Breach Notification &amp; Deletion
            </h2>
            <p>
              Pergunta notifies the Controller without undue delay (and within
              72 hours) upon confirming a personal data breach affecting
              Controller data, assists with GDPR Articles 32–36 obligations, and
              supports self-service export and deletion of forms and
              submissions.
            </p>
            <p>
              Need a countersigned PDF copy of this DPA for your Team workspace?
              Email{' '}
              <a
                href="mailto:privacy@pergunta.eu?subject=Countersigned%20GDPR%20DPA%20Request"
                className="font-medium text-[#E04826] hover:underline"
              >
                privacy@pergunta.eu
              </a>
              . See also our{' '}
              <Link href="/privacy" className="text-[#E04826] hover:underline">
                Privacy Policy
              </Link>{' '}
              and{' '}
              <Link href="/terms" className="text-[#E04826] hover:underline">
                Terms of Service
              </Link>
              .
            </p>
          </section>
        </article>
      </main>

      <SiteFooter />
    </div>
  );
}
