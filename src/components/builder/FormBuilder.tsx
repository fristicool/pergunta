'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Code2,
  ExternalLink,
  Loader2,
  Play,
  Plus,
  Save,
  SlidersHorizontal,
} from 'lucide-react';
import {
  SLUG_REGEX,
  type Block,
  type BlockType,
  type FormRecord,
} from '@/lib/types';
import {
  createNewBlock,
  duplicateBlock,
  filterBlockCatalog,
  generateBlockId,
} from './block-catalog';
import { BlockCard, type SelectionState } from './BlockCard';
import { BlockInspector } from './BlockInspector';
import {
  ScriptsDrawer,
  type FormDraftPayload,
  type ScriptTab,
} from './ScriptsDrawer';
import { SlashCommandMenu } from './SlashCommandMenu';

interface FormBuilderProps {
  initialForm: FormRecord;
}

function serializeDraft(draft: FormDraftPayload): string {
  return JSON.stringify({
    title: draft.title,
    slug: draft.slug,
    description: draft.description,
    blocks: draft.blocks,
    clientScript: draft.clientScript,
    serverScript: draft.serverScript,
  });
}

export function FormBuilder({ initialForm }: FormBuilderProps) {
  const router = useRouter();

  const [title, setTitle] = useState(initialForm.title);
  const [slug, setSlug] = useState(initialForm.slug);
  const [description, setDescription] = useState(initialForm.description);
  const [blocks, setBlocks] = useState<Block[]>(initialForm.blocks);
  const [clientScript, setClientScript] = useState(initialForm.clientScript);
  const [serverScript, setServerScript] = useState(initialForm.serverScript);

  const initialSnapshot = useMemo(
    () =>
      serializeDraft({
        title: initialForm.title,
        slug: initialForm.slug,
        description: initialForm.description,
        blocks: initialForm.blocks,
        clientScript: initialForm.clientScript,
        serverScript: initialForm.serverScript,
      }),
    [initialForm]
  );

  const [savedSnapshot, setSavedSnapshot] = useState(initialSnapshot);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'error'>('idle');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isPreviewing, setIsPreviewing] = useState(false);

  const [selection, setSelection] = useState<SelectionState | null>(null);
  const [isScriptsOpen, setIsScriptsOpen] = useState(false);
  const [activeScriptTab, setActiveScriptTab] = useState<ScriptTab>('client');

  // Bottom Notion-style slash command line + "+ Add Block" button
  const [bottomCmd, setBottomCmd] = useState('');
  const [bottomMenuOpen, setBottomMenuOpen] = useState(false);
  const [bottomMenuIndex, setBottomMenuIndex] = useState(0);
  const bottomInputRef = useRef<HTMLInputElement>(null);
  const bottomCommandAreaRef = useRef<HTMLDivElement>(null);

  const draft: FormDraftPayload = useMemo(
    () => ({
      title,
      slug,
      description,
      blocks,
      clientScript,
      serverScript,
    }),
    [title, slug, description, blocks, clientScript, serverScript]
  );

  const currentSnapshot = useMemo(() => serializeDraft(draft), [draft]);
  const hasUnsavedChanges = currentSnapshot !== savedSnapshot;
  const isSlugValid = SLUG_REGEX.test(slug.trim());
  const hasScripts =
    clientScript.trim().length > 0 || serverScript.trim().length > 0;

  // Reset error status automatically when user edits after an error
  useEffect(() => {
    if (saveState === 'error') {
      setSaveState('idle');
      setSaveError(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentSnapshot]);

  const handleSave = useCallback(async (): Promise<FormRecord | null> => {
    const trimmedTitle = title.trim();
    const trimmedSlug = slug.trim();

    if (!trimmedTitle) {
      setSaveState('error');
      setSaveError('Form title cannot be empty');
      return null;
    }

    if (!SLUG_REGEX.test(trimmedSlug)) {
      setSaveState('error');
      setSaveError('Slug must use lowercase letters, numbers, and hyphens');
      return null;
    }

    setSaveState('saving');
    setSaveError(null);

    try {
      const response = await fetch(`/api/forms/${initialForm.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: trimmedTitle,
          slug: trimmedSlug,
          description,
          blocks,
          clientScript,
          serverScript,
        }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        form?: FormRecord;
        error?: string;
      };

      if (!response.ok || !data.form) {
        setSaveState('error');
        setSaveError(data.error || `Failed to save (HTTP ${response.status})`);
        return null;
      }

      const saved = data.form;
      setTitle(saved.title);
      setSlug(saved.slug);
      setDescription(saved.description);
      setBlocks(saved.blocks);
      setClientScript(saved.clientScript);
      setServerScript(saved.serverScript);

      setSavedSnapshot(
        serializeDraft({
          title: saved.title,
          slug: saved.slug,
          description: saved.description,
          blocks: saved.blocks,
          clientScript: saved.clientScript,
          serverScript: saved.serverScript,
        })
      );
      setSaveState('idle');
      setSaveError(null);
      return saved;
    } catch (err) {
      setSaveState('error');
      setSaveError(
        err instanceof Error ? err.message : 'Network error while saving'
      );
      return null;
    }
  }, [
    initialForm.id,
    title,
    slug,
    description,
    blocks,
    clientScript,
    serverScript,
  ]);

  // Cmd/Ctrl+S keyboard shortcut
  const saveRef = useRef(handleSave);
  saveRef.current = handleSave;

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void saveRef.current();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handlePreview = async () => {
    if (isPreviewing) return;
    setIsPreviewing(true);
    try {
      let targetSlug = slug.trim() || initialForm.slug;
      if (hasUnsavedChanges) {
        const saved = await handleSave();
        if (!saved) {
          setIsPreviewing(false);
          return;
        }
        targetSlug = saved.slug;
      }
      router.push(`/f/${encodeURIComponent(targetSlug)}?debug=1`);
    } finally {
      setIsPreviewing(false);
    }
  };

  // Block mutations
  const handleInsertBlock = (type: BlockType) => {
    const newBlock = createNewBlock(type, blocks);
    setBlocks((prev) => [...prev, newBlock]);
    setSelection({ blockId: newBlock.id });
    setBottomCmd('');
    setBottomMenuOpen(false);
    setBottomMenuIndex(0);
  };

  const handleUpdateBlock = useCallback(
    (blockId: string, updater: (prev: Block) => Block) => {
      setBlocks((prev) =>
        prev.map((block) => (block.id === blockId ? updater(block) : block))
      );
    },
    []
  );

  const handleConvertBlock = useCallback(
    (blockId: string, newType: BlockType) => {
      const others = blocks.filter((b) => b.id !== blockId);
      const replacement = createNewBlock(newType, others);
      setBlocks((prev) =>
        prev.map((b) => (b.id === blockId ? replacement : b))
      );
      setSelection({ blockId: replacement.id });
    },
    [blocks]
  );

  const handleMoveBlock = useCallback((index: number, direction: -1 | 1) => {
    setBlocks((prev) => {
      const targetIdx = index + direction;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(targetIdx, 0, moved);
      return next;
    });
  }, []);

  const handleDuplicateBlock = useCallback(
    (index: number) => {
      const source = blocks[index];
      if (!source) return;
      const copy = duplicateBlock(source, blocks);
      setBlocks((prev) => {
        const next = [...prev];
        next.splice(index + 1, 0, copy);
        return next;
      });
      setSelection({ blockId: copy.id });
    },
    [blocks]
  );

  const handleDeleteBlock = useCallback((blockId: string) => {
    setBlocks((prev) => prev.filter((b) => b.id !== blockId));
    setSelection((prev) => (prev?.blockId === blockId ? null : prev));
  }, []);

  // Repeater child mutations
  const handleAddRepeaterChild = useCallback(
    (repeaterId: string, childType: BlockType) => {
      const repeater = blocks.find((b) => b.id === repeaterId);
      if (!repeater) return;
      const existingChildren = repeater.children ?? [];
      const newChild = createNewBlock(childType, existingChildren);
      newChild.id = generateBlockId('child');
      setBlocks((prev) =>
        prev.map((block) => {
          if (block.id !== repeaterId) return block;
          return {
            ...block,
            children: [...(block.children ?? []), newChild],
          };
        })
      );
      setSelection({ blockId: repeaterId, childId: newChild.id });
    },
    [blocks]
  );

  const handleMoveRepeaterChild = useCallback(
    (repeaterId: string, childIndex: number, direction: -1 | 1) => {
      setBlocks((prev) =>
        prev.map((block) => {
          if (block.id !== repeaterId) return block;
          const children = [...(block.children ?? [])];
          const targetIdx = childIndex + direction;
          if (targetIdx < 0 || targetIdx >= children.length) return block;
          const [moved] = children.splice(childIndex, 1);
          children.splice(targetIdx, 0, moved);
          return { ...block, children };
        })
      );
    },
    []
  );

  const handleDeleteRepeaterChild = useCallback(
    (repeaterId: string, childId: string) => {
      setBlocks((prev) =>
        prev.map((block) => {
          if (block.id !== repeaterId) return block;
          return {
            ...block,
            children: (block.children ?? []).filter((c) => c.id !== childId),
          };
        })
      );
      setSelection((prev) =>
        prev?.blockId === repeaterId && prev.childId === childId
          ? { blockId: repeaterId }
          : prev
      );
    },
    []
  );

  // Sync from JSON editor back to visual state
  const handleSyncFromJson = useCallback((next: FormDraftPayload) => {
    setTitle(next.title);
    setSlug(next.slug);
    setDescription(next.description);
    setBlocks(next.blocks);
    setClientScript(next.clientScript);
    setServerScript(next.serverScript);
  }, []);

  // Resolve active inspector target (top-level block OR repeater child)
  const inspectorTarget = useMemo(() => {
    if (!selection) {
      return { block: null, parentRepeater: null, siblingKeys: [] as string[] };
    }
    const parent = blocks.find((b) => b.id === selection.blockId) ?? null;
    if (!parent) {
      return { block: null, parentRepeater: null, siblingKeys: [] as string[] };
    }
    if (selection.childId) {
      const children = parent.children ?? [];
      const child = children.find((c) => c.id === selection.childId) ?? null;
      if (!child) {
        return {
          block: parent,
          parentRepeater: null,
          siblingKeys: blocks
            .filter((b) => b.id !== parent.id)
            .map((b) => b.key),
        };
      }
      return {
        block: child,
        parentRepeater: parent,
        siblingKeys: children
          .filter((c) => c.id !== child.id)
          .map((c) => c.key),
      };
    }
    return {
      block: parent,
      parentRepeater: null,
      siblingKeys: blocks.filter((b) => b.id !== parent.id).map((b) => b.key),
    };
  }, [blocks, selection]);

  const handleInspectorChange = useCallback(
    (updater: (prev: Block) => Block) => {
      if (!selection) return;
      if (selection.childId) {
        const { blockId, childId } = selection;
        setBlocks((prev) =>
          prev.map((block) => {
            if (block.id !== blockId) return block;
            return {
              ...block,
              children: (block.children ?? []).map((child) =>
                child.id === childId ? updater(child) : child
              ),
            };
          })
        );
      } else {
        handleUpdateBlock(selection.blockId, updater);
      }
    },
    [selection, handleUpdateBlock]
  );

  const handleInspectorDelete = useCallback(() => {
    if (!selection) return;
    if (selection.childId) {
      handleDeleteRepeaterChild(selection.blockId, selection.childId);
    } else {
      handleDeleteBlock(selection.blockId);
    }
  }, [selection, handleDeleteBlock, handleDeleteRepeaterChild]);

  // Bottom slash command line handlers
  const bottomSlashQuery = bottomCmd.startsWith('/')
    ? bottomCmd.slice(1)
    : bottomCmd;
  const bottomSlashMatches = bottomMenuOpen
    ? filterBlockCatalog(bottomSlashQuery)
    : [];

  const handleBottomCmdChange = (val: string) => {
    setBottomCmd(val);
    if (val.startsWith('/')) {
      setBottomMenuOpen(true);
      setBottomMenuIndex(0);
    } else if (val.length === 0) {
      setBottomMenuOpen(false);
    }
  };

  const handleBottomCmdKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!bottomMenuOpen) {
      if (e.key === 'Enter' && bottomCmd.trim().length > 0) {
        e.preventDefault();
        // Create a paragraph block with typed text if user didn't use '/'
        const newPara = createNewBlock('paragraph', blocks);
        newPara.label = bottomCmd.trim();
        setBlocks((prev) => [...prev, newPara]);
        setSelection({ blockId: newPara.id });
        setBottomCmd('');
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (bottomSlashMatches.length > 0) {
        setBottomMenuIndex((prev) => (prev + 1) % bottomSlashMatches.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (bottomSlashMatches.length > 0) {
        setBottomMenuIndex(
          (prev) =>
            (prev - 1 + bottomSlashMatches.length) % bottomSlashMatches.length
        );
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = bottomSlashMatches[bottomMenuIndex];
      if (target) {
        handleInsertBlock(target.type);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setBottomMenuOpen(false);
    }
  };

  const handleOpenAddBlockMenu = () => {
    setBottomCmd('/');
    setBottomMenuOpen(true);
    setBottomMenuIndex(0);
    setTimeout(() => {
      bottomInputRef.current?.focus();
    }, 0);
  };

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[var(--bg-page)]">
      {/* Top Bar */}
      <header className="z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-page)] px-4">
        {/* Left: Back + Slug badge */}
        <div className="flex min-w-0 items-center gap-3">
          <Link
            href="/"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--fg-primary)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Dashboard</span>
          </Link>

          <span className="h-4 w-px bg-[var(--border-subtle)]" />

          {/* Editable slug badge */}
          <div
            className={`flex min-w-0 items-center rounded-lg border bg-[var(--bg-subtle)] px-2 py-1 transition-colors ${
              isSlugValid
                ? 'border-[var(--border-subtle)] focus-within:border-[var(--fg-primary)] focus-within:bg-[var(--bg-page)]'
                : 'border-[var(--danger)] bg-[var(--danger-bg)]'
            }`}
          >
            <span className="select-none font-mono text-xs text-[var(--fg-muted)]">
              /f/
            </span>
            <input
              type="text"
              aria-label="Form slug"
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              placeholder="my-form-slug"
              className="w-36 min-w-0 bg-transparent font-mono text-xs text-[var(--fg-primary)] focus:outline-none sm:w-52"
            />
          </div>
        </div>

        {/* Right: Save Status + Actions */}
        <div className="flex shrink-0 items-center gap-2">
          {/* Save status indicator */}
          <div
            aria-live="polite"
            className="hidden items-center gap-1.5 text-xs md:flex"
          >
            {saveState === 'saving' && (
              <span className="inline-flex items-center gap-1.5 text-[var(--fg-muted)]">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Saving...
              </span>
            )}
            {saveState === 'error' && (
              <span
                title={saveError ?? 'Save failed'}
                className="inline-flex max-w-[200px] items-center gap-1 truncate rounded-md bg-[var(--danger-bg)] px-2 py-0.5 text-[var(--danger)]"
              >
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{saveError ?? 'Save error'}</span>
              </span>
            )}
            {saveState === 'idle' && hasUnsavedChanges && (
              <span className="inline-flex items-center gap-1.5 text-amber-700">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                Unsaved changes
              </span>
            )}
            {saveState === 'idle' && !hasUnsavedChanges && (
              <span className="inline-flex items-center gap-1 text-[var(--fg-muted)]">
                <Check className="h-3.5 w-3.5 text-[var(--success)]" />
                Saved
              </span>
            )}
          </div>

          {/* Save button */}
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saveState === 'saving'}
            title="Save changes (Cmd/Ctrl+S)"
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-60 ${
              hasUnsavedChanges
                ? 'border-[var(--fg-primary)] bg-[var(--fg-primary)] text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-page)] text-[var(--fg-primary)] hover:bg-[var(--bg-subtle)]'
            }`}
          >
            <Save className="h-3.5 w-3.5" />
            <span>Save</span>
          </button>

          {/* </> Scripts Drawer Toggle */}
          <button
            type="button"
            onClick={() => setIsScriptsOpen((prev) => !prev)}
            aria-pressed={isScriptsOpen}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
              isScriptsOpen
                ? 'border-[var(--fg-primary)] bg-[var(--fg-primary)] text-[var(--accent-fg)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-page)] text-[var(--fg-primary)] hover:bg-[var(--bg-subtle)]'
            }`}
          >
            <Code2 className="h-3.5 w-3.5" />
            <span>Scripts</span>
            {hasScripts && !isScriptsOpen && (
              <span
                className="h-1.5 w-1.5 rounded-full bg-emerald-500"
                title="Form contains custom scripts"
              />
            )}
          </button>

          {/* Preview button (saves unsaved changes first, then opens /f/[slug]?debug=1) */}
          <div className="flex items-center">
            <button
              type="button"
              onClick={() => void handlePreview()}
              disabled={isPreviewing || saveState === 'saving'}
              className="inline-flex items-center gap-1.5 rounded-l-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-muted)] disabled:opacity-60"
            >
              {isPreviewing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
              <span>Preview</span>
            </button>
            <Link
              href={`/f/${encodeURIComponent(slug.trim() || initialForm.slug)}?debug=1`}
              target="_blank"
              rel="noreferrer"
              title="Open live preview with DevTools in new tab"
              aria-label="Open live preview in new tab"
              className="inline-flex items-center rounded-r-lg border border-l-0 border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2 py-1.5 text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-muted)] hover:text-[var(--fg-primary)]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </header>

      {/* Mobile error banner if save failed */}
      {saveState === 'error' && saveError && (
        <div
          role="alert"
          className="flex items-center gap-2 border-b border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-2 text-xs text-[var(--danger)] md:hidden"
        >
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span>{saveError}</span>
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Document Canvas */}
        <main
          onClick={() => setSelection(null)}
          className="min-w-0 flex-1 overflow-y-auto bg-[var(--bg-page)]"
        >
          <div className="mx-auto max-w-2xl px-6 pb-40 pt-10 sm:px-10 sm:pt-12">
            {/* Inline editable Form Title & Description */}
            <div onClick={(e) => e.stopPropagation()} className="mb-8 space-y-2">
              <input
                type="text"
                aria-label="Form title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Untitled Form"
                className="w-full bg-transparent text-3xl font-bold tracking-tight text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)]/50 focus:outline-none sm:text-4xl"
              />
              <textarea
                aria-label="Form description"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Add a brief description for respondents (optional)..."
                className="w-full resize-none bg-transparent text-sm leading-relaxed text-[var(--fg-secondary)] placeholder:text-[var(--fg-muted)]/60 focus:outline-none"
              />
            </div>

            <div className="mb-6 border-t border-[var(--border-subtle)]" />

            {/* Interactive Block List */}
            <div
              onClick={(e) => e.stopPropagation()}
              className="space-y-2.5"
            >
              {blocks.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)]/50 px-6 py-10 text-center">
                  <p className="text-sm font-medium text-[var(--fg-primary)]">
                    Your form canvas is empty
                  </p>
                  <p className="mt-1 text-xs text-[var(--fg-muted)]">
                    Type <kbd className="rounded border border-[var(--border-subtle)] bg-[var(--bg-page)] px-1.5 py-0.5 font-mono text-[11px]">/</kbd> below or click{' '}
                    <span className="font-medium text-[var(--fg-secondary)]">
                      + Add Block
                    </span>{' '}
                    to start building.
                  </p>
                </div>
              ) : (
                blocks.map((block, idx) => (
                  <BlockCard
                    key={block.id}
                    block={block}
                    index={idx}
                    totalBlocks={blocks.length}
                    selection={selection}
                    onSelect={setSelection}
                    onUpdate={handleUpdateBlock}
                    onConvertBlock={handleConvertBlock}
                    onMove={handleMoveBlock}
                    onDuplicate={handleDuplicateBlock}
                    onDelete={handleDeleteBlock}
                    onAddRepeaterChild={handleAddRepeaterChild}
                    onMoveRepeaterChild={handleMoveRepeaterChild}
                    onDeleteRepeaterChild={handleDeleteRepeaterChild}
                  />
                ))
              )}
            </div>

            {/* Dedicated Notion-style Bottom Slash Command Line + "+ Add Block" button */}
            <div
              ref={bottomCommandAreaRef}
              onClick={(e) => e.stopPropagation()}
              className="relative mt-6 pt-2"
            >
              <div className="flex items-center gap-2 rounded-xl border border-transparent px-3 py-2 transition-colors focus-within:border-[var(--border-subtle)] focus-within:bg-[var(--bg-subtle)]/40 hover:bg-[var(--bg-subtle)]/40">
                <span className="select-none font-mono text-xs text-[var(--fg-muted)]">
                  /
                </span>
                <input
                  ref={bottomInputRef}
                  type="text"
                  aria-label="Type slash to insert a block"
                  value={bottomCmd}
                  onChange={(e) => handleBottomCmdChange(e.target.value)}
                  onKeyDown={handleBottomCmdKeyDown}
                  placeholder="Type '/' to insert a block..."
                  className="w-full bg-transparent text-sm text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)] focus:outline-none"
                />
              </div>

              {bottomMenuOpen && (
                <div className="relative">
                  <SlashCommandMenu
                    query={bottomSlashQuery}
                    activeIndex={Math.min(
                      bottomMenuIndex,
                      Math.max(0, bottomSlashMatches.length - 1)
                    )}
                    anchorRef={bottomCommandAreaRef}
                    onHoverIndex={setBottomMenuIndex}
                    onSelect={handleInsertBlock}
                    onClose={() => {
                      setBottomMenuOpen(false);
                      if (bottomCmd === '/') setBottomCmd('');
                    }}
                  />
                </div>
              )}

              <div className="mt-3 flex items-center gap-3">
                <button
                  type="button"
                  onClick={handleOpenAddBlockMenu}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-page)] px-3 py-1.5 text-xs font-medium text-[var(--fg-secondary)] shadow-2xs transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] hover:text-[var(--fg-primary)]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Block
                </button>

                {isScriptsOpen && selection && (
                  <button
                    type="button"
                    onClick={() => setIsScriptsOpen(false)}
                    className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--fg-primary)]"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    Inspect selected block
                  </button>
                )}
              </div>
            </div>
          </div>
        </main>

        {/* Right Split Pane: Scripts Drawer OR Block Inspector */}
        {isScriptsOpen ? (
          <div className="fixed inset-0 top-14 z-30 flex md:static md:w-[50%] md:min-w-[400px] md:max-w-[680px] md:shrink-0">
            <ScriptsDrawer
              activeTab={activeScriptTab}
              onTabChange={setActiveScriptTab}
              draft={draft}
              onClientScriptChange={setClientScript}
              onServerScriptChange={setServerScript}
              onSyncFromJson={handleSyncFromJson}
              onClose={() => setIsScriptsOpen(false)}
            />
          </div>
        ) : (
          <div
            className={`${
              inspectorTarget.block
                ? 'fixed inset-y-0 right-0 top-14 z-20 flex w-80 shadow-xl lg:static lg:shadow-none'
                : 'hidden lg:flex lg:w-80'
            } shrink-0 border-l border-[var(--border-subtle)] bg-[var(--bg-page)]`}
          >
            <BlockInspector
              block={inspectorTarget.block}
              parentRepeater={inspectorTarget.parentRepeater}
              siblingKeys={inspectorTarget.siblingKeys}
              onChange={handleInspectorChange}
              onDelete={handleInspectorDelete}
              onSelectParent={
                inspectorTarget.parentRepeater
                  ? () =>
                      setSelection({
                        blockId: inspectorTarget.parentRepeater!.id,
                      })
                  : undefined
              }
              onClose={() => setSelection(null)}
            />
          </div>
        )}
      </div>
    </div>
  );
}
