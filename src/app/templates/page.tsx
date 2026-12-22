import type { Metadata } from 'next';
import Link from 'next/link';
import {
  SHOWCASE_DEMO_PATH,
  buildBreadcrumbJsonLd,
  buildTechArticleJsonLd,
} from '@/lib/site';
import { FORM_TEMPLATES } from '@/lib/templates';
import { JsonLd } from '@/components/marketing/JsonLd';
import { SiteFooter } from '@/components/marketing/SiteFooter';
import { SiteHeader } from '@/components/marketing/SiteHeader';

export const metadata: Metadata = {
  title: 'Templates Gallery',
  description:
    'Browse built-in Pergunta programmable form templates including Event Ticket & EU VAT Checkout, SaaS Pricing Quote Calculator, Bug Report & Triage Intake, Live Address Lookup, and Pro Workshop Wizard.',
  alternates: { canonical: '/templates' },
};

export default function TemplatesIndexPage() {
  const templates = FORM_TEMPLATES.filter((t) => t.id !== 'blank');
  const breadcrumbs = [
    { name: 'Home', path: '/' },
    { name: 'Templates', path: '/templates' },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <JsonLd data={buildBreadcrumbJsonLd(breadcrumbs)} />
      <JsonLd
        data={buildTechArticleJsonLd({
          title: 'Pergunta Programmable Form Templates',
          description:
            'Built-in developer form templates with full JSON schemas, client.js hooks, and sandboxed server.js handlers.',
          path: '/templates',
        })}
      />

      <SiteHeader />

      <main className="mx-auto w-full max-w-[1160px] flex-1 px-5 py-12 sm:px-6 sm:py-16">
        <header className="max-w-[700px]">
          <h1 className="text-[36px] font-bold tracking-[-0.03em] text-[#191919]">
            Programmable Form Templates
          </h1>
          <p className="mt-3 text-[16px] leading-[1.6] text-[#787774]">
            Every template includes an inspectable JSON block schema, real
            client.js validation hooks, and sandboxed server.js actions you can
            copy or launch straight into Pergunta.
          </p>
        </header>

        <div className="mt-10 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {templates.map((template) => (
            <Link
              key={template.id}
              href={`/templates/${template.id}`}
              className="group flex flex-col justify-between rounded-xl border border-[#EBEBEA] bg-white p-6 transition-colors hover:border-[#37352F]"
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-2xl" aria-hidden="true">
                    {template.icon}
                  </span>
                  <span className="rounded bg-[#F5F5F4] px-2 py-0.5 text-[11.5px] font-medium text-[#787774]">
                    {template.category}
                  </span>
                </div>
                <h2 className="mt-4 text-[18px] font-semibold text-[#191919] group-hover:text-[#E04826]">
                  {template.name}
                </h2>
                <p className="mt-2 text-[14px] leading-relaxed text-[#787774]">
                  {template.description}
                </p>
                <ul className="mt-4 space-y-1.5 text-[13px] text-[#55534E]">
                  {template.highlights.map((item) => (
                    <li key={item}>• {item}</li>
                  ))}
                </ul>
              </div>
              <div className="mt-6 border-t border-[#EBEBEA] pt-4 text-[13px] font-medium text-[#37352F]">
                View schema &amp; scripts →
              </div>
            </Link>
          ))}
        </div>

        <div className="mt-12 rounded-xl border border-[#EBEBEA] bg-[#FBFBFB] p-6 flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-[18px] font-semibold text-[#191919]">
              Want to test one live before signing up?
            </h2>
            <p className="mt-1 text-[14px] text-[#787774]">
              Try Event Ticket &amp; VAT Checkout with live Form DevTools.
            </p>
          </div>
          <Link
            href={`${SHOWCASE_DEMO_PATH}?debug=1`}
            className="inline-flex h-9 shrink-0 items-center rounded-md bg-[#191919] px-4 text-[13.5px] font-medium text-white hover:bg-[#2F2F2F]"
          >
            Launch live demo
          </Link>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
