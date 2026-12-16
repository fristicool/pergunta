'use client';

import React, { useState, useRef, useEffect } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Copy,
  Eye,
  Plus,
  Repeat,
  Sigma,
  Trash2,
} from 'lucide-react';
import { normalizeOptions, type Block, type BlockType } from '@/lib/types';
import {
  filterBlockCatalog,
  getCatalogItem,
  REPEATER_CHILD_TYPES,
} from './block-catalog';
import { BlockTypeIcon, SlashCommandMenu } from './SlashCommandMenu';

export interface SelectionState {
  blockId: string;
  childId?: string;
}

interface BlockCardProps {
  block: Block;
  index: number;
  totalBlocks: number;
  selection: SelectionState | null;
  onSelect: (selection: SelectionState) => void;
  onUpdate: (blockId: string, updater: (prev: Block) => Block) => void;
  onConvertBlock: (blockId: string, newType: BlockType) => void;
  onMove: (index: number, direction: -1 | 1) => void;
  onDuplicate: (index: number) => void;
  onDelete: (blockId: string) => void;
  onAddRepeaterChild: (repeaterId: string, childType: BlockType) => void;
  onMoveRepeaterChild: (
    repeaterId: string,
    childIndex: number,
    direction: -1 | 1
  ) => void;
  onDeleteRepeaterChild: (repeaterId: string, childId: string) => void;
}

