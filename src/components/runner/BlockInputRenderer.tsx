'use client';

import {
  useEffect,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  CreditCard,
  FileText,
  Info,
  Loader2,
  ShieldCheck,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import { evaluateExpression, interpolateText } from '@/lib/engine';
import { renderSafeMarkdown } from '@/lib/markdown';
import { uploadFormFile } from '@/lib/upload-client';
import {
  normalizeOptions,
  type Block,
  type CalloutTone,
  type NormalizedSelectOption,
  type SelectOption,
} from '@/lib/types';
import { AsyncCombobox } from './AsyncCombobox';
import { RepeaterField } from './RepeaterField';
import { SignaturePad } from './SignaturePad';

export interface UploadedFileValue {
  name: string;
  size: number;
  type: string;
  key?: string;
  dataUrl?: string;
}

export interface BlockInputRendererProps {
  formId: string;
  block: Block;
  interpolatedLabel: string;
  value: unknown;
  values: Record<string, unknown>;
  error?: string | null;
  errors: Record<string, string | null>;
  computedErrors: Record<string, string>;
  optionsOverrides: Record<string, SelectOption[]>;
  accentColor: string;
  isDark: boolean;
  effectiveRequired: boolean;
  effectiveDisabled: boolean;
  effectiveLoading: boolean;
  effectiveHint: string | null;
  onFieldChange: (
    fieldKey: string,
    value: unknown,
    clearedErrorKeys?: string[]
  ) => void;
  onFieldBlur?: (fieldKey: string, value: unknown) => void;
}

function hasNonEmptyError(msg: string | null | undefined): msg is string {
  return typeof msg === 'string' && msg.trim().length > 0;
}

function isSafeMediaUrl(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || /[\u0000-\u001F\u007F]/.test(trimmed)) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^data:image\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  return null;
}

function isSafeEmbedUrl(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || /[\u0000-\u001F\u007F]/.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    if (
      typeof window !== 'undefined' &&
      parsed.origin === window.location.origin
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function matchesAccept(file: File, accept?: string): boolean {
  if (!accept || !accept.trim()) return true;
  const tokens = accept
    .split(',')
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
  if (tokens.length === 0) return true;

  const fileName = file.name.toLowerCase();
  const fileType = (file.type || '').toLowerCase();

  return tokens.some((token) => {
    if (token === '*/*') return true;
    if (token.startsWith('.')) return fileName.endsWith(token);
    if (token.endsWith('/*')) {
      return fileType.startsWith(token.slice(0, -1));
    }
    return fileType === token;
  });
}

function getChoiceLetter(index: number): string {
  if (index < 26) {
    return String.fromCharCode(65 + index);
  }
  return String(index + 1);
}

const INPUT_BASE_CLASS =
  'w-full rounded-md border bg-[var(--runner-input)] px-3 text-[15px] text-[var(--runner-text)] placeholder:text-[var(--runner-placeholder)] shadow-[0_1px_1px_rgba(0,0,0,0.02)] transition-[border-color,box-shadow] focus:outline-none disabled:cursor-not-allowed disabled:bg-[var(--runner-disabled)] disabled:opacity-60';

function getInputBorderClass(hasError: boolean): string {
  return hasError
    ? 'border-[#D44C47] focus:border-[#D44C47] focus:shadow-[0_0_0_3px_rgba(212,76,71,0.14)]'
    : 'border-[var(--runner-input-border)] hover:border-[var(--runner-input-hover)] focus:border-[var(--form-focus)] focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--form-focus)_16%,transparent)]';
}

function getGroupBorderClass(hasError: boolean): string {
  return hasError
    ? 'border-[#D44C47] focus-within:border-[#D44C47] focus-within:shadow-[0_0_0_3px_rgba(212,76,71,0.14)]'
    : 'border-[var(--runner-input-border)] hover:border-[var(--runner-input-hover)] focus-within:border-[var(--form-focus)] focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--form-focus)_16%,transparent)]';
}

function getCalloutStyles(tone: CalloutTone, isDark: boolean): string {
  if (isDark) {
    switch (tone) {
      case 'info':
        return 'border-[#1E3A5F] bg-[#162233] text-[#DBEAFE]';
      case 'success':
        return 'border-[#194A38] bg-[#132922] text-[#D1FAE5]';
      case 'warning':
        return 'border-[#574119] bg-[#292013] text-[#FEF3C7]';
      case 'danger':
        return 'border-[#5C2626] bg-[#2B1717] text-[#FEE2E2]';
      default:
        return 'border-[#2F2F2F] bg-[#232323] text-[#EBEBEA]';
    }
  }
  switch (tone) {
    case 'info':
      return 'border-[#D4E6FA] bg-[#F3F8FE] text-[#1E3A5F]';
    case 'success':
      return 'border-[#C6E9DA] bg-[#F2FAF6] text-[#14532D]';
    case 'warning':
      return 'border-[#F3DFB1] bg-[#FFFBEB] text-[#78350F]';
    case 'danger':
      return 'border-[#F5C7C7] bg-[#FDF2F2] text-[#991B1B]';
    default:
      return 'border-[#EBEBEA] bg-[#F7F7F5] text-[#37352F]';
  }
}

function DefaultCalloutIcon({ tone }: { tone: CalloutTone }) {
  switch (tone) {
    case 'success':
      return <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0F766E]" />;
    case 'warning':
      return <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]" />;
    case 'danger':
      return <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#D44C47]" />;
    case 'info':
      return <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#0070D7]" />;
    default:
      return <Info className="mt-0.5 h-4 w-4 shrink-0 opacity-70" />;
  }
}

function FieldLabel({
  htmlFor,
  label,
  required,
  loading,
  asSpan = false,
}: {
  htmlFor?: string;
  label: string;
  required: boolean;
  loading: boolean;
  asSpan?: boolean;
}) {
  const content = (
    <>
      <span>
        {label}
        {required && (
          <span className="ml-1 text-[#D44C47]" aria-hidden="true">
            *
          </span>
        )}
      </span>
      {loading && (
        <Loader2
          className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--runner-muted)]"
          aria-label="Loading"
        />
      )}
    </>
  );

  if (asSpan) {
    return (
      <span className="inline-flex items-center gap-1.5 text-[15px] font-medium text-[var(--runner-text)]">
        {content}
      </span>
    );
  }

  return (
    <label
      htmlFor={htmlFor}
      className="inline-flex items-center gap-1.5 text-[15px] font-medium text-[var(--runner-text)]"
    >
      {content}
    </label>
  );
}

