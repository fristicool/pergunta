'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Calendar,
  CheckSquare,
  ChevronDown,
  Columns2,
  Copy,
  Eye,
  EyeOff,
  Globe,
  GripVertical,
  Image as ImageIcon,
  Layers,
  Pencil,
  PenTool,
  Plus,
  Scissors,
  Search,
  Settings,
  Star,
  Trash2,
  Unlink,
  Upload,
  X,
} from 'lucide-react';
import { renderSafeMarkdown } from '@/lib/markdown';
import {
  normalizeOptions,
  type Block,
  type BlockType,
  type CalloutTone,
  type SelectOption,
} from '@/lib/types';
import {
  canShareRow,
  filterBlockCatalog,
  getCatalogItem,
  REPEATER_CHILD_TYPES,
  SECTION_CHILD_TYPES,
} from './block-catalog';
import { BlockTypeIcon, SlashCommandMenu } from './SlashCommandMenu';

export interface SelectionState {
  blockId: string;
  childId?: string;
}

export type DropPosition = 'before' | 'after' | 'left' | 'right';

interface BlockCardProps {
  block: Block;
  index: number;
  totalBlocks: number;
  rowSize?: number;
  rowColumnIndex?: number;
  canAcceptHorizontalDrop?: boolean;
  isInspectorOpen: boolean;
  selection: SelectionState | null;
  isDragging: boolean;
  dropIndicator: DropPosition | null;
  onSelectForFocus: (selection: SelectionState) => void;
  onToggleSettings: (selection: SelectionState) => void;
  onOpenChildSettings: (parentId: string, childId: string) => void;
  onJumpToCode?: (block: Block) => void;
  onUpdate: (blockId: string, updater: (prev: Block) => Block) => void;
  onUpdateRepeaterChild: (
    parentId: string,
    childId: string,
    updater: (prev: Block) => Block
  ) => void;
  onInsertBelow: (index: number, type: BlockType) => void;
  onAddBeside?: (index: number) => void;
  onUnstackFromRow?: (blockId: string) => void;
  onConvertBlock: (blockId: string, newType: BlockType) => void;
  onMove: (index: number, direction: -1 | 1) => void;
  onDuplicate: (index: number) => void;
  onDelete: (blockId: string) => void;
  onAddRepeaterChild: (parentId: string, childType: BlockType) => void;
  onMoveRepeaterChild: (
    parentId: string,
    childIndex: number,
    direction: -1 | 1
  ) => void;
  onDeleteRepeaterChild: (parentId: string, childId: string) => void;
  onDragStart: (index: number) => void;
  onDragOver: (index: number, position: DropPosition) => void;
  onDrop: (index: number, position: DropPosition) => void;
  onDragEnd: () => void;
}

const CALLOUT_TONE_CLASSES: Record<CalloutTone, string> = {
  neutral: 'border-[var(--border-hairline)] bg-[var(--surface-subtle)]',
  info: 'border-[#0070D7]/25 bg-[#0070D7]/[0.06]',
  success: 'border-[#0F766E]/25 bg-[#0F766E]/[0.07]',
  warning: 'border-[#D97706]/30 bg-[#D97706]/[0.08]',
  danger: 'border-[#D44C47]/30 bg-[#D44C47]/[0.07]',
};

function getOptionKeycap(idx: number): string {
  if (idx < 26) {
    return String.fromCharCode(65 + idx);
  }
  return String(idx + 1);
}

function isSafeImagePreviewUrl(url?: string): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
  return /^(https?:\/\/|data:image\/)/i.test(trimmed);
}

