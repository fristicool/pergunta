export const SITE_URL = 'https://pergunta.eu';
export const SITE_NAME = 'Pergunta';
export const SHOWCASE_DEMO_SLUG = 'event-ticket-vat-checkout';
export const SHOWCASE_DEMO_PATH = `/f/${SHOWCASE_DEMO_SLUG}`;
export const SHOWCASE_PUBLIC_SLUGS = new Set<string>([SHOWCASE_DEMO_SLUG]);

export const SITE_TITLE_DEFAULT =
  'Pergunta — The Programmable Form Platform for Teams';

export const SITE_DEFINITION =
  'The programmable form platform for teams: Notion-simple /slash editing with native Mollie (iDEAL, Bancontact, SEPA) & Stripe payments at 0% extra fee, live EU VIES VAT checks & automatic A4 PDF invoices, isolated QuickJS WASM server scripts, team RBAC, and zero-SaaS MIT self-hosting.';

export const SITE_DESCRIPTION =
  'Build programmable forms with 28 block types (including native Mollie & Stripe payments), QuickJS WASM server scripts, EU VIES VAT + PDF invoices, transactional emails, Embed SDK, team RBAC, @pergunta/cli, and privacy-first analytics on PostgreSQL + R2.';

export const SITE_FEATURE_LIST = [
  'Notion/Tally-style /slash block editor with 28 block types (including native Mollie & Stripe payment block)',
  'Multi-column rows, collapsible sections, and multi-page step wizards',
  'Embed SDK (/embed.js) with inline auto-height, popup modal, slide-over drawer, and React wrapper',
  'Isolated QuickJS-NG WebAssembly server runtime (32 MB memory limit, CPU interrupt timeout) with DNS and redirect SSRF protection',
  'Persistent per-form SQL/Postgres key-value store (ctx.kv) & EU VIES VAT helper (ctx.vies)',
  'Generated A4 PDF invoices/receipts with EU reverse-charge notice attached automatically to emails',
  'Built-in transactional emails (Resend, Postmark, SMTP) with delivery logs and 1-click retry',
  'Team Workspaces & Ops/Dev RBAC (Admin, Developer, Editor) with broken script-key warnings',
  'Forms-as-Code CLI (@pergunta/cli) with Git pull/push, CI fixture testing, and staging/production publish snapshots',
  'Privacy-first PostgreSQL funnel analytics & multi-step partial submissions',
  'Self-hostable via Docker Compose or Coolify with built-in Better Auth (or OIDC/Auth0), PostgreSQL, and Cloudflare R2',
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
    priceCurrency: 'EUR',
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