function ChoiceCardsField({
  block,
  mode,
  options,
  value,
  disabled,
  hasError,
  accentColor,
  isDark,
  onChange,
  onBlur,
}: {
  block: Block;
  mode: 'radio' | 'multiselect';
  options: NormalizedSelectOption[];
  value: unknown;
  disabled: boolean;
  hasError: boolean;
  accentColor: string;
  isDark: boolean;
  onChange: (nextValue: unknown) => void;
  onBlur?: (nextValue: unknown) => void;
}) {
  const otherInputRef = useRef<HTMLInputElement | null>(null);
  const stdValueSet = new Set(options.map((o) => o.value));

  const selectedArray =
    mode === 'multiselect'
      ? Array.isArray(value)
        ? value.map((v) => String(v))
        : []
      : [];
  const selectedRadio =
    mode === 'radio' && value !== undefined && value !== null
      ? String(value)
      : '';

  const derivedOtherValue =
    mode === 'radio'
      ? selectedRadio && !stdValueSet.has(selectedRadio)
        ? selectedRadio
        : ''
      : selectedArray.find((v) => !stdValueSet.has(v)) ?? '';

  const [otherExpanded, setOtherExpanded] = useState<boolean>(() =>
    Boolean(derivedOtherValue)
  );
  const [otherDraft, setOtherDraft] = useState<string>(derivedOtherValue);

  const isOtherActive = otherExpanded || Boolean(derivedOtherValue);
  const effectiveOtherText = derivedOtherValue || otherDraft;

  const isDarkInkAccent =
    isDark && accentColor.trim().toLowerCase() === '#191919';
  const cardAccent = isDarkInkAccent ? '#EBEBEA' : accentColor;
  const badgeSelectedText = isDarkInkAccent ? '#191919' : '#FFFFFF';

  const handleToggleOption = (optValue: string) => {
    if (disabled) return;
    if (mode === 'radio') {
      setOtherExpanded(false);
      onChange(optValue);
      onBlur?.(optValue);
      return;
    }
    const exists = selectedArray.includes(optValue);
    const next = exists
      ? selectedArray.filter((item) => item !== optValue)
      : [...selectedArray, optValue];
    onChange(next);
    onBlur?.(next);
  };

  const handleToggleOther = () => {
    if (disabled) return;
    if (mode === 'radio') {
      setOtherExpanded(true);
      onChange(otherDraft);
      window.setTimeout(() => otherInputRef.current?.focus(), 0);
      return;
    }
    if (isOtherActive) {
      setOtherExpanded(false);
      setOtherDraft('');
      const next = selectedArray.filter((v) => stdValueSet.has(v));
      onChange(next);
      onBlur?.(next);
    } else {
      setOtherExpanded(true);
      window.setTimeout(() => otherInputRef.current?.focus(), 0);
    }
  };

  const handleOtherInputChange = (nextText: string) => {
    setOtherDraft(nextText);
    if (mode === 'radio') {
      onChange(nextText);
      return;
    }
    const base = selectedArray.filter((v) => stdValueSet.has(v));
    const trimmed = nextText.trim();
    onChange(trimmed ? [...base, nextText] : base);
  };

  const handleGroupKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')
    ) {
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key.length === 1 && /^[a-zA-Z]$/.test(e.key)) {
      const idx = e.key.toUpperCase().charCodeAt(0) - 65;
      if (idx >= 0 && idx < options.length) {
        e.preventDefault();
        handleToggleOption(options[idx].value);
      } else if (block.allowOther && idx === options.length) {
        e.preventDefault();
        handleToggleOther();
      }
    }
  };

  return (
    <div
      role={mode === 'radio' ? 'radiogroup' : 'group'}
      aria-invalid={hasError}
      onKeyDown={handleGroupKeyDown}
      className="space-y-2"
    >
      {options.map((opt, idx) => {
        const isSelected =
          mode === 'radio'
            ? !otherExpanded && selectedRadio === opt.value
            : selectedArray.includes(opt.value);
        const letter = getChoiceLetter(idx);

        return (
          <button
            key={`${opt.value}-${idx}`}
            type="button"
            role={mode === 'radio' ? 'radio' : 'checkbox'}
            aria-checked={isSelected}
            disabled={disabled}
            onClick={() => handleToggleOption(opt.value)}
            style={
              isSelected
                ? {
                    borderColor: cardAccent,
                    backgroundColor: `color-mix(in srgb, ${cardAccent} ${isDark ? '14%' : '7%'}, var(--runner-input))`,
                  }
                : undefined
            }
            className={`group flex w-full items-center gap-3 rounded-md border px-3 py-2.5 text-left text-[14.5px] transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--form-focus)] ${
              isSelected
                ? 'text-[var(--runner-text)] shadow-[0_1px_2px_rgba(0,0,0,0.04)]'
                : 'border-[var(--runner-input-border)] bg-[var(--runner-input)] text-[var(--runner-text)] hover:border-[var(--runner-input-hover)] hover:bg-[var(--runner-hover)]'
            } ${disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
          >
            <span
              style={
                isSelected
                  ? {
                      borderColor: cardAccent,
                      backgroundColor: cardAccent,
                      color: badgeSelectedText,
                    }
                  : undefined
              }
              className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border font-mono text-[11px] font-semibold transition-colors ${
                isSelected
                  ? ''
                  : 'border-[var(--runner-input-border)] bg-[var(--runner-surface)] text-[var(--runner-muted)] group-hover:border-[var(--runner-input-hover)]'
              }`}
            >
              {letter}
            </span>
            <span className="min-w-0 flex-1 leading-snug">{opt.label}</span>
            {isSelected && (
              <Check
                className="h-4 w-4 shrink-0"
                style={{ color: cardAccent }}
                strokeWidth={2.25}
              />
            )}
          </button>
        );
      })}

      {block.allowOther && (
        <div className="space-y-2">
          <button
            type="button"
            role={mode === 'radio' ? 'radio' : 'checkbox'}
            aria-checked={isOtherActive}
            disabled={disabled}
            onClick={handleToggleOther}
            style={
              isOtherActive
                ? {
                    borderColor: cardAccent,
                    backgroundColor: `color-mix(in srgb, ${cardAccent} ${isDark ? '14%' : '7%'}, var(--runner-input))`,
                  }
                : undefined
            }
            className={`group flex w-full items-center gap-3 rounded-md border px-3 py-2.5 text-left text-[14.5px] transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--form-focus)] ${
              isOtherActive
                ? 'text-[var(--runner-text)]'
                : 'border-[var(--runner-input-border)] bg-[var(--runner-input)] text-[var(--runner-muted)] hover:border-[var(--runner-input-hover)] hover:bg-[var(--runner-hover)]'
            } ${disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
          >
            <span
              style={
                isOtherActive
                  ? {
                      borderColor: cardAccent,
                      backgroundColor: cardAccent,
                      color: badgeSelectedText,
                    }
                  : undefined
              }
              className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border font-mono text-[11px] font-semibold transition-colors ${
                isOtherActive
                  ? ''
                  : 'border-[var(--runner-input-border)] bg-[var(--runner-surface)] text-[var(--runner-muted)]'
              }`}
            >
              {getChoiceLetter(options.length)}
            </span>
            <span className="min-w-0 flex-1 leading-snug">Other…</span>
            {isOtherActive && (
              <Check
                className="h-4 w-4 shrink-0"
                style={{ color: cardAccent }}
                strokeWidth={2.25}
              />
            )}
          </button>

          {isOtherActive && (
            <input
              ref={otherInputRef}
              type="text"
              disabled={disabled}
              value={effectiveOtherText}
              placeholder="Type your own answer..."
              onChange={(e) => handleOtherInputChange(e.target.value)}
              onBlur={() =>
                onBlur?.(
                  mode === 'radio'
                    ? effectiveOtherText
                    : selectedArray
                )
              }
              className={`${INPUT_BASE_CLASS} h-10 ${getInputBorderClass(hasError)}`}
            />
          )}
        </div>
      )}
    </div>
  );
}

