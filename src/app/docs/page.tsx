import type { Metadata } from 'next';
import Link from 'next/link';
import { DOCS_PAGES, getDocPageBySlug } from '@/lib/docs-content';
import {
  buildBreadcrumbJsonLd,
  buildTechArticleJsonLd,
} from '@/lib/site';
import { DocsBlocks } from '@/components/docs/DocsBlocks';
import { DocsShell } from '@/components/docs/DocsShell';
import { JsonLd } from '@/components/marketing/JsonLd';

const doc = getDocPageBySlug('overview')!;
const nextDoc = DOCS_PAGES[1];

export const metadata: Metadata = {
  title: doc.title,
  description: doc.description,
  keywords: doc.keywords,
  alternates: { canonical: doc.path },
  openGraph: {
    title: `${doc.title} — Pergunta`,
    description: doc.description,
    url: doc.path,
    type: 'article',
  },
};

export default function DocsOverviewPage() {
  const breadcrumbs = [
    { name: 'Home', path: '/' },
    { name: 'Docs', path: '/docs' },
  ];

  return (
    <DocsShell activePath={doc.path} breadcrumbs={breadcrumbs}>
      <JsonLd data={buildBreadcrumbJsonLd(breadcrumbs)} />
      <JsonLd
        data={buildTechArticleJsonLd({
          title: doc.title,
          description: doc.description,
          path: doc.path,
          dateModified: doc.dateModified,
          keywords: doc.keywords,
        })}
      />

      <article className="space-y-10">
        <header className="border-b border-[#EBEBEA] pb-6">
          <div className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[#9B9A97]">
            {doc.group}
          </div>
          <h1 className="mt-1.5 text-[32px] font-bold tracking-[-0.03em] text-[#191919]">
            {doc.title}
          </h1>
          <p className="mt-2.5 text-[16px] leading-[1.6] text-[#787774]">
            {doc.description}
          </p>
        </header>

        {doc.sections.map((section) => (
          <section key={section.id} id={section.id} className="space-y-4">
            <h2 className="text-[22px] font-bold tracking-[-0.02em] text-[#191919]">
              {section.heading}
            </h2>
            <DocsBlocks blocks={section.blocks} />
          </section>
        ))}

        {nextDoc && (
          <div className="flex justify-end border-t border-[#EBEBEA] pt-6">
            <Link
              href={nextDoc.path}
              className="rounded-lg border border-[#EBEBEA] px-4 py-3 text-right transition-colors hover:border-[#37352F]"
            >
              <div className="text-[11px] uppercase tracking-[0.06em] text-[#9B9A97]">
                Next
              </div>
              <div className="mt-0.5 text-[14px] font-semibold text-[#191919]">
                {nextDoc.navTitle} →
              </div>
            </Link>
          </div>
        )}
      </article>
    </DocsShell>
  );
}
