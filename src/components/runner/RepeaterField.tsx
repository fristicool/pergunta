'use client';

import { Plus, Trash2 } from 'lucide-react';
import { normalizeOptions, type Block } from '@/lib/types';

export function createDefaultRepeaterRow(
  children: Block[] = []
): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  for (const child of children) {
    if (!child.key) continue;
    switch (child.type) {
      case 'checkbox':
        row[child.key] = false;
        break;
      case 'select': {
        const opts = normalizeOptions(child.options);
        row[child.key] = opts.length > 0 ? opts[0].value : '';
        break;
      }
      case 'repeater':
        row[child.key] = [];
        break;
      case 'heading':
      case 'paragraph':
      case 'computed':
        break;
      default:
        row[child.key] = '';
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
  onChangeRows: (
    nextRows: Record<string, unknown>[],
    clearedErrorKeys?: string[]
  ) => void;
}

export function RepeaterField({
  block,
  label,
  rows,
  error,
  errors,
  onChangeRows,
}: RepeaterFieldProps) {
  const children = block.children ?? [];

  const handleAddRow = () => {
    const nextRow = createDefaultRepeaterRow(children);
    onChangeRows([...rows, nextRow], [block.key]);
  };

  const handleRemoveRow = (rowIndex: number) => {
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
    const nextRows = rows.map((row, idx) =>
      idx === rowIndex ? { ...row, [childKey]: childValue } : row
    );
    onChangeRows(nextRows, [block.key, `${block.key}.${rowIndex}.${childKey}`]);
  };

  return (
    <div className="space-y-3" data-block-key={block.key}>
      <div className="flex items-baseline justify-between gap-2">
        <label className="block text-[15px] font-medium text-[var(--fg-primary)]">
          {label}
          {block.required && (
            <span className="ml-1 text-[var(--danger)]" aria-hidden="true">
              *
            </span>
          )}
        </label>
        <span className="text-xs text-[var(--fg-muted)] tabular-nums">
          {rows.length} {rows.length === 1 ? 'item' : 'items'}
        </span>
      </div>

      {rows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)] px-4 py-6 text-center text-sm text-[var(--fg-muted)]">
          No items yet. Add your first item below.
        </div>
      ) : (
        <div className="space-y-3">
          {rows.map((row, rowIndex) => (
            <div
              key={`${block.id}-row-${rowIndex}`}
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 p-4 transition-colors hover:border-[var(--border-strong)]"
            >
              <div className="mb-3 flex items-center justify-between border-b border-[var(--border-subtle)] pb-2.5">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium tracking-wide text-[var(--fg-secondary)] tabular-nums">
                  <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-md bg-[var(--bg-page)] px-1.5 font-mono text-[11px] font-semibold text-[var(--fg-primary)] ring-1 ring-[var(--border-subtle)]">
                    #{rowIndex + 1}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => handleRemoveRow(rowIndex)}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[var(--fg-muted)] transition-colors hover:bg-[var(--danger-bg)] hover:text-[var(--danger)]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Remove
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                {children.map((child) => {
                  const childErrorKey = `${block.key}.${rowIndex}.${child.key}`;
                  const childError = errors[childErrorKey];
                  const rawVal = row[child.key];
                  const inputId = `${block.id}-${rowIndex}-${child.id}`;

                  if (child.type === 'checkbox') {
                    const checked = Boolean(rawVal);
                    return (
                      <div
                        key={child.id}
                        className="sm:col-span-2 flex flex-col gap-1 pt-1"
                      >
                        <label
                          htmlFor={inputId}
                          className="inline-flex cursor-pointer items-center gap-2.5 text-sm text-[var(--fg-primary)] select-none"
                        >
                          <input
                            id={inputId}
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              handleChildChange(
                                rowIndex,
                                child.key,
                                e.target.checked
                              )
                            }
                            className="h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--accent)]"
                          />
                          <span>
                            {child.label}
                            {child.required && (
                              <span
                                className="ml-1 text-[var(--danger)]"
                                aria-hidden="true"
                              >
                                *
                              </span>
                            )}
                          </span>
                        </label>
                        {childError && (
                          <p className="text-xs text-[var(--danger)]">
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
                      <div key={child.id} className="space-y-1.5">
                        <label
                          htmlFor={inputId}
                          className="block text-xs font-medium text-[var(--fg-secondary)]"
                        >
                          {child.label}
                          {child.required && (
                            <span
                              className="ml-1 text-[var(--danger)]"
                              aria-hidden="true"
                            >
                              *
                            </span>
                          )}
                        </label>
                        <select
                          id={inputId}
                          value={selectVal}
                          onChange={(e) =>
                            handleChildChange(
                              rowIndex,
                              child.key,
                              e.target.value
                            )
                          }
                          className={`w-full rounded-lg border bg-[var(--bg-page)] px-3 py-2 text-sm text-[var(--fg-primary)] outline-none transition-colors focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/10 ${
                            childError
                              ? 'border-[var(--danger)]'
                              : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                          }`}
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
                        {childError && (
                          <p className="text-xs text-[var(--danger)]">
                            {childError}
                          </p>
                        )}
                      </div>
                    );
                  }

                  const inputType =
                    child.type === 'number'
                      ? 'number'
                      : child.type === 'email'
                        ? 'email'
                        : 'text';
                  const strVal =
                    rawVal === undefined || rawVal === null
                      ? ''
                      : String(rawVal);

                  return (
                    <div key={child.id} className="space-y-1.5">
                      <label
                        htmlFor={inputId}
                        className="block text-xs font-medium text-[var(--fg-secondary)]"
                      >
                        {child.label}
                        {child.required && (
                          <span
                            className="ml-1 text-[var(--danger)]"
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
                        className={`w-full rounded-lg border bg-[var(--bg-page)] px-3 py-2 text-sm text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)] outline-none transition-colors focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/10 ${
                          childError
                            ? 'border-[var(--danger)]'
                            : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                        }`}
                      />
                      {childError && (
                        <p className="text-xs text-[var(--danger)]">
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

      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={handleAddRow}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-page)] px-3 py-1.5 text-sm font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)]"
        >
          <Plus className="h-4 w-4" />
          Add item
        </button>
      </div>

      {error && (
        <p className="text-sm text-[var(--danger)]" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
