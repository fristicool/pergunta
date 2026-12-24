import type { MetadataRoute } from 'next';
import { SHOWCASE_DEMO_PATH, SITE_URL } from '@/lib/site';

const PUBLIC_ALLOW_PATHS = [
  '/',
  '/pricing',
  '/privacy',
  '/terms',
  '/imprint',
  '/docs',
  '/templates',
  '/vs',
  SHOWCASE_DEMO_PATH,
  '/llms.txt',
  '/llms-full.txt',
];

const PRIVATE_DISALLOW_PATHS = [
  '/dashboard',
  '/builder',
  '/admin',
  '/api',
  '/auth',
];

const AI_CRAWLERS = [
  'GPTBot',
  'OAI-SearchBot',
  'ChatGPT-User',
  'PerplexityBot',
  'ClaudeBot',
  'Claude-Web',
  'anthropic-ai',
  'Google-Extended',
  'Applebot-Extended',
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: PUBLIC_ALLOW_PATHS,
        disallow: PRIVATE_DISALLOW_PATHS,
      },
      ...AI_CRAWLERS.map((userAgent) => ({
        userAgent,
        allow: PUBLIC_ALLOW_PATHS,
        disallow: PRIVATE_DISALLOW_PATHS,
      })),
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
