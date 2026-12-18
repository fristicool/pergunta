import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowRight, Play } from 'lucide-react';
import {
  SHOWCASE_DEMO_PATH,
  buildBreadcrumbJsonLd,
  buildTechArticleJsonLd,
} from '@/lib/site';
import { FORM_TEMPLATES, getTemplateById } from '@/lib/templates';
import { DocsBlocks } from '@/components/docs/DocsBlocks';
import { JsonLd } from '@/components/marketing/JsonLd';
import { SiteFooter } from '@/components/marketing/SiteFooter';
import { SiteHeader } from '@/components/marketing/SiteHeader';

export function generateStaticParams() {
  return FORM_TEMPLATES.filter((t) => t.id !== 'blank').map((template) => ({
    slug: template.id,
  }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const template = getTemplateById(slug);
  if (!template || slug === 'blank') return {};

  return {
    title: `${template.name} Template`,
    description: template.description,
    alternates: { canonical: `/templates/${template.id}` },
    openGraph: {
      title: `${template.name} Template — Pergunta`,
      description: template.description,
      url: `/templates/${template.id}`,
      type: 'article',
    },
  };
}

export default async function TemplateDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  if (slug === 'blank') notFound();

  const template = getTemplateById(slug);
  if (!template) notFound();

  const isShowcase = template.id === 'event-ticket-vat';
  const breadcrumbs = [
    { name: 'Home', path: '/' },
    { name: 'Templates', path: '/templates' },
    { name: template.name, path: `/templates/${template.id}` },
  ];

  const blocksSummary = template.form.blocks.map((block) => [
    block.key || '(layout)',
    block.type,
    block.label || block.placeholder || '—',
    block.visibleIf || (block.expression ? `= ${block.expression}` : block.required ? 'required' : '—'),
  ]);

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <JsonLd data={buildBreadcrumbJsonLd(breadcrumbs)} />
      <JsonLd
        data={buildTechArticleJsonLd({
          title: `${template.name} — Pergunta Template`,
          description: template.description,
          path: `/templates/${template.id}`,
          keywords: [template.name, template.category, 'Pergunta template', 'programmable form'],
        })}
      />

      <SiteHeader />

      <main className="mx-auto w-full max-w-[920px] flex-1 px-5 py-10 sm:px-6 sm:py-14">
        <nav aria-label="Breadcrumb" className="mb-6 text-[12.5px] text-[#9B9A97]">
          <Link href="/" className="hover:text-[#37352F]">Home</Link>
          <span className="mx-1.5">/</span>
          <Link href="/templates" className="hover:text-[#37352F]">Templates</Link>
          <span className="mx-1.5">/</span>
          <span className="text-[#37352F]">{template.name}</span>
        </nav>

        <header className="border-b border-[#EBEBEA] pb-8">
          <div className="flex items-center gap-3">
            <span className="text-3xl" aria-hidden="true">
              {template.icon}
            </span>
            <span className="rounded bg-[#F5F5F4] px-2.5 py-0.5 text-[12px] font-medium text-[#787774]">
              {template.category}
            </span>
          </div>
          <h1 className="mt-4 text-[34px] font-bold tracking-[-0.03em] text-[#191919]">
            {template.name}
          </h1>
          <p className="mt-3 text-[16px] leading-[1.6] text-[#787774]">
            {template.description}
          </p>

          <ul className="mt-5 flex flex-wrap gap-2">
            {template.highlights.map((item) => (
              <li
                key={item}
                className="rounded-md border border-[#EBEBEA] bg-[#FBFBFB] px-3 py-1 text-[12.5px] text-[#37352F]"
              >
                {item}
              </li>
            ))}
          </ul>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <Link
              href="/dashboard?view=templates"
              className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[#191919] px-4 text-[13.5px] font-medium text-white hover:bg-[#2F2F2F]"
            >
              <span>Use this template</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            {isShowcase && (
              <Link
                href={`${SHOWCASE_DEMO_PATH}?debug=1`}
                className="inline-flex h-9 items-center gap-1.5 rounded-md border border-[#DFDFDE] bg-white px-4 text-[13.5px] font-medium text-[#37352F] hover:bg-[#F5F5F4]"
              >
                <Play className="h-3.5 w-3.5" />
                <span>Try live demo</span>
              </Link>
            )}
          </div>
        </header>

        <div className="mt-10 space-y-10">
          <section className="space-y-4">
            <h2 className="text-[22px] font-bold tracking-[-0.02em] text-[#191919]">
              Block Structure ({template.form.blocks.length} top-level blocks)
            </h2>
            <DocsBlocks
              blocks={[
                {
                  kind: 'table',
                  headers: ['Key', 'Type', 'Label / Placeholder', 'Rule / Formula'],
                  rows: blocksSummary,
                },
              ]}
            />
          </section>

          {template.form.clientScript?.trim() && (
            <section className="space-y-4">
              <h2 className="text-[22px] font-bold tracking-[-0.02em] text-[#191919]">
                Client Script (client.js)
              </h2>
              <DocsBlocks
                blocks={[
                  {
                    kind: 'code',
                    language: 'javascript',
                    filename: `${template.id}/client.js`,
                    code: template.form.clientScript.trim(),
                  },
                ]}
              />
            </section>
          )}

          {template.form.serverScript?.trim() && (
            <section className="space-y-4">
              <h2 className="text-[22px] font-bold tracking-[-0.02em] text-[#191919]">
                Server Script (server.js)
              </h2>
              <DocsBlocks
                blocks={[
                  {
                    kind: 'code',
                    language: 'javascript',
                    filename: `${template.id}/server.js`,
                    code: template.form.serverScript.trim(),
                  },
                ]}
              />
            </section>
          )}

          <section className="space-y-4">
            <h2 className="text-[22px] font-bold tracking-[-0.02em] text-[#191919]">
              Allowed Domains &amp; Theme
            </h2>
            <DocsBlocks
              blocks={[
                {
                  kind: 'code',
                  language: 'json',
                  filename: `${template.id}/config.json`,
                  code: JSON.stringify(
                    {
                      slugPrefix: template.form.slugPrefix,
                      theme: template.form.theme ?? {},
                      allowedDomains:
                        template.form.scriptConfig?.allowedDomains ?? [],
                    },
                    null,
                    2
                  ),
                },
              ]}
            />
          </section>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
