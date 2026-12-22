export const EMBED_MESSAGE_SOURCE = 'pergunta-embed';

export type EmbedMode = 'inline' | 'popup' | 'drawer';
export type EmbedTheme = 'auto' | 'light' | 'dark';

export interface EmbedUrlOptions {
  baseUrl?: string;
  slug: string;
  embedId?: string;
  theme?: EmbedTheme;
  transparent?: boolean;
  prefill?: Record<string, string | number | boolean | null | undefined>;
}

export interface EmbedSnippetConfig {
  baseUrl: string;
  slug: string;
  title?: string;
  mode: EmbedMode;
  theme: EmbedTheme;
  transparent?: boolean;
  buttonLabel?: string;
  prefill?: Record<string, string>;
  minHeight?: number;
}

function normalizeBaseUrl(baseUrl?: string): string {
  const raw = (baseUrl ?? '').trim();
  return raw.replace(/\/+$/, '');
}

function sanitizePrefillEntries(
  prefill?: Record<string, string | number | boolean | null | undefined>
): Array<[string, string]> {
  if (!prefill) return [];
  const entries: Array<[string, string]> = [];
  for (const [rawKey, rawValue] of Object.entries(prefill)) {
    const key = rawKey.trim();
    if (!key || rawValue === null || rawValue === undefined) continue;
    const str = String(rawValue);
    if (str === '') continue;
    entries.push([key, str]);
  }
  return entries;
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeHtmlText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function buildEmbedIframeUrl(options: EmbedUrlOptions): string {
  const base = normalizeBaseUrl(options.baseUrl);
  const path = `/f/${encodeURIComponent(options.slug.trim() || 'untitled-form')}`;
  const params = new URLSearchParams();
  params.set('embed', '1');

  if (options.embedId && options.embedId.trim()) {
    params.set('embedId', options.embedId.trim());
  }
  if (options.theme === 'light' || options.theme === 'dark') {
    params.set('theme', options.theme);
  }
  if (options.transparent) {
    params.set('transparent', '1');
  }

  for (const [key, value] of sanitizePrefillEntries(options.prefill)) {
    params.append(key, value);
  }

  return `${base}${path}?${params.toString()}`;
}

export function generateHtmlEmbedSnippet(config: EmbedSnippetConfig): string {
  const base = normalizeBaseUrl(config.baseUrl) || 'https://pergunta.eu';
  const slug = config.slug.trim() || 'untitled-form';
  const prefillEntries = sanitizePrefillEntries(config.prefill);
  const prefillObj = Object.fromEntries(prefillEntries);
  const hasPrefill = prefillEntries.length > 0;
  const minHeight = config.minHeight ?? 480;
  const buttonLabel = config.buttonLabel?.trim() || 'Open form';

  const scriptTag = `<script async src="${escapeHtmlAttr(base)}/embed.js"></script>`;
  const prefillAttr = hasPrefill
    ? `\n  data-pergunta-prefill="${escapeHtmlAttr(JSON.stringify(prefillObj))}"`
    : '';
  const themeAttr =
    config.theme !== 'auto'
      ? `\n  data-pergunta-theme="${config.theme}"`
      : '\n  data-pergunta-theme="auto"';
  const transparentAttr = config.transparent
    ? '\n  data-pergunta-transparent="true"'
    : '';

  if (config.mode === 'inline') {
    const htmlPart = `<div
  data-pergunta-form="${escapeHtmlAttr(slug)}"${themeAttr}${transparentAttr}
  data-pergunta-min-height="${minHeight}"${prefillAttr}
></div>
${scriptTag}`;

    const jsExample = `<!-- Or mount programmatically with callbacks -->
<div id="my-pergunta-form"></div>
<script src="${escapeHtmlAttr(base)}/embed.js"></script>
<script>
  window.Pergunta.mount('#my-pergunta-form', {
    slug: ${JSON.stringify(slug)},
    theme: ${JSON.stringify(config.theme)},${config.transparent ? '\n    transparent: true,' : ''}
    minHeight: ${minHeight},${hasPrefill ? `\n    prefill: ${JSON.stringify(prefillObj)},` : ''}
    onReady: function (meta) { console.log('Ready', meta); },
    onStepChange: function (step) { console.log('Step', step); },
    onSubmit: function (res) { console.log('Submitted', res); },
  });
</script>`;

    return `${htmlPart}\n\n${jsExample}`;
  }

  const mode = config.mode === 'drawer' ? 'drawer' : 'popup';
  const openMethod = mode === 'drawer' ? 'openDrawer' : 'openPopup';

  const htmlPart = `<button
  type="button"
  data-pergunta-open="${escapeHtmlAttr(slug)}"
  data-pergunta-mode="${mode}"${themeAttr}${prefillAttr}
>
  ${escapeHtmlText(buttonLabel)}
</button>
${scriptTag}`;

  const jsExample = `<!-- Or trigger programmatically with callbacks -->
<script>
  window.Pergunta.${openMethod}({
    slug: ${JSON.stringify(slug)},
    theme: ${JSON.stringify(config.theme)},${hasPrefill ? `\n    prefill: ${JSON.stringify(prefillObj)},` : ''}
    onReady: function (meta) { console.log('Ready', meta); },
    onStepChange: function (step) { console.log('Step', step); },
    onSubmit: function (res) { console.log('Submitted', res); },
    onClose: function () { console.log('Closed'); },
  });
</script>`;

  return `${htmlPart}\n\n${jsExample}`;
}

export function generateIframeFallbackSnippet(
  config: EmbedSnippetConfig
): string {
  const src = buildEmbedIframeUrl({
    baseUrl: config.baseUrl || 'https://pergunta.eu',
    slug: config.slug,
    theme: config.theme,
    transparent: config.transparent,
    prefill: config.prefill,
  });
  const height = config.minHeight ?? 680;
  const safeTitle = escapeHtmlAttr(config.title?.trim() || 'Pergunta form');
  const bgStyle = config.transparent ? 'background:transparent;' : '';

  return `<iframe
  src="${escapeHtmlAttr(src)}"
  width="100%"
  height="${height}"
  frameborder="0"
  marginheight="0"
  marginwidth="0"
  loading="lazy"
  title="${safeTitle}"
  style="border:0;border-radius:10px;${bgStyle}"
></iframe>`;
}

export function generateReactWrapperSnippet(
  config: EmbedSnippetConfig
): string {
  const base = normalizeBaseUrl(config.baseUrl) || 'https://pergunta.eu';
  const slug = config.slug.trim() || 'untitled-form';
  const prefillEntries = sanitizePrefillEntries(config.prefill);
  const prefillObj = Object.fromEntries(prefillEntries);
  const prefillProp =
    prefillEntries.length > 0
      ? `\n      prefill={${JSON.stringify(prefillObj)}}`
      : '';
  const buttonLabel = config.buttonLabel?.trim() || 'Open form';

  return `'use client';

import React, { useEffect, useRef } from 'react';

type EmbedMode = 'inline' | 'popup' | 'drawer';
type EmbedTheme = 'auto' | 'light' | 'dark';

interface PerguntaEmbedApi {
  mount: (el: HTMLElement, options: Record<string, unknown>) => { destroy: () => void };
  openPopup: (options: Record<string, unknown>) => void;
  openDrawer: (options: Record<string, unknown>) => void;
  close: () => void;
}

declare global {
  interface Window {
    Pergunta?: PerguntaEmbedApi;
  }
}

export interface PerguntaFormProps {
  slug: string;
  baseUrl?: string;
  mode?: EmbedMode;
  theme?: EmbedTheme;
  transparent?: boolean;
  minHeight?: number;
  prefill?: Record<string, string | number | boolean>;
  buttonLabel?: string;
  className?: string;
  onReady?: (meta: { formId: string; slug: string; totalSteps: number }) => void;
  onStepChange?: (step: { fromStep: number; toStep: number; totalSteps: number }) => void;
  onSubmit?: (result: { submissionId: string; slug: string; output: unknown }) => void;
  onClose?: () => void;
}

function ensureSdk(baseUrl: string): Promise<PerguntaEmbedApi> {
  if (window.Pergunta) return Promise.resolve(window.Pergunta);
  return new Promise((resolve, reject) => {
    const src = \`\${baseUrl.replace(/\\/+$/, '')}/embed.js\`;
    let script = document.querySelector<HTMLScriptElement>(\`script[src="\${src}"]\`);
    if (!script) {
      script = document.createElement('script');
      script.src = src;
      script.async = true;
      document.head.appendChild(script);
    }
    script.addEventListener('load', () => {
      if (window.Pergunta) resolve(window.Pergunta);
      else reject(new Error('Pergunta SDK failed to initialize'));
    });
    script.addEventListener('error', () => reject(new Error('Failed to load Pergunta embed.js')));
  });
}

export function PerguntaForm({
  slug,
  baseUrl = ${JSON.stringify(base)},
  mode = 'inline',
  theme = 'auto',
  transparent = false,
  minHeight = 480,
  prefill,
  buttonLabel = ${JSON.stringify(buttonLabel)},
  className,
  onReady,
  onStepChange,
  onSubmit,
  onClose,
}: PerguntaFormProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (mode !== 'inline' || !containerRef.current) return;
    let instance: { destroy: () => void } | undefined;
    let cancelled = false;

    ensureSdk(baseUrl).then((sdk) => {
      if (cancelled || !containerRef.current) return;
      instance = sdk.mount(containerRef.current, {
        slug,
        baseUrl,
        theme,
        transparent,
        minHeight,
        prefill,
        onReady,
        onStepChange,
        onSubmit,
      });
    });

    return () => {
      cancelled = true;
      instance?.destroy();
    };
  }, [slug, baseUrl, mode, theme, transparent, minHeight, prefill, onReady, onStepChange, onSubmit]);

  if (mode === 'inline') {
    return <div ref={containerRef} className={className} />;
  }

  return (
    <button
      type="button"
      className={className}
      onClick={() => {
        ensureSdk(baseUrl).then((sdk) => {
          const open = mode === 'drawer' ? sdk.openDrawer : sdk.openPopup;
          open({ slug, baseUrl, theme, transparent, prefill, onReady, onStepChange, onSubmit, onClose });
        });
      }}
    >
      {buttonLabel}
    </button>
  );
}

// Usage:
export function Example() {
  return (
    <PerguntaForm
      slug=${JSON.stringify(slug)}
      mode=${JSON.stringify(config.mode)}
      theme=${JSON.stringify(config.theme)}${config.transparent ? '\n      transparent' : ''}${prefillProp}
      onReady={(meta) => console.log('Ready', meta)}
      onStepChange={(step) => console.log('Step', step)}
      onSubmit={(res) => console.log('Submitted', res)}
    />
  );
}
`;
}
