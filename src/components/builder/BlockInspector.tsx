'use client';

import React from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Plus,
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
  block: Block;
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
      aria-label="Block settings"
      className="flex h-full w-full flex-col bg-[#FBFBFB]"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[#EBEBEA] px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-[#EBEBEA] bg-white text-[#787774]">
            <BlockTypeIcon type={block.type} className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <div className="truncate text-[13px] font-medium text-[#37352F]">
              {meta.label}
            </div>
            <div className="font-mono text-[10px] text-[#9B9A97]">
              {parentRepeater ? 'repeater child' : block.type}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          title="Close settings"
          aria-label="Close block settings"
          className="rounded-md p-1 text-[#9B9A97] transition-colors hover:bg-[#EBEBEA]/60 hover:text-[#37352F]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Parent breadcrumb if editing repeater child */}
      {parentRepeater && onSelectParent && (
        <div className="border-b border-[#EBEBEA] px-4 py-2">
          <button
            type="button"
            onClick={onSelectParent}
            className="inline-flex items-center gap-1.5 text-[12px] text-[#787774] transition-colors hover:text-[#37352F]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to{' '}
            <span className="font-mono text-[11px] text-[#37352F]">
              {parentRepeater.key}
            </span>
          </button>
        </div>
      )}

      {/* Body fields */}
      <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {/* Variable Key */}
        <div>
          <label
            htmlFor="inspector-key"
            className="block text-[12px] font-medium text-[#37352F]"
          >
            Key
          </label>
          <input
            id="inspector-key"
            type="text"
            value={block.key}
            onChange={(e) =>
              onChange((prev) => ({ ...prev, key: e.target.value }))
            }
            placeholder="e.g. quantity"
            className={`mt-1 h-8 w-full rounded-md border bg-white px-2.5 font-mono text-[12px] text-[#37352F] focus:outline-none ${
              isDuplicateKey
                ? 'border-[#D44C47] focus:border-[#D44C47]'
                : 'border-[#DFDFDE] focus:border-[#37352F]'
            }`}
          />
          {isDuplicateKey ? (
            <p className="mt-1 flex items-center gap-1 text-[11px] text-[#D44C47]">
              <AlertCircle className="h-3 w-3 shrink-0" />
              Duplicate key in this scope
            </p>
          ) : (
            <p className="mt-1 text-[11px] text-[#9B9A97]">
              {parentRepeater
                ? `values.${parentRepeater.key}[i].${block.key || 'key'}`
                : `values.${block.key || 'key'}`}
            </p>
          )}
        </div>

        {/* Label */}
        {block.type !== 'divider' && (
          <div>
            <label
              htmlFor="inspector-label"
              className="block text-[12px] font-medium text-[#37352F]"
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
                className="mt-1 w-full rounded-md border border-[#DFDFDE] bg-white px-2.5 py-1.5 text-[12.5px] leading-relaxed text-[#37352F] focus:border-[#37352F] focus:outline-none"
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
                className="mt-1 h-8 w-full rounded-md border border-[#DFDFDE] bg-white px-2.5 text-[12.5px] text-[#37352F] focus:border-[#37352F] focus:outline-none"
              />
            )}
          </div>
        )}

        {/* Placeholder / Display Format */}
        {meta.supportsPlaceholder && (
          <div>
            <label
              htmlFor="inspector-placeholder"
              className="block text-[12px] font-medium text-[#37352F]"
            >
              {block.type === 'computed' ? 'Display format' : 'Placeholder'}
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
                  ? `€{{ values.${block.key || 'total'} || '0.00' }}`
                  : meta.defaultPlaceholder ?? 'Placeholder...'
              }
              className={`mt-1 h-8 w-full rounded-md border border-[#DFDFDE] bg-white px-2.5 text-[12.5px] text-[#37352F] focus:border-[#37352F] focus:outline-none ${
                block.type === 'computed' ? 'font-mono text-[12px]' : ''
              }`}
            />
          </div>
        )}

        {/* Default Value (hidden & inputs) */}
        {meta.supportsDefaultValue && (
          <div>
            <label
              htmlFor="inspector-default-value"
              className="block text-[12px] font-medium text-[#37352F]"
            >
              Default value
            </label>
            <input
              id="inspector-default-value"
              type="text"
              value={block.defaultValue ?? ''}
              onChange={(e) =>
                onChange((prev) => ({
                  ...prev,
                  defaultValue: e.target.value || undefined,
                }))
              }
              placeholder={
                block.type === 'hidden'
                  ? 'e.g. direct (or pass ?utm_source=...)'
                  : block.type === 'checkbox'
                    ? 'true or false'
                    : block.type === 'rating'
                      ? '1 - 5'
                      : 'Optional initial value'
              }
              className="mt-1 h-8 w-full rounded-md border border-[#DFDFDE] bg-white px-2.5 text-[12.5px] text-[#37352F] placeholder:text-[#9B9A97] focus:border-[#37352F] focus:outline-none"
            />
            {!parentRepeater && (
              <p className="mt-1 text-[11px] text-[#9B9A97]">
                URL param <code className="text-[#787774]">?{block.key || 'key'}=...</code>{' '}
                overrides this automatically.
              </p>
            )}
          </div>
        )}

        {/* Required toggle */}
        {meta.supportsRequired && (
          <div className="flex items-center justify-between py-1">
            <div>
              <div className="text-[12.5px] font-medium text-[#37352F]">
                Required
              </div>
              <div className="text-[11px] text-[#9B9A97]">
                Respondent must answer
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
                block.required ? 'bg-[#191919]' : 'bg-[#DFDFDE]'
              }`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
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
              <label className="text-[12px] font-medium text-[#37352F]">
                Options
              </label>
              <button
                type="button"
                onClick={handleAddOption}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-[#787774] transition-colors hover:bg-[#EBEBEA]/60 hover:text-[#37352F]"
              >
                <Plus className="h-3 w-3" />
                Add
              </button>
            </div>

            <div className="mt-1.5 space-y-1.5">
              {normalizedOpts.length === 0 ? (
                <div className="rounded-md border border-dashed border-[#DFDFDE] px-3 py-2.5 text-center text-[11px] text-[#9B9A97]">
                  No options yet
                </div>
              ) : (
                normalizedOpts.map((opt, idx) => (
                  <div key={idx} className="flex items-center gap-1">
                    <input
                      type="text"
                      value={opt.label}
                      onChange={(e) => handleUpdateOption(idx, e.target.value)}
                      placeholder={`Option ${idx + 1}`}
                      aria-label={`Option ${idx + 1}`}
                      className="h-7 flex-1 rounded-md border border-[#DFDFDE] bg-white px-2 text-[12px] text-[#37352F] focus:border-[#37352F] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => handleRemoveOption(idx)}
                      title="Remove option"
                      aria-label={`Remove option ${idx + 1}`}
                      className="rounded p-1 text-[#9B9A97] transition-colors hover:bg-[#FDF2F2] hover:text-[#D44C47]"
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
              className="block text-[12px] font-medium text-[#37352F]"
            >
              Expression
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
              className="mt-1 w-full rounded-md border border-[#DFDFDE] bg-white px-2.5 py-2 font-mono text-[12px] text-[#37352F] focus:border-[#37352F] focus:outline-none"
            />
            <p className="mt-1 text-[11px] text-[#9B9A97]">
              Evaluated reactively against <code>values</code>.
            </p>
          </div>
        )}

        {/* Conditional Visibility (visibleIf) */}
        <div>
          <label
            htmlFor="inspector-visible-if"
            className="block text-[12px] font-medium text-[#37352F]"
          >
            Conditional visibility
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
            className="mt-1 h-8 w-full rounded-md border border-[#DFDFDE] bg-white px-2.5 font-mono text-[12px] text-[#37352F] placeholder:text-[#9B9A97] focus:border-[#37352F] focus:outline-none"
          />
          <p className="mt-1 text-[11px] text-[#9B9A97]">
            JS expression — shown when truthy.
          </p>
        </div>
      </div>

      {/* Footer Delete */}
      <div className="border-t border-[#EBEBEA] p-3">
        <button
          type="button"
          onClick={onDelete}
          className="flex w-full items-center justify-center gap-1.5 rounded-md border border-[#EBEBEA] bg-white px-3 py-1.5 text-[12px] font-medium text-[#D44C47] transition-colors hover:border-[#F5C2C2] hover:bg-[#FDF2F2]"
        >
          <Trash2 className="h-3.5 w-3.5" />
          {parentRepeater ? 'Remove child field' : 'Delete block'}
        </button>
      </div>
    </aside>
  );
}