export function BlockCard({
  block,
  index,
  totalBlocks,
  selection,
  onSelect,
  onUpdate,
  onConvertBlock,
  onMove,
  onDuplicate,
  onDelete,
  onAddRepeaterChild,
  onMoveRepeaterChild,
  onDeleteRepeaterChild,
}: BlockCardProps) {
  const isBlockSelected =
    selection?.blockId === block.id && !selection.childId;
  const hasSelectedChild =
    selection?.blockId === block.id && Boolean(selection.childId);

  // Inline slash command state for heading / paragraph / text blocks
  const supportsInlineSlash =
    block.type === 'heading' ||
    block.type === 'paragraph' ||
    block.type === 'text';

  const [slashDismissed, setSlashDismissed] = useState(false);
  const [slashIndex, setSlashIndex] = useState(0);
  const slashAnchorRef = useRef<HTMLDivElement>(null);

  // Child picker dropdown for repeaters
  const [childPickerOpen, setChildPickerOpen] = useState(false);
  const childPickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!childPickerOpen) return;
    function handleClickOutside(event: MouseEvent) {
      if (
        childPickerRef.current &&
        !childPickerRef.current.contains(event.target as Node)
      ) {
        setChildPickerOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [childPickerOpen]);

  const isSlashActive =
    supportsInlineSlash && !slashDismissed && block.label.startsWith('/');
  const slashQuery = isSlashActive ? block.label.slice(1) : '';
  const slashMatches = isSlashActive ? filterBlockCatalog(slashQuery) : [];

  const handleLabelChange = (nextLabel: string) => {
    if (nextLabel.startsWith('/')) {
      setSlashDismissed(false);
      setSlashIndex(0);
    } else {
      setSlashDismissed(false);
    }
    onUpdate(block.id, (prev) => ({ ...prev, label: nextLabel }));
  };

  const handleSlashKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    if (!isSlashActive) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (slashMatches.length > 0) {
        setSlashIndex((prev) => (prev + 1) % slashMatches.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (slashMatches.length > 0) {
        setSlashIndex(
          (prev) => (prev - 1 + slashMatches.length) % slashMatches.length
        );
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = slashMatches[slashIndex];
      if (target) {
        onConvertBlock(block.id, target.type);
        setSlashDismissed(false);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setSlashDismissed(true);
    }
  };

  const handleSelectSlashType = (type: BlockType) => {
    onConvertBlock(block.id, type);
    setSlashDismissed(false);
  };

  const catalogItem = getCatalogItem(block.type);
  const options = normalizeOptions(block.options);
  const showKeyPill =
    block.type !== 'heading' && block.type !== 'paragraph' && block.key;

  return (
    <div
      data-block-id={block.id}
      data-block-type={block.type}
      onClick={() => onSelect({ blockId: block.id })}
      className={`group relative rounded-xl border px-4 py-3.5 transition-all ${
        isBlockSelected
          ? 'border-[var(--fg-primary)] bg-[var(--bg-page)] shadow-[0_0_0_1px_var(--fg-primary)]'
          : hasSelectedChild
            ? 'border-[var(--border-strong)] bg-[var(--bg-page)]'
            : 'border-transparent hover:border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)]/50'
      }`}
    >
      {/* Floating action toolbar (hover or selected) */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`absolute right-2.5 top-2 z-10 flex items-center gap-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-page)] p-0.5 shadow-sm transition-opacity ${
          isBlockSelected
            ? 'opacity-100'
            : 'pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100'
        }`}
      >
        <button
          type="button"
          title="Move up"
          aria-label="Move block up"
          disabled={index === 0}
          onClick={() => onMove(index, -1)}
          className="rounded-md p-1 text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-muted)] hover:text-[var(--fg-primary)] disabled:opacity-30 disabled:hover:bg-transparent"
        >
          <ArrowUp className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="Move down"
          aria-label="Move block down"
          disabled={index === totalBlocks - 1}
          onClick={() => onMove(index, 1)}
          className="rounded-md p-1 text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-muted)] hover:text-[var(--fg-primary)] disabled:opacity-30 disabled:hover:bg-transparent"
        >
          <ArrowDown className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="Duplicate block"
          aria-label="Duplicate block"
          onClick={() => onDuplicate(index)}
          className="rounded-md p-1 text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-muted)] hover:text-[var(--fg-primary)]"
        >
          <Copy className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="Delete block"
          aria-label="Delete block"
          onClick={() => onDelete(block.id)}
          className="rounded-md p-1 text-[var(--fg-secondary)] transition-colors hover:bg-[var(--danger-bg)] hover:text-[var(--danger)]"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Metadata pills row */}
      <div className="mb-1.5 flex flex-wrap items-center gap-1.5 pr-24">
        <span className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-muted)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--fg-secondary)]">
          <BlockTypeIcon type={block.type} className="h-3 w-3" />
          {catalogItem.shortLabel}
        </span>

        {showKeyPill && (
          <span
            title="Variable key in form.values"
            className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--fg-secondary)]"
          >
            {block.key}
          </span>
        )}

        {block.required && (
          <span className="rounded-md bg-[var(--danger-bg)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--danger)]">
            required
          </span>
        )}

        {block.visibleIf && block.visibleIf.trim().length > 0 && (
          <span
            title={`Visible when: ${block.visibleIf}`}
            className="inline-flex max-w-[260px] items-center gap-1 truncate rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 font-mono text-[10px] text-amber-800"
          >
            <Eye className="h-2.5 w-2.5 shrink-0" />
            <span className="truncate">{block.visibleIf}</span>
          </span>
        )}

        {block.type === 'computed' &&
          block.expression &&
          block.expression.trim().length > 0 && (
            <span
              title={`Computed expression: ${block.expression}`}
              className="inline-flex max-w-[280px] items-center gap-1 truncate rounded-md border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 font-mono text-[10px] text-indigo-800"
            >
              <Sigma className="h-2.5 w-2.5 shrink-0" />
              <span className="truncate">{block.expression}</span>
            </span>
          )}
      </div>

      {/* Block Body Preview */}
      {block.type === 'heading' && (
        <div ref={slashAnchorRef} className="relative">
          <input
            type="text"
            value={block.label}
            onChange={(e) => handleLabelChange(e.target.value)}
            onKeyDown={handleSlashKeyDown}
            placeholder="Heading (or type '/' to insert a block)"
            className="w-full bg-transparent text-xl font-semibold tracking-tight text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)]/60 focus:outline-none"
          />
          {isSlashActive && (
            <div className="relative">
              <SlashCommandMenu
                query={slashQuery}
                activeIndex={Math.min(
                  slashIndex,
                  Math.max(0, slashMatches.length - 1)
                )}
                anchorRef={slashAnchorRef}
                onHoverIndex={setSlashIndex}
                onSelect={handleSelectSlashType}
                onClose={() => setSlashDismissed(true)}
                headerLabel="Turn into block"
              />
            </div>
          )}
        </div>
      )}

      {block.type === 'paragraph' && (
        <div ref={slashAnchorRef} className="relative">
          <textarea
            rows={Math.max(1, Math.min(4, Math.ceil((block.label.length || 1) / 80)))}
            value={block.label}
            onChange={(e) => handleLabelChange(e.target.value)}
            onKeyDown={handleSlashKeyDown}
            placeholder="Write text or {{ values.key }} expressions... (type '/' for blocks)"
            className="w-full resize-none bg-transparent text-sm leading-relaxed text-[var(--fg-secondary)] placeholder:text-[var(--fg-muted)]/60 focus:outline-none"
          />
          {isSlashActive && (
            <div className="relative">
              <SlashCommandMenu
                query={slashQuery}
                activeIndex={Math.min(
                  slashIndex,
                  Math.max(0, slashMatches.length - 1)
                )}
                anchorRef={slashAnchorRef}
                onHoverIndex={setSlashIndex}
                onSelect={handleSelectSlashType}
                onClose={() => setSlashDismissed(true)}
                headerLabel="Turn into block"
              />
            </div>
          )}
        </div>
      )}

      {(block.type === 'text' ||
        block.type === 'number' ||
        block.type === 'email') && (
        <div className="space-y-2">
          <div ref={slashAnchorRef} className="relative">
            <div className="flex items-center gap-1">
              <input
                type="text"
                value={block.label}
                onChange={(e) => handleLabelChange(e.target.value)}
                onKeyDown={handleSlashKeyDown}
                placeholder={
                  block.type === 'text'
                    ? "Field label (or type '/' to switch block)"
                    : 'Field label'
                }
                className="w-full bg-transparent text-sm font-medium text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)]/60 focus:outline-none"
              />
              {block.required && (
                <span className="text-sm font-medium text-[var(--danger)]">
                  *
                </span>
              )}
            </div>
            {isSlashActive && (
              <div className="relative">
                <SlashCommandMenu
                  query={slashQuery}
                  activeIndex={Math.min(
                    slashIndex,
                    Math.max(0, slashMatches.length - 1)
                  )}
                  anchorRef={slashAnchorRef}
                  onHoverIndex={setSlashIndex}
                  onSelect={handleSelectSlashType}
                  onClose={() => setSlashDismissed(true)}
                  headerLabel="Turn into block"
                />
              </div>
            )}
          </div>
          <div className="flex h-9 items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-page)] px-3 text-sm text-[var(--fg-muted)]">
            {block.placeholder ||
              (block.type === 'email'
                ? 'name@example.com'
                : block.type === 'number'
                  ? '0'
                  : 'Short answer text')}
          </div>
        </div>
      )}

      {block.type === 'select' && (
        <div className="space-y-2">
          <div className="flex items-center gap-1">
            <input
              type="text"
              value={block.label}
              onChange={(e) => handleLabelChange(e.target.value)}
              placeholder="Dropdown label"
              className="w-full bg-transparent text-sm font-medium text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)]/60 focus:outline-none"
            />
            {block.required && (
              <span className="text-sm font-medium text-[var(--danger)]">*</span>
            )}
          </div>
          <div className="flex h-9 items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-page)] px-3 text-sm text-[var(--fg-muted)]">
            <span className="truncate">
              {options.length > 0
                ? options.map((o) => o.label).join(' · ')
                : 'No options configured'}
            </span>
            <ChevronDown className="h-4 w-4 shrink-0 text-[var(--fg-muted)]" />
          </div>
        </div>
      )}

      {block.type === 'checkbox' && (
        <div className="flex items-center gap-2.5 pt-0.5">
          <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded border border-[var(--border-strong)] bg-[var(--bg-page)]" />
          <input
            type="text"
            value={block.label}
            onChange={(e) => handleLabelChange(e.target.value)}
            placeholder="Checkbox label"
            className="w-full bg-transparent text-sm font-medium text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)]/60 focus:outline-none"
          />
          {block.required && (
            <span className="text-sm font-medium text-[var(--danger)]">*</span>
          )}
        </div>
      )}

      {block.type === 'computed' && (
        <div className="space-y-2">
          <input
            type="text"
            value={block.label}
            onChange={(e) => handleLabelChange(e.target.value)}
            placeholder="Computed field label"
            className="w-full bg-transparent text-sm font-medium text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)]/60 focus:outline-none"
          />
          <div className="flex items-center justify-between gap-3 rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)] px-3 py-2.5">
            <div className="min-w-0">
              <div className="font-mono text-sm font-medium text-[var(--fg-primary)]">
                {block.placeholder?.trim() ||
                  `= ${block.expression || '0'}`}
              </div>
              <div className="mt-0.5 truncate font-mono text-[11px] text-[var(--fg-muted)]">
                expr: {block.expression || '(not set)'}
              </div>
            </div>
            <span className="shrink-0 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--fg-secondary)]">
              fx
            </span>
          </div>
        </div>
      )}

      {block.type === 'repeater' && (
        <div className="space-y-2.5">
          <div className="flex items-center gap-1">
            <input
              type="text"
              value={block.label}
              onChange={(e) => handleLabelChange(e.target.value)}
              placeholder="Repeater section label"
              className="w-full bg-transparent text-sm font-medium text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)]/60 focus:outline-none"
            />
            {block.required && (
              <span className="text-sm font-medium text-[var(--danger)]">*</span>
            )}
          </div>

          <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)]/70 p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--fg-muted)]">
                <Repeat className="h-3 w-3" />
                Row template ({block.children?.length ?? 0}{' '}
                {(block.children?.length ?? 0) === 1 ? 'field' : 'fields'})
              </span>
            </div>

            {(block.children?.length ?? 0) === 0 ? (
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-page)] px-3 py-3 text-center text-xs text-[var(--fg-muted)]">
                No child fields yet. Add fields that repeat for each row.
              </div>
            ) : (
              <div className="space-y-1.5">
                {(block.children ?? []).map((child, childIdx) => {
                  const isChildSelected =
                    selection?.blockId === block.id &&
                    selection.childId === child.id;
                  const childOptions = normalizeOptions(child.options);

                  return (
                    <div
                      key={child.id}
                      data-child-id={child.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelect({ blockId: block.id, childId: child.id });
                      }}
                      className={`group/child flex items-center justify-between gap-2 rounded-lg border px-3 py-2 transition-all ${
                        isChildSelected
                          ? 'border-[var(--fg-primary)] bg-[var(--bg-page)] shadow-[0_0_0_1px_var(--fg-primary)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-page)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[var(--fg-secondary)]">
                            <BlockTypeIcon
                              type={child.type}
                              className="h-3.5 w-3.5"
                            />
                          </span>
                          <span className="truncate text-sm font-medium text-[var(--fg-primary)]">
                            {child.label || '(Untitled field)'}
                          </span>
                          <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--fg-secondary)]">
                            {child.key}
                          </span>
                          {child.required && (
                            <span className="rounded bg-[var(--danger-bg)] px-1 py-0.5 text-[10px] font-medium text-[var(--danger)]">
                              req
                            </span>
                          )}
                        </div>
                        {child.type === 'select' && childOptions.length > 0 && (
                          <div className="mt-0.5 truncate text-[11px] text-[var(--fg-muted)]">
                            Options: {childOptions.map((o) => o.label).join(', ')}
                          </div>
                        )}
                      </div>

                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="flex shrink-0 items-center gap-0.5 opacity-60 transition-opacity group-hover/child:opacity-100"
                      >
                        <button
                          type="button"
                          title="Move child up"
                          aria-label="Move child field up"
                          disabled={childIdx === 0}
                          onClick={() =>
                            onMoveRepeaterChild(block.id, childIdx, -1)
                          }
                          className="rounded p-1 text-[var(--fg-secondary)] hover:bg-[var(--bg-muted)] disabled:opacity-30"
                        >
                          <ArrowUp className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          title="Move child down"
                          aria-label="Move child field down"
                          disabled={
                            childIdx === (block.children?.length ?? 0) - 1
                          }
                          onClick={() =>
                            onMoveRepeaterChild(block.id, childIdx, 1)
                          }
                          className="rounded p-1 text-[var(--fg-secondary)] hover:bg-[var(--bg-muted)] disabled:opacity-30"
                        >
                          <ArrowDown className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          title="Remove child field"
                          aria-label="Remove child field"
                          onClick={() =>
                            onDeleteRepeaterChild(block.id, child.id)
                          }
                          className="rounded p-1 text-[var(--fg-secondary)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger)]"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* + Add child field button & dropdown */}
            <div
              ref={childPickerRef}
              onClick={(e) => e.stopPropagation()}
              className="relative mt-2.5"
            >
              <button
                type="button"
                onClick={() => setChildPickerOpen((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2.5 py-1.5 text-xs font-medium text-[var(--fg-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)]"
              >
                <Plus className="h-3.5 w-3.5" />
                Add child field
              </button>

              {childPickerOpen && (
                <div className="absolute left-0 top-full z-30 mt-1 w-56 overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--bg-page)] p-1 shadow-lg">
                  {REPEATER_CHILD_TYPES.map((childType) => {
                    const meta = getCatalogItem(childType);
                    return (
                      <button
                        key={childType}
                        type="button"
                        onClick={() => {
                          onAddRepeaterChild(block.id, childType);
                          setChildPickerOpen(false);
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-muted)]"
                      >
                        <BlockTypeIcon
                          type={childType}
                          className="h-3.5 w-3.5 text-[var(--fg-secondary)]"
                        />
                        <span className="font-medium">{meta.label}</span>
                        <span className="ml-auto font-mono text-[10px] text-[var(--fg-muted)]">
                          {childType}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
