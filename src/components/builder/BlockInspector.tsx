'use client';

import React from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Plus,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import {
  normalizeOptions,
  type Block,
  type SelectOption,
} from '@/lib/types';
import { getCatalogItem } from './block-catalog';
import { BlockTypeIcon } from './SlashCommandMenu';

interface BlockInspectorProps {
  block: Block | null;
  parentRepeater: Block | null;
  siblingKeys: string[];
  onChange: (updater: (prev: Block) => Block) => void;
  onDelete: () => void;
  onSelectParent?: () => void;
  onClose: () => void;
}

export function BlockInspector({
  block,
  parentRepeater,
  siblingKeys,
  onChange,
  onDelete,
  onSelectParent,
  onClose,
}: BlockInspectorProps) {
  if (!block) {
    return (
      <aside className="flex h-full w-full flex-col items-center justify-center px-6 text-center">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--fg-muted)]">
          <SlidersHorizontal className="h-4 w-4" />
        </div>
        <p className="mt-3 text-sm font-medium text-[var(--fg-primary)]">
          Block Inspector
        </p>
        <p className="mt-1 text-xs leading-relaxed text-[var(--fg-muted)]">
          Select any block or repeater child on the canvas to configure its
          variable key, validation, visibility rules, or computed expression.
        </p>
      </aside>
    );
  }

  const meta = getCatalogItem(block.type);
  const isDuplicateKey =
    block.key.trim().length > 0 && siblingKeys.includes(block.key.trim());
  const normalizedOpts = normalizeOptions(block.options);

  const handleUpdateOption = (idx: number, nextText: string) => {
    onChange((prev) => {
      const current = [...(prev.options ?? [])];
      const existing = current[idx];
      if (typeof existing === 'object' && existing !== null) {
        current[idx] = { label: nextText, value: nextText };
      } else {
        current[idx] = nextText;
      }
      return { ...prev, options: current };
    });
  };

  const handleAddOption = () => {
    onChange((prev) => {
      const current: SelectOption[] = [...(prev.options ?? [])];
      current.push(`Option ${current.length + 1}`);
      return { ...prev, options: current };
    });
  };

  const handleRemoveOption = (idx: number) => {
    onChange((prev) => {
      const current = [...(prev.options ?? [])];
      current.splice(idx, 1);
      return { ...prev, options: current };
    });
  };

  return (
    <aside
      aria-label="Block inspector"
      className="flex h-full w-full flex-col bg-[var(--bg-page)]"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--fg-secondary)]">
            <BlockTypeIcon type={block.type} className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-[var(--fg-primary)]">
              {meta.label}
            </div>
            <div className="font-mono text-[10px] text-[var(--fg-muted)]">
              {parentRepeater ? 'repeater child' : `type: ${block.type}`}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          title="Close inspector"
          aria-label="Close inspector"
          className="rounded-md p-1 text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-muted)] hover:text-[var(--fg-primary)]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Parent breadcrumb if editing repeater child */}
      {parentRepeater && onSelectParent && (
        <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-4 py-2">
          <button
            type="button"
            onClick={onSelectParent}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--fg-secondary)] transition-colors hover:text-[var(--fg-primary)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to repeater{' '}
            <span className="rounded bg-[var(--bg-muted)] px-1.5 py-0.5 font-mono text-[11px]">
              {parentRepeater.key}
            </span>
          </button>
        </div>
      )}

      {/* Body fields */}
      <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4">
        {/* Key */}
        <div>
          <label
            htmlFor="inspector-key"
            className="block text-xs font-medium text-[var(--fg-secondary)]"
          >
            Variable Key
          </label>
          <input
            id="inspector-key"
            type="text"
            value={block.key}
            onChange={(e) =>
              onChange((prev) => ({ ...prev, key: e.target.value }))
            }
            placeholder="e.g. quantity"
            className={`mt-1.5 w-full rounded-lg border bg-[var(--bg-page)] px-2.5 py-1.5 font-mono text-xs text-[var(--fg-primary)] focus:outline-none ${
              isDuplicateKey
                ? 'border-[var(--danger)] focus:border-[var(--danger)]'
                : 'border-[var(--border-subtle)] focus:border-[var(--fg-primary)]'
            }`}
          />
          {isDuplicateKey ? (
            <p className="mt-1 flex items-center gap-1 text-[11px] text-[var(--danger)]">
              <AlertCircle className="h-3 w-3 shrink-0" />
              Duplicate key in this scope.
            </p>
          ) : (
            <p className="mt-1 text-[11px] text-[var(--fg-muted)]">
              {parentRepeater ? (
                <>
                  Accessed in scripts as{' '}
                  <code className="rounded bg-[var(--bg-subtle)] px-1">
                    values.{parentRepeater.key}[i].{block.key || 'key'}
                  </code>
                </>
              ) : (
                <>
                  Accessed in scripts as{' '}
                  <code className="rounded bg-[var(--bg-subtle)] px-1">
                    values.{block.key || 'key'}
                  </code>
                </>
              )}
            </p>
          )}
        </div>

        {/* Label */}
        <div>
          <label
            htmlFor="inspector-label"
            className="block text-xs font-medium text-[var(--fg-secondary)]"
          >
            Label
          </label>
          {block.type === 'paragraph' ? (
            <textarea
              id="inspector-label"
              rows={3}
              value={block.label}
              onChange={(e) =>
                onChange((prev) => ({ ...prev, label: e.target.value }))
              }
              placeholder="Paragraph text..."
              className="mt-1.5 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2.5 py-1.5 text-xs leading-relaxed text-[var(--fg-primary)] focus:border-[var(--fg-primary)] focus:outline-none"
            />
          ) : (
            <input
              id="inspector-label"
              type="text"
              value={block.label}
              onChange={(e) =>
                onChange((prev) => ({ ...prev, label: e.target.value }))
              }
              placeholder="Field label"
              className="mt-1.5 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2.5 py-1.5 text-xs text-[var(--fg-primary)] focus:border-[var(--fg-primary)] focus:outline-none"
            />
          )}
          <p className="mt-1 text-[11px] text-[var(--fg-muted)]">
            Supports inline interpolation like{' '}
            <code className="rounded bg-[var(--bg-subtle)] px-1">
              {'{{ values.name }}'}
            </code>
          </p>
        </div>

        {/* Placeholder / Display Template */}
        {meta.supportsPlaceholder && (
          <div>
            <label
              htmlFor="inspector-placeholder"
              className="block text-xs font-medium text-[var(--fg-secondary)]"
            >
              {block.type === 'computed'
                ? 'Display Format (optional)'
                : 'Placeholder'}
            </label>
            <input
              id="inspector-placeholder"
              type="text"
              value={block.placeholder ?? ''}
              onChange={(e) =>
                onChange((prev) => ({
                  ...prev,
                  placeholder: e.target.value || undefined,
                }))
              }
              placeholder={
                block.type === 'computed'
                  ? `e.g. €{{ values.${block.key || 'total'} || '0.00' }}`
                  : meta.defaultPlaceholder ?? 'Placeholder text...'
              }
              className={`mt-1.5 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2.5 py-1.5 text-xs text-[var(--fg-primary)] focus:border-[var(--fg-primary)] focus:outline-none ${
                block.type === 'computed' ? 'font-mono' : ''
              }`}
            />
            {block.type === 'computed' && (
              <p className="mt-1 text-[11px] text-[var(--fg-muted)]">
                Optional template with{' '}
                <code className="rounded bg-[var(--bg-subtle)] px-1">
                  {'{{ ... }}'}
                </code>{' '}
                to format the readout (e.g. currency symbol).
              </p>
            )}
          </div>
        )}

        {/* Required toggle */}
        {meta.supportsRequired && (
          <div className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 px-3 py-2.5">
            <div>
              <div className="text-xs font-medium text-[var(--fg-primary)]">
                Required field
              </div>
              <div className="text-[11px] text-[var(--fg-muted)]">
                Must be filled before submitting
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(block.required)}
              aria-label="Required field"
              onClick={() =>
                onChange((prev) => ({
                  ...prev,
                  required: !prev.required,
                }))
              }
              className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                block.required
                  ? 'bg-[var(--fg-primary)]'
                  : 'bg-[var(--border-strong)]'
              }`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                  block.required ? 'translate-x-4.5' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        )}

        {/* Options list (for select) */}
        {block.type === 'select' && (
          <div>
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-[var(--fg-secondary)]">
                Options
              </label>
              <button
                type="button"
                onClick={handleAddOption}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-muted)] hover:text-[var(--fg-primary)]"
              >
                <Plus className="h-3 w-3" />
                Add option
              </button>
            </div>

            <div className="mt-1.5 space-y-1.5">
              {normalizedOpts.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[var(--border-subtle)] px-3 py-3 text-center text-xs text-[var(--fg-muted)]">
                  No options yet.
                </div>
              ) : (
                normalizedOpts.map((opt, idx) => (
                  <div key={idx} className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={opt.label}
                      onChange={(e) => handleUpdateOption(idx, e.target.value)}
                      placeholder={`Option ${idx + 1}`}
                      aria-label={`Option ${idx + 1}`}
                      className="flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2.5 py-1.5 text-xs text-[var(--fg-primary)] focus:border-[var(--fg-primary)] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => handleRemoveOption(idx)}
                      title="Remove option"
                      aria-label={`Remove option ${idx + 1}`}
                      className="rounded-md p-1.5 text-[var(--fg-muted)] transition-colors hover:bg-[var(--danger-bg)] hover:text-[var(--danger)]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* Computed Expression */}
        {block.type === 'computed' && (
          <div>
            <label
              htmlFor="inspector-expression"
              className="block text-xs font-medium text-[var(--fg-secondary)]"
            >
              Computed Expression
            </label>
            <textarea
              id="inspector-expression"
              rows={3}
              value={block.expression ?? ''}
              onChange={(e) =>
                onChange((prev) => ({
                  ...prev,
                  expression: e.target.value,
                }))
              }
              placeholder="(values.quantity || 0) * 25"
              className="mt-1.5 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-2 font-mono text-xs text-[var(--fg-primary)] focus:border-[var(--fg-primary)] focus:bg-[var(--bg-page)] focus:outline-none"
            />
            <p className="mt-1 text-[11px] leading-relaxed text-[var(--fg-muted)]">
              JS expression evaluated reactively against{' '}
              <code className="rounded bg-[var(--bg-subtle)] px-1">values</code>
              , e.g.{' '}
              <code className="rounded bg-[var(--bg-subtle)] px-1">
                (values.quantity || 0) * 25
              </code>
              .
            </p>
          </div>
        )}

        {/* Conditional Visibility (visibleIf) */}
        <div>
          <label
            htmlFor="inspector-visible-if"
            className="block text-xs font-medium text-[var(--fg-secondary)]"
          >
            Conditional Visibility (visibleIf)
          </label>
          <input
            id="inspector-visible-if"
            type="text"
            value={block.visibleIf ?? ''}
            onChange={(e) =>
              onChange((prev) => ({
                ...prev,
                visibleIf: e.target.value || undefined,
              }))
            }
            placeholder="values.needInvoice === true"
            className="mt-1.5 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-1.5 font-mono text-xs text-[var(--fg-primary)] focus:border-[var(--fg-primary)] focus:bg-[var(--bg-page)] focus:outline-none"
          />
          <p className="mt-1 text-[11px] leading-relaxed text-[var(--fg-muted)]">
            Leave blank to always show. Otherwise renders when truthy, e.g.{' '}
            <code className="rounded bg-[var(--bg-subtle)] px-1">
              values.quantity &gt; 5
            </code>{' '}
            or{' '}
            <code className="rounded bg-[var(--bg-subtle)] px-1">
              values.needInvoice === true
            </code>
            .
          </p>
        </div>
      </div>

      {/* Footer Delete */}
      <div className="border-t border-[var(--border-subtle)] p-3">
        <button
          type="button"
          onClick={onDelete}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs font-medium text-[var(--danger)] transition-colors hover:bg-red-100/70"
        >
          <Trash2 className="h-3.5 w-3.5" />
          {parentRepeater ? 'Remove child field' : 'Delete block'}
        </button>
      </div>
    </aside>
  );
}
