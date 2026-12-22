'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Focus,
  Image as ImageIcon,
  Loader2,
  Moon,
  PanelLeft,
  ScrollText,
  SlidersHorizontal,
  Smile,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import { uploadBuilderAsset } from '@/lib/upload-client';
import {
  ACCENT_PRESETS,
  COVER_PRESETS,
  DEFAULT_ACCENT_COLOR,
  DEFAULT_SUBMIT_LABEL,
  isValidCoverValue,
  resolveCoverPreset,
  SLUG_REGEX,
  type FormColorMode,
  type FormFont,
  type FormLayout,
  type FormTheme,
} from '@/lib/types';

export type HeaderPopover = 'icon' | 'cover' | 'customize' | null;

const CURATED_ICONS = [
  '📝',
  '✨',
  '🎟️',
  '🚀',
  '📋',
  '💡',
  '📬',
  '🎯',
  '📅',
  '⭐',
  '🧾',
  '🤝',
  '🧪',
  '🛠️',
  '💬',
  '⚡',
  '🌿',
  '🔒',
  '📊',
  '🎉',
];

const LAYOUT_OPTIONS: Array<{
  value: FormLayout;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { value: 'doc', label: 'Doc Scroll', Icon: ScrollText },
  { value: 'split', label: 'Split Cover', Icon: PanelLeft },
  { value: 'focused', label: 'Focused', Icon: Focus },
];

const FONT_OPTIONS: Array<{
  value: FormFont;
  label: string;
  sampleClass: string;
}> = [
  { value: 'sans', label: 'Sans', sampleClass: 'font-tally-sans' },
  { value: 'serif', label: 'Serif', sampleClass: 'font-tally-serif' },
  { value: 'mono', label: 'Mono', sampleClass: 'font-tally-mono' },
];

const COLOR_MODE_OPTIONS: Array<{
  value: FormColorMode;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: Moon },
];

interface CoverBannerProps {
  cover?: string;
  onChangeCover: () => void;
  onRemoveCover: () => void;
}

export function CoverBanner({
  cover,
  onChangeCover,
  onRemoveCover,
}: CoverBannerProps) {
  if (!cover) return null;

  const preset = resolveCoverPreset(cover);
  const bannerStyle: React.CSSProperties = preset
    ? { background: preset.background }
    : {
        backgroundImage: `url(${cover})`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
      };

  return (
    <div
      style={bannerStyle}
      className="group/cover relative h-36 w-full shrink-0 border-b border-[var(--border-hairline)]"
    >
      <div className="absolute bottom-3 right-4 flex items-center gap-1.5 opacity-0 transition-opacity group-hover/cover:opacity-100 focus-within:opacity-100">
        <button
          type="button"
          onClick={onChangeCover}
          className="rounded-md border border-[#EBEBEA] bg-white/95 px-2.5 py-1 text-[12px] font-medium text-[#37352F] shadow-xs backdrop-blur transition-colors hover:bg-white"
        >
          Change cover
        </button>
        <button
          type="button"
          onClick={onRemoveCover}
          className="rounded-md border border-[#EBEBEA] bg-white/95 px-2.5 py-1 text-[12px] font-medium text-[#787774] shadow-xs backdrop-blur transition-colors hover:bg-white hover:text-[#37352F]"
        >
          Remove
        </button>
      </div>
    </div>
  );
}

interface HeaderCustomizerProps {
  formId?: string;
  theme: FormTheme;
  slug: string;
  openPopover: HeaderPopover;
  onOpenPopoverChange: (popover: HeaderPopover) => void;
  onThemeChange: (updater: (prev: FormTheme) => FormTheme) => void;
  onSlugChange: (nextSlug: string) => void;
}

