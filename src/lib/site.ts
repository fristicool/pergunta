export const SITE_URL = 'https://pergunta.eu';
export const SITE_NAME = 'Pergunta';
export const SHOWCASE_DEMO_SLUG = 'event-ticket-vat-checkout';
export const SHOWCASE_DEMO_PATH = `/f/${SHOWCASE_DEMO_SLUG}`;
export const SHOWCASE_PUBLIC_SLUGS = new Set<string>([SHOWCASE_DEMO_SLUG]);

export const SITE_TITLE_DEFAULT =
  'Pergunta — Tally-Style Programmable Form Builder for Developers';

export const SITE_DEFINITION =
  'Pergunta is a Tally-style programmable form builder for developers — combining a Notion-like /slash block editor with reactive client JavaScript hooks, sandboxed server-side onSubmit actions, persistent per-form KV state, and HMAC-signed webhooks.';

export const SITE_DESCRIPTION =
  'Build Tally-style forms with 27 block types, reactive client.js hooks, sandboxed node:vm server scripts, persistent ctx.kv state, HMAC-SHA256 webhooks, and live Form DevTools. Self-hostable on Docker, Coolify, PostgreSQL, and Cloudflare R2.';

export const SITE_FEATURE_LIST = [
  'Notion/Tally-style /slash block editor with 27 block types',
  'Multi-column rows, collapsible sections, and multi-page step wizards',
  'Live {{ expression }} interpolation, visibleIf rules, and computed fields',
  'Sandboxed client.js hooks (onLoad, onChange, onBlur, onStepChange, onBeforeSubmit)',
  'Debounced and cached form.callAction() bridge to Named Server Actions',
  'Isolated node:vm server runtime with domain allowlist and SSRF protection',
  'Persistent per-form SQL/Postgres key-value store (ctx.kv)',
  'HMAC-SHA256 signed webhooks (X-Pergunta-Signature) with automatic retries and replay',
  'Built-in Form DevTools with live state inspector, timing logs, REPL, and test fixtures',
  'Bidirectional form-as-code JSON schema with script revision history',
  'Self-hostable via Docker Compose or Coolify with PostgreSQL, Auth0, and Cloudflare R2',
];

export function absoluteUrl(path: string): string {
  if (!path || path === '/') return SITE_URL;
  return `${SITE_URL}${path.startsWith('/') ? path : `/${path}`}`;
}

export const JSON_LD_ORGANIZATION = {
  '@context': 'https://schema.org',
  '@type': 'Organization',
  name: SITE_NAME,
  url: SITE_URL,
  logo: absoluteUrl('/icon-512.png'),
  description: SITE_DEFINITION,
};

export const JSON_LD_SOFTWARE_APPLICATION = {
  '@context': 'https://schema.org',
  '@type': 'SoftwareApplication',
  name: SITE_NAME,
  applicationCategory: 'DeveloperApplication',
  operatingSystem: 'Web, Docker, Linux',
  url: SITE_URL,
  description: SITE_DEFINITION,
  featureList: SITE_FEATURE_LIST,
  offers: {
    '@type': 'Offer',
    price: '0',
    priceCurrency: 'USD',
  },
  sameAs: [absoluteUrl('/docs'), absoluteUrl('/llms.txt')],
};

export interface BreadcrumbItem {
  name: string;
  path: string;
}

export function buildBreadcrumbJsonLd(items: BreadcrumbItem[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: item.name,
      item: absoluteUrl(item.path),
    })),
  };
}

export function buildTechArticleJsonLd(input: {
  title: string;
  description: string;
  path: string;
  dateModified?: string;
  keywords?: string[];
}) {
  return {
    '@context': 'https://schema.org',
    '@type': 'TechArticle',
    headline: input.title,
    description: input.description,
    url: absoluteUrl(input.path),
    mainEntityOfPage: {
      '@type': 'WebPage',
      '@id': absoluteUrl(input.path),
    },
    author: {
      '@type': 'Organization',
      name: SITE_NAME,
      url: SITE_URL,
    },
    publisher: {
      '@type': 'Organization',
      name: SITE_NAME,
      url: SITE_URL,
      logo: {
        '@type': 'ImageObject',
        url: absoluteUrl('/icon-512.png'),
      },
    },
    dateModified: input.dateModified ?? '2026-12-18',
    ...(input.keywords?.length ? { keywords: input.keywords.join(', ') } : {}),
  };
}

export function buildFaqPageJsonLd(
  items: ReadonlyArray<{ question: string; answer: string }>
) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: items.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: item.answer,
      },
    })),
  };
}