export function BlockCard({
  block,
  index,
  totalBlocks,
  rowSize = 1,
  rowColumnIndex = 0,
  canAcceptHorizontalDrop = false,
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
  onAddBeside,
  onUnstackFromRow,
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
  const inMultiColRow = rowSize > 1;
  const canAddBeside = canShareRow(block.type) && rowSize < 3;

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

  // Section child slash picker
  const [sectionPickerOpen, setSectionPickerOpen] = useState(false);
  const [sectionPickerQuery, setSectionPickerQuery] = useState('');
  const [sectionPickerIdx, setSectionPickerIdx] = useState(0);
  const sectionPickerAnchorRef = useRef<HTMLButtonElement>(null);

  // Rating hover preview
  const [hoverStar, setHoverStar] = useState<number>(0);

  // Markdown preview toggle
  const [markdownPreview, setMarkdownPreview] = useState(false);
  const renderedMarkdownHtml = useMemo(
    () =>
      block.type === 'markdown' && markdownPreview
        ? renderSafeMarkdown(block.label)
        : '',
    [block.type, block.label, markdownPreview]
  );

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

  // Inline option helpers (select, radio, multiselect)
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

  // Drag handlers on row (supports 25% left/right horizontal drop + top/bottom vertical drop)
  const computeDropPosition = (
    e: React.DragEvent<HTMLDivElement>
  ): DropPosition => {
    const rect = rowRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return 'after';
    if (canAcceptHorizontalDrop) {
      const relX = (e.clientX - rect.left) / rect.width;
      if (relX < 0.25) return 'left';
      if (relX > 0.75) return 'right';
    }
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
    block.type !== 'page_break' &&
    block.type !== 'section' &&
    block.type !== 'callout' &&
    block.type !== 'markdown' &&
    block.type !== 'image' &&
    block.type !== 'embed' &&
    block.type !== 'hidden' &&
    Boolean(block.key);

  const logicParts: string[] = [];
  if (
    block.type !== 'section' &&
    block.visibleIf &&
    block.visibleIf.trim().length > 0
  ) {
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

  // Position desktop hover gutter: left margin for column 0 / single-column, top-right inside cell for col 1+
  const isRightColumnCell = inMultiColRow && rowColumnIndex > 0;

  // Scale range helper
  const scaleMin = typeof block.min === 'number' ? block.min : 0;
  const scaleMax =
    typeof block.max === 'number' && block.max > scaleMin ? block.max : scaleMin + 10;
  const scaleSteps = useMemo(() => {
    const count = scaleMax - scaleMin + 1;
    if (count <= 12) {
      return Array.from({ length: count }, (_, i) => scaleMin + i);
    }
    return [
      scaleMin,
      scaleMin + 1,
      scaleMin + 2,
      Math.round((scaleMin + scaleMax) / 2),
      scaleMax - 1,
      scaleMax,
    ];
  }, [scaleMin, scaleMax]);

  // Slider helper
  const sliderMin = typeof block.min === 'number' ? block.min : 0;
  const sliderMax =
    typeof block.max === 'number' && block.max > sliderMin
      ? block.max
      : sliderMin + 100;
  const sliderMid = Math.round((sliderMin + sliderMax) / 2);

  return (
    <div
      ref={rowRef}
      data-block-id={block.id}
      data-block-type={block.type}
      onDragOver={handleRowDragOver}
      onDrop={handleRowDrop}
      onClick={() => onSelectForFocus({ blockId: block.id })}
      className={`group relative min-w-0 py-2 transition-opacity ${
        isDragging ? 'opacity-35' : 'opacity-100'
      } ${
        isSettingsActive
          ? 'rounded-md bg-[var(--surface-subtle)] -mx-2 px-2'
          : ''
      }`}
    >
      {/* Crisp 2px #E04826 horizontal & vertical drop indicators */}
      {dropIndicator === 'before' && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-[1px] left-0 right-0 z-20 flex items-center"
        >
          <span className="h-1.5 w-1.5 -ml-1 rounded-full bg-[#E04826]" />
          <span className="h-[2px] flex-1 rounded-full bg-[#E04826]" />
        </div>
      )}
      {dropIndicator === 'after' && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-[1px] left-0 right-0 z-20 flex items-center"
        >
          <span className="h-1.5 w-1.5 -ml-1 rounded-full bg-[#E04826]" />
          <span className="h-[2px] flex-1 rounded-full bg-[#E04826]" />
        </div>
      )}
      {dropIndicator === 'left' && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-2 bottom-1 top-1 z-20 flex flex-col items-center"
        >
          <span className="h-1.5 w-1.5 -mt-0.5 rounded-full bg-[#E04826]" />
          <span className="w-[2px] flex-1 rounded-full bg-[#E04826]" />
        </div>
      )}
      {dropIndicator === 'right' && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-2 bottom-1 top-1 z-20 flex flex-col items-center"
        >
          <span className="h-1.5 w-1.5 -mt-0.5 rounded-full bg-[#E04826]" />
          <span className="w-[2px] flex-1 rounded-full bg-[#E04826]" />
        </div>
      )}

      {/* Desktop Hover Gutter */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`hidden md:flex absolute z-20 items-center gap-0.5 transition-opacity ${
          isRightColumnCell
            ? 'right-0 top-1 rounded border border-[var(--border-hairline)] bg-[var(--surface-canvas)]/95 px-0.5 py-0.5 shadow-xs backdrop-blur-xs'
            : '-left-[68px] top-2'
        } ${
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
          className="flex h-5 w-5 items-center justify-center rounded text-[var(--text-tertiary)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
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
            title="Drag to reorder or place beside · Click for options"
            aria-label="Drag to reorder or open block actions"
            className="flex h-5 w-5 cursor-grab items-center justify-center rounded text-[var(--text-tertiary)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] active:cursor-grabbing"
          >
            <GripVertical className="h-3.5 w-3.5" />
          </button>

          {gripMenuOpen && (
            <div
              role="menu"
              aria-label="Block actions"
              className={`font-tally-sans absolute top-full z-40 mt-1 w-44 rounded-lg border border-[var(--border-input)] bg-[var(--surface-canvas)] p-1 shadow-[0_8px_24px_rgba(15,15,15,0.12)] ${
                isRightColumnCell ? 'right-0' : 'left-0'
              }`}
            >
              {canAddBeside && onAddBeside && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setGripMenuOpen(false);
                    onAddBeside(index);
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-[12.5px] text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                >
                  <Columns2 className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                  Add block beside
                </button>
              )}
              {inMultiColRow && onUnstackFromRow && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setGripMenuOpen(false);
                    onUnstackFromRow(block.id);
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-[12.5px] text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                >
                  <Unlink className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                  Unstack from row
                </button>
              )}
              {((canAddBeside && onAddBeside) ||
                (inMultiColRow && onUnstackFromRow)) && (
                <div className="my-1 border-t border-[var(--border-hairline)]" />
              )}
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setGripMenuOpen(false);
                  onDuplicate(index);
                }}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-[12.5px] text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
              >
                <Copy className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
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
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-[12.5px] text-[var(--text-primary)] hover:bg-[var(--surface-hover)] disabled:opacity-35"
              >
                <ArrowUp className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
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
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-[12.5px] text-[var(--text-primary)] hover:bg-[var(--surface-hover)] disabled:opacity-35"
              >
                <ArrowDown className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                Move down
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setGripMenuOpen(false);
                  onToggleSettings({ blockId: block.id });
                }}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-[12.5px] text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
              >
                <Settings className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                Settings
              </button>
              <div className="my-1 border-t border-[var(--border-hairline)]" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setGripMenuOpen(false);
                  onDelete(block.id);
                }}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-[12.5px] text-[var(--danger)] hover:bg-[var(--danger-bg)]"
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
              ? 'bg-[var(--surface-hover)] text-[var(--text-primary)]'
              : 'text-[var(--text-tertiary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]'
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
          className="rounded p-1 text-[var(--text-tertiary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
        {canAddBeside && onAddBeside && (
          <button
            type="button"
            aria-label="Add block beside"
            onClick={() => onAddBeside(index)}
            className="rounded p-1 text-[var(--text-tertiary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
          >
            <Columns2 className="h-3.5 w-3.5" />
          </button>
        )}
        {inMultiColRow && onUnstackFromRow && (
          <button
            type="button"
            aria-label="Unstack from row"
            onClick={() => onUnstackFromRow(block.id)}
            className="rounded p-1 text-[var(--text-tertiary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
          >
            <Unlink className="h-3.5 w-3.5" />
          </button>
        )}
        <button
          type="button"
          aria-label="Move block up"
          disabled={index === 0}
          onClick={() => onMove(index, -1)}
          className="rounded p-1 text-[var(--text-tertiary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] disabled:opacity-30"
        >
          <ArrowUp className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          aria-label="Move block down"
          disabled={index === totalBlocks - 1}
          onClick={() => onMove(index, 1)}
          className="rounded p-1 text-[var(--text-tertiary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] disabled:opacity-30"
        >
          <ArrowDown className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          aria-label="Block settings"
          onClick={() => onToggleSettings({ blockId: block.id })}
          className="rounded p-1 text-[var(--text-tertiary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
        >
          <Settings className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          aria-label="Delete block"
          onClick={() => onDelete(block.id)}
          className="rounded p-1 text-[var(--text-tertiary)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger)]"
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
            className="w-full bg-transparent text-[22px] font-bold tracking-[-0.02em] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]/60 focus:outline-none"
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
            className="w-full resize-none bg-transparent text-[15px] leading-relaxed text-[var(--text-secondary)] placeholder:text-[var(--text-tertiary)]/75 focus:outline-none"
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
          <hr className="border-t border-[var(--border-hairline)]" />
        </div>
      )}

      {block.type === 'page_break' && (
        <div className="flex items-center gap-3 py-2.5">
          <span className="h-px flex-1 bg-[var(--border-hairline)]" />
          <div
            onClick={(e) => e.stopPropagation()}
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-input)] bg-[var(--surface-subtle)] px-3 py-1 text-[12px] text-[var(--text-secondary)]"
          >
            <Scissors className="h-3 w-3 shrink-0 text-[var(--text-tertiary)]" />
            <span className="shrink-0 font-medium text-[var(--text-tertiary)]">
              Page Break ·
            </span>
            <input
              type="text"
              value={block.label}
              onChange={(e) => handleLabelChange(e.target.value)}
              placeholder="Next step"
              aria-label="Step label"
              size={Math.max(9, Math.min(28, (block.label || 'Next step').length + 1))}
              className="min-w-[64px] bg-transparent text-[12px] font-medium text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none"
            />
          </div>
          <span className="h-px flex-1 bg-[var(--border-hairline)]" />
        </div>
      )}

      {block.type === 'callout' && (
        <div
          className={`flex items-start gap-2.5 rounded-lg border px-3.5 py-3 ${
            CALLOUT_TONE_CLASSES[block.calloutTone ?? 'info']
          }`}
        >
          <input
            type="text"
            maxLength={8}
            value={block.calloutIcon ?? '💡'}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) =>
              onUpdate(block.id, (prev) => ({
                ...prev,
                calloutIcon: e.target.value,
              }))
            }
            aria-label="Callout icon"
            className="mt-0.5 h-6 w-7 shrink-0 rounded bg-transparent text-center text-[17px] leading-none focus:bg-[var(--surface-canvas)]/70 focus:outline-none"
          />
          <textarea
            rows={Math.max(
              1,
              Math.min(5, Math.ceil((block.label.length || 1) / 64))
            )}
            value={block.label}
            onChange={(e) => handleLabelChange(e.target.value)}
            placeholder="Write a callout note or {{ values.key }}..."
            className="min-w-0 flex-1 resize-none bg-transparent text-[14px] leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none"
          />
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
                className="w-full bg-transparent text-[15px] font-medium text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]/75 focus:outline-none"
              />
              {block.required && (
                <span className="text-[15px] font-medium text-[var(--danger)]">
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
          <div className="flex h-10 w-full items-center overflow-hidden rounded-md border border-[var(--border-input)] bg-[var(--surface-canvas)] shadow-[0_1px_1px_rgba(0,0,0,0.02)] focus-within:border-[var(--text-primary)]">
            {block.prefix && (
              <span className="flex h-full shrink-0 items-center border-r border-[var(--border-hairline)] bg-[var(--surface-subtle)] px-2.5 text-[13px] text-[var(--text-secondary)]">
                {block.prefix}
              </span>
            )}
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
              className="h-full min-w-0 flex-1 bg-transparent px-3 text-[14px] text-[var(--text-tertiary)] placeholder:text-[var(--text-tertiary)]/70 focus:text-[var(--text-primary)] focus:outline-none"
            />
            {block.suffix && (
              <span className="flex h-full shrink-0 items-center border-l border-[var(--border-hairline)] bg-[var(--surface-subtle)] px-2.5 text-[13px] text-[var(--text-secondary)]">
                {block.suffix}
              </span>
            )}
          </div>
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
              className="w-full bg-transparent text-[15px] font-medium text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]/75 focus:outline-none"
            />
            {block.required && (
              <span className="text-[15px] font-medium text-[var(--danger)]">
                *
              </span>
            )}
          </div>
          <div className="min-h-[84px] w-full rounded-md border border-[var(--border-input)] bg-[var(--surface-canvas)] px-3 py-2.5 text-[14px] text-[var(--text-tertiary)]/80 shadow-[0_1px_1px_rgba(0,0,0,0.02)]">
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
              className="w-full bg-transparent text-[15px] font-medium text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]/75 focus:outline-none"
            />
            {block.required && (
              <span className="text-[15px] font-medium text-[var(--danger)]">
                *
              </span>
            )}
          </div>
          <div className="flex h-10 w-full max-w-[260px] items-center justify-between rounded-md border border-[var(--border-input)] bg-[var(--surface-canvas)] px-3 text-[14px] text-[var(--text-tertiary)] shadow-[0_1px_1px_rgba(0,0,0,0.02)]">
            <span>{block.placeholder || 'YYYY-MM-DD'}</span>
            <Calendar className="h-4 w-4 text-[var(--text-tertiary)]" />
          </div>
        </div>
      )}

      {block.type === 'file' && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-1">
            <input
              type="text"
              value={block.label}
              onChange={(e) => handleLabelChange(e.target.value)}
              placeholder="File upload question..."
              className="w-full bg-transparent text-[15px] font-medium text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]/75 focus:outline-none"
            />
            {block.required && (
              <span className="text-[15px] font-medium text-[var(--danger)]">
                *
              </span>
            )}
          </div>
          <div
            onClick={(e) => {
              e.stopPropagation();
              onToggleSettings({ blockId: block.id });
            }}
            className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-md border border-dashed border-[var(--border-input)] bg-[var(--surface-subtle)] px-4 py-4 text-center transition-colors hover:border-[var(--text-tertiary)]"
          >
            <Upload className="h-4 w-4 text-[var(--text-tertiary)]" />
            <span className="text-[13px] text-[var(--text-secondary)]">
              Click or drop a file to upload
            </span>
            <span className="font-mono text-[11px] text-[var(--text-tertiary)]">
              {block.accept ? block.accept : 'Any file'} · max{' '}
              {block.maxFileSizeMb ?? 5} MB
            </span>
          </div>
        </div>
      )}

      {block.type === 'signature' && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-1">
            <input
              type="text"
              value={block.label}
              onChange={(e) => handleLabelChange(e.target.value)}
              placeholder="Signature label..."
              className="w-full bg-transparent text-[15px] font-medium text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]/75 focus:outline-none"
            />
            {block.required && (
              <span className="text-[15px] font-medium text-[var(--danger)]">
                *
              </span>
            )}
          </div>
          <div className="flex h-24 w-full flex-col justify-end rounded-md border border-[var(--border-input)] bg-[var(--surface-subtle)] px-4 pb-3">
            <div className="flex items-center justify-between border-b border-dashed border-[var(--border-input)] pb-1">
              <span className="inline-flex items-center gap-1.5 text-[13px] italic text-[var(--text-tertiary)]">
                <PenTool className="h-3.5 w-3.5" />
                Sign here
              </span>
              <span className="font-mono text-[10px] text-[var(--text-tertiary)]">
                draw pad
              </span>
            </div>
          </div>
        </div>
      )}

      {(block.type === 'radio' || block.type === 'multiselect') && (
        <div className="space-y-2">
          <div className="flex items-center gap-1">
            <input
              type="text"
              value={block.label}
              onChange={(e) => handleLabelChange(e.target.value)}
              placeholder={
                block.type === 'radio'
                  ? 'Single-choice question...'
                  : 'Multi-choice question...'
              }
              className="w-full bg-transparent text-[15px] font-medium text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]/75 focus:outline-none"
            />
            {block.required && (
              <span className="text-[15px] font-medium text-[var(--danger)]">
                *
              </span>
            )}
          </div>

          <div
            onClick={(e) => e.stopPropagation()}
            className="space-y-1.5"
          >
            {options.map((opt, optIdx) => (
              <div
                key={optIdx}
                className="group/opt flex items-center gap-2.5 rounded-md border border-[var(--border-input)] bg-[var(--surface-canvas)] px-2.5 py-2 shadow-[0_1px_1px_rgba(0,0,0,0.02)] transition-colors focus-within:border-[var(--text-primary)]"
              >
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[4px] border border-[var(--border-input)] bg-[var(--surface-subtle)] font-mono text-[11px] font-medium text-[var(--text-secondary)]">
                  {getOptionKeycap(optIdx)}
                </span>
                <input
                  type="text"
                  value={opt.label}
                  onChange={(e) =>
                    handleInlineUpdateOption(optIdx, e.target.value)
                  }
                  placeholder={`Option ${optIdx + 1}`}
                  aria-label={`Option ${optIdx + 1}`}
                  className="min-w-0 flex-1 bg-transparent text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]/75 focus:outline-none"
                />
                {block.type === 'multiselect' && (
                  <CheckSquare className="h-3.5 w-3.5 shrink-0 text-[var(--text-tertiary)]/55" />
                )}
                <button
                  type="button"
                  onClick={() => handleInlineRemoveOption(optIdx)}
                  aria-label={`Remove option ${optIdx + 1}`}
                  className="rounded p-0.5 text-[var(--text-tertiary)] opacity-0 transition-opacity hover:text-[var(--danger)] group-hover/opt:opacity-100 focus:opacity-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}

            {block.allowOther && (
              <div className="flex items-center gap-2.5 rounded-md border border-dashed border-[var(--border-input)] bg-[var(--surface-subtle)] px-2.5 py-2 text-[13.5px] text-[var(--text-tertiary)]">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[4px] border border-[var(--border-input)] bg-[var(--surface-canvas)] font-mono text-[11px] font-medium text-[var(--text-tertiary)]">
                  {getOptionKeycap(options.length)}
                </span>
                <span className="italic">Other…</span>
              </div>
            )}

            <button
              type="button"
              onClick={handleInlineAddOption}
              className="inline-flex items-center gap-1 pt-0.5 text-[12px] text-[var(--text-tertiary)] transition-colors hover:text-[var(--text-primary)]"
            >
              <Plus className="h-3 w-3" />
              Add option
            </button>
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
              className="w-full bg-transparent text-[15px] font-medium text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]/75 focus:outline-none"
            />
            {block.required && (
              <span className="text-[15px] font-medium text-[var(--danger)]">
                *
              </span>
            )}
          </div>

          <div className="flex h-10 w-full items-center justify-between rounded-md border border-[var(--border-input)] bg-[var(--surface-canvas)] px-3 text-[14px] text-[var(--text-tertiary)] shadow-[0_1px_1px_rgba(0,0,0,0.02)]">
            <span className="truncate">
              {options.length > 0
                ? options[0].label
                : 'Select an option...'}
            </span>
            <ChevronDown className="h-4 w-4 shrink-0 text-[var(--text-tertiary)]" />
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
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--border-input)]" />
                <input
                  type="text"
                  value={opt.label}
                  onChange={(e) =>
                    handleInlineUpdateOption(optIdx, e.target.value)
                  }
                  placeholder={`Option ${optIdx + 1}`}
                  aria-label={`Option ${optIdx + 1}`}
                  className="flex-1 bg-transparent py-0.5 text-[13px] text-[var(--text-secondary)] placeholder:text-[var(--text-tertiary)]/75 focus:text-[var(--text-primary)] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => handleInlineRemoveOption(optIdx)}
                  aria-label={`Remove option ${optIdx + 1}`}
                  className="rounded p-0.5 text-[var(--text-tertiary)] opacity-0 transition-opacity hover:text-[var(--danger)] group-hover/opt:opacity-100 focus:opacity-100"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={handleInlineAddOption}
              className="inline-flex items-center gap-1 pt-0.5 text-[12px] text-[var(--text-tertiary)] transition-colors hover:text-[var(--text-primary)]"
            >
              <Plus className="h-3 w-3" />
              Add option
            </button>
          </div>
        </div>
      )}

      {block.type === 'combobox' && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-1">
            <input
              type="text"
              value={block.label}
              onChange={(e) => handleLabelChange(e.target.value)}
              placeholder="Async combobox question..."
              className="w-full bg-transparent text-[15px] font-medium text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]/75 focus:outline-none"
            />
            {block.required && (
              <span className="text-[15px] font-medium text-[var(--danger)]">
                *
              </span>
            )}
          </div>
          <div className="flex h-10 w-full items-center gap-2 rounded-md border border-[var(--border-input)] bg-[var(--surface-canvas)] px-3 shadow-[0_1px_1px_rgba(0,0,0,0.02)] focus-within:border-[var(--text-primary)]">
            <Search className="h-4 w-4 shrink-0 text-[var(--text-tertiary)]" />
            <input
              type="text"
              value={block.placeholder ?? ''}
              onChange={(e) =>
                onUpdate(block.id, (prev) => ({
                  ...prev,
                  placeholder: e.target.value || undefined,
                }))
              }
              placeholder="Start typing to search..."
              aria-label={`${block.label || 'Combobox'} placeholder`}
              className="min-w-0 flex-1 bg-transparent text-[14px] text-[var(--text-tertiary)] placeholder:text-[var(--text-tertiary)]/70 focus:text-[var(--text-primary)] focus:outline-none"
            />
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleSettings({ blockId: block.id });
              }}
              title="Configure server action"
              className="shrink-0 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-input)] hover:text-[var(--text-primary)]"
            >
              ⚡ action: {block.actionName?.trim() || 'unset'}
            </button>
          </div>
        </div>
      )}

      {block.type === 'checkbox' && (
        <div className="flex items-center gap-2.5 py-0.5">
          <span className="flex h-4 w-4 shrink-0 rounded-[4px] border border-[var(--border-input)] bg-[var(--surface-canvas)]" />
          <input
            type="text"
            value={block.label}
            onChange={(e) => handleLabelChange(e.target.value)}
            placeholder="Checkbox label..."
            className="w-full bg-transparent text-[15px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]/75 focus:outline-none"
          />
          {block.required && (
            <span className="text-[15px] font-medium text-[var(--danger)]">
              *
            </span>
          )}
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
              className="w-full bg-transparent text-[15px] font-medium text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]/75 focus:outline-none"
            />
            {block.required && (
              <span className="text-[15px] font-medium text-[var(--danger)]">
                *
              </span>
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
                className="rounded p-0.5 text-[var(--border-input)] transition-colors hover:text-[var(--text-primary)]"
              >
                <Star
                  className={`h-6 w-6 transition-colors ${
                    n <= hoverStar
                      ? 'fill-[var(--text-primary)] text-[var(--text-primary)]'
                      : 'text-[var(--text-tertiary)]/65'
                  }`}
                />
              </button>
            ))}
          </div>
        </div>
      )}

      {block.type === 'scale' && (
        <div className="space-y-2">
          <div className="flex items-center gap-1">
            <input
              type="text"
              value={block.label}
              onChange={(e) => handleLabelChange(e.target.value)}
              placeholder="Scale question..."
              className="w-full bg-transparent text-[15px] font-medium text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]/75 focus:outline-none"
            />
            {block.required && (
              <span className="text-[15px] font-medium text-[var(--danger)]">
                *
              </span>
            )}
          </div>
          <div className="space-y-1.5">
            <div className="flex flex-wrap gap-1">
              {scaleSteps.map((stepVal) => (
                <span
                  key={stepVal}
                  className="flex h-9 min-w-[34px] flex-1 items-center justify-center rounded-md border border-[var(--border-input)] bg-[var(--surface-canvas)] font-mono text-[12.5px] text-[var(--text-secondary)] shadow-[0_1px_1px_rgba(0,0,0,0.02)]"
                >
                  {stepVal}
                </span>
              ))}
            </div>
            {(block.minLabel || block.maxLabel) && (
              <div className="flex items-center justify-between gap-2 text-[11.5px] text-[var(--text-tertiary)]">
                <span>{block.minLabel ?? ''}</span>
                <span>{block.maxLabel ?? ''}</span>
              </div>
            )}
          </div>
        </div>
      )}

      {block.type === 'slider' && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-1">
              <input
                type="text"
                value={block.label}
                onChange={(e) => handleLabelChange(e.target.value)}
                placeholder="Range slider question..."
                className="w-full bg-transparent text-[15px] font-medium text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]/75 focus:outline-none"
              />
              {block.required && (
                <span className="text-[15px] font-medium text-[var(--danger)]">
                  *
                </span>
              )}
            </div>
            <span className="shrink-0 rounded bg-[var(--surface-subtle)] px-2 py-0.5 font-mono text-[12px] font-medium tabular-nums text-[var(--text-primary)]">
              {block.prefix ?? ''}
              {sliderMid}
              {block.suffix ?? ''}
            </span>
          </div>
          <div className="space-y-1.5 pt-1">
            <div className="relative flex h-4 items-center">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--border-hairline)]">
                <div className="h-full w-1/2 rounded-full bg-[var(--accent-ink)]" />
              </div>
              <span
                aria-hidden="true"
                className="absolute left-1/2 h-4 w-4 -translate-x-1/2 rounded-full border-2 border-[var(--accent-ink)] bg-[var(--surface-canvas)] shadow-xs"
              />
            </div>
            <div className="flex items-center justify-between font-mono text-[11px] text-[var(--text-tertiary)]">
              <span>
                {block.prefix ?? ''}
                {sliderMin}
                {block.suffix ?? ''}
              </span>
              {block.step ? <span>step {block.step}</span> : null}
              <span>
                {block.prefix ?? ''}
                {sliderMax}
                {block.suffix ?? ''}
              </span>
            </div>
          </div>
        </div>
      )}

      {block.type === 'markdown' && (
        <div className="space-y-1.5">
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex items-center justify-between"
          >
            <span className="font-mono text-[10.5px] uppercase tracking-wider text-[var(--text-tertiary)]">
              Markdown
            </span>
            <button
              type="button"
              onClick={() => setMarkdownPreview((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
            >
              {markdownPreview ? (
                <>
                  <Pencil className="h-3 w-3" />
                  Edit
                </>
              ) : (
                <>
                  <Eye className="h-3 w-3" />
                  Preview
                </>
              )}
            </button>
          </div>
          {markdownPreview ? (
            <div
              onClick={(e) => {
                e.stopPropagation();
                setMarkdownPreview(false);
              }}
              title="Click to edit markdown"
              className="cursor-text rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)]/50 px-3.5 py-2.5 text-[14px] leading-relaxed text-[var(--text-primary)] [&_a]:text-[var(--accent-blue)] [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:border-[var(--border-input)] [&_blockquote]:pl-3 [&_blockquote]:italic [&_code]:rounded [&_code]:bg-[var(--surface-hover)] [&_code]:px-1 [&_code]:font-mono [&_code]:text-[12px] [&_h1]:mb-1.5 [&_h1]:text-[18px] [&_h1]:font-bold [&_h2]:mb-1 [&_h2]:text-[16px] [&_h2]:font-semibold [&_h3]:mb-1 [&_h3]:text-[14.5px] [&_h3]:font-semibold [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-1 [&_table]:my-2 [&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:border-[var(--border-hairline)] [&_td]:px-2.5 [&_td]:py-1.5 [&_td]:text-[13px] [&_th]:border [&_th]:border-[var(--border-hairline)] [&_th]:bg-[var(--surface-subtle)] [&_th]:px-2.5 [&_th]:py-1.5 [&_th]:text-left [&_th]:text-[12px] [&_th]:font-medium [&_ul]:list-disc [&_ul]:pl-5"
              dangerouslySetInnerHTML={{
                __html:
                  renderedMarkdownHtml ||
                  '<p class="text-[var(--text-tertiary)]">Empty markdown block</p>',
              }}
            />
          ) : (
            <textarea
              rows={Math.max(
                3,
                Math.min(10, (block.label || '').split('\n').length + 1)
              )}
              value={block.label}
              onChange={(e) => handleLabelChange(e.target.value)}
              placeholder="Write Markdown, GFM tables, or {{ values.key }}..."
              className="w-full resize-y rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] px-3 py-2 font-mono text-[12.5px] leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--text-primary)] focus:outline-none"
            />
          )}
        </div>
      )}

      {block.type === 'image' && (
        <div className="space-y-1.5">
          {isSafeImagePreviewUrl(block.mediaUrl) ? (
            <div className="overflow-hidden rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={block.mediaUrl}
                alt={block.label || 'Form image'}
                className="max-h-72 w-full object-contain"
              />
            </div>
          ) : (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleSettings({ blockId: block.id });
              }}
              className="flex w-full items-center justify-center gap-2 rounded-md border border-dashed border-[var(--border-input)] bg-[var(--surface-subtle)] px-4 py-7 text-[13px] text-[var(--text-tertiary)] transition-colors hover:border-[var(--text-tertiary)] hover:text-[var(--text-secondary)]"
            >
              <ImageIcon className="h-4 w-4" />
              <span>Add an image URL in settings</span>
            </button>
          )}
          <input
            type="text"
            value={block.label}
            onChange={(e) => handleLabelChange(e.target.value)}
            placeholder="Optional caption or alt text..."
            className="w-full bg-transparent text-[13px] text-[var(--text-secondary)] placeholder:text-[var(--text-tertiary)]/75 focus:outline-none"
          />
        </div>
      )}

      {block.type === 'embed' && (
        <div className="space-y-1.5">
          <input
            type="text"
            value={block.label}
            onChange={(e) => handleLabelChange(e.target.value)}
            placeholder="Embed title..."
            className="w-full bg-transparent text-[14px] font-medium text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]/75 focus:outline-none"
          />
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleSettings({ blockId: block.id });
            }}
            className="flex w-full items-center justify-between gap-3 rounded-md border border-[var(--border-input)] bg-[var(--surface-subtle)] px-3.5 py-4 text-left transition-colors hover:border-[var(--text-tertiary)]"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <Globe className="h-4 w-4 shrink-0 text-[var(--text-tertiary)]" />
              <div className="min-w-0">
                <div className="truncate font-mono text-[12.5px] text-[var(--text-primary)]">
                  {block.mediaUrl?.trim() || 'Add an embed URL in settings'}
                </div>
                <div className="text-[11px] text-[var(--text-tertiary)]">
                  Sandboxed iframe preview · renders live on form page
                </div>
              </div>
            </div>
            <span className="shrink-0 rounded border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--text-tertiary)]">
              {block.embedHeight ?? 360}px
            </span>
          </button>
        </div>
      )}

      {block.type === 'computed' && (
        <div className="space-y-1">
          <input
            type="text"
            value={block.label}
            onChange={(e) => handleLabelChange(e.target.value)}
            placeholder="Computed summary label..."
            className="w-full bg-transparent text-[15px] font-medium text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]/75 focus:outline-none"
          />
          <div className="flex min-w-0 items-baseline justify-between gap-4 border-y border-[var(--border-hairline)] py-2.5">
            <span className="inline-flex min-w-0 flex-1 items-center gap-1.5 font-mono text-[12px] text-[var(--text-tertiary)]">
              <span className="shrink-0 italic">fx</span>
              <span
                className="max-w-full truncate"
                title={block.expression || '0'}
              >
                {block.expression || '0'}
              </span>
            </span>
            <span
              className="max-w-[45%] shrink-0 truncate font-mono text-[14px] font-medium tabular-nums text-[var(--text-primary)]"
              title={block.placeholder?.trim() || `= ${block.expression || '0'}`}
            >
              {block.prefix ?? ''}
              {block.placeholder?.trim() || `= ${block.expression || '0'}`}
              {block.suffix ?? ''}
            </span>
          </div>
        </div>
      )}

      {block.type === 'payment' && (
        <div className="space-y-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] px-4 py-3.5">
          <div className="flex items-center justify-between gap-2">
            <input
              type="text"
              value={block.label}
              onChange={(e) => handleLabelChange(e.target.value)}
              placeholder="Payment summary label..."
              className="w-full bg-transparent text-[15px] font-semibold text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]/75 focus:outline-none"
            />
            <span className="shrink-0 rounded-full border border-[#F9CFC4] bg-[#FEF3F0] px-2.5 py-0.5 font-mono text-[11px] font-medium text-[#E04826]">
              {(block.paymentProvider ?? 'mollie') === 'stripe'
                ? 'Stripe'
                : 'Mollie · EU'}
            </span>
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-[var(--border-hairline)] pt-2 text-[12px] text-[var(--text-secondary)]">
            <span className="truncate font-mono">
              {(block.currency ?? 'EUR').toUpperCase()} · expr:{' '}
              {block.amountExpression || 'onBeforePay()'}
            </span>
            <span className="shrink-0 text-[11.5px] text-[var(--text-tertiary)]">
              Server-verified checkout
            </span>
          </div>
        </div>
      )}

      {block.type === 'hidden' && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed border-[var(--border-input)] bg-[var(--surface-subtle)] px-3 py-2 text-[13px]">
          <div className="flex min-w-0 items-center gap-2">
            <EyeOff className="h-3.5 w-3.5 shrink-0 text-[var(--text-tertiary)]" />
            <span className="text-[12px] text-[var(--text-tertiary)]">
              Hidden ·
            </span>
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
              className="w-36 min-w-0 bg-transparent font-mono text-[12.5px] font-medium text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]/70 focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleSettings({ blockId: block.id });
            }}
            className="font-mono text-[11px] text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
          >
            {block.defaultValue
              ? `default: "${block.defaultValue}"`
              : `?${block.key || 'key'}=`}
          </button>
        </div>
      )}

      {block.type === 'section' && (
        <div className="border-l-2 border-[var(--border-hairline)] pl-4">
          <div className="flex flex-wrap items-center gap-2">
            <Layers className="h-3.5 w-3.5 shrink-0 text-[var(--text-tertiary)]" />
            <input
              type="text"
              value={block.label}
              onChange={(e) => handleLabelChange(e.target.value)}
              placeholder="Section title..."
              className="min-w-[120px] flex-1 bg-transparent text-[16px] font-semibold tracking-[-0.01em] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]/70 focus:outline-none"
            />
            {block.visibleIf && block.visibleIf.trim().length > 0 && (
              <span
                title={`if: ${block.visibleIf.trim()}`}
                className="max-w-[200px] truncate rounded bg-[var(--surface-subtle)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--text-tertiary)]"
              >
                if: {block.visibleIf.trim()}
              </span>
            )}
            {block.collapsible && (
              <span className="rounded bg-[var(--surface-subtle)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--text-tertiary)]">
                {block.defaultCollapsed ? 'collapsed' : 'collapsible'}
              </span>
            )}
          </div>

          <div className="mt-2 space-y-1.5">
            {(block.children?.length ?? 0) === 0 ? (
              <p className="py-1 text-[13px] text-[var(--text-tertiary)]">
                Empty section — add fields below.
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
                    className={`group/child flex items-center justify-between gap-2 rounded-md py-1.5 transition-colors ${
                      isChildSelected
                        ? 'bg-[var(--surface-hover)] -mx-2 px-2'
                        : 'hover:bg-[var(--surface-subtle)] -mx-2 px-2'
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <span className="shrink-0 text-[var(--text-tertiary)]">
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
                        placeholder={`${getCatalogItem(child.type).shortLabel} label`}
                        className="min-w-0 flex-1 bg-transparent text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]/75 focus:outline-none"
                      />
                      {child.required && (
                        <span className="text-[13px] text-[var(--danger)]">
                          *
                        </span>
                      )}
                      <span className="hidden shrink-0 font-mono text-[11px] text-[var(--text-tertiary)] sm:inline">
                        {child.key}
                      </span>
                    </div>

                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover/child:opacity-100 focus-within:opacity-100"
                    >
                      <button
                        type="button"
                        title="Move field up"
                        aria-label="Move section field up"
                        disabled={childIdx === 0}
                        onClick={() =>
                          onMoveRepeaterChild(block.id, childIdx, -1)
                        }
                        className="rounded p-1 text-[var(--text-tertiary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] disabled:opacity-30"
                      >
                        <ArrowUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        title="Move field down"
                        aria-label="Move section field down"
                        disabled={
                          childIdx === (block.children?.length ?? 0) - 1
                        }
                        onClick={() =>
                          onMoveRepeaterChild(block.id, childIdx, 1)
                        }
                        className="rounded p-1 text-[var(--text-tertiary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] disabled:opacity-30"
                      >
                        <ArrowDown className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        title="Field settings"
                        aria-label="Section field settings"
                        onClick={() => onOpenChildSettings(block.id, child.id)}
                        className="rounded p-1 text-[var(--text-tertiary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
                      >
                        <Settings className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        title="Remove field"
                        aria-label="Remove section field"
                        onClick={() =>
                          onDeleteRepeaterChild(block.id, child.id)
                        }
                        className="rounded p-1 text-[var(--text-tertiary)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger)]"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}

            {/* + Add field to section */}
            <div onClick={(e) => e.stopPropagation()} className="relative pt-1">
              <button
                ref={sectionPickerAnchorRef}
                type="button"
                onClick={() => {
                  setSectionPickerOpen((prev) => !prev);
                  setSectionPickerQuery('');
                  setSectionPickerIdx(0);
                }}
                className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[12px] text-[var(--text-tertiary)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
              >
                <Plus className="h-3.5 w-3.5" />
                Add field to section
              </button>

              {sectionPickerOpen && (
                <div className="relative">
                  <SlashCommandMenu
                    query={sectionPickerQuery}
                    activeIndex={sectionPickerIdx}
                    allowedTypes={SECTION_CHILD_TYPES}
                    anchorRef={sectionPickerAnchorRef}
                    showSearchInput
                    onQueryChange={setSectionPickerQuery}
                    onHoverIndex={setSectionPickerIdx}
                    onSelect={(childType) => {
                      onAddRepeaterChild(block.id, childType);
                      setSectionPickerOpen(false);
                      setSectionPickerQuery('');
                    }}
                    onClose={() => {
                      setSectionPickerOpen(false);
                      setSectionPickerQuery('');
                    }}
                    headerLabel="Add to section"
                  />
                </div>
              )}
            </div>
          </div>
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
              className="w-full bg-transparent text-[15px] font-medium text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]/75 focus:outline-none"
            />
            {block.required && (
              <span className="text-[15px] font-medium text-[var(--danger)]">
                *
              </span>
            )}
          </div>

          {/* Subtle left-accent indentation — NO heavy double-nested cards */}
          <div className="mt-2 space-y-2 border-l-2 border-[var(--border-hairline)] pl-4">
            {(block.children?.length ?? 0) === 0 ? (
              <p className="py-1 text-[13px] text-[var(--text-tertiary)]">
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
                        ? 'bg-[var(--surface-hover)] -mx-2 px-2'
                        : 'hover:bg-[var(--surface-subtle)] -mx-2 px-2'
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <span className="shrink-0 text-[var(--text-tertiary)]">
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
                        className="min-w-0 flex-1 bg-transparent text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]/75 focus:outline-none"
                      />
                      {child.required && (
                        <span className="text-[13px] text-[var(--danger)]">
                          *
                        </span>
                      )}
                      <span className="hidden shrink-0 font-mono text-[11px] text-[var(--text-tertiary)] sm:inline">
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
                        className="rounded p-1 text-[var(--text-tertiary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] disabled:opacity-30"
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
                        className="rounded p-1 text-[var(--text-tertiary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] disabled:opacity-30"
                      >
                        <ArrowDown className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        title="Child field settings"
                        aria-label="Child field settings"
                        onClick={() => onOpenChildSettings(block.id, child.id)}
                        className="rounded p-1 text-[var(--text-tertiary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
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
                        className="rounded p-1 text-[var(--text-tertiary)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger)]"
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
                className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[12px] text-[var(--text-tertiary)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
              >
                <Plus className="h-3.5 w-3.5" />
                Add child field
              </button>

              {childPickerOpen && (
                <div className="font-tally-sans absolute left-0 top-full z-30 mt-1 max-h-64 w-56 overflow-y-auto rounded-lg border border-[var(--border-input)] bg-[var(--surface-canvas)] p-1 shadow-[0_8px_24px_rgba(15,15,15,0.12)]">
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
                        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12.5px] text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                      >
                        <BlockTypeIcon
                          type={childType}
                          className="h-3.5 w-3.5 text-[var(--text-secondary)]"
                        />
                        <span>{meta.label}</span>
                        <span className="ml-auto font-mono text-[10px] text-[var(--text-tertiary)]">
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
        <div className="mt-1 flex max-w-full items-center gap-1.5 overflow-hidden font-mono text-[11px] text-[var(--text-tertiary)]">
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
              className="shrink-0 cursor-pointer text-left transition-colors hover:text-[var(--accent-blue)] hover:underline"
            >
              key: {block.key}
            </button>
          )}
          {showKeyHint && logicHint && (
            <span
              aria-hidden="true"
              className="shrink-0 text-[var(--border-input)]"
            >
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
              className="min-w-0 max-w-full truncate text-left transition-colors hover:text-[var(--text-secondary)]"
            >
              {logicHint}
            </button>
          )}
        </div>
      )}

      {/* Insert-below Slash Menu opened from gutter '+' */}
      {insertMenuOpen && (
        <div onClick={(e) => e.stopPropagation()} className="relative">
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