function FileUploadField({
  id,
  formId,
  block,
  value,
  disabled,
  hasError,
  onChange,
  onBlur,
}: {
  id: string;
  formId: string;
  block: Block;
  value: unknown;
  disabled: boolean;
  hasError: boolean;
  onChange: (nextVal: UploadedFileValue | null) => void;
  onBlur?: (nextVal: UploadedFileValue | null) => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [localPreviewUrl, setLocalPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (localPreviewUrl) {
        URL.revokeObjectURL(localPreviewUrl);
      }
    };
  }, [localPreviewUrl]);

  const maxMb =
    typeof block.maxFileSizeMb === 'number' && block.maxFileSizeMb > 0
      ? block.maxFileSizeMb
      : 5;
  const maxBytes = maxMb * 1024 * 1024;

  const candidateFile =
    value && typeof value === 'object' ? (value as UploadedFileValue) : null;
  const fileObj: UploadedFileValue | null =
    candidateFile &&
    ((typeof candidateFile.dataUrl === 'string' &&
      candidateFile.dataUrl.length > 0) ||
      (typeof candidateFile.key === 'string' && candidateFile.key.length > 0))
      ? candidateFile
      : null;

  const readInlineFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) {
        setLocalError('Could not read file contents.');
        return;
      }
      const uploaded: UploadedFileValue = {
        name: file.name,
        size: file.size,
        type: file.type || 'application/octet-stream',
        dataUrl,
      };
      onChange(uploaded);
      onBlur?.(uploaded);
    };
    reader.onerror = () => {
      setLocalError('Failed to read selected file.');
    };
    reader.readAsDataURL(file);
  };

  const processFile = async (file: File) => {
    setLocalError(null);
    if (!matchesAccept(file, block.accept)) {
      setLocalError(
        `Unsupported file type. Allowed: ${block.accept || 'any'}`
      );
      return;
    }
    if (file.size > maxBytes) {
      setLocalError(
        `File exceeds maximum size of ${maxMb} MB (${formatFileSize(file.size)}).`
      );
      return;
    }

    const contentType = file.type || 'application/octet-stream';
    setIsUploading(true);
    try {
      const result = await uploadFormFile(formId, block.key, file);
      if (result.mode === 'r2') {
        if (contentType.startsWith('image/')) {
          if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
          setLocalPreviewUrl(URL.createObjectURL(file));
        }
        const uploaded: UploadedFileValue = {
          name: result.name,
          size: result.size,
          type: result.type,
          key: result.key,
        };
        onChange(uploaded);
        onBlur?.(uploaded);
        return;
      }

      readInlineFile(file);
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'Failed to upload selected file.'
      );
    } finally {
      setIsUploading(false);
    }
  };

  const handleDrop = (e: ReactDragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (disabled || isUploading) return;
    const dropped = e.dataTransfer?.files?.[0];
    if (dropped) {
      void processFile(dropped);
    }
  };

  const handleRemove = () => {
    if (disabled || isUploading) return;
    setLocalError(null);
    if (localPreviewUrl) {
      URL.revokeObjectURL(localPreviewUrl);
      setLocalPreviewUrl(null);
    }
    if (inputRef.current) {
      inputRef.current.value = '';
    }
    onChange(null);
    onBlur?.(null);
  };

  const isImage = Boolean(fileObj && fileObj.type.startsWith('image/'));
  const previewSrc = fileObj?.dataUrl || localPreviewUrl || '';

  return (
    <div className="space-y-2">
      <input
        ref={inputRef}
        id={id}
        type="file"
        disabled={disabled || isUploading}
        accept={block.accept || undefined}
        onChange={(e) => {
          const picked = e.target.files?.[0];
          if (picked) void processFile(picked);
        }}
        className="sr-only"
      />

      {fileObj ? (
        <div className="flex items-center gap-3 rounded-md border border-[var(--runner-input-border)] bg-[var(--runner-surface)] p-3">
          {isImage && previewSrc ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={previewSrc}
              alt={fileObj.name}
              className="h-12 w-12 shrink-0 rounded border border-[var(--runner-border)] object-cover"
            />
          ) : (
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded border border-[var(--runner-border)] bg-[var(--runner-input)] text-[var(--runner-muted)]">
              <FileText className="h-5 w-5" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-[14px] font-medium text-[var(--runner-text)]">
              {fileObj.name}
            </p>
            <div className="mt-0.5 flex items-center gap-2 text-[12px] text-[var(--runner-muted)]">
              <span className="rounded bg-[var(--runner-hover)] px-1.5 py-0.5 font-mono text-[11px] tabular-nums">
                {formatFileSize(fileObj.size)}
              </span>
              {fileObj.type && (
                <span className="truncate opacity-80">{fileObj.type}</span>
              )}
            </div>
          </div>
          <button
            type="button"
            disabled={disabled}
            onClick={handleRemove}
            aria-label={`Remove ${fileObj.name}`}
            className="inline-flex items-center gap-1 rounded-md border border-[var(--runner-input-border)] bg-[var(--runner-input)] px-2.5 py-1.5 text-[12px] font-medium text-[var(--runner-muted)] transition-colors hover:border-[#D44C47]/40 hover:text-[#D44C47] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Remove
          </button>
        </div>
      ) : (
        <div
          role="button"
          tabIndex={disabled ? -1 : 0}
          aria-invalid={hasError}
          onClick={() => {
            if (!disabled) inputRef.current?.click();
          }}
          onKeyDown={(e) => {
            if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            if (!disabled) setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`flex flex-col items-center justify-center gap-2 rounded-md border border-dashed px-4 py-6 text-center transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--form-focus)] ${
            isDragging
              ? 'border-[var(--form-focus)] bg-[var(--runner-hover)]'
              : hasError
                ? 'border-[#D44C47] bg-[var(--runner-surface)]'
                : 'border-[var(--runner-input-border)] bg-[var(--runner-surface)] hover:border-[var(--runner-input-hover)] hover:bg-[var(--runner-hover)]'
          } ${disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--runner-border)] bg-[var(--runner-input)] text-[var(--runner-muted)]">
            {isUploading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Upload className="h-4 w-4" />
            )}
          </div>
          <div className="space-y-0.5">
            <p className="text-[14px] font-medium text-[var(--runner-text)]">
              {isUploading
                ? 'Uploading file…'
                : block.placeholder || 'Click to upload or drag and drop'}
            </p>
            <p className="text-[12px] text-[var(--runner-subtle-text)]">
              {block.accept ? `${block.accept} · ` : ''}Max {maxMb} MB
            </p>
          </div>
        </div>
      )}

      {localError && (
        <p className="text-[13px] text-[#D44C47]" role="alert">
          {localError}
        </p>
      )}
    </div>
  );
}

export function BlockInputRenderer({
  formId,
  block,
  interpolatedLabel,
  value,
  values,
  error,
  errors,
  computedErrors,
  optionsOverrides,
  accentColor,
  isDark,
  effectiveRequired,
  effectiveDisabled,
  effectiveLoading,
  effectiveHint,
  onFieldChange,
  onFieldBlur,
}: BlockInputRendererProps) {
  const [ratingHover, setRatingHover] = useState<number>(0);

  const hasError = hasNonEmptyError(error);
  const inputId = `field-${block.id}`;
  const isDarkInkAccent =
    isDark && accentColor.trim().toLowerCase() === '#191919';
  const effectiveAccent = isDarkInkAccent ? '#EBEBEA' : accentColor;
  const accentTextContrast = isDarkInkAccent ? '#191919' : '#FFFFFF';

  const fieldAttr = block.key
    ? { 'data-field-key': block.key, 'data-block-key': block.key }
    : {};

  // ---- Structural / Editorial Content Blocks ----

  if (block.type === 'heading') {
    return (
      <h2
        {...fieldAttr}
        className="pt-2 text-[22px] font-bold leading-[1.3] tracking-[-0.02em] text-[var(--runner-text)]"
      >
        {interpolatedLabel}
      </h2>
    );
  }

  if (block.type === 'paragraph') {
    return (
      <p
        {...fieldAttr}
        className="text-[15px] leading-relaxed text-[var(--runner-muted)]"
      >
        {interpolatedLabel}
      </p>
    );
  }

  if (block.type === 'divider') {
    return (
      <hr
        {...fieldAttr}
        aria-label={interpolatedLabel || undefined}
        className="my-2 border-0 border-t border-[var(--runner-border)]"
      />
    );
  }

  if (block.type === 'callout') {
    const tone: CalloutTone = block.calloutTone ?? 'neutral';
    const calloutText = interpolateText(block.label, values).text;
    const customIcon = block.calloutIcon?.trim();

    return (
      <div
        {...fieldAttr}
        role="note"
        className={`flex items-start gap-3 rounded-lg border px-4 py-3 text-[14.5px] leading-relaxed ${getCalloutStyles(tone, isDark)}`}
      >
        {customIcon ? (
          <span
            className="mt-0.5 shrink-0 text-[16px] leading-none select-none"
            aria-hidden="true"
          >
            {customIcon}
          </span>
        ) : (
          <DefaultCalloutIcon tone={tone} />
        )}
        <div className="min-w-0 flex-1 whitespace-pre-wrap break-words">
          {calloutText}
        </div>
      </div>
    );
  }

  if (block.type === 'markdown') {
    const interpolated = interpolateText(block.label, values).text;
    const html = renderSafeMarkdown(interpolated);

    return (
      <div
        {...fieldAttr}
        className="tally-markdown text-[14.5px] leading-relaxed text-[var(--runner-text)] [&_h1]:mb-2 [&_h1]:mt-1 [&_h1]:text-[22px] [&_h1]:font-bold [&_h1]:tracking-[-0.02em] [&_h2]:mb-2 [&_h2]:mt-3 [&_h2]:text-[18px] [&_h2]:font-semibold [&_h2]:tracking-[-0.015em] [&_h3]:mb-1.5 [&_h3]:mt-2.5 [&_h3]:text-[15.5px] [&_h3]:font-semibold [&_p]:my-2 [&_p]:text-[var(--runner-muted)] [&_strong]:font-semibold [&_strong]:text-[var(--runner-text)] [&_a]:underline [&_a]:underline-offset-2 [&_a]:text-[var(--form-focus)] [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:my-0.5 [&_code]:rounded [&_code]:bg-[var(--runner-hover)] [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[12.5px] [&_blockquote]:my-2.5 [&_blockquote]:border-l-2 [&_blockquote]:border-[var(--runner-input-border)] [&_blockquote]:pl-3.5 [&_blockquote]:italic [&_blockquote]:text-[var(--runner-muted)] [&_hr]:my-3 [&_hr]:border-0 [&_hr]:border-t [&_hr]:border-[var(--runner-border)] [&_table]:my-3 [&_table]:w-full [&_table]:border-collapse [&_table]:overflow-hidden [&_table]:rounded-md [&_table]:border [&_table]:border-[var(--runner-border)] [&_table]:text-[13.5px] [&_thead]:bg-[var(--runner-surface)] [&_th]:border-b [&_th]:border-[var(--runner-border)] [&_th]:px-3 [&_th]:py-2 [&_th]:text-left [&_th]:font-semibold [&_th]:text-[var(--runner-text)] [&_td]:border-b [&_td]:border-[var(--runner-border)] [&_td]:px-3 [&_td]:py-2 [&_td]:text-[var(--runner-muted)] [&_tr:last-child_td]:border-b-0"
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  }

  if (block.type === 'image') {
    const safeUrl = isSafeMediaUrl(block.mediaUrl);
    return (
      <figure {...fieldAttr} className="space-y-2">
        {safeUrl ? (
          <div className="overflow-hidden rounded-lg border border-[var(--runner-border)] bg-[var(--runner-surface)]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={safeUrl}
              alt={interpolatedLabel || 'Form image'}
              className="block max-h-[460px] w-full object-contain"
            />
          </div>
        ) : (
          <div className="rounded-md border border-dashed border-[var(--runner-input-border)] bg-[var(--runner-surface)] px-4 py-6 text-center text-[13px] text-[var(--runner-subtle-text)]">
            No valid image URL configured
          </div>
        )}
        {interpolatedLabel && (
          <figcaption className="text-[13px] text-[var(--runner-muted)]">
            {interpolatedLabel}
          </figcaption>
        )}
      </figure>
    );
  }

  if (block.type === 'embed') {
    const safeUrl = isSafeEmbedUrl(block.mediaUrl);
    const height =
      typeof block.embedHeight === 'number' && block.embedHeight >= 80
        ? Math.min(block.embedHeight, 2000)
        : 360;

    return (
      <div {...fieldAttr} className="space-y-2">
        {interpolatedLabel && (
          <p className="text-[14px] font-medium text-[var(--runner-text)]">
            {interpolatedLabel}
          </p>
        )}
        {safeUrl ? (
          <div className="overflow-hidden rounded-lg border border-[var(--runner-border)] bg-[var(--runner-surface)]">
            <iframe
              src={safeUrl}
              title={interpolatedLabel || 'Embedded content'}
              style={{ height: `${height}px` }}
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
              loading="lazy"
              referrerPolicy="no-referrer"
              className="block w-full border-0"
            />
          </div>
        ) : (
          <div className="rounded-md border border-dashed border-[var(--runner-input-border)] bg-[var(--runner-surface)] px-4 py-5 text-center text-[13px] text-[var(--runner-subtle-text)]">
            Embed blocked or missing (only http:// and https:// URLs are allowed)
          </div>
        )}
      </div>
    );
  }

  if (block.type === 'computed') {
    const rawComputed =
      block.placeholder && block.placeholder.includes('{{')
        ? interpolateText(block.placeholder, values).text
        : value !== undefined && value !== null && value !== ''
          ? `${block.prefix ?? ''}${String(value)}${block.suffix ?? ''}`
          : (block.placeholder ?? '—');
    const exprError = block.key ? computedErrors[block.key] : undefined;

    return (
      <div
        {...fieldAttr}
        className="border-y border-[var(--runner-border)] py-3.5"
      >
        <div className="flex items-baseline justify-between gap-4">
          <div className="flex items-center gap-2">
            <span className="text-[15px] font-medium text-[var(--runner-text)]">
              {interpolatedLabel}
            </span>
            <span
              className="font-mono text-[10px] font-medium text-[var(--runner-subtle-text)]"
              title="Computed value"
            >
              fx
            </span>
            {effectiveLoading && (
              <Loader2
                className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--runner-muted)]"
                aria-label="Loading"
              />
            )}
          </div>
          <div
            className="font-mono text-[16px] font-semibold tracking-tight text-[var(--runner-text)] tabular-nums"
            aria-live="polite"
          >
            {rawComputed}
          </div>
        </div>
        {effectiveHint && (
          <p className="mt-1.5 text-[12px] text-[var(--runner-muted)]">
            {effectiveHint}
          </p>
        )}
        {exprError && (
          <p className="mt-1.5 font-mono text-[12px] text-amber-600">
            Expression error: {exprError}
          </p>
        )}
      </div>
    );
  }

  if (block.type === 'payment') {
    const providerLabel =
      (block.paymentProvider ?? 'mollie') === 'stripe'
        ? 'Stripe Checkout'
        : 'Mollie · iDEAL, Bancontact, SEPA, Card';
    const currency = (block.currency ?? 'EUR').toUpperCase();
    let previewText = 'Calculated at checkout';
    if (block.amountExpression?.trim()) {
      const evaluated = evaluateExpression(block.amountExpression, values);
      const amount = Number(evaluated.value);
      if (!evaluated.error && Number.isFinite(amount) && amount > 0) {
        try {
          previewText = new Intl.NumberFormat('en-IE', {
            style: 'currency',
            currency,
          }).format(amount);
        } catch {
          previewText = `${currency} ${amount.toFixed(2)}`;
        }
      }
    }

    return (
      <div
        {...fieldAttr}
        className="rounded-xl border border-[var(--runner-border)] bg-[var(--runner-surface)] p-4 sm:p-5"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--runner-border)] bg-[var(--runner-bg)] text-[var(--runner-text)]">
              <CreditCard className="h-4 w-4" />
            </span>
            <div>
              <div className="text-[14.5px] font-semibold text-[var(--runner-text)]">
                {interpolatedLabel}
              </div>
              <div className="text-[12px] text-[var(--runner-muted)]">
                {providerLabel}
              </div>
            </div>
          </div>
          <div className="text-right font-mono text-[18px] font-bold tabular-nums text-[var(--runner-text)]">
            {previewText}
          </div>
        </div>
        <div className="mt-3 flex items-center gap-1.5 border-t border-[var(--runner-border)] pt-2.5 text-[11.5px] text-[var(--runner-muted)]">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#0F766E]" />
          <span>Final amount verified securely on the server before redirect.</span>
        </div>
      </div>
    );
  }

  // ---- Interactive Input Blocks ----

  if (block.type === 'repeater') {
    const rows = Array.isArray(value)
      ? (value as Record<string, unknown>[])
      : [];
    return (
      <div {...fieldAttr}>
        <RepeaterField
          block={block}
          label={interpolatedLabel}
          rows={rows}
          error={error}
          errors={errors}
          accentColor={effectiveAccent}
          required={effectiveRequired}
          disabled={effectiveDisabled}
          loading={effectiveLoading}
          hint={effectiveHint}
          onChangeRows={(nextRows, clearedKeys) =>
            onFieldChange(block.key, nextRows, clearedKeys)
          }
        />
      </div>
    );
  }

  if (block.type === 'checkbox') {
    const checked = Boolean(value);
    return (
      <div {...fieldAttr} className="space-y-1.5 pt-0.5">
        <label
          htmlFor={inputId}
          className={`inline-flex items-start gap-2.5 text-[15px] text-[var(--runner-text)] select-none ${
            effectiveDisabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
          }`}
        >
          <input
            id={inputId}
            type="checkbox"
            disabled={effectiveDisabled}
            checked={checked}
            onChange={(e) => onFieldChange(block.key, e.target.checked)}
            onBlur={(e) => onFieldBlur?.(block.key, e.target.checked)}
            className="mt-1 h-4 w-4 rounded border-[var(--runner-input-border)] accent-[var(--form-accent)] disabled:cursor-not-allowed"
          />
          <span className="inline-flex items-center gap-1.5 leading-snug">
            <span>
              {interpolatedLabel}
              {effectiveRequired && (
                <span className="ml-1 text-[#D44C47]" aria-hidden="true">
                  *
                </span>
              )}
            </span>
            {effectiveLoading && (
              <Loader2
                className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--runner-muted)]"
                aria-label="Loading"
              />
            )}
          </span>
        </label>
        {effectiveHint && (
          <p className="mt-1.5 text-[12px] text-[var(--runner-muted)]">
            {effectiveHint}
          </p>
        )}
        {hasError && (
          <p className="text-[13px] text-[#D44C47]" role="alert">
            {error}
          </p>
        )}
      </div>
    );
  }

  if (block.type === 'rating') {
    const numeric = Number(value);
    const currentRating =
      Number.isFinite(numeric) && numeric >= 1 && numeric <= 5
        ? Math.round(numeric)
        : 0;
    const displayRating = (!effectiveDisabled && ratingHover) || currentRating;

    return (
      <div {...fieldAttr} className="space-y-2">
        <FieldLabel
          asSpan
          label={interpolatedLabel}
          required={effectiveRequired}
          loading={effectiveLoading}
        />
        <div
          className={`flex items-center gap-3 ${
            effectiveDisabled ? 'opacity-60' : ''
          }`}
        >
          <div
            className="inline-flex items-center gap-1"
            role="radiogroup"
            aria-label={interpolatedLabel}
            onMouseLeave={() => setRatingHover(0)}
          >
            {[1, 2, 3, 4, 5].map((star) => {
              const filled = star <= displayRating;
              return (
                <button
                  key={star}
                  type="button"
                  disabled={effectiveDisabled}
                  aria-label={`Rate ${star} out of 5`}
                  aria-pressed={currentRating === star}
                  onMouseEnter={() => {
                    if (!effectiveDisabled) setRatingHover(star);
                  }}
                  onFocus={() => {
                    if (!effectiveDisabled) setRatingHover(star);
                  }}
                  onBlur={() => setRatingHover(0)}
                  onClick={() => {
                    if (effectiveDisabled) return;
                    onFieldChange(block.key, star);
                    onFieldBlur?.(block.key, star);
                  }}
                  className={`rounded-md p-1 transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--form-focus)] ${
                    effectiveDisabled
                      ? 'cursor-not-allowed'
                      : 'hover:scale-110'
                  }`}
                >
                  <Star
                    className="h-6 w-6 transition-colors"
                    style={{
                      color: filled
                        ? effectiveAccent
                        : isDark
                          ? '#4A4A47'
                          : '#D3D3D0',
                      fill: filled ? effectiveAccent : 'transparent',
                    }}
                    strokeWidth={1.75}
                  />
                </button>
              );
            })}
          </div>
          <span className="font-mono text-[13px] text-[var(--runner-muted)] tabular-nums">
            {currentRating > 0 ? `${currentRating} / 5` : '— / 5'}
          </span>
        </div>
        {effectiveHint && (
          <p className="mt-1.5 text-[12px] text-[var(--runner-muted)]">
            {effectiveHint}
          </p>
        )}
        {hasError && (
          <p className="text-[13px] text-[#D44C47]" role="alert">
            {error}
          </p>
        )}
      </div>
    );
  }

  if (block.type === 'scale') {
    const min =
      typeof block.min === 'number' && Number.isFinite(block.min)
        ? Math.floor(block.min)
        : 0;
    const max =
      typeof block.max === 'number' && Number.isFinite(block.max) && block.max > min
        ? Math.min(Math.floor(block.max), min + 20)
        : Math.max(min + 1, 10);
    const steps: number[] = [];
    for (let n = min; n <= max; n += 1) {
      steps.push(n);
    }
    const hasSelected =
      value !== '' &&
      value !== null &&
      value !== undefined &&
      Number.isFinite(Number(value));
    const currentNum = hasSelected ? Math.round(Number(value)) : null;

    return (
      <div {...fieldAttr} className="space-y-2">
        <FieldLabel
          asSpan
          label={interpolatedLabel}
          required={effectiveRequired}
          loading={effectiveLoading}
        />
        <div
          role="radiogroup"
          aria-label={interpolatedLabel}
          className={`space-y-1.5 ${effectiveDisabled ? 'opacity-60' : ''}`}
        >
          <div
            className="grid gap-1.5"
            style={{
              gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))`,
            }}
          >
            {steps.map((num) => {
              const selected = currentNum === num;
              return (
                <button
                  key={num}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={effectiveDisabled}
                  onClick={() => {
                    if (effectiveDisabled) return;
                    onFieldChange(block.key, num);
                    onFieldBlur?.(block.key, num);
                  }}
                  style={
                    selected
                      ? {
                          backgroundColor: effectiveAccent,
                          borderColor: effectiveAccent,
                          color: accentTextContrast,
                        }
                      : undefined
                  }
                  className={`flex h-10 items-center justify-center rounded-md border font-mono text-[13px] font-semibold tabular-nums transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--form-focus)] ${
                    selected
                      ? 'shadow-sm'
                      : 'border-[var(--runner-input-border)] bg-[var(--runner-input)] text-[var(--runner-text)] hover:border-[var(--runner-input-hover)] hover:bg-[var(--runner-hover)]'
                  } ${
                    effectiveDisabled ? 'cursor-not-allowed' : 'cursor-pointer'
                  }`}
                >
                  {num}
                </button>
              );
            })}
          </div>
          {(block.minLabel || block.maxLabel) && (
            <div className="flex items-center justify-between text-[12px] text-[var(--runner-subtle-text)]">
              <span>{block.minLabel || ''}</span>
              <span>{block.maxLabel || ''}</span>
            </div>
          )}
        </div>
        {effectiveHint && (
          <p className="mt-1.5 text-[12px] text-[var(--runner-muted)]">
            {effectiveHint}
          </p>
        )}
        {hasError && (
          <p className="text-[13px] text-[#D44C47]" role="alert">
            {error}
          </p>
        )}
      </div>
    );
  }

  if (block.type === 'slider') {
    const min =
      typeof block.min === 'number' && Number.isFinite(block.min)
        ? block.min
        : 0;
    const max =
      typeof block.max === 'number' && Number.isFinite(block.max) && block.max > min
        ? block.max
        : Math.max(min + 1, 100);
    const step =
      typeof block.step === 'number' && block.step > 0 ? block.step : 1;

    const numeric = Number(value);
    const hasNumeric =
      value !== '' && value !== null && value !== undefined && Number.isFinite(numeric);
    const current = hasNumeric
      ? Math.min(max, Math.max(min, numeric))
      : min;
    const formattedReadout = `${block.prefix ?? ''}${current.toLocaleString()}${block.suffix ?? ''}`;

    return (
      <div {...fieldAttr} className="space-y-2">
        <div className="flex items-baseline justify-between gap-3">
          <FieldLabel
            htmlFor={inputId}
            label={interpolatedLabel}
            required={effectiveRequired}
            loading={effectiveLoading}
          />
          <span
            className="rounded-md border border-[var(--runner-border)] bg-[var(--runner-surface)] px-2.5 py-0.5 font-mono text-[13.5px] font-semibold text-[var(--runner-text)] tabular-nums"
            aria-live="polite"
          >
            {formattedReadout}
          </span>
        </div>

        <div className={`space-y-1.5 pt-1 ${effectiveDisabled ? 'opacity-60' : ''}`}>
          <input
            id={inputId}
            type="range"
            min={min}
            max={max}
            step={step}
            disabled={effectiveDisabled}
            value={current}
            aria-invalid={hasError}
            onChange={(e) => {
              const nextVal = Number(e.target.value);
              onFieldChange(block.key, nextVal);
            }}
            onBlur={() => onFieldBlur?.(block.key, current)}
            style={{ accentColor: effectiveAccent }}
            className="h-2 w-full cursor-pointer rounded-full bg-[var(--runner-border)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--form-focus)] disabled:cursor-not-allowed"
          />
          <div className="flex items-center justify-between text-[12px] text-[var(--runner-subtle-text)]">
            <span>{block.minLabel || `${block.prefix ?? ''}${min}${block.suffix ?? ''}`}</span>
            <span>{block.maxLabel || `${block.prefix ?? ''}${max}${block.suffix ?? ''}`}</span>
          </div>
        </div>

        {effectiveHint && (
          <p className="mt-1.5 text-[12px] text-[var(--runner-muted)]">
            {effectiveHint}
          </p>
        )}
        {hasError && (
          <p className="text-[13px] text-[#D44C47]" role="alert">
            {error}
          </p>
        )}
      </div>
    );
  }

  if (block.type === 'radio' || block.type === 'multiselect') {
    const effectiveOptions = normalizeOptions(
      (block.key ? optionsOverrides[block.key] : undefined) ?? block.options
    );

    return (
      <div {...fieldAttr} className="space-y-2">
        <div className="flex items-baseline justify-between gap-2">
          <FieldLabel
            asSpan
            label={interpolatedLabel}
            required={effectiveRequired}
            loading={effectiveLoading}
          />
          {block.type === 'multiselect' && (
            <span className="text-[11.5px] text-[var(--runner-subtle-text)]">
              Choose as many as you like
            </span>
          )}
        </div>
        <ChoiceCardsField
          block={block}
          mode={block.type}
          options={effectiveOptions}
          value={value}
          disabled={effectiveDisabled}
          hasError={hasError}
          accentColor={accentColor}
          isDark={isDark}
          onChange={(nextVal) => onFieldChange(block.key, nextVal)}
          onBlur={(nextVal) => onFieldBlur?.(block.key, nextVal)}
        />
        {effectiveHint && (
          <p className="mt-1.5 text-[12px] text-[var(--runner-muted)]">
            {effectiveHint}
          </p>
        )}
        {hasError && (
          <p className="text-[13px] text-[#D44C47]" role="alert">
            {error}
          </p>
        )}
      </div>
    );
  }

  if (block.type === 'combobox') {
    const effectiveOptions = normalizeOptions(
      (block.key ? optionsOverrides[block.key] : undefined) ?? block.options
    );
    const strValue =
      value === undefined || value === null ? '' : String(value);

    return (
      <div {...fieldAttr} className="space-y-1.5">
        <FieldLabel
          htmlFor={inputId}
          label={interpolatedLabel}
          required={effectiveRequired}
          loading={effectiveLoading}
        />
        <AsyncCombobox
          id={inputId}
          formId={formId}
          block={block}
          value={strValue}
          staticOptions={effectiveOptions}
          values={values}
          disabled={effectiveDisabled}
          hasError={hasError}
          onChange={(nextVal) => onFieldChange(block.key, nextVal)}
          onBlur={() => onFieldBlur?.(block.key, strValue)}
        />
        {effectiveHint && (
          <p className="mt-1.5 text-[12px] text-[var(--runner-muted)]">
            {effectiveHint}
          </p>
        )}
        {hasError && (
          <p className="text-[13px] text-[#D44C47]" role="alert">
            {error}
          </p>
        )}
      </div>
    );
  }

  if (block.type === 'file') {
    return (
      <div {...fieldAttr} className="space-y-1.5">
        <FieldLabel
          htmlFor={inputId}
          label={interpolatedLabel}
          required={effectiveRequired}
          loading={effectiveLoading}
        />
        <FileUploadField
          id={inputId}
          formId={formId}
          block={block}
          value={value}
          disabled={effectiveDisabled}
          hasError={hasError}
          onChange={(nextVal) => onFieldChange(block.key, nextVal)}
          onBlur={(nextVal) => onFieldBlur?.(block.key, nextVal)}
        />
        {effectiveHint && (
          <p className="mt-1.5 text-[12px] text-[var(--runner-muted)]">
            {effectiveHint}
          </p>
        )}
        {hasError && (
          <p className="text-[13px] text-[#D44C47]" role="alert">
            {error}
          </p>
        )}
      </div>
    );
  }

  if (block.type === 'signature') {
    const strValue =
      typeof value === 'string' ? value : '';
    return (
      <div {...fieldAttr} className="space-y-1.5">
        <FieldLabel
          htmlFor={inputId}
          label={interpolatedLabel}
          required={effectiveRequired}
          loading={effectiveLoading}
        />
        <SignaturePad
          id={inputId}
          value={strValue}
          disabled={effectiveDisabled}
          hasError={hasError}
          isDark={isDark}
          placeholder={block.placeholder || 'Draw your signature here'}
          onChange={(dataUrl) => onFieldChange(block.key, dataUrl)}
          onBlur={() => onFieldBlur?.(block.key, strValue)}
        />
        {effectiveHint && (
          <p className="mt-1.5 text-[12px] text-[var(--runner-muted)]">
            {effectiveHint}
          </p>
        )}
        {hasError && (
          <p className="text-[13px] text-[#D44C47]" role="alert">
            {error}
          </p>
        )}
      </div>
    );
  }

  if (block.type === 'textarea') {
    const strValue =
      value === undefined || value === null ? '' : String(value);

    return (
      <div {...fieldAttr} className="space-y-1.5">
        <FieldLabel
          htmlFor={inputId}
          label={interpolatedLabel}
          required={effectiveRequired}
          loading={effectiveLoading}
        />
        <textarea
          id={inputId}
          value={strValue}
          disabled={effectiveDisabled}
          placeholder={block.placeholder}
          aria-invalid={hasError}
          rows={4}
          onChange={(e) => onFieldChange(block.key, e.target.value)}
          onBlur={(e) => onFieldBlur?.(block.key, e.target.value)}
          className={`${INPUT_BASE_CLASS} min-h-[96px] resize-y py-2.5 ${getInputBorderClass(hasError)}`}
        />
        {effectiveHint && (
          <p className="mt-1.5 text-[12px] text-[var(--runner-muted)]">
            {effectiveHint}
          </p>
        )}
        {hasError && (
          <p className="text-[13px] text-[#D44C47]" role="alert">
            {error}
          </p>
        )}
      </div>
    );
  }

  if (block.type === 'select') {
    const effectiveOptions = normalizeOptions(
      (block.key ? optionsOverrides[block.key] : undefined) ?? block.options
    );
    const selectValue =
      value === undefined || value === null ? '' : String(value);

    return (
      <div {...fieldAttr} className="space-y-1.5">
        <FieldLabel
          htmlFor={inputId}
          label={interpolatedLabel}
          required={effectiveRequired}
          loading={effectiveLoading}
        />
        <select
          id={inputId}
          value={selectValue}
          disabled={effectiveDisabled}
          onChange={(e) => onFieldChange(block.key, e.target.value)}
          onBlur={(e) => onFieldBlur?.(block.key, e.target.value)}
          aria-invalid={hasError}
          className={`${INPUT_BASE_CLASS} h-10 ${getInputBorderClass(hasError)}`}
        >
          <option value="">
            {block.placeholder || 'Select an option...'}
          </option>
          {effectiveOptions.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        {effectiveHint && (
          <p className="mt-1.5 text-[12px] text-[var(--runner-muted)]">
            {effectiveHint}
          </p>
        )}
        {hasError && (
          <p className="text-[13px] text-[#D44C47]" role="alert">
            {error}
          </p>
        )}
      </div>
    );
  }

  // text | email | number | date (with optional prefix / suffix adornments)
  const inputType =
    block.type === 'number'
      ? 'number'
      : block.type === 'email'
        ? 'email'
        : block.type === 'date'
          ? 'date'
          : 'text';
  const strValue =
    value === undefined || value === null ? '' : String(value);

  const supportsAdornments =
    block.type === 'text' || block.type === 'number' || block.type === 'email';
  const prefix = supportsAdornments ? block.prefix?.trim() : '';
  const suffix = supportsAdornments ? block.suffix?.trim() : '';
  const hasAdornments = Boolean(prefix || suffix);

  const handleTextChange = (raw: string) => {
    if (block.type === 'number') {
      const parsed =
        raw === '' ? '' : Number.isNaN(Number(raw)) ? raw : Number(raw);
      onFieldChange(block.key, parsed);
    } else {
      onFieldChange(block.key, raw);
    }
  };

  const handleTextBlur = (raw: string) => {
    if (!onFieldBlur) return;
    if (block.type === 'number') {
      const parsed =
        raw === '' ? '' : Number.isNaN(Number(raw)) ? raw : Number(raw);
      onFieldBlur(block.key, parsed);
    } else {
      onFieldBlur(block.key, raw);
    }
  };

  return (
    <div {...fieldAttr} className="space-y-1.5">
      <FieldLabel
        htmlFor={inputId}
        label={interpolatedLabel}
        required={effectiveRequired}
        loading={effectiveLoading}
      />

      {hasAdornments ? (
        <div
          className={`flex h-10 w-full items-stretch overflow-hidden rounded-md border bg-[var(--runner-input)] shadow-[0_1px_1px_rgba(0,0,0,0.02)] transition-[border-color,box-shadow] ${getGroupBorderClass(hasError)} ${
            effectiveDisabled
              ? 'cursor-not-allowed bg-[var(--runner-disabled)] opacity-60'
              : ''
          }`}
        >
          {prefix && (
            <span className="inline-flex shrink-0 items-center border-r border-[var(--runner-border)] bg-[var(--runner-surface)] px-2.5 text-[13.5px] font-medium text-[var(--runner-muted)] select-none">
              {prefix}
            </span>
          )}
          <input
            id={inputId}
            type={inputType}
            value={strValue}
            disabled={effectiveDisabled}
            placeholder={block.placeholder}
            min={block.type === 'number' ? block.min : undefined}
            max={block.type === 'number' ? block.max : undefined}
            step={block.type === 'number' ? block.step : undefined}
            aria-invalid={hasError}
            onChange={(e) => handleTextChange(e.target.value)}
            onBlur={(e) => handleTextBlur(e.target.value)}
            className="h-full min-w-0 flex-1 bg-transparent px-3 text-[15px] text-[var(--runner-text)] placeholder:text-[var(--runner-placeholder)] focus:outline-none disabled:cursor-not-allowed"
          />
          {suffix && (
            <span className="inline-flex shrink-0 items-center border-l border-[var(--runner-border)] bg-[var(--runner-surface)] px-2.5 text-[13.5px] font-medium text-[var(--runner-muted)] select-none">
              {suffix}
            </span>
          )}
        </div>
      ) : (
        <input
          id={inputId}
          type={inputType}
          value={strValue}
          disabled={effectiveDisabled}
          placeholder={block.placeholder}
          min={block.type === 'number' ? block.min : undefined}
          max={block.type === 'number' ? block.max : undefined}
          step={block.type === 'number' ? block.step : undefined}
          aria-invalid={hasError}
          onChange={(e) => handleTextChange(e.target.value)}
          onBlur={(e) => handleTextBlur(e.target.value)}
          className={`${INPUT_BASE_CLASS} h-10 ${getInputBorderClass(hasError)}`}
        />
      )}

      {effectiveHint && (
        <p className="mt-1.5 text-[12px] text-[var(--runner-muted)]">
          {effectiveHint}
        </p>
      )}
      {hasError && (
        <p className="text-[13px] text-[#D44C47]" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
