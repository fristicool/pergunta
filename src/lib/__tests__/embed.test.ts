import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  EMBED_MESSAGE_SOURCE,
  buildEmbedIframeUrl,
  generateHtmlEmbedSnippet,
  generateIframeFallbackSnippet,
  generateReactWrapperSnippet,
} from '@/lib/embed';
import { applyUrlPrefill } from '@/lib/prefill';
import type { Block } from '@/lib/types';

describe('Embed SDK & helpers', () => {
  it('builds embed iframe URLs with theme, transparent, embedId, and prefill params', () => {
    const url = buildEmbedIframeUrl({
      baseUrl: 'https://pergunta.eu/',
      slug: 'event-ticket-vat-checkout',
      embedId: 'pg-test-1',
      theme: 'dark',
      transparent: true,
      prefill: { email: 'ada@acme.eu', empty: '' },
    });

    const parsed = new URL(url);
    expect(parsed.origin).toBe('https://pergunta.eu');
    expect(parsed.pathname).toBe('/f/event-ticket-vat-checkout');
    expect(parsed.searchParams.get('embed')).toBe('1');
    expect(parsed.searchParams.get('embedId')).toBe('pg-test-1');
    expect(parsed.searchParams.get('theme')).toBe('dark');
    expect(parsed.searchParams.get('transparent')).toBe('1');
    expect(parsed.searchParams.get('email')).toBe('ada@acme.eu');
    expect(parsed.searchParams.has('empty')).toBe(false);
  });

  it('omits theme param when theme is auto', () => {
    const url = buildEmbedIframeUrl({
      baseUrl: 'https://pergunta.eu',
      slug: 'demo-form',
      theme: 'auto',
    });
    const parsed = new URL(url);
    expect(parsed.searchParams.get('embed')).toBe('1');
    expect(parsed.searchParams.has('theme')).toBe(false);
  });

  it('ignores reserved embed query flags during URL prefill', () => {
    const blocks: Block[] = [
      { id: '1', key: 'theme', type: 'text', label: 'Theme', required: false },
      { id: '2', key: 'embedId', type: 'text', label: 'Embed ID', required: false },
      { id: '3', key: 'transparent', type: 'text', label: 'Transparent', required: false },
      { id: '4', key: 'email', type: 'email', label: 'Email', required: false },
    ];

    const result = applyUrlPrefill(blocks, {}, {
      embed: '1',
      embedId: 'pg-123',
      theme: 'dark',
      transparent: '1',
      email: 'ops@acme.eu',
    });

    expect(result.values.theme).toBeUndefined();
    expect(result.values.embedId).toBeUndefined();
    expect(result.values.transparent).toBeUndefined();
    expect(result.values.email).toBe('ops@acme.eu');
  });

  it('generates HTML + SDK snippets for inline, popup, and drawer modes', () => {
    const inline = generateHtmlEmbedSnippet({
      baseUrl: 'https://pergunta.eu',
      slug: 'my-form',
      mode: 'inline',
      theme: 'auto',
      transparent: true,
      prefill: { plan: 'pro' },
      minHeight: 520,
    });
    expect(inline).toContain('data-pergunta-form="my-form"');
    expect(inline).toContain('data-pergunta-transparent="true"');
    expect(inline).toContain('https://pergunta.eu/embed.js');
    expect(inline).toContain('window.Pergunta.mount');
    expect(inline).toContain('onStepChange');
    expect(inline).toContain('onSubmit');

    const popup = generateHtmlEmbedSnippet({
      baseUrl: 'https://pergunta.eu',
      slug: 'my-form',
      mode: 'popup',
      theme: 'light',
      buttonLabel: 'Request demo',
    });
    expect(popup).toContain('data-pergunta-mode="popup"');
    expect(popup).toContain('Request demo');
    expect(popup).toContain('window.Pergunta.openPopup');

    const drawer = generateHtmlEmbedSnippet({
      baseUrl: 'https://pergunta.eu',
      slug: 'my-form',
      mode: 'drawer',
      theme: 'dark',
      buttonLabel: 'Open intake',
    });
    expect(drawer).toContain('data-pergunta-mode="drawer"');
    expect(drawer).toContain('Open intake');
    expect(drawer).toContain('window.Pergunta.openDrawer');
  });

  it('generates React wrapper and plain iframe fallback snippets', () => {
    const reactCode = generateReactWrapperSnippet({
      baseUrl: 'https://pergunta.eu',
      slug: 'lead-intake',
      mode: 'inline',
      theme: 'auto',
      prefill: { source: 'docs' },
    });
    expect(reactCode).toContain('export function PerguntaForm');
    expect(reactCode).toContain('onReady');
    expect(reactCode).toContain('onStepChange');
    expect(reactCode).toContain('onSubmit');
    expect(reactCode).toContain('slug="lead-intake"');

    const iframeCode = generateIframeFallbackSnippet({
      baseUrl: 'https://pergunta.eu',
      slug: 'lead-intake',
      title: 'Lead "Intake"',
      mode: 'inline',
      theme: 'light',
      minHeight: 640,
    });
    expect(iframeCode).toContain('<iframe');
    expect(iframeCode).toContain('height="640"');
    expect(iframeCode).toContain('title="Lead &quot;Intake&quot;"');
  });

  it('ships a valid zero-dependency public/embed.js exposing the full SDK API', () => {
    const embedPath = path.join(process.cwd(), 'public', 'embed.js');
    expect(fs.existsSync(embedPath)).toBe(true);
    const source = fs.readFileSync(embedPath, 'utf8');

    // Parse-check syntax without executing
    expect(() => new Function(source)).not.toThrow();

    expect(source).toContain(EMBED_MESSAGE_SOURCE);
    expect(source).toContain('mount: mount');
    expect(source).toContain('openPopup:');
    expect(source).toContain('openDrawer:');
    expect(source).toContain('close: closeOverlay');
    expect(source).toContain('init: init');
    expect(source).toContain('pergunta:resize');
    expect(source).toContain('pergunta:stepChange');
    expect(source).toContain('pergunta:submit');
    expect(source).toContain('event.origin !== entry.expectedOrigin');
  });
});
