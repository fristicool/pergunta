'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Eye,
  LayoutTemplate,
  PanelRight,
  Plus,
  Square,
  X,
} from 'lucide-react';
import {
  buildEmbedIframeUrl,
  generateHtmlEmbedSnippet,
  generateIframeFallbackSnippet,
  generateReactWrapperSnippet,
  type EmbedMode,
  type EmbedTheme,
} from '@/lib/embed';
import type { Block, BlockType } from '@/lib/types';

interface EmbedTabProps {
  title: string;
  slug: string;
  blocks: Block[];
}

type SnippetFormat = 'html' | 'react' | 'iframe';

import { flattenPrefillableBlocks } from '@/lib/prefill';

interface PrefillRow {
  id: string;
  key: string;
  value: string;
}

const MODE_OPTIONS: Array<{
  id: EmbedMode;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'inline',
    label: 'Inline',
    description: 'Auto-resizing block inside any page',
    icon: LayoutTemplate,
  },
  {
    id: 'popup',
    label: 'Popup modal',
    description: 'Centered dialog opened from a button',
    icon: Square,
  },
  {
    id: 'drawer',
    label: 'Slide-over drawer',
    description: 'Right-hand panel for contextual intake',
    icon: PanelRight,
  },
];

export function EmbedTab({ title, slug, blocks }: EmbedTabProps) {
  const [origin, setOrigin] = useState('https://pergunta.eu');
  const [mode, setMode] = useState<EmbedMode>('inline');
  const [theme, setTheme] = useState<EmbedTheme>('auto');
  const [transparent, setTransparent] = useState(false);
  const [buttonLabel, setButtonLabel] = useState('Open form');
  const [minHeight, setMinHeight] = useState(480);
  const [snippetFormat, setSnippetFormat] = useState<SnippetFormat>('html');
  const [copied, setCopied] = useState(false);
  const [previewOverlayOpen, setPreviewOverlayOpen] = useState(false);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const prefillableBlocks = useMemo(
    () => flattenPrefillableBlocks(blocks),
    [blocks]
  );

  useEffect(() => {
    if (!previewOverlayOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPreviewOverlayOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewOverlayOpen]);

  const [prefillRows, setPrefillRows] = useState<PrefillRow[]>(() => {
    const initial = prefillableBlocks.slice(0, 1);
    return initial.map((b, i) => ({
      id: `epf-${i + 1}`,
      key: b.key,
      value: b.defaultValue ?? '',
    }));
  });

  const prefillMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const row of prefillRows) {
      const k = row.key.trim();
      if (k && row.value !== '') {
        map[k] = row.value;
      }
    }
    return map;
  }, [prefillRows]);

  const safeSlug = slug.trim() || 'untitled-form';

  const config = useMemo(
    () => ({
      baseUrl: origin,
      slug: safeSlug,
      title,
      mode,
      theme,
      transparent,
      buttonLabel,
      prefill: prefillMap,
      minHeight,
    }),
    [origin, safeSlug, title, mode, theme, transparent, buttonLabel, prefillMap, minHeight]
  );

  const activeSnippet = useMemo(() => {
    if (snippetFormat === 'react') {
      return generateReactWrapperSnippet(config);
    }
    if (snippetFormat === 'iframe') {
      return generateIframeFallbackSnippet(config);
    }
    return generateHtmlEmbedSnippet(config);
  }, [config, snippetFormat]);

  const previewUrl = useMemo(
    () =>
      buildEmbedIframeUrl({
        baseUrl: origin,
        slug: safeSlug,
        theme,
        transparent,
        prefill: prefillMap,
      }),
    [origin, safeSlug, theme, transparent, prefillMap]
  );

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeSnippet);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  const handleAddPrefillRow = () => {
    const usedKeys = new Set(prefillRows.map((r) => r.key));
    const nextBlock = prefillableBlocks.find((b) => !usedKeys.has(b.key));
    setPrefillRows((prev) => [
      ...prev,
      {
        id: `epf-${Date.now()}-${prev.length}`,
        key: nextBlock?.key ?? '',
        value: '',
      },
    ]);
  };

  return (
    <div className="h-full overflow-y-auto bg-[#FAF9F7]">
      <div className="mx-auto max-w-[980px] space-y-8 px-6 py-10 sm:px-8">
        <header className="space-y-1.5">
          <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[#191919]">
            Embed SDK
          </h1>
          <p className="max-w-[640px] text-[13.5px] leading-relaxed text-[#6F6D66]">
            Embed this form directly inside your website or web app using{' '}
            <code className="rounded bg-[#EBE9E4] px-1.5 py-0.5 font-mono text-[12px] text-[#191919]">
              /embed.js
            </code>{' '}
            with automatic height resizing, host theme inheritance, prefill
            parameters, and lifecycle callbacks (<code className="font-mono text-[12px]">onReady</code>,{' '}
            <code className="font-mono text-[12px]">onStepChange</code>,{' '}
            <code className="font-mono text-[12px]">onSubmit</code>).
          </p>
        </header>

        {/* Mode Selector */}
        <section className="space-y-3">
          <h2 className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[#6F6D66]">
            Embed mode
          </h2>
          <div className="grid gap-3 sm:grid-cols-3">
            {MODE_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const selected = mode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setMode(opt.id)}
                  className={`flex flex-col items-start gap-2 rounded-xl border p-4 text-left transition-colors ${
                    selected
                      ? 'border-[#E04826] bg-white shadow-[0_0_0_1px_#E04826]'
                      : 'border-[#EBE9E4] bg-white hover:border-[#D3D0C8]'
                  }`}
                >
                  <span
                    className={`inline-flex h-8 w-8 items-center justify-center rounded-lg ${
                      selected
                        ? 'bg-[#FEF3F0] text-[#E04826]'
                        : 'bg-[#FAF9F7] text-[#6F6D66]'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <div>
                    <div className="text-[13.5px] font-semibold text-[#191919]">
                      {opt.label}
                    </div>
                    <div className="mt-0.5 text-[12px] text-[#6F6D66]">
                      {opt.description}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Configuration + Code Split */}
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Controls */}
          <div className="space-y-5 rounded-xl border border-[#EBE9E4] bg-white p-5 lg:col-span-5">
            <div className="space-y-2">
              <label className="block text-[12px] font-semibold text-[#191919]">
                Theme inheritance
              </label>
              <div className="grid grid-cols-3 gap-1.5 rounded-lg bg-[#FAF9F7] p-1">
                {(['auto', 'light', 'dark'] as const).map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setTheme(opt)}
                    className={`rounded-md px-2 py-1.5 text-[12px] font-medium capitalize transition-colors ${
                      theme === opt
                        ? 'bg-white text-[#191919] shadow-sm'
                        : 'text-[#6F6D66] hover:text-[#191919]'
                    }`}
                  >
                    {opt === 'auto' ? 'Auto' : opt}
                  </button>
                ))}
              </div>
              <p className="text-[11.5px] text-[#6F6D66]">
                Auto detects host <code className="font-mono">.dark</code> class,{' '}
                <code className="font-mono">data-theme</code>, or OS preference.
              </p>
            </div>

            {mode === 'inline' ? (
              <>
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-[12px] font-semibold text-[#191919]">
                      Transparent background
                    </div>
                    <div className="text-[11.5px] text-[#6F6D66]">
                      Blend cleanly into your host surface.
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={transparent}
                    onClick={() => setTransparent((v) => !v)}
                    className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
                      transparent ? 'bg-[#E04826]' : 'bg-[#D3D0C8]'
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${
                        transparent ? 'left-[18px]' : 'left-0.5'
                      }`}
                    />
                  </button>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="embed-min-height"
                    className="block text-[12px] font-semibold text-[#191919]"
                  >
                    Initial height (px)
                  </label>
                  <input
                    id="embed-min-height"
                    type="number"
                    min={200}
                    max={2400}
                    step={20}
                    value={minHeight}
                    onChange={(e) =>
                      setMinHeight(Math.max(200, Number(e.target.value) || 480))
                    }
                    className="w-full rounded-lg border border-[#EBE9E4] bg-white px-3 py-1.5 font-mono text-[12.5px] text-[#191919] focus:border-[#E04826] focus:outline-none"
                  />
                </div>
              </>
            ) : (
              <div className="space-y-1.5">
                <label
                  htmlFor="embed-btn-label"
                  className="block text-[12px] font-semibold text-[#191919]"
                >
                  Trigger button label
                </label>
                <input
                  id="embed-btn-label"
                  type="text"
                  value={buttonLabel}
                  onChange={(e) => setButtonLabel(e.target.value)}
                  placeholder="Open form"
                  className="w-full rounded-lg border border-[#EBE9E4] bg-white px-3 py-1.5 text-[13px] text-[#191919] focus:border-[#E04826] focus:outline-none"
                />
              </div>
            )}

            {/* Prefill */}
            <div className="space-y-2 border-t border-[#EBE9E4] pt-4">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-semibold text-[#191919]">
                  Prefill values
                </span>
                <button
                  type="button"
                  onClick={handleAddPrefillRow}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11.5px] font-medium text-[#E04826] hover:bg-[#FEF3F0]"
                >
                  <Plus className="h-3 w-3" />
                  Add param
                </button>
              </div>
              {prefillRows.length === 0 ? (
                <p className="text-[11.5px] text-[#6F6D66]">
                  Pass hidden UTM tags, user email, or plan tier automatically.
                </p>
              ) : (
                <div className="space-y-2">
                  {prefillRows.map((row) => (
                    <div key={row.id} className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={row.key}
                        onChange={(e) =>
                          setPrefillRows((prev) =>
                            prev.map((r) =>
                              r.id === row.id ? { ...r, key: e.target.value } : r
                            )
                          )
                        }
                        placeholder="key"
                        className="w-2/5 rounded-md border border-[#EBE9E4] px-2 py-1 font-mono text-[12px] text-[#191919] focus:border-[#E04826] focus:outline-none"
                      />
                      <input
                        type="text"
                        value={row.value}
                        onChange={(e) =>
                          setPrefillRows((prev) =>
                            prev.map((r) =>
                              r.id === row.id ? { ...r, value: e.target.value } : r
                            )
                          )
                        }
                        placeholder="value"
                        className="w-3/5 rounded-md border border-[#EBE9E4] px-2 py-1 text-[12px] text-[#191919] focus:border-[#E04826] focus:outline-none"
                      />
                      <button
                        type="button"
                        aria-label="Remove prefill parameter"
                        onClick={() =>
                          setPrefillRows((prev) =>
                            prev.filter((r) => r.id !== row.id)
                          )
                        }
                        className="rounded p-1 text-[#9B9A97] hover:bg-[#FAF9F7] hover:text-[#191919]"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Code Snippet */}
          <div className="flex flex-col overflow-hidden rounded-xl border border-[#EBE9E4] bg-[#191919] text-[#F5F4F0] lg:col-span-7">
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-2.5">
              <div className="flex items-center gap-1">
                {(
                  [
                    { id: 'html', label: 'HTML + SDK' },
                    { id: 'react', label: 'React / TS' },
                    { id: 'iframe', label: 'Plain iframe' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSnippetFormat(tab.id)}
                    className={`rounded-md px-2.5 py-1 text-[12px] font-medium transition-colors ${
                      snippetFormat === tab.id
                        ? 'bg-white/15 text-white'
                        : 'text-white/60 hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#E04826] px-2.5 py-1 text-[12px] font-medium text-white transition-colors hover:bg-[#C53B1B]"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy
                  </>
                )}
              </button>
            </div>
            <pre className="max-h-[420px] flex-1 overflow-auto p-4 font-mono text-[12px] leading-relaxed text-[#EBE9E4]">
              <code>{activeSnippet}</code>
            </pre>
            <div className="flex items-center gap-2 border-t border-white/10 px-4 py-2 text-[11.5px] text-white/60">
              <Code2 className="h-3.5 w-3.5" />
              <span>
                Origin-checked <code className="font-mono text-white/80">postMessage</code> bridge · Zero cookies required
              </span>
            </div>
          </div>
        </div>

        {/* Interactive Preview */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="inline-flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-[0.06em] text-[#6F6D66]">
              <Eye className="h-3.5 w-3.5" />
              Live preview
            </h2>
            <span className="font-mono text-[11.5px] text-[#6F6D66]">
              {mode === 'inline' ? 'Inline iframe' : `${mode} trigger`}
            </span>
          </div>

          {mode === 'inline' ? (
            <div
              className={`overflow-hidden rounded-xl border border-[#EBE9E4] ${
                transparent
                  ? 'bg-[radial-gradient(#d8d5ce_1px,transparent_1px)] [background-size:16px_16px]'
                  : 'bg-white'
              }`}
            >
              <iframe
                key={previewUrl}
                src={previewUrl}
                title={`${title || 'Form'} embed preview`}
                style={{
                  width: '100%',
                  height: `${Math.min(minHeight, 560)}px`,
                  border: 0,
                  display: 'block',
                }}
              />
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-[#D3D0C8] bg-white px-6 py-12 text-center">
              <p className="text-[13px] text-[#6F6D66]">
                Click below to preview the {mode === 'drawer' ? 'slide-over drawer' : 'centered popup modal'}.
              </p>
              <button
                type="button"
                onClick={() => setPreviewOverlayOpen(true)}
                className="inline-flex items-center gap-2 rounded-lg bg-[#E04826] px-4 py-2 text-[13.5px] font-semibold text-white transition-colors hover:bg-[#C53B1B]"
              >
                {buttonLabel.trim() || 'Open form'}
              </button>
            </div>
          )}
        </section>
      </div>

      {/* Overlay Preview Modal / Drawer */}
      {previewOverlayOpen && mode !== 'inline' && (
        <div
          className={`fixed inset-0 z-50 flex bg-black/50 backdrop-blur-[2px] ${
            mode === 'drawer'
              ? 'items-stretch justify-end'
              : 'items-center justify-center p-4'
          }`}
          onClick={() => setPreviewOverlayOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`${title || 'Form'} embed preview`}
            className={`relative flex flex-col overflow-hidden bg-white shadow-2xl ${
              mode === 'drawer'
                ? 'h-full w-full max-w-[560px]'
                : 'h-[min(86vh,720px)] w-full max-w-[680px] rounded-xl'
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              aria-label="Close preview"
              onClick={() => setPreviewOverlayOpen(false)}
              className="absolute right-3 top-3 z-10 inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#EBE9E4] bg-white/95 text-[#191919] shadow-sm hover:bg-[#FAF9F7]"
            >
              <X className="h-4 w-4" />
            </button>
            <iframe
              src={previewUrl}
              title={`${title || 'Form'} overlay preview`}
              className="h-full w-full flex-1 border-0"
            />
          </div>
        </div>
      )}
    </div>
  );
}
