'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  ExternalLink,
  Link2,
  Plus,
  Terminal,
  X,
} from 'lucide-react';
import { SLUG_REGEX, type Block, type BlockType } from '@/lib/types';

interface ShareTabProps {
  title: string;
  slug: string;
  blocks: Block[];
  hasUnsavedSlug: boolean;
  onSlugChange: (nextSlug: string) => void;
  onSave: () => Promise<unknown>;
}

const PREFILLABLE_TYPES = new Set<BlockType>([
  'text',
  'textarea',
  'number',
  'email',
  'select',
  'checkbox',
  'date',
  'rating',
  'hidden',
]);

interface PrefillRow {
  id: string;
  key: string;
  value: string;
  isCustom?: boolean;
}

const EMBED_HEIGHTS = ['500px', '700px', '900px'] as const;
type EmbedHeight = (typeof EMBED_HEIGHTS)[number];

export function ShareTab({
  title,
  slug,
  blocks,
  hasUnsavedSlug,
  onSlugChange,
  onSave,
}: ShareTabProps) {
  const [origin, setOrigin] = useState('');
  const [copiedKey, setCopiedKey] = useState<'link' | 'prefill' | 'embed' | null>(
    null
  );
  const [cleanEmbed, setCleanEmbed] = useState(true);
  const [embedHeight, setEmbedHeight] = useState<EmbedHeight>('700px');

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const prefillableBlocks = useMemo(() => {
    const list = blocks.filter((b) => b.key && PREFILLABLE_TYPES.has(b.type));
    // Surface hidden fields first so URL bindings are effortless to discover
    return [...list].sort((a, b) => {
      if (a.type === 'hidden' && b.type !== 'hidden') return -1;
      if (a.type !== 'hidden' && b.type === 'hidden') return 1;
      return 0;
    });
  }, [blocks]);

  const [prefillRows, setPrefillRows] = useState<PrefillRow[]>(() => {
    const initial = prefillableBlocks.slice(0, 2);
    if (initial.length === 0) {
      return [{ id: 'pf-1', key: '', value: '', isCustom: true }];
    }
    return initial.map((b, i) => ({
      id: `pf-${i + 1}`,
      key: b.key,
      value: b.defaultValue ?? '',
    }));
  });

  const safeSlug = slug.trim() || 'untitled-form';
  const isSlugValid = SLUG_REGEX.test(slug.trim());
  const basePath = `/f/${encodeURIComponent(safeSlug)}`;
  const fullUrl = origin ? `${origin}${basePath}` : basePath;
  const debugUrl = `${basePath}?debug=1`;

  const prefillQueryString = useMemo(() => {
    const params = new URLSearchParams();
    for (const row of prefillRows) {
      const k = row.key.trim();
      const v = row.value;
      if (k && v !== '') {
        params.append(k, v);
      }
    }
    return params.toString();
  }, [prefillRows]);

  const prefillHref = prefillQueryString
    ? `${basePath}?${prefillQueryString}`
    : basePath;
  const fullPrefillUrl = origin ? `${origin}${prefillHref}` : prefillHref;

  const embedSrc = cleanEmbed ? `${fullUrl}?embed=1` : fullUrl;
  const safeIframeTitle = (title || 'Form').replace(/"/g, '&quot;');
  const embedCode = `<iframe src="${embedSrc}" width="100%" height="${embedHeight}" frameborder="0" marginheight="0" marginwidth="0" title="${safeIframeTitle}" style="border:0;border-radius:8px;"></iframe>`;

  const copyText = async (
    text: string,
    target: 'link' | 'prefill' | 'embed'
  ) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(target);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleAddPrefillRow = () => {
    const usedKeys = new Set(prefillRows.map((r) => r.key));
    const nextBlock = prefillableBlocks.find((b) => !usedKeys.has(b.key));
    setPrefillRows((prev) => [
      ...prev,
      {
        id: `pf-${Date.now()}-${prev.length}`,
        key: nextBlock?.key ?? '',
        value: '',
        isCustom: !nextBlock,
      },
    ]);
  };

  const handleUpdateRow = (id: string, patch: Partial<PrefillRow>) => {
    setPrefillRows((prev) =>
      prev.map((row) => (row.id === id ? { ...row, ...patch } : row))
    );
  };

  const handleRemoveRow = (id: string) => {
    setPrefillRows((prev) => prev.filter((row) => row.id !== id));
  };

  return (
    <div className="h-full overflow-y-auto bg-white">
      <div className="mx-auto max-w-[680px] space-y-10 px-6 py-10 sm:px-8">
        {/* 1. Share Link */}
        <section className="space-y-4">
          <div>
            <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[#37352F]">
              Share
            </h1>
            <p className="mt-1 text-[14px] text-[#787774]">
              Send respondents a direct link, pre-populate fields via URL
              parameters, or embed this form anywhere.
            </p>
          </div>

          <div className="space-y-3 pt-1">
            <label className="block text-[12px] font-medium text-[#37352F]">
              Share link
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-md border border-[#DFDFDE] bg-[#FBFBFB] px-3">
                <Link2 className="h-3.5 w-3.5 shrink-0 text-[#9B9A97]" />
                <span className="truncate font-mono text-[13px] text-[#37352F]">
                  {fullUrl}
                </span>
              </div>
              <button
                type="button"
                onClick={() => void copyText(fullUrl, 'link')}
                className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-md bg-[#191919] px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-[#2F2F2E]"
              >
                {copiedKey === 'link' ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy link
                  </>
                )}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-[12.5px]">
              <a
                href={basePath}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[#787774] transition-colors hover:text-[#37352F]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Open form
              </a>
              <span className="text-[#EBEBEA]">·</span>
              <a
                href={debugUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[#787774] transition-colors hover:text-[#37352F]"
              >
                <Terminal className="h-3.5 w-3.5" />
                Open with DevTools (?debug=1)
              </a>
            </div>

            {/* Inline custom slug editor */}
            <div className="pt-2">
              <label
                htmlFor="share-slug-input"
                className="block text-[12px] font-medium text-[#787774]"
              >
                Custom URL slug
              </label>
              <div className="mt-1.5 flex items-center gap-2">
                <div
                  className={`flex h-9 flex-1 items-center rounded-md border bg-white px-2.5 ${
                    isSlugValid
                      ? 'border-[#DFDFDE] focus-within:border-[#37352F]'
                      : 'border-[#D44C47]'
                  }`}
                >
                  <span className="select-none font-mono text-[12.5px] text-[#9B9A97]">
                    /f/
                  </span>
                  <input
                    id="share-slug-input"
                    type="text"
                    value={slug}
                    onChange={(e) => onSlugChange(e.target.value)}
                    placeholder="my-form-slug"
                    className="min-w-0 flex-1 bg-transparent font-mono text-[12.5px] text-[#37352F] focus:outline-none"
                  />
                </div>
                {hasUnsavedSlug && (
                  <button
                    type="button"
                    disabled={!isSlugValid}
                    onClick={() => void onSave()}
                    className="h-9 rounded-md border border-[#DFDFDE] bg-white px-3 text-[12.5px] font-medium text-[#37352F] transition-colors hover:bg-[#F5F5F4] disabled:opacity-40"
                  >
                    Save slug
                  </button>
                )}
              </div>
              {!isSlugValid && (
                <p className="mt-1 text-[11.5px] text-[#D44C47]">
                  Slug must use lowercase letters, numbers, and hyphens only.
                </p>
              )}
            </div>
          </div>
        </section>

        <hr className="border-t border-[#EBEBEA]" />

        {/* 2. URL Prefill Link Builder */}
        <section className="space-y-4">
          <div>
            <h2 className="text-[16px] font-semibold tracking-[-0.01em] text-[#37352F]">
              URL Prefill Link Builder
            </h2>
            <p className="mt-1 text-[13px] text-[#787774]">
              Pre-populate input or hidden fields by passing query parameters.
              Values are applied automatically before <code className="text-[#37352F]">onLoad</code> runs.
            </p>
          </div>

          <div className="space-y-2">
            {prefillRows.map((row) => {
              const isKnownKey = prefillableBlocks.some(
                (b) => b.key === row.key
              );
              return (
                <div key={row.id} className="flex items-center gap-2">
                  {row.isCustom || (!isKnownKey && prefillableBlocks.length === 0) ? (
                    <input
                      type="text"
                      value={row.key}
                      onChange={(e) =>
                        handleUpdateRow(row.id, { key: e.target.value })
                      }
                      placeholder="param_key"
                      aria-label="Parameter key"
                      className="h-9 w-44 shrink-0 rounded-md border border-[#DFDFDE] bg-white px-2.5 font-mono text-[12.5px] text-[#37352F] placeholder:text-[#9B9A97] focus:border-[#37352F] focus:outline-none"
                    />
                  ) : (
                    <select
                      aria-label="Select field to prefill"
                      value={isKnownKey ? row.key : '__custom__'}
                      onChange={(e) => {
                        if (e.target.value === '__custom__') {
                          handleUpdateRow(row.id, { key: '', isCustom: true });
                        } else {
                          handleUpdateRow(row.id, {
                            key: e.target.value,
                            isCustom: false,
                          });
                        }
                      }}
                      className="h-9 w-44 shrink-0 rounded-md border border-[#DFDFDE] bg-white px-2.5 font-mono text-[12.5px] text-[#37352F] focus:border-[#37352F] focus:outline-none"
                    >
                      <option value="">Choose field...</option>
                      {prefillableBlocks.map((b) => (
                        <option key={b.id} value={b.key}>
                          {b.key}
                          {b.type === 'hidden' ? ' (hidden)' : ''}
                        </option>
                      ))}
                      <option value="__custom__">Custom key...</option>
                    </select>
                  )}

                  <input
                    type="text"
                    value={row.value}
                    onChange={(e) =>
                      handleUpdateRow(row.id, { value: e.target.value })
                    }
                    placeholder="Sample value (e.g. ada@example.com)"
                    aria-label="Prefill value"
                    className="h-9 min-w-0 flex-1 rounded-md border border-[#DFDFDE] bg-white px-2.5 text-[13px] text-[#37352F] placeholder:text-[#9B9A97] focus:border-[#37352F] focus:outline-none"
                  />

                  <button
                    type="button"
                    onClick={() => handleRemoveRow(row.id)}
                    aria-label="Remove parameter"
                    className="rounded-md p-2 text-[#9B9A97] transition-colors hover:bg-[#F5F5F4] hover:text-[#37352F]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}

            <button
              type="button"
              onClick={handleAddPrefillRow}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[12.5px] text-[#787774] transition-colors hover:bg-[#F5F5F4] hover:text-[#37352F]"
            >
              <Plus className="h-3.5 w-3.5" />
              Add parameter
            </button>
          </div>

          <div className="space-y-2.5">
            <div className="rounded-md border border-[#EBEBEA] bg-[#FBFBFB] px-3 py-2.5 font-mono text-[12px] break-all text-[#37352F]">
              {fullPrefillUrl}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void copyText(fullPrefillUrl, 'prefill')}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#DFDFDE] bg-white px-3 text-[12.5px] font-medium text-[#37352F] transition-colors hover:bg-[#F5F5F4]"
              >
                {copiedKey === 'prefill' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#0F766E]" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5 text-[#787774]" />
                    Copy prefill link
                  </>
                )}
              </button>
              <a
                href={prefillHref}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#EBEBEA] bg-white px-3 text-[12.5px] font-medium text-[#787774] transition-colors hover:bg-[#F5F5F4] hover:text-[#37352F]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Test prefill link
              </a>
            </div>
          </div>
        </section>

        <hr className="border-t border-[#EBEBEA]" />

        {/* 3. Embed Snippet */}
        <section className="space-y-4 pb-8">
          <div>
            <h2 className="text-[16px] font-semibold tracking-[-0.01em] text-[#37352F]">
              Embed
            </h2>
            <p className="mt-1 text-[13px] text-[#787774]">
              Paste this iframe snippet into your website, Notion page, or docs.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <label className="inline-flex cursor-pointer items-center gap-2 text-[13px] text-[#37352F]">
              <input
                type="checkbox"
                checked={cleanEmbed}
                onChange={(e) => setCleanEmbed(e.target.checked)}
                className="h-4 w-4 rounded border-[#DFDFDE] accent-[#191919]"
              />
              <span>Transparent / clean embed (?embed=1)</span>
            </label>

            <div className="flex items-center gap-1.5">
              <span className="text-[12px] text-[#9B9A97]">Height</span>
              <div className="inline-flex rounded-md border border-[#EBEBEA] bg-[#FBFBFB] p-0.5">
                {EMBED_HEIGHTS.map((h) => (
                  <button
                    key={h}
                    type="button"
                    onClick={() => setEmbedHeight(h)}
                    className={`rounded px-2 py-0.5 font-mono text-[11.5px] transition-colors ${
                      embedHeight === h
                        ? 'bg-white font-medium text-[#37352F] shadow-2xs'
                        : 'text-[#787774] hover:text-[#37352F]'
                    }`}
                  >
                    {h}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <pre className="overflow-x-auto whitespace-pre-wrap break-all rounded-md border border-[#EBEBEA] bg-[#FBFBFB] p-3.5 font-mono text-[12px] leading-relaxed text-[#37352F]">
            {embedCode}
          </pre>

          <div>
            <button
              type="button"
              onClick={() => void copyText(embedCode, 'embed')}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#DFDFDE] bg-white px-3 text-[12.5px] font-medium text-[#37352F] transition-colors hover:bg-[#F5F5F4]"
            >
              {copiedKey === 'embed' ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#0F766E]" />
                  Copied embed code
                </>
              ) : (
                <>
                  <Code2 className="h-3.5 w-3.5 text-[#787774]" />
                  Copy embed code
                </>
              )}
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
