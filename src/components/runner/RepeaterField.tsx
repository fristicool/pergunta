'use client';

import { useState } from 'react';
import { Loader2, Plus, Star, Trash2 } from 'lucide-react';
import {
  DEFAULT_ACCENT_COLOR,
  normalizeOptions,
  type Block,
} from '@/lib/types';

export function createDefaultRepeaterRow(
  children: Block[] = []
): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  for (const child of children) {
    if (!child.key) continue;
    switch (child.type) {
      case 'checkbox': {
        const lower = (child.defaultValue ?? '').trim().toLowerCase();
        row[child.key] = lower === 'true' || lower === '1' || lower === 'yes';
        break;
      }
      case 'select': {
        const opts = normalizeOptions(child.options);
        if (child.defaultValue) {
          row[child.key] = child.defaultValue;
        } else {
          row[child.key] = opts.length > 0 ? opts[0].value : '';
        }
        break;
      }
      case 'number': {
        if (child.defaultValue && !Number.isNaN(Number(child.defaultValue))) {
          row[child.key] = Number(child.defaultValue);
        } else {
          row[child.key] = '';
        }
        break;
      }
      case 'rating': {
        const parsed = Number(child.defaultValue);
        row[child.key] =
          child.defaultValue &&
          Number.isFinite(parsed) &&
          parsed >= 1 &&
          parsed <= 5
            ? Math.round(parsed)
            : '';
        break;
      }
      case 'multiselect':
        row[child.key] = [];
        break;
      case 'radio': {
        row[child.key] = child.defaultValue ?? '';
        break;
      }
      case 'scale':
      case 'slider': {
        const parsed = Number(child.defaultValue);
        row[child.key] =
          child.defaultValue && Number.isFinite(parsed) ? parsed : '';
        break;
      }
      case 'repeater':
        row[child.key] = [];
        break;
      case 'heading':
      case 'paragraph':
      case 'divider':
      case 'computed':
      case 'payment':
        break;
      default:
        row[child.key] = child.defaultValue ?? '';
        break;
    }
  }
  return row;
}

interface RepeaterFieldProps {
  block: Block;
  label: string;
  rows: Record<string, unknown>[];
  error?: string | null;
  errors: Record<string, string | null>;
  accentColor?: string;
  required?: boolean;
  disabled?: boolean;
  loading?: boolean;
  hint?: string | null;
  onChangeRows: (
    nextRows: Record<string, unknown>[],
    clearedErrorKeys?: string[]
  ) => void;
}

function RepeaterRatingInput({
  value,
  accentColor,
  disabled = false,
  onSelect,
}: {
  value: number;
  accentColor: string;
  disabled?: boolean;
  onSelect: (rating: number) => void;
}) {
  const [hovered, setHovered] = useState<number>(0);
  const displayValue = (!disabled && hovered) || value;

  return (
    <div className={`flex items-center gap-2 pt-0.5 ${disabled ? 'opacity-60' : ''}`}>
      <div
        className="inline-flex items-center gap-1"
        role="radiogroup"
        onMouseLeave={() => setHovered(0)}
      >
        {[1, 2, 3, 4, 5].map((star) => {
          const filled = star <= displayValue;
          return (
            <button
              key={star}
              type="button"
              disabled={disabled}
              aria-label={`Rate ${star} out of 5`}
              aria-pressed={value === star}
              onMouseEnter={() => {
                if (!disabled) setHovered(star);
              }}
              onFocus={() => {
                if (!disabled) setHovered(star);
              }}
              onBlur={() => setHovered(0)}
              onClick={() => {
                if (!disabled) onSelect(star);
              }}
              className={`rounded p-0.5 transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--form-focus)] ${
                disabled ? 'cursor-not-allowed' : 'hover:scale-110'
              }`}
            >
              <Star
                className="h-5 w-5 transition-colors"
                style={{
                  color: filled ? accentColor : '#D3D3D0',
                  fill: filled ? accentColor : 'transparent',
                }}
                strokeWidth={1.75}
              />
            </button>
          );
        })}
      </div>
      <span className="font-mono text-[12px] text-[#787774] tabular-nums">
        {value > 0 ? `${value} / 5` : '— / 5'}
      </span>
    </div>
  );
}

