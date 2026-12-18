import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { RECIPE_ARTICLES, getRecipeBySlug } from '@/lib/recipes-content';
import {
  buildBreadcrumbJsonLd,
  buildTechArticleJsonLd,
} from '@/lib/site';
import { DocsBlocks } from '@/components/docs/DocsBlocks';
import { DocsShell } from '@/components/docs/DocsShell';
import { JsonLd } from '@/components/marketing/JsonLd';

export function generateStaticParams() {
  return RECIPE_ARTICLES.map((recipe) => ({ slug: recipe.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const recipe = getRecipeBySlug(slug);
  if (!recipe) return {};

  return {
    title: recipe.title,
    description: recipe.description,
    keywords: recipe.keywords,
    alternates: { canonical: recipe.path },
    openGraph: {
      title: `${recipe.title} — Pergunta`,
      description: recipe.description,
      url: recipe.path,
      type: 'article',
    },
  };
}

export default async function RecipeDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const recipe = getRecipeBySlug(slug);
  if (!recipe) notFound();

  const breadcrumbs = [
    { name: 'Home', path: '/' },
    { name: 'Docs', path: '/docs' },
    { name: 'Recipes', path: '/docs/recipes' },
    { name: recipe.shortTitle, path: recipe.path },
  ];

  return (
    <DocsShell activePath={recipe.path} breadcrumbs={breadcrumbs}>
      <JsonLd data={buildBreadcrumbJsonLd(breadcrumbs)} />
      <JsonLd
        data={buildTechArticleJsonLd({
          title: recipe.title,
          description: recipe.description,
          path: recipe.path,
          dateModified: recipe.publishedAt,
          keywords: recipe.keywords,
        })}
      />

      <article className="space-y-10">
        <header className="border-b border-[#EBEBEA] pb-6">
          <div className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[#9B9A97]">
            {recipe.useCase} · {recipe.readingTime}
          </div>
          <h1 className="mt-1.5 text-[32px] font-bold tracking-[-0.03em] text-[#191919]">
            {recipe.title}
          </h1>
          <p className="mt-2.5 text-[16px] leading-[1.6] text-[#787774]">
            {recipe.description}
          </p>
          {recipe.relatedTemplateSlug && (
            <div className="mt-4">
              <Link
                href={`/templates/${recipe.relatedTemplateSlug}`}
                className="inline-flex h-8 items-center rounded-md border border-[#DFDFDE] bg-[#FBFBFB] px-3 text-[13px] font-medium text-[#37352F] hover:bg-[#F5F5F4]"
              >
                Inspect matching template →
              </Link>
            </div>
          )}
        </header>

        {recipe.sections.map((section) => (
          <section key={section.id} id={section.id} className="space-y-4">
            <h2 className="text-[22px] font-bold tracking-[-0.02em] text-[#191919]">
              {section.heading}
            </h2>
            <DocsBlocks blocks={section.blocks} />
          </section>
        ))}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#EBEBEA] pt-6 text-[13.5px]">
          <Link href="/docs/recipes" className="text-[#787774] hover:text-[#191919]">
            ← All recipes
          </Link>
          <Link
            href="/dashboard"
            className="inline-flex h-9 items-center rounded-md bg-[#191919] px-4 font-medium text-white hover:bg-[#2F2F2F]"
          >
            Try it in Pergunta
          </Link>
        </div>
      </article>
    </DocsShell>
  );
}
