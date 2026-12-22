import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { GET as getLlmsFullTxt } from '@/app/llms-full.txt/route';
import { GET as getLlmsTxt } from '@/app/llms.txt/route';
import manifest from '@/app/manifest';
import robots from '@/app/robots';
import sitemap from '@/app/sitemap';
import { generateMetadata as generateFormMetadata } from '@/app/f/[slug]/page';
import { createForm, deleteForm } from '@/db/queries';
import { BLOCK_TYPES } from '@/lib/types';

describe('SEO & AI GEO endpoints', () => {
  it('configures robots.txt with public allows, private disallows, AI crawlers, and sitemap URL', () => {
    const config = robots();
    expect(config.sitemap).toBe('https://pergunta.eu/sitemap.xml');
    expect(config.host).toBe('https://pergunta.eu');

    const rules = Array.isArray(config.rules) ? config.rules : [config.rules];
    const agents = rules.map((r) => r.userAgent);
    expect(agents).toContain('*');
    expect(agents).toContain('GPTBot');
    expect(agents).toContain('OAI-SearchBot');
    expect(agents).toContain('PerplexityBot');
    expect(agents).toContain('ClaudeBot');
    expect(agents).toContain('Google-Extended');

    for (const rule of rules) {
      expect(rule.disallow).toEqual(
        expect.arrayContaining(['/dashboard', '/builder', '/api', '/auth'])
      );
      expect(rule.allow).toEqual(
        expect.arrayContaining([
          '/',
          '/docs',
          '/templates',
          '/vs',
          '/pricing',
          '/privacy',
          '/terms',
          '/imprint',
          '/llms.txt',
          '/llms-full.txt',
        ])
      );
    }
  });

  it('lists all public pages in sitemap.xml and excludes private routes', () => {
    const entries = sitemap();
    const urls = entries.map((e) => e.url);

    expect(urls).toContain('https://pergunta.eu');
    expect(urls).toContain('https://pergunta.eu/docs');
    expect(urls).toContain('https://pergunta.eu/docs/quickstart');
    expect(urls).toContain('https://pergunta.eu/docs/blocks');
    expect(urls).toContain('https://pergunta.eu/docs/client-scripts');
    expect(urls).toContain('https://pergunta.eu/docs/server-scripts');
    expect(urls).toContain('https://pergunta.eu/docs/recipes');
    expect(urls).toContain('https://pergunta.eu/docs/recipes/eu-vat-validation');
    expect(urls).toContain('https://pergunta.eu/templates');
    expect(urls).toContain('https://pergunta.eu/templates/event-ticket-vat');
    expect(urls).toContain('https://pergunta.eu/vs/tally');
    expect(urls).toContain('https://pergunta.eu/vs/typeform');
    expect(urls).toContain('https://pergunta.eu/vs/formsort');
    expect(urls).toContain('https://pergunta.eu/vs/fillout');
    expect(urls).toContain('https://pergunta.eu/vs/custom-code');
    expect(urls).toContain('https://pergunta.eu/docs/embed');
    expect(urls).toContain('https://pergunta.eu/docs/cli');
    expect(urls).toContain('https://pergunta.eu/pricing');
    expect(urls).toContain('https://pergunta.eu/privacy');
    expect(urls).toContain('https://pergunta.eu/terms');
    expect(urls).toContain('https://pergunta.eu/imprint');
    expect(urls).toContain('https://pergunta.eu/f/event-ticket-vat-checkout');
    expect(urls).toContain('https://pergunta.eu/llms.txt');
    expect(urls).toContain('https://pergunta.eu/llms-full.txt');

    for (const url of urls) {
      expect(url).not.toContain('/dashboard');
      expect(url).not.toContain('/builder');
      expect(url).not.toContain('/api/');
      expect(url).not.toContain('/auth/');
    }
  });

  it('serves /llms.txt and /llms-full.txt with complete technical documentation', async () => {
    const indexRes = getLlmsTxt();
    expect(indexRes.status).toBe(200);
    expect(indexRes.headers.get('content-type')).toContain('text/plain');
    const indexBody = await indexRes.text();
    expect(indexBody).toContain('# Pergunta');
    expect(indexBody).toContain('https://pergunta.eu/docs/server-scripts');
    expect(indexBody).toContain('https://pergunta.eu/pricing');
    expect(indexBody).toContain('https://pergunta.eu/llms-full.txt');

    const fullRes = getLlmsFullTxt();
    expect(fullRes.status).toBe(200);
    expect(fullRes.headers.get('content-type')).toContain('text/plain');
    const fullBody = await fullRes.text();
    expect(fullBody).toContain('onBeforeLoad');
    expect(fullBody).toContain('ctx.kv');
    expect(fullBody).toContain('X-Pergunta-Signature');
    expect(fullBody).toContain('hmac.compare_digest');
    expect(fullBody).toContain('timingSafeEqual');

    // Every one of the 27 block types appears in the consolidated docs dump
    for (const blockType of BLOCK_TYPES) {
      expect(fullBody).toContain(blockType);
    }
  });

  it('indexes curated showcase demo forms and sets noindex on arbitrary user forms', async () => {
    const showcaseMeta = await generateFormMetadata({
      params: Promise.resolve({ slug: 'event-ticket-vat-checkout' }),
      searchParams: Promise.resolve({}),
    });
    expect(showcaseMeta.robots).toEqual({ index: true, follow: true });
    expect(showcaseMeta.alternates?.canonical).toBe(
      '/f/event-ticket-vat-checkout'
    );

    const userForm = await createForm({
      title: 'Private Customer Intake',
      description: 'Internal form',
      blocks: [],
      clientScript: '',
      serverScript: '',
    });

    try {
      const privateMeta = await generateFormMetadata({
        params: Promise.resolve({ slug: userForm.slug }),
        searchParams: Promise.resolve({}),
      });
      expect(privateMeta.robots).toEqual({ index: false, follow: false });
    } finally {
      await deleteForm(userForm.id);
    }
  });

  it('provides valid web app manifest, favicon.ico, icon.svg, and PNG app icons', () => {
    const appManifest = manifest();
    expect(appManifest.name).toBe('Pergunta — Programmable Form Builder');
    expect(appManifest.short_name).toBe('Pergunta');
    expect(appManifest.theme_color).toBe('#191919');
    expect(appManifest.icons?.map((i) => i.src)).toEqual(
      expect.arrayContaining([
        '/icon.svg',
        '/favicon.ico',
        '/icon-192.png',
        '/icon-512.png',
      ])
    );

    const root = process.cwd();
    const ico = fs.readFileSync(path.join(root, 'src/app/favicon.ico'));
    expect(ico.subarray(0, 4).equals(Buffer.from([0x00, 0x00, 0x01, 0x00]))).toBe(
      true
    );

    const svg = fs.readFileSync(path.join(root, 'src/app/icon.svg'), 'utf8');
    expect(svg).toContain('<svg');
    expect(svg).toContain('#F26444');

    const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
    const png192 = fs.readFileSync(path.join(root, 'public/icon-192.png'));
    const png512 = fs.readFileSync(path.join(root, 'public/icon-512.png'));
    expect(png192.subarray(0, 4).equals(pngHeader)).toBe(true);
    expect(png512.subarray(0, 4).equals(pngHeader)).toBe(true);
  });
});
