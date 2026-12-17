'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Calendar,
  ChevronDown,
  Copy,
  EyeOff,
  GripVertical,
  Plus,
  Settings,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  normalizeOptions,
  type Block,
  type BlockType,
  type SelectOption,
} from '@/lib/types';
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
  isInspectorOpen: boolean;
  selection: SelectionState | null;
  isDragging: boolean;
  dropIndicator: 'before' | 'after' | null;
  onSelectForFocus: (selection: SelectionState) => void;
  onToggleSettings: (selection: SelectionState) => void;
  onOpenChildSettings: (repeaterId: string, childId: string) => void;
  onJumpToCode?: (block: Block) => void;
  onUpdate: (blockId: string, updater: (prev: Block) => Block) => void;
  onUpdateRepeaterChild: (
    repeaterId: string,
    childId: string,
    updater: (prev: Block) => Block
  ) => void;
  onInsertBelow: (index: number, type: BlockType) => void;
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
  onDragStart: (index: number) => void;
  onDragOver: (index: number, position: 'before' | 'after') => void;
  onDrop: (index: number, position: 'before' | 'after') => void;
  onDragEnd: () => void;
}

export function BlockCard({
  block,
  index,
  totalBlocks,
  isInspectorOpen,
  selection,
  isDragging,
  dropIndicator,
  onSelectForFocus,
  onToggleSettings,
  onOpenChildSettings,
  onJumpToCode,
  onUpdate,
  onUpdateRepeaterChild,
  onInsertBelow,
  onConvertBlock,
  onMove,
  onDuplicate,
  onDelete,
  onAddRepeaterChild,
  onMoveRepeaterChild,
  onDeleteRepeaterChild,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: BlockCardProps) {
  const rowRef = useRef<HTMLDivElement>(null);
  const isSettingsActive =
    isInspectorOpen && selection?.blockId === block.id && !selection.childId;

  // Inline slash command (typing '/' in empty heading/paragraph/text)
  const supportsInlineSlash =
    block.type === 'heading' ||
    block.type === 'paragraph' ||
    block.type === 'text';

  const [slashDismissed, setSlashDismissed] = useState(false);
  const [slashIndex, setSlashIndex] = useState(0);
  const slashAnchorRef = useRef<HTMLDivElement>(null);

  // Gutter '+' insert-below menu
  const [insertMenuOpen, setInsertMenuOpen] = useState(false);
  const [insertQuery, setInsertQuery] = useState('');
  const [insertActiveIndex, setInsertActiveIndex] = useState(0);
  const insertAnchorRef = useRef<HTMLButtonElement>(null);

  // Gutter '⋮⋮' action menu
  const [gripMenuOpen, setGripMenuOpen] = useState(false);
  const gripMenuRef = useRef<HTMLDivElement>(null);

  // Repeater child picker
  const [childPickerOpen, setChildPickerOpen] = useState(false);
  const childPickerRef = useRef<HTMLDivElement>(null);

  // Rating hover preview
  const [hoverStar, setHoverStar] = useState<number>(0);

  useEffect(() => {
    if (!gripMenuOpen) return;
    function handleOutside(event: MouseEvent) {
      if (
        gripMenuRef.current &&
        !gripMenuRef.current.contains(event.target as Node)
      ) {
        setGripMenuOpen(false);
      }
    }
    function handleEsc(event: KeyboardEvent) {
      if (event.key === 'Escape') setGripMenuOpen(false);
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [gripMenuOpen]);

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

  // Inline select option helpers
  const options = normalizeOptions(block.options);
  const handleInlineUpdateOption = (optIdx: number, nextText: string) => {
    onUpdate(block.id, (prev) => {
      const current = [...(prev.options ?? [])];
      const existing = current[optIdx];
      if (typeof existing === 'object' && existing !== null) {
        current[optIdx] = { label: nextText, value: nextText };
      } else {
        current[optIdx] = nextText;
      }
      return { ...prev, options: current };
    });
  };
  const handleInlineAddOption = () => {
    onUpdate(block.id, (prev) => {
      const current: SelectOption[] = [...(prev.options ?? [])];
      current.push(`Option ${current.length + 1}`);
      return { ...prev, options: current };
    });
  };
  const handleInlineRemoveOption = (optIdx: number) => {
    onUpdate(block.id, (prev) => {
      const current = [...(prev.options ?? [])];
      current.splice(optIdx, 1);
      return { ...prev, options: current };
    });
  };

  // Drag handlers on row
  const computeDropPosition = (e: React.DragEvent<HTMLDivElement>) => {
    const rect = rowRef.current?.getBoundingClientRect();
    if (!rect) return 'after' as const;
    return e.clientY - rect.top < rect.height / 2 ? 'before' : 'after';
  };

  const handleRowDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    onDragOver(index, computeDropPosition(e));
  };

  const handleRowDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    onDrop(index, computeDropPosition(e));
  };

  const handleGripDragStart = (e: React.DragEvent<HTMLButtonElement>) => {
    setGripMenuOpen(false);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', block.id);
    if (rowRef.current && typeof e.dataTransfer.setDragImage === 'function') {
      e.dataTransfer.setDragImage(rowRef.current, 28, 18);
    }
    onDragStart(index);
  };

  // Build whisper-quiet single-line metadata hint
  const showKeyHint =
    block.type !== 'heading' &&
    block.type !== 'paragraph' &&
    block.type !== 'divider' &&
    block.type !== 'hidden' &&
    Boolean(block.key);

  const logicParts: string[] = [];
  if (block.visibleIf && block.visibleIf.trim().length > 0) {
    logicParts.push(`if: ${block.visibleIf.trim()}`);
  }
  if (
    block.type === 'computed' &&
    block.expression &&
    block.expression.trim().length > 0
  ) {
    logicParts.push(`fx: ${block.expression.trim()}`);
  }
  const logicHint = logicParts.join(' · ');

  const gutterVisible =
    isSettingsActive || insertMenuOpen || gripMenuOpen;

  return (
    <div
      ref={rowRef}
      data-block-id={block.id}
      data-block-type={block.type}
      onDragOver={handleRowDragOver}
      onDrop={handleRowDrop}
      onClick={() => onSelectForFocus({ blockId: block.id })}
      className={`group relative py-2 transition-opacity ${
        isDragging ? 'opacity-35' : 'opacity-100'
      } ${
        isSettingsActive
          ? 'rounded-md bg-[#FBFBFB] -mx-2 px-2'
          : ''
      }`}
    >
      {/* Crisp 2px #0070D7 horizontal drop indicator */}
      {dropIndicator === 'before' && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-[1px] left-0 right-0 z-20 flex items-center"
        >
          <span className="h-1.5 w-1.5 -ml-1 rounded-full bg-[#0070D7]" />
          <span className="h-[2px] flex-1 rounded-full bg-[#0070D7]" />
        </div>
      )}
      {dropIndicator === 'after' && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-[1px] left-0 right-0 z-20 flex items-center"
        >
          <span className="h-1.5 w-1.5 -ml-1 rounded-full bg-[#0070D7]" />
          <span className="h-[2px] flex-1 rounded-full bg-[#0070D7]" />
        </div>
      )}

      {/* Left Hover Gutter (Desktop) */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`hidden md:flex absolute -left-[68px] top-2 z-20 items-center gap-0.5 transition-opacity ${
          gutterVisible
            ? 'opacity-100'
            : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
        }`}
      >
        {/* + Insert block below */}
        <button
          ref={insertAnchorRef}
          type="button"
          title="Insert block below"
          aria-label="Insert block below"
          onClick={() => {
            setGripMenuOpen(false);
            setInsertMenuOpen((prev) => !prev);
            setInsertQuery('');
            setInsertActiveIndex(0);
          }}
          className="flex h-5 w-5 items-center justify-center rounded text-[#9B9A97] transition-colors hover:bg-[#F5F5F4] hover:text-[#37352F]"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>

        {/* ⋮⋮ Drag handle + action menu */}
        <div ref={gripMenuRef} className="relative">
          <button
            type="button"
            draggable
            onDragStart={handleGripDragStart}
            onDragEnd={onDragEnd}
            onClick={() => {
              setInsertMenuOpen(false);
              setGripMenuOpen((prev) => !prev);
            }}
            title="Drag to reorder · Click for options"
            aria-label="Drag to reorder or open block actions"
            className="flex h-5 w-5 cursor-grab items-center justify-center rounded text-[#9B9A97] transition-colors hover:bg-[#F5F5F4] hover:text-[#37352F] active:cursor-grabbing"
          >
            <GripVertical className="h-3.5 w-3.5" />
          </button>

          {gripMenuOpen && (
            <div
              role="menu"
              aria-label="Block actions"
              className="absolute left-0 top-full z-40 mt-1 w-40 rounded-lg border border-[#DFDFDE] bg-white p-1 shadow-[0_8px_24px_rgba(15,15,15,0.08)]"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setGripMenuOpen(false);
                  onDuplicate(index);
                }}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-[12.5px] text-[#37352F] hover:bg-[#F5F5F4]"
              >
                <Copy className="h-3.5 w-3.5 text-[#787774]" />
                Duplicate
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={index === 0}
                onClick={() => {
                  setGripMenuOpen(false);
                  onMove(index, -1);
                }}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-[12.5px] text-[#37352F] hover:bg-[#F5F5F4] disabled:opacity-35"
              >
                <ArrowUp className="h-3.5 w-3.5 text-[#787774]" />
                Move up
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={index === totalBlocks - 1}
                onClick={() => {
                  setGripMenuOpen(false);
                  onMove(index, 1);
                }}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-[12.5px] text-[#37352F] hover:bg-[#F5F5F4] disabled:opacity-35"
              >
                <ArrowDown className="h-3.5 w-3.5 text-[#787774]" />
                Move down
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setGripMenuOpen(false);
                  onToggleSettings({ blockId: block.id });
                }}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-[12.5px] text-[#37352F] hover:bg-[#F5F5F4]"
              >
                <Settings className="h-3.5 w-3.5 text-[#787774]" />
                Settings
              </button>
              <div className="my-1 border-t border-[#EBEBEA]" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setGripMenuOpen(false);
                  onDelete(block.id);
                }}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-[12.5px] text-[#D44C47] hover:bg-[#FDF2F2]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </button>
            </div>
          )}
        </div>

        {/* ⚙ Settings toggle */}
        <button
          type="button"
          title="Block settings"
          aria-label="Block settings"
          onClick={() => onToggleSettings({ blockId: block.id })}
          className={`flex h-5 w-5 items-center justify-center rounded transition-colors ${
            isSettingsActive
              ? 'bg-[#F5F5F4] text-[#37352F]'
              : 'text-[#9B9A97] hover:bg-[#F5F5F4] hover:text-[#37352F]'
          }`}
        >
          <Settings className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Narrow Screen Subtle Inline Controls */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="mb-1 flex items-center justify-end gap-1 opacity-60 transition-opacity group-focus-within:opacity-100 md:hidden"
      >
        <button
          type="button"
          aria-label="Insert block below"
          onClick={() => {
            setInsertMenuOpen((prev) => !prev);
            setInsertQuery('');
            setInsertActiveIndex(0);
          }}
          className="rounded p-1 text-[#9B9A97] hover:bg-[#F5F5F4] hover:text-[#37352F]"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          aria-label="Move block up"
          disabled={index === 0}
          onClick={() => onMove(index, -1)}
          className="rounded p-1 text-[#9B9A97] hover:bg-[#F5F5F4] hover:text-[#37352F] disabled:opacity-30"
        >
          <ArrowUp className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          aria-label="Move block down"
          disabled={index === totalBlocks - 1}
          onClick={() => onMove(index, 1)}
          className="rounded p-1 text-[#9B9A97] hover:bg-[#F5F5F4] hover:text-[#37352F] disabled:opacity-30"
        >
          <ArrowDown className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          aria-label="Block settings"
          onClick={() => onToggleSettings({ blockId: block.id })}
          className="rounded p-1 text-[#9B9A97] hover:bg-[#F5F5F4] hover:text-[#37352F]"
        >
          <Settings className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          aria-label="Delete block"
          onClick={() => onDelete(block.id)}
          className="rounded p-1 text-[#9B9A97] hover:bg-[#FDF2F2] hover:text-[#D44C47]"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Block Body (Pure Borderless Document Flow) */}
      {block.type === 'heading' && (
        <div ref={slashAnchorRef} className="relative pt-2">
          <input
            type="text"
            value={block.label}
            onChange={(e) => handleLabelChange(e.target.value)}
            onKeyDown={handleSlashKeyDown}
            placeholder="Heading"
            className="w-full bg-transparent text-[22px] font-bold tracking-[-0.02em] text-[#37352F] placeholder:text-[#D3D1CB] focus:outline-none"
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
                onSelect={(type) => {
                  onConvertBlock(block.id, type);
                  setSlashDismissed(false);
                }}
                onClose={() => setSlashDismissed(true)}
                headerLabel="Turn into"
              />
            </div>
          )}
        </div>
      )}

      {block.type === 'paragraph' && (
        <div ref={slashAnchorRef} className="relative">
          <textarea
            rows={Math.max(
              1,
              Math.min(5, Math.ceil((block.label.length || 1) / 76))
            )}
            value={block.label}
            onChange={(e) => handleLabelChange(e.target.value)}
            onKeyDown={handleSlashKeyDown}
            placeholder="Write text or {{ values.key }}... (type '/' for blocks)"
            className="w-full resize-none bg-transparent text-[15px] leading-relaxed text-[#787774] placeholder:text-[#C4C3BF] focus:outline-none"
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
                onSelect={(type) => {
                  onConvertBlock(block.id, type);
                  setSlashDismissed(false);
                }}
                onClose={() => setSlashDismissed(true)}
                headerLabel="Turn into"
              />
            </div>
          )}
        </div>
      )}

      {block.type === 'divider' && (
        <div className="py-2">
          <hr className="border-t border-[#EBEBEA]" />
        </div>
      )}

      {(block.type === 'text' ||
        block.type === 'number' ||
        block.type === 'email') && (
        <div className="space-y-1.5">
          <div ref={slashAnchorRef} className="relative">
            <div className="flex items-center gap-1">
              <input
                type="text"
                value={block.label}
                onChange={(e) => handleLabelChange(e.target.value)}
                onKeyDown={handleSlashKeyDown}
                placeholder="Type a question..."
                className="w-full bg-transparent text-[15px] font-medium text-[#37352F] placeholder:text-[#C4C3BF] focus:outline-none"
              />
              {block.required && (
                <span className="text-[15px] font-medium text-[#D44C47]">*</span>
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
                  onSelect={(type) => {
                    onConvertBlock(block.id, type);
                    setSlashDismissed(false);
                  }}
                  onClose={() => setSlashDismissed(true)}
                  headerLabel="Turn into"
                />
              </div>
            )}
          </div>
          <input
            type="text"
            value={block.placeholder ?? ''}
            onChange={(e) =>
              onUpdate(block.id, (prev) => ({
                ...prev,
                placeholder: e.target.value || undefined,
              }))
            }
            placeholder={
              block.type === 'email'
                ? 'name@example.com'
                : block.type === 'number'
                  ? '0'
                  : 'Type placeholder text...'
            }
            aria-label={`${block.label || block.type} placeholder`}
            className="h-10 w-full rounded-md border border-[#DFDFDE] bg-white px-3 text-[14px] text-[#9B9A97] placeholder:text-[#C4C3BF] shadow-[0_1px_1px_rgba(0,0,0,0.02)] focus:border-[#37352F] focus:text-[#37352F] focus:outline-none"
          />
        </div>
      )}

      {block.type === 'textarea' && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-1">
            <input
              type="text"
              value={block.label}
              onChange={(e) => handleLabelChange(e.target.value)}
              placeholder="Type a question..."
              className="w-full bg-transparent text-[15px] font-medium text-[#37352F] placeholder:text-[#C4C3BF] focus:outline-none"
            />
            {block.required && (
              <span className="text-[15px] font-medium text-[#D44C47]">*</span>
            )}
          </div>
          <div className="min-h-[84px] w-full rounded-md border border-[#DFDFDE] bg-white px-3 py-2.5 text-[14px] text-[#C4C3BF] shadow-[0_1px_1px_rgba(0,0,0,0.02)]">
            {block.placeholder || 'Type your detailed answer...'}
          </div>
        </div>
      )}

      {block.type === 'date' && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-1">
            <input
              type="text"
              value={block.label}
              onChange={(e) => handleLabelChange(e.target.value)}
              placeholder="Date question..."
              className="w-full bg-transparent text-[15px] font-medium text-[#37352F] placeholder:text-[#C4C3BF] focus:outline-none"
            />
            {block.required && (
              <span className="text-[15px] font-medium text-[#D44C47]">*</span>
            )}
          </div>
          <div className="flex h-10 w-full max-w-[260px] items-center justify-between rounded-md border border-[#DFDFDE] bg-white px-3 text-[14px] text-[#B4B4B0] shadow-[0_1px_1px_rgba(0,0,0,0.02)]">
            <span>{block.placeholder || 'YYYY-MM-DD'}</span>
            <Calendar className="h-4 w-4 text-[#9B9A97]" />
          </div>
        </div>
      )}

      {block.type === 'rating' && (
        <div className="space-y-2">
          <div className="flex items-center gap-1">
            <input
              type="text"
              value={block.label}
              onChange={(e) => handleLabelChange(e.target.value)}
              placeholder="Rating question..."
              className="w-full bg-transparent text-[15px] font-medium text-[#37352F] placeholder:text-[#C4C3BF] focus:outline-none"
            />
            {block.required && (
              <span className="text-[15px] font-medium text-[#D44C47]">*</span>
            )}
          </div>
          <div
            className="flex items-center gap-1.5"
            onMouseLeave={() => setHoverStar(0)}
          >
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                tabIndex={-1}
                onMouseEnter={() => setHoverStar(n)}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleSettings({ blockId: block.id });
                }}
                aria-label={`${n} stars preview`}
                className="rounded p-0.5 text-[#DFDFDE] transition-colors hover:text-[#37352F]"
              >
                <Star
                  className={`h-6 w-6 transition-colors ${
                    n <= hoverStar
                      ? 'fill-[#37352F] text-[#37352F]'
                      : 'text-[#C4C3BF]'
                  }`}
                />
              </button>
            ))}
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
              placeholder="Dropdown question..."
              className="w-full bg-transparent text-[15px] font-medium text-[#37352F] placeholder:text-[#C4C3BF] focus:outline-none"
            />
            {block.required && (
              <span className="text-[15px] font-medium text-[#D44C47]">*</span>
            )}
          </div>

          <div className="flex h-10 w-full items-center justify-between rounded-md border border-[#DFDFDE] bg-white px-3 text-[14px] text-[#9B9A97] shadow-[0_1px_1px_rgba(0,0,0,0.02)]">
            <span className="truncate">
              {options.length > 0
                ? options[0].label
                : 'Select an option...'}
            </span>
            <ChevronDown className="h-4 w-4 shrink-0 text-[#9B9A97]" />
          </div>

          {/* Inline quick-edit options */}
          <div
            onClick={(e) => e.stopPropagation()}
            className="space-y-1 pl-1"
          >
            {options.map((opt, optIdx) => (
              <div
                key={optIdx}
                className="group/opt flex items-center gap-2"
              >
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#DFDFDE]" />
                <input
                  type="text"
                  value={opt.label}
                  onChange={(e) =>
                    handleInlineUpdateOption(optIdx, e.target.value)
                  }
                  placeholder={`Option ${optIdx + 1}`}
                  aria-label={`Option ${optIdx + 1}`}
                  className="flex-1 bg-transparent py-0.5 text-[13px] text-[#787774] placeholder:text-[#C4C3BF] focus:text-[#37352F] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => handleInlineRemoveOption(optIdx)}
                  aria-label={`Remove option ${optIdx + 1}`}
                  className="rounded p-0.5 text-[#C4C3BF] opacity-0 transition-opacity hover:text-[#D44C47] group-hover/opt:opacity-100 focus:opacity-100"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={handleInlineAddOption}
              className="inline-flex items-center gap-1 pt-0.5 text-[12px] text-[#9B9A97] transition-colors hover:text-[#37352F]"
            >
              <Plus className="h-3 w-3" />
              Add option
            </button>
          </div>
        </div>
      )}

      {block.type === 'checkbox' && (
        <div className="flex items-center gap-2.5 py-0.5">
          <span className="flex h-4 w-4 shrink-0 rounded-[4px] border border-[#DFDFDE] bg-white" />
          <input
            type="text"
            value={block.label}
            onChange={(e) => handleLabelChange(e.target.value)}
            placeholder="Checkbox label..."
            className="w-full bg-transparent text-[15px] text-[#37352F] placeholder:text-[#C4C3BF] focus:outline-none"
          />
          {block.required && (
            <span className="text-[15px] font-medium text-[#D44C47]">*</span>
          )}
        </div>
      )}

      {block.type === 'computed' && (
        <div className="space-y-1">
          <input
            type="text"
            value={block.label}
            onChange={(e) => handleLabelChange(e.target.value)}
            placeholder="Computed summary label..."
            className="w-full bg-transparent text-[15px] font-medium text-[#37352F] placeholder:text-[#C4C3BF] focus:outline-none"
          />
          <div className="flex min-w-0 items-baseline justify-between gap-4 border-y border-[#EBEBEA] py-2.5">
            <span className="inline-flex min-w-0 flex-1 items-center gap-1.5 font-mono text-[12px] text-[#9B9A97]">
              <span className="shrink-0 italic">fx</span>
              <span
                className="max-w-full truncate"
                title={block.expression || '0'}
              >
                {block.expression || '0'}
              </span>
            </span>
            <span
              className="max-w-[45%] shrink-0 truncate font-mono text-[14px] font-medium tabular-nums text-[#37352F]"
              title={block.placeholder?.trim() || `= ${block.expression || '0'}`}
            >
              {block.placeholder?.trim() || `= ${block.expression || '0'}`}
            </span>
          </div>
        </div>
      )}

      {block.type === 'hidden' && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed border-[#DFDFDE] bg-[#FBFBFB] px-3 py-2 text-[13px]">
          <div className="flex min-w-0 items-center gap-2">
            <EyeOff className="h-3.5 w-3.5 shrink-0 text-[#9B9A97]" />
            <span className="text-[12px] text-[#9B9A97]">Hidden ·</span>
            <input
              type="text"
              value={block.key}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) =>
                onUpdate(block.id, (prev) => ({
                  ...prev,
                  key: e.target.value,
                }))
              }
              aria-label="Hidden field key"
              placeholder="utm_source"
              className="w-36 min-w-0 bg-transparent font-mono text-[12.5px] font-medium text-[#37352F] placeholder:text-[#C4C3BF] focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleSettings({ blockId: block.id });
            }}
            className="font-mono text-[11px] text-[#9B9A97] hover:text-[#37352F]"
          >
            {block.defaultValue
              ? `default: "${block.defaultValue}"`
              : `?${block.key || 'key'}=`}
          </button>
        </div>
      )}

      {block.type === 'repeater' && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-1">
            <input
              type="text"
              value={block.label}
              onChange={(e) => handleLabelChange(e.target.value)}
              placeholder="Repeater group title..."
              className="w-full bg-transparent text-[15px] font-medium text-[#37352F] placeholder:text-[#C4C3BF] focus:outline-none"
            />
            {block.required && (
              <span className="text-[15px] font-medium text-[#D44C47]">*</span>
            )}
          </div>

          {/* Subtle left-accent indentation — NO heavy double-nested cards */}
          <div className="mt-2 space-y-2 border-l-2 border-[#EBEBEA] pl-4">
            {(block.children?.length ?? 0) === 0 ? (
              <p className="py-1 text-[13px] text-[#9B9A97]">
                No repeating fields yet.
              </p>
            ) : (
              (block.children ?? []).map((child, childIdx) => {
                const isChildSelected =
                  isInspectorOpen &&
                  selection?.blockId === block.id &&
                  selection.childId === child.id;

                return (
                  <div
                    key={child.id}
                    data-child-id={child.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenChildSettings(block.id, child.id);
                    }}
                    className={`group/child flex items-center justify-between gap-2 rounded-md py-1 transition-colors ${
                      isChildSelected
                        ? 'bg-[#F5F5F4] -mx-2 px-2'
                        : 'hover:bg-[#FBFBFB] -mx-2 px-2'
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <span className="shrink-0 text-[#9B9A97]">
                        <BlockTypeIcon
                          type={child.type}
                          className="h-3.5 w-3.5"
                        />
                      </span>
                      <input
                        type="text"
                        value={child.label}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) =>
                          onUpdateRepeaterChild(block.id, child.id, (prev) => ({
                            ...prev,
                            label: e.target.value,
                          }))
                        }
                        placeholder="Child field label"
                        className="min-w-0 flex-1 bg-transparent text-[14px] text-[#37352F] placeholder:text-[#C4C3BF] focus:outline-none"
                      />
                      {child.required && (
                        <span className="text-[13px] text-[#D44C47]">*</span>
                      )}
                      <span className="hidden shrink-0 font-mono text-[11px] text-[#9B9A97] sm:inline">
                        {child.key}
                      </span>
                    </div>

                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover/child:opacity-100 focus-within:opacity-100"
                    >
                      <button
                        type="button"
                        title="Move child up"
                        aria-label="Move child field up"
                        disabled={childIdx === 0}
                        onClick={() =>
                          onMoveRepeaterChild(block.id, childIdx, -1)
                        }
                        className="rounded p-1 text-[#9B9A97] hover:bg-[#EBEBEA]/60 hover:text-[#37352F] disabled:opacity-30"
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
                        className="rounded p-1 text-[#9B9A97] hover:bg-[#EBEBEA]/60 hover:text-[#37352F] disabled:opacity-30"
                      >
                        <ArrowDown className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        title="Child field settings"
                        aria-label="Child field settings"
                        onClick={() => onOpenChildSettings(block.id, child.id)}
                        className="rounded p-1 text-[#9B9A97] hover:bg-[#EBEBEA]/60 hover:text-[#37352F]"
                      >
                        <Settings className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        title="Remove child field"
                        aria-label="Remove child field"
                        onClick={() =>
                          onDeleteRepeaterChild(block.id, child.id)
                        }
                        className="rounded p-1 text-[#9B9A97] hover:bg-[#FDF2F2] hover:text-[#D44C47]"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}

            {/* Quiet + Add child field trigger */}
            <div
              ref={childPickerRef}
              onClick={(e) => e.stopPropagation()}
              className="relative pt-1"
            >
              <button
                type="button"
                onClick={() => setChildPickerOpen((prev) => !prev)}
                className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[12px] text-[#9B9A97] transition-colors hover:bg-[#F5F5F4] hover:text-[#37352F]"
              >
                <Plus className="h-3.5 w-3.5" />
                Add child field
              </button>

              {childPickerOpen && (
                <div className="absolute left-0 top-full z-30 mt-1 w-52 overflow-hidden rounded-lg border border-[#DFDFDE] bg-white p-1 shadow-[0_8px_24px_rgba(15,15,15,0.08)]">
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
                        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12.5px] text-[#37352F] hover:bg-[#F5F5F4]"
                      >
                        <BlockTypeIcon
                          type={childType}
                          className="h-3.5 w-3.5 text-[#787774]"
                        />
                        <span>{meta.label}</span>
                        <span className="ml-auto font-mono text-[10px] text-[#9B9A97]">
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

      {/* Whisper-quiet inline script metadata (NO colorful stacked pill boxes) */}
      {(showKeyHint || logicHint) && (
        <div className="mt-1 flex max-w-full items-center gap-1.5 overflow-hidden font-mono text-[11px] text-[#9B9A97]">
          {showKeyHint && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (onJumpToCode) {
                  onJumpToCode(block);
                } else {
                  onToggleSettings({ blockId: block.id });
                }
              }}
              title="Jump to references in client.js"
              className="shrink-0 cursor-pointer text-left transition-colors hover:text-[#0070D7] hover:underline"
            >
              key: {block.key}
            </button>
          )}
          {showKeyHint && logicHint && (
            <span aria-hidden="true" className="shrink-0 text-[#DFDFDE]">
              ·
            </span>
          )}
          {logicHint && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleSettings({ blockId: block.id });
              }}
              title={logicHint}
              className="min-w-0 max-w-full truncate text-left transition-colors hover:text-[#787774]"
            >
              {logicHint}
            </button>
          )}
        </div>
      )}

      {/* Insert-below Slash Menu opened from gutter '+' */}
      {insertMenuOpen && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="relative"
        >
          <SlashCommandMenu
            query={insertQuery}
            activeIndex={insertActiveIndex}
            anchorRef={insertAnchorRef}
            showSearchInput
            onQueryChange={setInsertQuery}
            onHoverIndex={setInsertActiveIndex}
            onSelect={(type) => {
              onInsertBelow(index, type);
              setInsertMenuOpen(false);
              setInsertQuery('');
            }}
            onClose={() => {
              setInsertMenuOpen(false);
              setInsertQuery('');
            }}
            headerLabel="Insert below"
          />
        </div>
      )}
    </div>
  );
}