export function HeaderCustomizer({
  formId,
  theme,
  slug,
  openPopover,
  onOpenPopoverChange,
  onThemeChange,
  onSlugChange,
}: HeaderCustomizerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const coverFileRef = useRef<HTMLInputElement>(null);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [customIcon, setCustomIcon] = useState(theme.icon ?? '');
  const [customCoverUrl, setCustomCoverUrl] = useState(() => {
    if (!theme.cover || resolveCoverPreset(theme.cover)) return '';
    return theme.cover;
  });
  const [coverUrlError, setCoverUrlError] = useState<string | null>(null);

  useEffect(() => {
    setCustomIcon(theme.icon ?? '');
  }, [theme.icon]);

  useEffect(() => {
    if (theme.cover && !resolveCoverPreset(theme.cover)) {
      setCustomCoverUrl(theme.cover);
    } else if (!theme.cover) {
      setCustomCoverUrl('');
    }
  }, [theme.cover]);

  useEffect(() => {
    if (!openPopover) return;
    function handleOutside(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        onOpenPopoverChange(null);
      }
    }
    function handleEsc(e: KeyboardEvent) {
      if (e.key === 'Escape') onOpenPopoverChange(null);
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [openPopover, onOpenPopoverChange]);

  const togglePopover = (target: Exclude<HeaderPopover, null>) => {
    onOpenPopoverChange(openPopover === target ? null : target);
  };

  const handleUploadCover = async (file: File) => {
    if (!formId || uploadingCover) return;
    setUploadingCover(true);
    setCoverUrlError(null);
    try {
      const { publicUrl } = await uploadBuilderAsset(formId, 'cover', file);
      onThemeChange((prev) => ({ ...prev, cover: publicUrl }));
      setCustomCoverUrl(publicUrl);
    } catch (err) {
      setCoverUrlError(
        err instanceof Error ? err.message : 'Cover upload failed'
      );
    } finally {
      setUploadingCover(false);
      if (coverFileRef.current) {
        coverFileRef.current.value = '';
      }
    }
  };

  const handleApplyCoverUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customCoverUrl.trim();
    if (!trimmed) {
      onThemeChange((prev) => ({ ...prev, cover: undefined }));
      setCoverUrlError(null);
      return;
    }
    if (!isValidCoverValue(trimmed)) {
      setCoverUrlError('Enter a valid https:// image URL');
      return;
    }
    setCoverUrlError(null);
    onThemeChange((prev) => ({ ...prev, cover: trimmed }));
    onOpenPopoverChange(null);
  };

  const isSlugValid = SLUG_REGEX.test(slug.trim());
  const currentAccent = theme.accentColor || DEFAULT_ACCENT_COLOR;
  const currentLayout: FormLayout = theme.layout || 'doc';
  const currentFont: FormFont = theme.font || 'sans';
  const currentColorMode: FormColorMode = theme.colorMode || 'light';

  return (
    <div ref={containerRef} className="relative mb-2">
      {/* Optional Icon Display */}
      {theme.icon && (
        <div className="mb-3">
          <button
            type="button"
            onClick={() => togglePopover('icon')}
            title="Change icon"
            className="inline-flex h-12 w-12 items-center justify-center rounded-lg text-[36px] leading-none transition-colors hover:bg-[var(--surface-hover)]"
          >
            {theme.icon}
          </button>
        </div>
      )}

      {/* Ghost Toolbar */}
      <div
        className={`flex flex-wrap items-center gap-1 transition-opacity ${
          openPopover || (!theme.icon && !theme.cover)
            ? 'opacity-100'
            : 'opacity-55 hover:opacity-100 focus-within:opacity-100'
        }`}
      >
        <button
          type="button"
          onClick={() => togglePopover('icon')}
          className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs transition-colors ${
            openPopover === 'icon'
              ? 'bg-[var(--surface-hover)] text-[var(--text-primary)]'
              : 'text-[var(--text-tertiary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]'
          }`}
        >
          <Smile className="h-3.5 w-3.5" />
          <span>{theme.icon ? 'Change icon' : 'Add icon'}</span>
        </button>

        <button
          type="button"
          onClick={() => togglePopover('cover')}
          className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs transition-colors ${
            openPopover === 'cover'
              ? 'bg-[var(--surface-hover)] text-[var(--text-primary)]'
              : 'text-[var(--text-tertiary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]'
          }`}
        >
          <ImageIcon className="h-3.5 w-3.5" />
          <span>{theme.cover ? 'Change cover' : 'Add cover'}</span>
        </button>

        <button
          type="button"
          onClick={() => togglePopover('customize')}
          className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs transition-colors ${
            openPopover === 'customize'
              ? 'bg-[var(--surface-hover)] text-[var(--text-primary)]'
              : 'text-[var(--text-tertiary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]'
          }`}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          <span>Customize</span>
        </button>

        {/* Quiet indicators for non-default layout/appearance/font */}
        {(currentLayout !== 'doc' ||
          currentFont !== 'sans' ||
          currentColorMode !== 'light') && (
          <button
            type="button"
            onClick={() => togglePopover('customize')}
            title="Click to adjust layout, typography, or appearance"
            className="ml-1 inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 font-mono text-[10.5px] text-[var(--text-tertiary)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text-secondary)]"
          >
            {[
              currentLayout !== 'doc'
                ? currentLayout === 'split'
                  ? 'split'
                  : 'focused'
                : null,
              currentFont !== 'sans' ? currentFont : null,
              currentColorMode !== 'light' ? 'dark' : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </button>
        )}
      </div>

      {/* Add Icon Popover */}
      {openPopover === 'icon' && (
        <div
          role="dialog"
          aria-label="Choose form icon"
          className="font-tally-sans absolute left-0 top-full z-40 mt-2 w-72 rounded-lg border border-[var(--border-input)] bg-[var(--surface-canvas)] p-3 text-[var(--text-primary)] shadow-[0_8px_24px_rgba(15,15,15,0.14)]"
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[12px] font-medium text-[var(--text-primary)]">
              Icon
            </span>
            {theme.icon && (
              <button
                type="button"
                onClick={() => {
                  onThemeChange((prev) => ({ ...prev, icon: undefined }));
                  onOpenPopoverChange(null);
                }}
                className="text-[11px] text-[var(--text-tertiary)] transition-colors hover:text-[var(--text-primary)]"
              >
                Remove
              </button>
            )}
          </div>

          <div className="grid grid-cols-5 gap-1">
            {CURATED_ICONS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => {
                  onThemeChange((prev) => ({ ...prev, icon: emoji }));
                  onOpenPopoverChange(null);
                }}
                className={`flex h-9 items-center justify-center rounded-md text-lg transition-colors hover:bg-[var(--surface-hover)] ${
                  theme.icon === emoji
                    ? 'bg-[var(--surface-hover)] ring-1 ring-[var(--border-input)]'
                    : ''
                }`}
              >
                {emoji}
              </button>
            ))}
          </div>

          <div className="mt-2.5 flex items-center gap-1.5 border-t border-[var(--border-hairline)] pt-2.5">
            <input
              type="text"
              maxLength={32}
              value={customIcon}
              onChange={(e) => setCustomIcon(e.target.value)}
              placeholder="Custom emoji or symbol..."
              aria-label="Custom icon"
              className="h-8 flex-1 rounded-md border border-[var(--border-input)] bg-[var(--surface-canvas)] px-2 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--text-primary)] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => {
                const next = customIcon.trim();
                onThemeChange((prev) => ({
                  ...prev,
                  icon: next || undefined,
                }));
                onOpenPopoverChange(null);
              }}
              className="h-8 rounded-md bg-[var(--accent-ink)] px-2.5 text-[12px] font-medium text-[var(--accent-fg)] hover:opacity-90"
            >
              Set
            </button>
          </div>
        </div>
      )}

      {/* Add Cover Popover */}
      {openPopover === 'cover' && (
        <div
          role="dialog"
          aria-label="Choose form cover"
          className="font-tally-sans absolute left-0 top-full z-40 mt-2 w-80 rounded-lg border border-[var(--border-input)] bg-[var(--surface-canvas)] p-3 text-[var(--text-primary)] shadow-[0_8px_24px_rgba(15,15,15,0.14)]"
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[12px] font-medium text-[var(--text-primary)]">
              Cover
            </span>
            {theme.cover && (
              <button
                type="button"
                onClick={() => {
                  onThemeChange((prev) => ({ ...prev, cover: undefined }));
                  onOpenPopoverChange(null);
                }}
                className="text-[11px] text-[var(--text-tertiary)] transition-colors hover:text-[var(--text-primary)]"
              >
                Remove
              </button>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2">
            {COVER_PRESETS.map((preset) => {
              const isSelected = theme.cover === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  title={preset.label}
                  onClick={() => {
                    onThemeChange((prev) => ({ ...prev, cover: preset.id }));
                    setCoverUrlError(null);
                  }}
                  className="group/swatch text-left"
                >
                  <div
                    style={{ background: preset.background }}
                    className={`h-11 w-full rounded-md border transition-all ${
                      isSelected
                        ? 'border-[var(--accent-ink)] ring-2 ring-[var(--accent-ink)]/20'
                        : 'border-[var(--border-hairline)] group-hover/swatch:border-[var(--border-input)]'
                    }`}
                  />
                  <span className="mt-1 block truncate text-[11px] text-[var(--text-secondary)]">
                    {preset.label}
                  </span>
                </button>
              );
            })}
          </div>

          <form
            onSubmit={handleApplyCoverUrl}
            className="mt-3 border-t border-[var(--border-hairline)] pt-2.5"
          >
            <div className="flex items-center justify-between">
              <label className="block text-[11px] font-medium text-[var(--text-secondary)]">
                Image URL
              </label>
              {formId && (
                <>
                  <input
                    ref={coverFileRef}
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={(e) => {
                      const picked = e.target.files?.[0];
                      if (picked) void handleUploadCover(picked);
                    }}
                  />
                  <button
                    type="button"
                    disabled={uploadingCover}
                    onClick={() => coverFileRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
                  >
                    {uploadingCover ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Upload className="h-3 w-3" />
                    )}
                    <span>{uploadingCover ? 'Uploading…' : 'Upload'}</span>
                  </button>
                </>
              )}
            </div>
            <div className="mt-1 flex items-center gap-1.5">
              <input
                type="text"
                value={customCoverUrl}
                onChange={(e) => {
                  setCustomCoverUrl(e.target.value);
                  if (coverUrlError) setCoverUrlError(null);
                }}
                placeholder="https://images.unsplash.com/..."
                aria-label="Custom cover image URL"
                className="h-8 flex-1 rounded-md border border-[var(--border-input)] bg-[var(--surface-canvas)] px-2 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--text-primary)] focus:outline-none"
              />
              <button
                type="submit"
                className="h-8 rounded-md bg-[var(--accent-ink)] px-2.5 text-[12px] font-medium text-[var(--accent-fg)] hover:opacity-90"
              >
                Apply
              </button>
            </div>
            {coverUrlError && (
              <p className="mt-1 text-[11px] text-[var(--danger)]">
                {coverUrlError}
              </p>
            )}
          </form>
        </div>
      )}

      {/* Customize Popover */}
      {openPopover === 'customize' && (
        <div
          role="dialog"
          aria-label="Customize form appearance"
          className="font-tally-sans absolute left-0 top-full z-40 mt-2 w-[336px] max-w-[calc(100vw-2rem)] rounded-lg border border-[var(--border-input)] bg-[var(--surface-canvas)] p-3.5 text-[var(--text-primary)] shadow-[0_8px_24px_rgba(15,15,15,0.14)]"
        >
          <div className="mb-3 flex items-center justify-between">
            <span className="text-[12px] font-medium text-[var(--text-primary)]">
              Customize
            </span>
            <button
              type="button"
              onClick={() => onOpenPopoverChange(null)}
              aria-label="Close customize popover"
              className="rounded p-0.5 text-[var(--text-tertiary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="space-y-3.5">
            {/* Layout Mode */}
            <div>
              <label className="block text-[11px] font-medium text-[var(--text-secondary)]">
                Layout
              </label>
              <div
                role="radiogroup"
                aria-label="Form layout"
                className="mt-1.5 grid grid-cols-3 gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-0.5"
              >
                {LAYOUT_OPTIONS.map(({ value, label, Icon }) => {
                  const isActive = currentLayout === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={isActive}
                      onClick={() =>
                        onThemeChange((prev) => ({
                          ...prev,
                          layout: value,
                        }))
                      }
                      className={`flex items-center justify-center gap-1 rounded-[5px] px-2 py-1.5 text-[11.5px] transition-colors ${
                        isActive
                          ? 'bg-[var(--surface-canvas)] font-medium text-[var(--text-primary)] shadow-xs ring-1 ring-[var(--border-hairline)]'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <Icon className="h-3 w-3 shrink-0" />
                      <span className="truncate">{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Typography */}
            <div>
              <label className="block text-[11px] font-medium text-[var(--text-secondary)]">
                Typography
              </label>
              <div
                role="radiogroup"
                aria-label="Form typography"
                className="mt-1.5 grid grid-cols-3 gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-0.5"
              >
                {FONT_OPTIONS.map(({ value, label, sampleClass }) => {
                  const isActive = currentFont === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={isActive}
                      onClick={() =>
                        onThemeChange((prev) => ({
                          ...prev,
                          font: value,
                        }))
                      }
                      className={`flex items-center justify-center gap-1.5 rounded-[5px] px-2 py-1.5 text-[12px] transition-colors ${
                        isActive
                          ? 'bg-[var(--surface-canvas)] font-medium text-[var(--text-primary)] shadow-xs ring-1 ring-[var(--border-hairline)]'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <span className={`${sampleClass} text-[12.5px]`}>Aa</span>
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Appearance (Light / Dark) */}
            <div>
              <label className="block text-[11px] font-medium text-[var(--text-secondary)]">
                Appearance
              </label>
              <div
                role="radiogroup"
                aria-label="Form appearance"
                className="mt-1.5 grid grid-cols-2 gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-0.5"
              >
                {COLOR_MODE_OPTIONS.map(({ value, label, Icon }) => {
                  const isActive = currentColorMode === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={isActive}
                      onClick={() =>
                        onThemeChange((prev) => ({
                          ...prev,
                          colorMode: value,
                        }))
                      }
                      className={`flex items-center justify-center gap-1.5 rounded-[5px] px-2 py-1.5 text-[12px] transition-colors ${
                        isActive
                          ? 'bg-[var(--surface-canvas)] font-medium text-[var(--text-primary)] shadow-xs ring-1 ring-[var(--border-hairline)]'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Accent Color */}
            <div>
              <label className="block text-[11px] font-medium text-[var(--text-secondary)]">
                Accent color
              </label>
              <div className="mt-1.5 flex items-center gap-2">
                {ACCENT_PRESETS.map((preset) => {
                  const isActive =
                    currentAccent.toLowerCase() === preset.value.toLowerCase();
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      title={preset.label}
                      aria-label={`Accent ${preset.label}`}
                      onClick={() =>
                        onThemeChange((prev) => ({
                          ...prev,
                          accentColor: preset.value,
                        }))
                      }
                      style={{ backgroundColor: preset.value }}
                      className={`flex h-7 w-7 items-center justify-center rounded-full text-white transition-transform hover:scale-105 ${
                        isActive
                          ? 'ring-2 ring-[var(--text-primary)] ring-offset-2 ring-offset-[var(--surface-canvas)]'
                          : ''
                      }`}
                    >
                      {isActive && <Check className="h-3.5 w-3.5" />}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Submit button text */}
            <div>
              <label
                htmlFor="customize-submit-label"
                className="block text-[11px] font-medium text-[var(--text-secondary)]"
              >
                Submit button text
              </label>
              <input
                id="customize-submit-label"
                type="text"
                maxLength={80}
                value={theme.submitLabel ?? ''}
                onChange={(e) =>
                  onThemeChange((prev) => ({
                    ...prev,
                    submitLabel: e.target.value || undefined,
                  }))
                }
                placeholder={DEFAULT_SUBMIT_LABEL}
                className="mt-1 h-8 w-full rounded-md border border-[var(--border-input)] bg-[var(--surface-canvas)] px-2.5 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--text-primary)] focus:outline-none"
              />
            </div>

            {/* Hide branding toggle */}
            <label className="flex cursor-pointer items-center justify-between gap-2 rounded-md border border-[var(--border-input)] bg-[var(--surface-canvas)] px-2.5 py-2">
              <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                Hide &ldquo;Made with Pergunta&rdquo; badge
              </span>
              <input
                type="checkbox"
                checked={Boolean(theme.hideBranding)}
                onChange={(e) =>
                  onThemeChange((prev) => ({
                    ...prev,
                    hideBranding: e.target.checked || undefined,
                  }))
                }
                className="h-3.5 w-3.5 cursor-pointer accent-[#E04826]"
              />
            </label>

            {/* Editable Form Slug */}
            <div>
              <label
                htmlFor="customize-form-slug"
                className="block text-[11px] font-medium text-[var(--text-secondary)]"
              >
                Form URL slug
              </label>
              <div
                className={`mt-1 flex h-8 items-center rounded-md border bg-[var(--surface-canvas)] px-2.5 ${
                  isSlugValid
                    ? 'border-[var(--border-input)] focus-within:border-[var(--text-primary)]'
                    : 'border-[var(--danger)]'
                }`}
              >
                <span className="select-none font-mono text-[12px] text-[var(--text-tertiary)]">
                  /f/
                </span>
                <input
                  id="customize-form-slug"
                  type="text"
                  value={slug}
                  onChange={(e) => onSlugChange(e.target.value)}
                  placeholder="my-form-slug"
                  className="min-w-0 flex-1 bg-transparent font-mono text-[12px] text-[var(--text-primary)] focus:outline-none"
                />
              </div>
              {!isSlugValid && (
                <p className="mt-1 text-[11px] text-[var(--danger)]">
                  Use lowercase letters, numbers, and hyphens.
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
