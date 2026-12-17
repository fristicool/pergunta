'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Image as ImageIcon,
  SlidersHorizontal,
  Smile,
  X,
} from 'lucide-react';
import {
  ACCENT_PRESETS,
  COVER_PRESETS,
  DEFAULT_ACCENT_COLOR,
  DEFAULT_SUBMIT_LABEL,
  isValidCoverValue,
  resolveCoverPreset,
  SLUG_REGEX,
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
      className="group/cover relative h-36 w-full shrink-0 border-b border-[#EBEBEA]"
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
  theme: FormTheme;
  slug: string;
  openPopover: HeaderPopover;
  onOpenPopoverChange: (popover: HeaderPopover) => void;
  onThemeChange: (updater: (prev: FormTheme) => FormTheme) => void;
  onSlugChange: (nextSlug: string) => void;
}

export function HeaderCustomizer({
  theme,
  slug,
  openPopover,
  onOpenPopoverChange,
  onThemeChange,
  onSlugChange,
}: HeaderCustomizerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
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

  return (
    <div ref={containerRef} className="relative mb-2">
      {/* Optional Icon Display */}
      {theme.icon && (
        <div className="mb-3">
          <button
            type="button"
            onClick={() => togglePopover('icon')}
            title="Change icon"
            className="inline-flex h-12 w-12 items-center justify-center rounded-lg text-[36px] leading-none transition-colors hover:bg-[#F5F5F4]"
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
            : 'opacity-50 hover:opacity-100 focus-within:opacity-100'
        }`}
      >
        <button
          type="button"
          onClick={() => togglePopover('icon')}
          className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs transition-colors ${
            openPopover === 'icon'
              ? 'bg-[#F5F5F4] text-[#37352F]'
              : 'text-[#9B9A97] hover:bg-[#F5F5F4] hover:text-[#37352F]'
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
              ? 'bg-[#F5F5F4] text-[#37352F]'
              : 'text-[#9B9A97] hover:bg-[#F5F5F4] hover:text-[#37352F]'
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
              ? 'bg-[#F5F5F4] text-[#37352F]'
              : 'text-[#9B9A97] hover:bg-[#F5F5F4] hover:text-[#37352F]'
          }`}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          <span>Customize</span>
        </button>
      </div>

      {/* Add Icon Popover */}
      {openPopover === 'icon' && (
        <div
          role="dialog"
          aria-label="Choose form icon"
          className="absolute left-0 top-full z-40 mt-2 w-72 rounded-lg border border-[#DFDFDE] bg-white p-3 shadow-[0_8px_24px_rgba(15,15,15,0.08)]"
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[12px] font-medium text-[#37352F]">Icon</span>
            {theme.icon && (
              <button
                type="button"
                onClick={() => {
                  onThemeChange((prev) => ({ ...prev, icon: undefined }));
                  onOpenPopoverChange(null);
                }}
                className="text-[11px] text-[#9B9A97] transition-colors hover:text-[#37352F]"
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
                className={`flex h-9 items-center justify-center rounded-md text-lg transition-colors hover:bg-[#F5F5F4] ${
                  theme.icon === emoji ? 'bg-[#F5F5F4] ring-1 ring-[#DFDFDE]' : ''
                }`}
              >
                {emoji}
              </button>
            ))}
          </div>

          <div className="mt-2.5 flex items-center gap-1.5 border-t border-[#EBEBEA] pt-2.5">
            <input
              type="text"
              maxLength={32}
              value={customIcon}
              onChange={(e) => setCustomIcon(e.target.value)}
              placeholder="Custom emoji or symbol..."
              aria-label="Custom icon"
              className="h-8 flex-1 rounded-md border border-[#DFDFDE] bg-white px-2 text-[12px] text-[#37352F] placeholder:text-[#9B9A97] focus:border-[#37352F] focus:outline-none"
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
              className="h-8 rounded-md bg-[#191919] px-2.5 text-[12px] font-medium text-white hover:bg-[#2F2F2E]"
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
          className="absolute left-0 top-full z-40 mt-2 w-80 rounded-lg border border-[#DFDFDE] bg-white p-3 shadow-[0_8px_24px_rgba(15,15,15,0.08)]"
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[12px] font-medium text-[#37352F]">Cover</span>
            {theme.cover && (
              <button
                type="button"
                onClick={() => {
                  onThemeChange((prev) => ({ ...prev, cover: undefined }));
                  onOpenPopoverChange(null);
                }}
                className="text-[11px] text-[#9B9A97] transition-colors hover:text-[#37352F]"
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
                        ? 'border-[#191919] ring-2 ring-[#191919]/20'
                        : 'border-[#EBEBEA] group-hover/swatch:border-[#B4B4B0]'
                    }`}
                  />
                  <span className="mt-1 block truncate text-[11px] text-[#787774]">
                    {preset.label}
                  </span>
                </button>
              );
            })}
          </div>

          <form
            onSubmit={handleApplyCoverUrl}
            className="mt-3 border-t border-[#EBEBEA] pt-2.5"
          >
            <label className="block text-[11px] font-medium text-[#787774]">
              Image URL
            </label>
            <div className="mt-1 flex items-center gap-1.5">
              <input
                type="url"
                value={customCoverUrl}
                onChange={(e) => {
                  setCustomCoverUrl(e.target.value);
                  if (coverUrlError) setCoverUrlError(null);
                }}
                placeholder="https://images.unsplash.com/..."
                aria-label="Custom cover image URL"
                className="h-8 flex-1 rounded-md border border-[#DFDFDE] bg-white px-2 text-[12px] text-[#37352F] placeholder:text-[#9B9A97] focus:border-[#37352F] focus:outline-none"
              />
              <button
                type="submit"
                className="h-8 rounded-md bg-[#191919] px-2.5 text-[12px] font-medium text-white hover:bg-[#2F2F2E]"
              >
                Apply
              </button>
            </div>
            {coverUrlError && (
              <p className="mt-1 text-[11px] text-[#D44C47]">{coverUrlError}</p>
            )}
          </form>
        </div>
      )}

      {/* Customize Popover */}
      {openPopover === 'customize' && (
        <div
          role="dialog"
          aria-label="Customize form appearance"
          className="absolute left-0 top-full z-40 mt-2 w-80 rounded-lg border border-[#DFDFDE] bg-white p-3.5 shadow-[0_8px_24px_rgba(15,15,15,0.08)]"
        >
          <div className="mb-3 flex items-center justify-between">
            <span className="text-[12px] font-medium text-[#37352F]">
              Customize
            </span>
            <button
              type="button"
              onClick={() => onOpenPopoverChange(null)}
              aria-label="Close customize popover"
              className="rounded p-0.5 text-[#9B9A97] hover:bg-[#F5F5F4] hover:text-[#37352F]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="space-y-3.5">
            {/* Accent Color */}
            <div>
              <label className="block text-[11px] font-medium text-[#787774]">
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
                        isActive ? 'ring-2 ring-[#37352F] ring-offset-2' : ''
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
                className="block text-[11px] font-medium text-[#787774]"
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
                className="mt-1 h-8 w-full rounded-md border border-[#DFDFDE] bg-white px-2.5 text-[13px] text-[#37352F] placeholder:text-[#9B9A97] focus:border-[#37352F] focus:outline-none"
              />
            </div>

            {/* Editable Form Slug */}
            <div>
              <label
                htmlFor="customize-form-slug"
                className="block text-[11px] font-medium text-[#787774]"
              >
                Form URL slug
              </label>
              <div
                className={`mt-1 flex h-8 items-center rounded-md border bg-white px-2.5 ${
                  isSlugValid
                    ? 'border-[#DFDFDE] focus-within:border-[#37352F]'
                    : 'border-[#D44C47]'
                }`}
              >
                <span className="select-none font-mono text-[12px] text-[#9B9A97]">
                  /f/
                </span>
                <input
                  id="customize-form-slug"
                  type="text"
                  value={slug}
                  onChange={(e) => onSlugChange(e.target.value)}
                  placeholder="my-form-slug"
                  className="min-w-0 flex-1 bg-transparent font-mono text-[12px] text-[#37352F] focus:outline-none"
                />
              </div>
              {!isSlugValid && (
                <p className="mt-1 text-[11px] text-[#D44C47]">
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
