import type { Metadata } from 'next';
import Link from 'next/link';
import { RECIPE_ARTICLES } from '@/lib/recipes-content';
import {
  buildBreadcrumbJsonLd,
  buildTechArticleJsonLd,
} from '@/lib/site';
import { DocsShell } from '@/components/docs/DocsShell';
import { JsonLd } from '@/components/marketing/JsonLd';

export const metadata: Metadata = {
  title: 'Developer Recipes',
  description:
    'Copy-paste tutorials for building EU VAT validation, live postal code autocomplete, real-time seat inventory with KV, and HMAC-SHA256 signed webhooks in Pergunta.',
  alternates: { canonical: '/docs/recipes' },
};

export default function RecipesIndexPage() {
  const breadcrumbs = [
    { name: 'Home', path: '/' },
    { name: 'Docs', path: '/docs' },
    { name: 'Recipes', path: '/docs/recipes' },
  ];

  return (
    <DocsShell activePath="/docs/recipes" breadcrumbs={breadcrumbs}>
      <JsonLd data={buildBreadcrumbJsonLd(breadcrumbs)} />
      <JsonLd
        data={buildTechArticleJsonLd({
          title: 'Pergunta Developer Recipes',
          description:
            'Copy-paste tutorials for programmable forms using client.js, server.js, ctx.fetch, ctx.kv, and ctx.webhook.',
          path: '/docs/recipes',
        })}
      />

      <header className="border-b border-[#EBEBEA] pb-6">
        <div className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[#9B9A97]">
          Tutorials
        </div>
        <h1 className="mt-1.5 text-[32px] font-bold tracking-[-0.03em] text-[#191919]">
          Developer Recipes
        </h1>
        <p className="mt-2.5 text-[16px] leading-[1.6] text-[#787774]">
          Short, copy-paste tutorials with complete blocks JSON, client hooks,
          server actions, and webhook verification snippets.
        </p>
      </header>

      <div className="mt-8 space-y-4">
        {RECIPE_ARTICLES.map((recipe) => (
          <Link
            key={recipe.slug}
            href={recipe.path}
            className="block rounded-lg border border-[#EBEBEA] bg-white p-5 transition-colors hover:border-[#37352F]"
          >
            <div className="text-[12px] font-medium text-[#9B9A97]">
              {recipe.useCase} · {recipe.readingTime}
            </div>
            <h2 className="mt-1 text-[18px] font-semibold text-[#191919]">
              {recipe.title}
            </h2>
            <p className="mt-1.5 text-[14px] leading-relaxed text-[#787774]">
              {recipe.description}
            </p>
          </Link>
        ))}
      </div>
    </DocsShell>
  );
}
