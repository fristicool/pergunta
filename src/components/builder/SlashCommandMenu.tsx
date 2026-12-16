'use client';

import React, { useEffect, useRef } from 'react';
import {
  AlignLeft,
  Calculator,
  CheckSquare,
  ChevronDownCircle,
  Hash,
  Heading,
  Mail,
  Repeat,
  Type,
} from 'lucide-react';
import type { BlockType } from '@/lib/types';
import { filterBlockCatalog, type BlockCatalogItem } from './block-catalog';

export function BlockTypeIcon({
  type,
  className = 'h-4 w-4',
}: {
  type: BlockType;
  className?: string;
}) {
  switch (type) {
    case 'heading':
      return <Heading className={className} />;
    case 'paragraph':
      return <AlignLeft className={className} />;
    case 'text':
      return <Type className={className} />;
    case 'number':
      return <Hash className={className} />;
    case 'email':
      return <Mail className={className} />;
    case 'select':
      return <ChevronDownCircle className={className} />;
    case 'checkbox':
      return <CheckSquare className={className} />;
    case 'repeater':
      return <Repeat className={className} />;
    case 'computed':
      return <Calculator className={className} />;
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
}: SlashCommandMenuProps) {
  const items = filterBlockCatalog(query, allowedTypes);
  const listRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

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

  return (
    <div
      ref={menuRef}
      role="listbox"
      aria-label="Slash command block menu"
      className="z-40 mt-1.5 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--bg-page)] shadow-lg"
    >
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-1.5">
        <span className="text-[11px] font-medium uppercase tracking-wider text-[var(--fg-muted)]">
          {headerLabel}
        </span>
        {query ? (
          <span className="rounded bg-[var(--bg-muted)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--fg-secondary)]">
            /{query}
          </span>
        ) : (
          <span className="text-[11px] text-[var(--fg-muted)]">
            ↑↓ navigate · ↵ insert
          </span>
        )}
      </div>

      <div ref={listRef} className="max-h-72 overflow-y-auto p-1.5">
        {items.length === 0 ? (
          <div className="px-3 py-5 text-center text-xs text-[var(--fg-muted)]">
            No block matches <span className="font-mono">/{query}</span>
          </div>
        ) : (
          grouped.map(([category, groupItems]) => (
            <div key={category} className="mb-1 last:mb-0">
              <div className="px-2 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--fg-muted)]">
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
                    className={`flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors ${
                      isActive
                        ? 'bg-[var(--bg-muted)] text-[var(--fg-primary)]'
                        : 'text-[var(--fg-primary)] hover:bg-[var(--bg-subtle)]'
                    }`}
                  >
                    <span
                      className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border ${
                        isActive
                          ? 'border-[var(--border-strong)] bg-[var(--bg-page)] text-[var(--fg-primary)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--fg-secondary)]'
                      }`}
                    >
                      <BlockTypeIcon type={item.type} className="h-3.5 w-3.5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium leading-tight">
                          {item.label}
                        </span>
                        <span className="font-mono text-[10px] text-[var(--fg-muted)]">
                          /{item.type}
                        </span>
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-[var(--fg-muted)]">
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
): [BlockCatalogItem['category'], BlockCatalogItem[]][] {
  const order: BlockCatalogItem['category'][] = ['Layout', 'Input', 'Logic'];
  const result: [BlockCatalogItem['category'], BlockCatalogItem[]][] = [];
  for (const cat of order) {
    const group = items.filter((item) => item.category === cat);
    if (group.length > 0) {
      result.push([cat, group]);
    }
  }
  return result;
}
