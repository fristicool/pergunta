'use client';

import React, { useEffect, useRef } from 'react';
import {
  AlignJustify,
  AlignLeft,
  Calculator,
  Calendar,
  CheckSquare,
  ChevronDownCircle,
  CircleDot,
  CreditCard,
  EyeOff,
  FileText,
  Gauge,
  Globe,
  Hash,
  Heading,
  Image as ImageIcon,
  Layers,
  Lightbulb,
  ListChecks,
  Mail,
  Minus,
  Paperclip,
  PenTool,
  Repeat,
  Scissors,
  Search,
  SlidersHorizontal,
  Star,
  Type,
} from 'lucide-react';
import type { BlockType } from '@/lib/types';
import {
  BLOCK_CATEGORY_ORDER,
  filterBlockCatalog,
  type BlockCatalogItem,
  type BlockCategory,
} from './block-catalog';

export function BlockTypeIcon({
  type,
  className = 'h-4 w-4',
}: {
  type: BlockType;
  className?: string;
}) {
  switch (type) {
    case 'text':
      return <Type className={className} />;
    case 'textarea':
      return <AlignJustify className={className} />;
    case 'number':
      return <Hash className={className} />;
    case 'email':
      return <Mail className={className} />;
    case 'date':
      return <Calendar className={className} />;
    case 'file':
      return <Paperclip className={className} />;
    case 'signature':
      return <PenTool className={className} />;
    case 'radio':
      return <CircleDot className={className} />;
    case 'multiselect':
      return <ListChecks className={className} />;
    case 'select':
      return <ChevronDownCircle className={className} />;
    case 'combobox':
      return <Search className={className} />;
    case 'checkbox':
      return <CheckSquare className={className} />;
    case 'rating':
      return <Star className={className} />;
    case 'scale':
      return <Gauge className={className} />;
    case 'slider':
      return <SlidersHorizontal className={className} />;
    case 'heading':
      return <Heading className={className} />;
    case 'paragraph':
      return <AlignLeft className={className} />;
    case 'callout':
      return <Lightbulb className={className} />;
    case 'divider':
      return <Minus className={className} />;
    case 'page_break':
      return <Scissors className={className} />;
    case 'section':
      return <Layers className={className} />;
    case 'markdown':
      return <FileText className={className} />;
    case 'image':
      return <ImageIcon className={className} />;
    case 'embed':
      return <Globe className={className} />;
    case 'repeater':
      return <Repeat className={className} />;
    case 'computed':
      return <Calculator className={className} />;
    case 'payment':
      return <CreditCard className={className} />;
    case 'hidden':
      return <EyeOff className={className} />;
  }
}

interface SlashCommandMenuProps {
  query: string;
  activeIndex: number;
  allowedTypes?: BlockType[];
  anchorRef?: React.RefObject<HTMLElement | null>;
  onHoverIndex: (index: number) => void;
  onSelect: (type: BlockType) => void;
  onClose: () => void;
  headerLabel?: string;
  showSearchInput?: boolean;
  onQueryChange?: (next: string) => void;
}

export function SlashCommandMenu({
  query,
  activeIndex,
  allowedTypes,
  anchorRef,
  onHoverIndex,
  onSelect,
  onClose,
  headerLabel = 'Insert block',
  showSearchInput = false,
  onQueryChange,
}: SlashCommandMenuProps) {
  const items = filterBlockCatalog(query, allowedTypes);
  const listRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (showSearchInput) {
      searchRef.current?.focus();
    }
  }, [showSearchInput]);

  useEffect(() => {
    const activeEl = listRef.current?.querySelector<HTMLButtonElement>(
      `[data-slash-index="${activeIndex}"]`
    );
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      const target = event.target as Node;
      if (menuRef.current?.contains(target)) return;
      if (anchorRef?.current?.contains(target)) return;
      onClose();
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [onClose, anchorRef]);

  const grouped = groupByCategory(items);
  let flatIdx = -1;

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (items.length > 0) {
        onHoverIndex((activeIndex + 1) % items.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (items.length > 0) {
        onHoverIndex((activeIndex - 1 + items.length) % items.length);
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = items[activeIndex];
      if (target) {
        onSelect(target.type);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  return (
    <div
      ref={menuRef}
      role="listbox"
      aria-label="Slash command block menu"
      className="z-40 mt-1.5 w-[320px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-lg border border-[var(--border-input)] bg-[var(--surface-canvas)] shadow-[0_8px_24px_rgba(15,15,15,0.12),0_1px_3px_rgba(15,15,15,0.06)]"
    >
      {showSearchInput && onQueryChange ? (
        <div className="border-b border-[var(--border-hairline)] px-2.5 py-2">
          <input
            ref={searchRef}
            type="text"
            value={query}
            onChange={(e) => {
              onQueryChange(e.target.value);
              onHoverIndex(0);
            }}
            onKeyDown={handleSearchKeyDown}
            placeholder="Filter blocks..."
            aria-label="Filter blocks"
            className="w-full bg-transparent text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none"
          />
        </div>
      ) : (
        <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-3 py-1.5">
          <span className="text-[11px] font-medium text-[var(--text-tertiary)]">
            {headerLabel}
          </span>
          {query ? (
            <span className="font-mono text-[11px] text-[var(--text-secondary)]">
              /{query}
            </span>
          ) : (
            <span className="text-[11px] text-[var(--text-tertiary)]">↑↓ · ↵</span>
          )}
        </div>
      )}

      <div ref={listRef} className="max-h-80 overflow-y-auto p-1">
        {items.length === 0 ? (
          <div className="px-3 py-5 text-center text-[12px] text-[var(--text-tertiary)]">
            No block matches <span className="font-mono">/{query}</span>
          </div>
        ) : (
          grouped.map(([category, groupItems]) => (
            <div key={category} className="mb-1.5 last:mb-0">
              <div className="px-2 pb-1 pt-1.5 text-[10px] font-medium uppercase tracking-[0.06em] text-[var(--text-tertiary)]">
                {category}
              </div>
              {groupItems.map((item) => {
                flatIdx += 1;
                const currentIdx = flatIdx;
                const isActive = currentIdx === activeIndex;

                return (
                  <button
                    key={item.type}
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    data-slash-index={currentIdx}
                    data-block-type={item.type}
                    onMouseEnter={() => onHoverIndex(currentIdx)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      onSelect(item.type);
                    }}
                    className={`flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors ${
                      isActive
                        ? 'bg-[var(--surface-hover)] text-[var(--text-primary)]'
                        : 'text-[var(--text-primary)] hover:bg-[var(--surface-hover)]'
                    }`}
                  >
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-[var(--text-secondary)]">
                      <BlockTypeIcon type={item.type} className="h-3.5 w-3.5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-medium leading-tight text-[var(--text-primary)]">
                          {item.label}
                        </span>
                        <span className="font-mono text-[10px] text-[var(--text-tertiary)]">
                          /{item.type}
                        </span>
                      </span>
                      <span className="block truncate text-[11px] text-[var(--text-tertiary)]">
                        {item.description}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function groupByCategory(
  items: BlockCatalogItem[]
): [BlockCategory, BlockCatalogItem[]][] {
  const result: [BlockCategory, BlockCatalogItem[]][] = [];
  for (const cat of BLOCK_CATEGORY_ORDER) {
    const group = items.filter((item) => item.category === cat);
    if (group.length > 0) {
      result.push([cat, group]);
    }
  }
  return result;
}