const INPUT_BASE =
  'w-full rounded-md border bg-[var(--runner-input,#FFFFFF)] px-3 text-[14px] text-[var(--runner-text,#37352F)] placeholder:text-[var(--runner-placeholder,#B4B4B0)] shadow-[0_1px_1px_rgba(0,0,0,0.02)] transition-[border-color,box-shadow] focus:outline-none disabled:cursor-not-allowed disabled:bg-[var(--runner-disabled,#F7F7F5)] disabled:opacity-60';

function inputBorderClass(hasError: boolean): string {
  return hasError
    ? 'border-[#D44C47] focus:border-[#D44C47] focus:shadow-[0_0_0_3px_rgba(212,76,71,0.14)]'
    : 'border-[var(--runner-input-border,#DFDFDE)] hover:border-[var(--runner-input-hover,#C9C9C6)] focus:border-[var(--form-focus)] focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--form-focus)_16%,transparent)]';
}

export function RepeaterField({
  block,
  label,
  rows,
  error,
  errors,
  accentColor = DEFAULT_ACCENT_COLOR,
  required,
  disabled = false,
  loading = false,
  hint,
  onChangeRows,
}: RepeaterFieldProps) {
  const children = block.children ?? [];
  const isRequired =
    typeof required === 'boolean' ? required : Boolean(block.required);

  const handleAddRow = () => {
    if (disabled) return;
    const nextRow = createDefaultRepeaterRow(children);
    onChangeRows([...rows, nextRow], [block.key]);
  };

  const handleRemoveRow = (rowIndex: number) => {
    if (disabled) return;
    const nextRows = rows.filter((_, idx) => idx !== rowIndex);
    const staleKeys = Object.keys(errors).filter((k) =>
      k.startsWith(`${block.key}.`)
    );
    onChangeRows(nextRows, [block.key, ...staleKeys]);
  };

  const handleChildChange = (
    rowIndex: number,
    childKey: string,
    childValue: unknown
  ) => {
    if (disabled) return;
    const nextRows = rows.map((row, idx) =>
      idx === rowIndex ? { ...row, [childKey]: childValue } : row
    );
    onChangeRows(nextRows, [block.key, `${block.key}.${rowIndex}.${childKey}`]);
  };

  return (
    <div className="space-y-3" data-block-key={block.key}>
      <div className="flex items-baseline justify-between gap-2">
        <label className="inline-flex items-center gap-1.5 text-[15px] font-medium text-[var(--runner-text,#37352F)]">
          <span>
            {label}
            {isRequired && (
              <span className="ml-1 text-[#D44C47]" aria-hidden="true">
                *
              </span>
            )}
          </span>
          {loading && (
            <Loader2
              className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--runner-muted,#787774)]"
              aria-label="Loading"
            />
          )}
        </label>
        <span className="text-[12px] text-[var(--runner-subtle-text,#9B9A97)] tabular-nums">
          {rows.length} {rows.length === 1 ? 'item' : 'items'}
        </span>
      </div>

      {rows.length === 0 ? (
        <div className="rounded-md border border-dashed border-[var(--runner-input-border,#DFDFDE)] bg-[var(--runner-surface,#FBFBFB)] px-4 py-5 text-center text-[13px] text-[var(--runner-subtle-text,#9B9A97)]">
          No items yet. Add one below.
        </div>
      ) : (
        <div className="space-y-3">
          {rows.map((row, rowIndex) => (
            <div
              key={`${block.id}-row-${rowIndex}`}
              className="rounded-md border border-[var(--runner-border,#EBEBEA)] bg-[var(--runner-surface,#FBFBFB)] p-4"
            >
              <div className="mb-3 flex items-center justify-between border-b border-[var(--runner-border,#EBEBEA)] pb-2">
                <span className="font-mono text-[12px] font-medium text-[var(--runner-muted,#787774)] tabular-nums">
                  #{rowIndex + 1}
                </span>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => handleRemoveRow(rowIndex)}
                  aria-label={`Remove item #${rowIndex + 1}`}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[12px] text-[var(--runner-subtle-text,#9B9A97)] transition-colors hover:bg-[#D44C47]/10 hover:text-[#D44C47] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Remove</span>
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                {children.map((child) => {
                  if (
                    child.type === 'hidden' ||
                    child.type === 'divider' ||
                    child.type === 'heading' ||
                    child.type === 'paragraph' ||
                    child.type === 'computed'
                  ) {
                    return null;
                  }

                  const childErrorKey = `${block.key}.${rowIndex}.${child.key}`;
                  const childError = errors[childErrorKey];
                  const hasChildError =
                    typeof childError === 'string' &&
                    childError.trim().length > 0;
                  const rawVal = row[child.key];
                  const inputId = `${block.id}-${rowIndex}-${child.id}`;

                  if (child.type === 'checkbox') {
                    const checked = Boolean(rawVal);
                    return (
                      <div
                        key={child.id}
                        className="flex flex-col gap-1 pt-1 sm:col-span-2"
                      >
                        <label
                          htmlFor={inputId}
                          className={`inline-flex items-center gap-2.5 text-[14px] text-[var(--runner-text,#37352F)] select-none ${
                            disabled
                              ? 'cursor-not-allowed opacity-60'
                              : 'cursor-pointer'
                          }`}
                        >
                          <input
                            id={inputId}
                            type="checkbox"
                            disabled={disabled}
                            checked={checked}
                            onChange={(e) =>
                              handleChildChange(
                                rowIndex,
                                child.key,
                                e.target.checked
                              )
                            }
                            className="h-4 w-4 rounded border-[#DFDFDE] accent-[var(--form-accent)] disabled:cursor-not-allowed"
                          />
                          <span>
                            {child.label}
                            {child.required && (
                              <span
                                className="ml-1 text-[#D44C47]"
                                aria-hidden="true"
                              >
                                *
                              </span>
                            )}
                          </span>
                        </label>
                        {hasChildError && (
                          <p className="text-[12px] text-[#D44C47]" role="alert">
                            {childError}
                          </p>
                        )}
                      </div>
                    );
                  }

                  if (child.type === 'rating') {
                    const numVal = Number(rawVal);
                    const ratingValue =
                      Number.isFinite(numVal) && numVal >= 1 && numVal <= 5
                        ? Math.round(numVal)
                        : 0;
                    return (
                      <div key={child.id} className="space-y-1 sm:col-span-2">
                        <span className="block text-[13px] font-medium text-[#787774]">
                          {child.label}
                          {child.required && (
                            <span
                              className="ml-1 text-[#D44C47]"
                              aria-hidden="true"
                            >
                              *
                            </span>
                          )}
                        </span>
                        <RepeaterRatingInput
                          value={ratingValue}
                          accentColor={accentColor}
                          disabled={disabled}
                          onSelect={(star) =>
                            handleChildChange(rowIndex, child.key, star)
                          }
                        />
                        {hasChildError && (
                          <p className="text-[12px] text-[#D44C47]" role="alert">
                            {childError}
                          </p>
                        )}
                      </div>
                    );
                  }

                  if (child.type === 'textarea') {
                    const strVal =
                      rawVal === undefined || rawVal === null
                        ? ''
                        : String(rawVal);
                    return (
                      <div key={child.id} className="space-y-1 sm:col-span-2">
                        <label
                          htmlFor={inputId}
                          className="block text-[13px] font-medium text-[#787774]"
                        >
                          {child.label}
                          {child.required && (
                            <span
                              className="ml-1 text-[#D44C47]"
                              aria-hidden="true"
                            >
                              *
                            </span>
                          )}
                        </label>
                        <textarea
                          id={inputId}
                          value={strVal}
                          disabled={disabled}
                          placeholder={child.placeholder}
                          rows={3}
                          onChange={(e) =>
                            handleChildChange(
                              rowIndex,
                              child.key,
                              e.target.value
                            )
                          }
                          className={`${INPUT_BASE} min-h-[80px] resize-y py-2 ${inputBorderClass(hasChildError)}`}
                        />
                        {hasChildError && (
                          <p className="text-[12px] text-[#D44C47]" role="alert">
                            {childError}
                          </p>
                        )}
                      </div>
                    );
                  }

                  if (child.type === 'select') {
                    const options = normalizeOptions(child.options);
                    const selectVal =
                      rawVal === undefined || rawVal === null
                        ? ''
                        : String(rawVal);
                    return (
                      <div key={child.id} className="space-y-1">
                        <label
                          htmlFor={inputId}
                          className="block text-[13px] font-medium text-[#787774]"
                        >
                          {child.label}
                          {child.required && (
                            <span
                              className="ml-1 text-[#D44C47]"
                              aria-hidden="true"
                            >
                              *
                            </span>
                          )}
                        </label>
                        <select
                          id={inputId}
                          value={selectVal}
                          disabled={disabled}
                          onChange={(e) =>
                            handleChildChange(
                              rowIndex,
                              child.key,
                              e.target.value
                            )
                          }
                          className={`${INPUT_BASE} h-9 ${inputBorderClass(hasChildError)}`}
                        >
                          {child.placeholder && (
                            <option value="">{child.placeholder}</option>
                          )}
                          {options.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                        {hasChildError && (
                          <p className="text-[12px] text-[#D44C47]" role="alert">
                            {childError}
                          </p>
                        )}
                      </div>
                    );
                  }

                  // text | number | email | date
                  const inputType =
                    child.type === 'number'
                      ? 'number'
                      : child.type === 'email'
                        ? 'email'
                        : child.type === 'date'
                          ? 'date'
                          : 'text';
                  const strVal =
                    rawVal === undefined || rawVal === null
                      ? ''
                      : String(rawVal);

                  if (child.type === 'radio') {
                    const opts = normalizeOptions(child.options);
                    return (
                      <div key={child.id} className="space-y-1.5">
                        <span className="block text-[13px] font-medium text-[#787774]">
                          {child.label}
                          {child.required && (
                            <span className="ml-1 text-[#D44C47]" aria-hidden="true">*</span>
                          )}
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {opts.map((opt) => {
                            const selected = strVal === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                disabled={disabled}
                                onClick={() =>
                                  handleChildChange(rowIndex, child.key, opt.value)
                                }
                                style={
                                  selected
                                    ? { borderColor: accentColor, color: accentColor }
                                    : undefined
                                }
                                className={`rounded-md border px-2.5 py-1 text-[12.5px] font-medium transition-colors ${
                                  selected
                                    ? 'bg-[#F5F5F4]'
                                    : 'border-[#DFDFDE] bg-white text-[#37352F] hover:bg-[#FBFBFB]'
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                        {hasChildError && (
                          <p className="text-[12px] text-[#D44C47]" role="alert">
                            {childError}
                          </p>
                        )}
                      </div>
                    );
                  }

                  if (child.type === 'multiselect') {
                    const opts = normalizeOptions(child.options);
                    const selectedArr = Array.isArray(rawVal)
                      ? rawVal.map(String)
                      : [];
                    return (
                      <div key={child.id} className="space-y-1.5">
                        <span className="block text-[13px] font-medium text-[#787774]">
                          {child.label}
                          {child.required && (
                            <span className="ml-1 text-[#D44C47]" aria-hidden="true">*</span>
                          )}
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {opts.map((opt) => {
                            const checked = selectedArr.includes(opt.value);
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                disabled={disabled}
                                onClick={() => {
                                  const next = checked
                                    ? selectedArr.filter((v) => v !== opt.value)
                                    : [...selectedArr, opt.value];
                                  handleChildChange(rowIndex, child.key, next);
                                }}
                                style={
                                  checked
                                    ? { borderColor: accentColor, color: accentColor }
                                    : undefined
                                }
                                className={`rounded-md border px-2.5 py-1 text-[12.5px] font-medium transition-colors ${
                                  checked
                                    ? 'bg-[#F5F5F4]'
                                    : 'border-[#DFDFDE] bg-white text-[#37352F] hover:bg-[#FBFBFB]'
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                        {hasChildError && (
                          <p className="text-[12px] text-[#D44C47]" role="alert">
                            {childError}
                          </p>
                        )}
                      </div>
                    );
                  }

                  if (child.type === 'scale') {
                    const min = typeof child.min === 'number' ? child.min : 0;
                    const max = typeof child.max === 'number' ? child.max : 10;
                    const steps: number[] = [];
                    for (let v = min; v <= max && steps.length <= 21; v += 1) {
                      steps.push(v);
                    }
                    return (
                      <div key={child.id} className="space-y-1.5">
                        <span className="block text-[13px] font-medium text-[#787774]">
                          {child.label}
                          {child.required && (
                            <span className="ml-1 text-[#D44C47]" aria-hidden="true">*</span>
                          )}
                        </span>
                        <div className="flex flex-wrap gap-1">
                          {steps.map((num) => {
                            const active = Number(rawVal) === num && rawVal !== '' && rawVal !== undefined;
                            return (
                              <button
                                key={num}
                                type="button"
                                disabled={disabled}
                                onClick={() =>
                                  handleChildChange(rowIndex, child.key, num)
                                }
                                style={
                                  active
                                    ? { backgroundColor: accentColor, borderColor: accentColor, color: '#fff' }
                                    : undefined
                                }
                                className={`h-8 min-w-[30px] rounded border px-1.5 font-mono text-[12px] font-medium ${
                                  active
                                    ? ''
                                    : 'border-[#DFDFDE] bg-white text-[#37352F] hover:bg-[#F5F5F4]'
                                }`}
                              >
                                {num}
                              </button>
                            );
                          })}
                        </div>
                        {hasChildError && (
                          <p className="text-[12px] text-[#D44C47]" role="alert">
                            {childError}
                          </p>
                        )}
                      </div>
                    );
                  }

                  if (child.type === 'slider') {
                    const min = typeof child.min === 'number' ? child.min : 0;
                    const max = typeof child.max === 'number' ? child.max : 100;
                    const step = typeof child.step === 'number' && child.step > 0 ? child.step : 1;
                    const numeric = Number.isFinite(Number(rawVal)) && rawVal !== '' ? Number(rawVal) : min;
                    return (
                      <div key={child.id} className="space-y-1">
                        <div className="flex items-center justify-between text-[13px] font-medium text-[#787774]">
                          <label htmlFor={inputId}>
                            {child.label}
                            {child.required && (
                              <span className="ml-1 text-[#D44C47]" aria-hidden="true">*</span>
                            )}
                          </label>
                          <span className="font-mono text-[12px] text-[#37352F]">
                            {child.prefix ?? ''}{numeric}{child.suffix ?? ''}
                          </span>
                        </div>
                        <input
                          id={inputId}
                          type="range"
                          min={min}
                          max={max}
                          step={step}
                          value={numeric}
                          disabled={disabled}
                          style={{ accentColor }}
                          onChange={(e) =>
                            handleChildChange(rowIndex, child.key, Number(e.target.value))
                          }
                          className="w-full cursor-pointer"
                        />
                        {hasChildError && (
                          <p className="text-[12px] text-[#D44C47]" role="alert">
                            {childError}
                          </p>
                        )}
                      </div>
                    );
                  }

                  return (
                    <div key={child.id} className="space-y-1">
                      <label
                        htmlFor={inputId}
                        className="block text-[13px] font-medium text-[#787774]"
                      >
                        {child.label}
                        {child.required && (
                          <span
                            className="ml-1 text-[#D44C47]"
                            aria-hidden="true"
                          >
                            *
                          </span>
                        )}
                      </label>
                      <input
                        id={inputId}
                        type={inputType}
                        value={strVal}
                        disabled={disabled}
                        placeholder={child.placeholder}
                        onChange={(e) => {
                          if (child.type === 'number') {
                            const nextRaw = e.target.value;
                            const parsed =
                              nextRaw === ''
                                ? ''
                                : Number.isNaN(Number(nextRaw))
                                  ? nextRaw
                                  : Number(nextRaw);
                            handleChildChange(rowIndex, child.key, parsed);
                          } else {
                            handleChildChange(
                              rowIndex,
                              child.key,
                              e.target.value
                            );
                          }
                        }}
                        className={`${INPUT_BASE} h-9 ${inputBorderClass(hasChildError)}`}
                      />
                      {hasChildError && (
                        <p className="text-[12px] text-[#D44C47]" role="alert">
                          {childError}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      <div>
        <button
          type="button"
          disabled={disabled}
          onClick={handleAddRow}
          className="inline-flex items-center gap-1.5 rounded-md border border-[var(--runner-input-border,#DFDFDE)] bg-[var(--runner-input,#FFFFFF)] px-3 py-1.5 text-[13px] font-medium text-[var(--runner-text,#37352F)] transition-colors hover:bg-[var(--runner-hover,#F7F7F5)] disabled:cursor-not-allowed disabled:opacity-60"
        >
          <Plus className="h-3.5 w-3.5" />
          Add item
        </button>
      </div>

      {hint && (
        <p className="mt-1.5 text-[12px] text-[var(--runner-muted,#787774)]">{hint}</p>
      )}

      {error && (
        <p className="text-[13px] text-[#D44C47]" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
