import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import { COMPETITOR_PAGES, getCompetitorBySlug } from '@/lib/comparisons';
import {
  SHOWCASE_DEMO_PATH,
  buildBreadcrumbJsonLd,
  buildFaqPageJsonLd,
  buildTechArticleJsonLd,
} from '@/lib/site';
import { DocsBlocks } from '@/components/docs/DocsBlocks';
import { JsonLd } from '@/components/marketing/JsonLd';
import { SiteFooter } from '@/components/marketing/SiteFooter';
import { SiteHeader } from '@/components/marketing/SiteHeader';

export function generateStaticParams() {
  return COMPETITOR_PAGES.map((page) => ({ competitor: page.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ competitor: string }>;
}): Promise<Metadata> {
  const { competitor } = await params;
  const page = getCompetitorBySlug(competitor);
  if (!page) return {};

  return {
    title: page.title,
    description: page.description,
    alternates: { canonical: page.path },
    openGraph: {
      title: `${page.title} — Pergunta`,
      description: page.description,
      url: page.path,
      type: 'article',
    },
  };
}

export default async function ComparisonPage({
  params,
}: {
  params: Promise<{ competitor: string }>;
}) {
  const { competitor } = await params;
  const page = getCompetitorBySlug(competitor);
  if (!page) notFound();

  const breadcrumbs = [
    { name: 'Home', path: '/' },
    { name: `Pergunta vs ${page.name}`, path: page.path },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <JsonLd data={buildBreadcrumbJsonLd(breadcrumbs)} />
      <JsonLd
        data={buildTechArticleJsonLd({
          title: page.title,
          description: page.description,
          path: page.path,
          keywords: [
            `Pergunta vs ${page.name}`,
            `${page.name} alternative for developers`,
            'programmable form builder',
          ],
        })}
      />
      <JsonLd data={buildFaqPageJsonLd(page.faqs)} />

      <SiteHeader />

      <main className="mx-auto w-full max-w-[960px] flex-1 px-5 py-10 sm:px-6 sm:py-14">
        <nav aria-label="Breadcrumb" className="mb-6 text-[12.5px] text-[#9B9A97]">
          <Link href="/" className="hover:text-[#37352F]">Home</Link>
          <span className="mx-1.5">/</span>
          <span className="text-[#37352F]">Pergunta vs {page.name}</span>
        </nav>

        <header className="max-w-[760px]">
          <div className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[#9B9A97]">
            Honest Comparison
          </div>
          <h1 className="mt-2 text-[34px] font-bold leading-[1.15] tracking-[-0.03em] text-[#191919] sm:text-[42px]">
            {page.headline}
          </h1>
          <p className="mt-4 text-[16.5px] leading-[1.65] text-[#55534E]">
            {page.summary}
          </p>
        </header>

        {/* Feature Table */}
        <section className="mt-10">
          <div className="overflow-x-auto rounded-lg border border-[#EBEBEA]">
            <table className="w-full min-w-[580px] border-collapse text-left text-[13.5px]">
              <thead>
                <tr className="border-b border-[#EBEBEA] bg-[#FBFBFB]">
                  <th className="px-4 py-3 text-[12px] font-semibold uppercase tracking-[0.04em] text-[#787774]">
                    Capability
                  </th>
                  <th className="px-4 py-3 text-[12px] font-semibold uppercase tracking-[0.04em] text-[#191919]">
                    Pergunta
                  </th>
                  <th className="px-4 py-3 text-[12px] font-semibold uppercase tracking-[0.04em] text-[#787774]">
                    {page.name}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EBEBEA]">
                {page.rows.map((row) => (
                  <tr key={row.capability}>
                    <td className="px-4 py-3 font-medium text-[#37352F]">
                      {row.capability}
                    </td>
                    <td className="px-4 py-3 font-medium text-[#191919]">
                      {row.pergunta}
                    </td>
                    <td className="px-4 py-3 text-[#787774]">
                      {row.competitor}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Honest Guidance */}
        <section className="mt-12 grid grid-cols-1 gap-5 md:grid-cols-2">
          <div className="rounded-xl border border-[#EBEBEA] bg-[#FBFBFB] p-6">
            <h2 className="text-[18px] font-semibold text-[#191919]">
              Choose {page.name} when…
            </h2>
            <ul className="mt-4 space-y-2.5 text-[14px] leading-relaxed text-[#55534E]">
              {page.chooseCompetitorWhen.map((point) => (
                <li key={point} className="flex gap-2.5">
                  <span className="mt-0.5 text-[#9B9A97]">•</span>
                  <span>{point}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-xl border border-[#F9CFC4] bg-[#FAF9F7] p-6">
            <h2 className="text-[18px] font-semibold text-[#191919]">
              Choose Pergunta when…
            </h2>
            <ul className="mt-4 space-y-2.5 text-[14px] leading-relaxed text-[#37352F]">
              {page.choosePerguntaWhen.map((point) => (
                <li key={point} className="flex gap-2.5">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#E04826]" />
                  <span>{point}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Code Proof */}
        <section className="mt-12 space-y-4">
          <h2 className="text-[22px] font-bold tracking-[-0.02em] text-[#191919]">
            {page.codeProofTitle}
          </h2>
          <p className="text-[15px] leading-relaxed text-[#55534E]">
            {page.codeProofDescription}
          </p>
          <DocsBlocks
            blocks={[
              {
                kind: 'code',
                language:
                  page.slug === 'tally' || page.slug === 'fillout'
                    ? 'javascript'
                    : page.slug === 'formsort' || page.slug === 'custom-code'
                      ? 'bash'
                      : 'json',
                code: page.codeProof,
              },
            ]}
          />
        </section>

        {/* FAQ */}
        <section className="mt-12">
          <h2 className="text-[22px] font-bold tracking-[-0.02em] text-[#191919]">
            FAQ
          </h2>
          <dl className="mt-4 divide-y divide-[#EBEBEA] border-y border-[#EBEBEA]">
            {page.faqs.map((faq) => (
              <div key={faq.question} className="py-5">
                <dt className="text-[15px] font-semibold text-[#191919]">
                  {faq.question}
                </dt>
                <dd className="mt-1.5 text-[14px] leading-[1.65] text-[#55534E]">
                  {faq.answer}
                </dd>
              </div>
            ))}
          </dl>
        </section>

        <div className="mt-12 flex flex-wrap items-center gap-3">
          <Link
            href="/dashboard"
            className="inline-flex h-10 items-center gap-2 rounded-md bg-[#191919] px-5 text-[14px] font-medium text-white hover:bg-[#2F2F2F]"
          >
            <span>Start building</span>
            <ArrowRight className="h-4 w-4" />
          </Link>
          <Link
            href={SHOWCASE_DEMO_PATH}
            className="inline-flex h-10 items-center rounded-md border border-[#DFDFDE] bg-white px-4 text-[14px] font-medium text-[#37352F] hover:bg-[#F5F5F4]"
          >
            Try live demo
          </Link>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
