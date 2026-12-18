import type { MetadataRoute } from 'next';
import { COMPETITOR_PAGES } from '@/lib/comparisons';
import { DOCS_PAGES } from '@/lib/docs-content';
import { RECIPE_ARTICLES } from '@/lib/recipes-content';
import { SHOWCASE_DEMO_PATH, absoluteUrl } from '@/lib/site';
import { FORM_TEMPLATES } from '@/lib/templates';

const LAST_MODIFIED = new Date('2026-12-18');

export default function sitemap(): MetadataRoute.Sitemap {
  const staticTemplates = FORM_TEMPLATES.filter((t) => t.id !== 'blank');

  return [
    {
      url: absoluteUrl('/'),
      lastModified: LAST_MODIFIED,
      changeFrequency: 'weekly',
      priority: 1,
    },
    ...DOCS_PAGES.map((doc) => ({
      url: absoluteUrl(doc.path),
      lastModified: new Date(doc.dateModified),
      changeFrequency: 'weekly' as const,
      priority: doc.slug === 'overview' ? 0.9 : 0.85,
    })),
    {
      url: absoluteUrl('/docs/recipes'),
      lastModified: LAST_MODIFIED,
      changeFrequency: 'weekly',
      priority: 0.85,
    },
    ...RECIPE_ARTICLES.map((recipe) => ({
      url: absoluteUrl(recipe.path),
      lastModified: new Date(recipe.publishedAt),
      changeFrequency: 'monthly' as const,
      priority: 0.8,
    })),
    {
      url: absoluteUrl('/templates'),
      lastModified: LAST_MODIFIED,
      changeFrequency: 'weekly',
      priority: 0.85,
    },
    ...staticTemplates.map((template) => ({
      url: absoluteUrl(`/templates/${template.id}`),
      lastModified: LAST_MODIFIED,
      changeFrequency: 'monthly' as const,
      priority: 0.8,
    })),
    ...COMPETITOR_PAGES.map((comp) => ({
      url: absoluteUrl(comp.path),
      lastModified: LAST_MODIFIED,
      changeFrequency: 'monthly' as const,
      priority: 0.8,
    })),
    {
      url: absoluteUrl(SHOWCASE_DEMO_PATH),
      lastModified: LAST_MODIFIED,
      changeFrequency: 'weekly',
      priority: 0.75,
    },
    {
      url: absoluteUrl('/llms.txt'),
      lastModified: LAST_MODIFIED,
      changeFrequency: 'weekly',
      priority: 0.6,
    },
    {
      url: absoluteUrl('/llms-full.txt'),
      lastModified: LAST_MODIFIED,
      changeFrequency: 'weekly',
      priority: 0.6,
    },
  ];
}
