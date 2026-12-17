'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowRight,
  Code2,
  Eye,
  Loader2,
  Plus,
} from 'lucide-react';
import {
  buildOnChangeStub,
  findKeyReferences,
} from '@/lib/script-intellisense';
import {
  DEFAULT_ACCENT_COLOR,
  DEFAULT_SUBMIT_LABEL,
  SLUG_REGEX,
  type Block,
  type BlockType,
  type FormRecord,
  type FormTheme,
  type ScriptConfig,
  type ScriptFixture,
  type ScriptRevision,
  type SubmissionRecord,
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
  CoverBanner,
  HeaderCustomizer,
  type HeaderPopover,
} from './HeaderCustomizer';
import { ResponsesTab } from './ResponsesTab';
import {
  ScriptsDrawer,
  type CodeJumpState,
  type FormDraftPayload,
  type ScriptTab,
} from './ScriptsDrawer';
import { ShareTab } from './ShareTab';
import { SlashCommandMenu } from './SlashCommandMenu';

export type BuilderTab = 'build' | 'responses' | 'share';

interface FormBuilderProps {
  initialForm: FormRecord;
  initialSubmissions: SubmissionRecord[];
  initialRevisions?: ScriptRevision[];
  initialTab?: BuilderTab;
}

function normalizeTheme(theme?: FormTheme): FormTheme {
  if (!theme || typeof theme !== 'object') return {};
  const out: FormTheme = {};
  if (theme.cover) out.cover = theme.cover;
  if (theme.icon) out.icon = theme.icon;
  if (theme.accentColor) out.accentColor = theme.accentColor;
  if (theme.submitLabel) out.submitLabel = theme.submitLabel;
  return out;
}

function normalizeScriptConfig(config?: ScriptConfig): ScriptConfig {
  if (!config || typeof config !== 'object') {
    return { allowedDomains: [], secrets: {} };
  }
  return {
    allowedDomains: Array.isArray(config.allowedDomains)
      ? config.allowedDomains.map((d) => String(d).trim()).filter(Boolean)
      : [],
    secrets:
      config.secrets && typeof config.secrets === 'object'
        ? { ...config.secrets }
        : {},
  };
}

function insertOnChangeStubIntoScript(current: string, stub: string): string {
  const onChangeHeader = /(async\s+)?function\s+onChange\s*\([^)]*\)\s*\{/;
  const match = onChangeHeader.exec(current);
  if (match) {
    const insertAt = match.index + match[0].length;
    return `${current.slice(0, insertAt)}\n${stub}${current.slice(insertAt)}`;
  }

  const wrapped = `function onChange(fieldKey, value, form) {\n${stub}\n}\n`;
  if (current.trim().length === 0) {
    return wrapped;
  }
  return `${current.trimEnd()}\n\n${wrapped}`;
}

function serializeDraft(draft: FormDraftPayload): string {
  return JSON.stringify({
    title: draft.title,
    slug: draft.slug,
    description: draft.description,
    blocks: draft.blocks,
    clientScript: draft.clientScript,
    serverScript: draft.serverScript,
    theme: normalizeTheme(draft.theme),
    fixtures: draft.fixtures,
    scriptConfig: normalizeScriptConfig(draft.scriptConfig),
  });
}

export function FormBuilder({
  initialForm,
  initialSubmissions,
  initialRevisions = [],
  initialTab = 'build',
}: FormBuilderProps) {
  const router = useRouter();

  const [activeTab, setActiveTab] = useState<BuilderTab>(initialTab);
  const [submissions, setSubmissions] =
    useState<SubmissionRecord[]>(initialSubmissions);
  const [revisions, setRevisions] =
    useState<ScriptRevision[]>(initialRevisions);

  // Core editable form state
  const [title, setTitle] = useState(initialForm.title);
  const [slug, setSlug] = useState(initialForm.slug);
  const [description, setDescription] = useState(initialForm.description);
  const [blocks, setBlocks] = useState<Block[]>(initialForm.blocks);
  const [clientScript, setClientScript] = useState(initialForm.clientScript);
  const [serverScript, setServerScript] = useState(initialForm.serverScript);
  const [theme, setTheme] = useState<FormTheme>(() =>
    normalizeTheme(initialForm.theme)
  );
  const [fixtures, setFixtures] = useState<ScriptFixture[]>(
    () => initialForm.fixtures ?? []
  );
  const [scriptConfig, setScriptConfig] = useState<ScriptConfig>(() =>
    normalizeScriptConfig(initialForm.scriptConfig)
  );
  const [savedSlug, setSavedSlug] = useState(initialForm.slug);

  const initialSnapshot = useMemo(
    () =>
      serializeDraft({
        title: initialForm.title,
        slug: initialForm.slug,
        description: initialForm.description,
        blocks: initialForm.blocks,
        clientScript: initialForm.clientScript,
        serverScript: initialForm.serverScript,
        theme: normalizeTheme(initialForm.theme),
        fixtures: initialForm.fixtures ?? [],
        scriptConfig: normalizeScriptConfig(initialForm.scriptConfig),
      }),
    [initialForm]
  );

  const [savedSnapshot, setSavedSnapshot] = useState(initialSnapshot);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'error'>(
    'idle'
  );
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isPreviewing, setIsPreviewing] = useState(false);

  // Contextual UI state
  const [selection, setSelection] = useState<SelectionState | null>(null);
  const [isInspectorOpen, setIsInspectorOpen] = useState(false);
  const [isScriptsOpen, setIsScriptsOpen] = useState(false);
  const [activeScriptTab, setActiveScriptTab] = useState<ScriptTab>('client');
  const [codeJump, setCodeJump] = useState<CodeJumpState | null>(null);
  const [headerPopover, setHeaderPopover] = useState<HeaderPopover>(null);

  // HTML5 Drag-and-Drop state
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropTarget, setDropTarget] = useState<{
    index: number;
    position: 'before' | 'after';
  } | null>(null);

  // Bottom Notion-style slash command line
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
      theme: normalizeTheme(theme),
      fixtures,
      scriptConfig: normalizeScriptConfig(scriptConfig),
    }),
    [
      title,
      slug,
      description,
      blocks,
      clientScript,
      serverScript,
      theme,
      fixtures,
      scriptConfig,
    ]
  );

  const currentSnapshot = useMemo(() => serializeDraft(draft), [draft]);
  const hasUnsavedChanges = currentSnapshot !== savedSnapshot;
  const hasUnsavedSlug = slug.trim() !== savedSlug;
  const hasScripts =
    clientScript.trim().length > 0 || serverScript.trim().length > 0;

  useEffect(() => {
    if (saveState === 'error') {
      setSaveState('idle');
      setSaveError(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentSnapshot]);

  const switchTab = (next: BuilderTab) => {
    setActiveTab(next);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (next === 'build') {
        url.searchParams.delete('tab');
      } else {
        url.searchParams.set('tab', next);
      }
      window.history.replaceState(null, '', url.toString());
    }
  };

  const handleSave = useCallback(async (): Promise<FormRecord | null> => {
    const trimmedTitle = title.trim();
    const trimmedSlug = slug.trim();
    const cleanedTheme = normalizeTheme(theme);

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
          theme: cleanedTheme,
          fixtures,
          scriptConfig: normalizeScriptConfig(scriptConfig),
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
      const savedTheme = normalizeTheme(saved.theme);
      const savedFixtures = saved.fixtures ?? [];
      const savedConfig = normalizeScriptConfig(saved.scriptConfig);
      setTitle(saved.title);
      setSlug(saved.slug);
      setSavedSlug(saved.slug);
      setDescription(saved.description);
      setBlocks(saved.blocks);
      setClientScript(saved.clientScript);
      setServerScript(saved.serverScript);
      setTheme(savedTheme);
      setFixtures(savedFixtures);
      setScriptConfig(savedConfig);

      setSavedSnapshot(
        serializeDraft({
          title: saved.title,
          slug: saved.slug,
          description: saved.description,
          blocks: saved.blocks,
          clientScript: saved.clientScript,
          serverScript: saved.serverScript,
          theme: savedTheme,
          fixtures: savedFixtures,
          scriptConfig: savedConfig,
        })
      );
      setSaveState('idle');
      setSaveError(null);

      // Refresh script revisions history after saving
      void fetch(`/api/forms/${initialForm.id}/revisions`)
        .then((res) => (res.ok ? res.json() : null))
        .then((revData: { revisions?: ScriptRevision[] } | null) => {
          if (revData && Array.isArray(revData.revisions)) {
            setRevisions(revData.revisions);
          }
        })
        .catch(() => {
          // Non-fatal if revisions refresh fails
        });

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
    theme,
    fixtures,
    scriptConfig,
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

  // Selection & Settings Panel orchestration
  const handleSelectForFocus = useCallback((next: SelectionState) => {
    setSelection(next);
  }, []);

  const handleToggleSettings = useCallback((target: SelectionState) => {
    setIsScriptsOpen(false);
    setSelection((prev) => {
      const same =
        prev?.blockId === target.blockId && prev?.childId === target.childId;
      if (same && isInspectorOpen) {
        setIsInspectorOpen(false);
        return prev;
      }
      setIsInspectorOpen(true);
      return target;
    });
  }, [isInspectorOpen]);

  const handleOpenChildSettings = useCallback(
    (repeaterId: string, childId: string) => {
      setIsScriptsOpen(false);
      setSelection({ blockId: repeaterId, childId });
      setIsInspectorOpen(true);
    },
    []
  );

  const handleToggleScripts = () => {
    setIsScriptsOpen((prev) => {
      const next = !prev;
      if (next) {
        setIsInspectorOpen(false);
      }
      return next;
    });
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

  const handleInsertBelow = useCallback(
    (index: number, type: BlockType) => {
      const newBlock = createNewBlock(type, blocks);
      setBlocks((prev) => {
        const next = [...prev];
        next.splice(index + 1, 0, newBlock);
        return next;
      });
      setSelection({ blockId: newBlock.id });
    },
    [blocks]
  );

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
    setSelection((prev) => {
      if (prev?.blockId === blockId) {
        setIsInspectorOpen(false);
        return null;
      }
      return prev;
    });
  }, []);

  // Drag-and-drop handlers
  const handleDragStart = useCallback((index: number) => {
    setDragIndex(index);
  }, []);

  const handleDragOver = useCallback(
    (index: number, position: 'before' | 'after') => {
      if (dragIndex === null) return;
      if (
        dropTarget &&
        dropTarget.index === index &&
        dropTarget.position === position
      ) {
        return;
      }
      setDropTarget({ index, position });
    },
    [dragIndex, dropTarget]
  );

  const handleDrop = useCallback(
    (targetIndex: number, position: 'before' | 'after') => {
      if (dragIndex === null) return;
      setBlocks((prev) => {
        if (dragIndex < 0 || dragIndex >= prev.length) return prev;
        let insertAt = position === 'before' ? targetIndex : targetIndex + 1;
        if (dragIndex < insertAt) {
          insertAt -= 1;
        }
        if (insertAt === dragIndex) return prev;
        const next = [...prev];
        const [moved] = next.splice(dragIndex, 1);
        next.splice(insertAt, 0, moved);
        return next;
      });
      setDragIndex(null);
      setDropTarget(null);
    },
    [dragIndex]
  );

  const handleDragEnd = useCallback(() => {
    setDragIndex(null);
    setDropTarget(null);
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

  const handleUpdateRepeaterChild = useCallback(
    (
      repeaterId: string,
      childId: string,
      updater: (prev: Block) => Block
    ) => {
      setBlocks((prev) =>
        prev.map((block) => {
          if (block.id !== repeaterId) return block;
          return {
            ...block,
            children: (block.children ?? []).map((child) =>
              child.id === childId ? updater(child) : child
            ),
          };
        })
      );
    },
    []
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

  // Canvas <-> Code Jump handlers
  const handleJumpToCode = useCallback(
    (block: Block) => {
      setIsInspectorOpen(false);
      setIsScriptsOpen(true);
      setActiveScriptTab('client');
      const refs = findKeyReferences(clientScript, block.key);
      setCodeJump({
        block,
        refs,
        activeIndex: 0,
        token: Date.now(),
      });
    },
    [clientScript]
  );

  const handleCycleJumpRef = useCallback(() => {
    setCodeJump((prev) => {
      if (!prev || prev.refs.length <= 1) return prev;
      return {
        ...prev,
        activeIndex: (prev.activeIndex + 1) % prev.refs.length,
        token: Date.now(),
      };
    });
  }, []);

  const handleInsertOnChangeStub = useCallback(
    (block: Block) => {
      const stub = buildOnChangeStub(block);
      const nextScript = insertOnChangeStubIntoScript(clientScript, stub);
      setClientScript(nextScript);
      const refs = findKeyReferences(nextScript, block.key);
      setCodeJump({
        block,
        refs,
        activeIndex: 0,
        token: Date.now(),
      });
    },
    [clientScript]
  );

  const handleRestoreRevision = useCallback((revision: ScriptRevision) => {
    setClientScript(revision.clientScript);
    setServerScript(revision.serverScript);
  }, []);

  // Sync from JSON editor back to visual state
  const handleSyncFromJson = useCallback((next: FormDraftPayload) => {
    setTitle(next.title);
    setSlug(next.slug);
    setDescription(next.description);
    setBlocks(next.blocks);
    setClientScript(next.clientScript);
    setServerScript(next.serverScript);
    setTheme(normalizeTheme(next.theme));
    setFixtures(next.fixtures);
    setScriptConfig(normalizeScriptConfig(next.scriptConfig));
  }, []);

  // Resolve active inspector target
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
        handleUpdateRepeaterChild(
          selection.blockId,
          selection.childId,
          updater
        );
      } else {
        handleUpdateBlock(selection.blockId, updater);
      }
    },
    [selection, handleUpdateBlock, handleUpdateRepeaterChild]
  );

  const handleInspectorDelete = useCallback(() => {
    if (!selection) return;
    if (selection.childId) {
      handleDeleteRepeaterChild(selection.blockId, selection.childId);
    } else {
      handleDeleteBlock(selection.blockId);
    }
  }, [selection, handleDeleteBlock, handleDeleteRepeaterChild]);

  // Bottom slash command handlers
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

  const accentColor = theme.accentColor || DEFAULT_ACCENT_COLOR;
  const submitLabel = theme.submitLabel?.trim() || DEFAULT_SUBMIT_LABEL;

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-white">
      {/* Tally Top Navigation Bar */}
      <header className="z-30 flex h-12 shrink-0 items-center justify-between gap-3 border-b border-[#EBEBEA] bg-white px-4">
        {/* Left: Breadcrumb */}
        <div className="flex min-w-0 flex-1 items-center gap-1.5 text-[13px]">
          <Link
            href="/"
            className="shrink-0 text-[#787774] transition-colors hover:text-[#37352F]"
          >
            My Forms
          </Link>
          <span className="select-none text-[#DFDFDE]">/</span>
          <input
            type="text"
            aria-label="Form title breadcrumb"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Untitled form"
            className="min-w-0 max-w-[180px] truncate rounded px-1 py-0.5 font-medium text-[#37352F] placeholder:text-[#9B9A97] hover:bg-[#F5F5F4] focus:bg-[#F5F5F4] focus:outline-none sm:max-w-[240px]"
          />
        </div>

        {/* Center: 3-Tab Switcher (Build | Responses | Share) */}
        <nav
          aria-label="Form sections"
          className="flex h-full shrink-0 items-center gap-5 sm:gap-6"
        >
          <button
            type="button"
            onClick={() => switchTab('build')}
            className={`inline-flex h-full items-center border-b-2 text-[13px] transition-colors ${
              activeTab === 'build'
                ? 'border-[#191919] font-medium text-[#37352F]'
                : 'border-transparent text-[#787774] hover:text-[#37352F]'
            }`}
          >
            Build
          </button>

          <button
            type="button"
            onClick={() => switchTab('responses')}
            className={`inline-flex h-full items-center gap-1.5 border-b-2 text-[13px] transition-colors ${
              activeTab === 'responses'
                ? 'border-[#191919] font-medium text-[#37352F]'
                : 'border-transparent text-[#787774] hover:text-[#37352F]'
            }`}
          >
            <span>Responses</span>
            <span className="text-[11.5px] tabular-nums text-[#9B9A97]">
              {submissions.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => switchTab('share')}
            className={`inline-flex h-full items-center border-b-2 text-[13px] transition-colors ${
              activeTab === 'share'
                ? 'border-[#191919] font-medium text-[#37352F]'
                : 'border-transparent text-[#787774] hover:text-[#37352F]'
            }`}
          >
            Share
          </button>
        </nav>

        {/* Right: Quiet Save Status + Scripts + Preview + Save */}
        <div className="flex flex-1 items-center justify-end gap-2">
          {/* Save status */}
          <div
            aria-live="polite"
            className="hidden items-center text-[12px] lg:flex"
          >
            {saveState === 'saving' && (
              <span className="inline-flex items-center gap-1 text-[#9B9A97]">
                <Loader2 className="h-3 w-3 animate-spin" />
                Saving...
              </span>
            )}
            {saveState === 'error' && (
              <span
                title={saveError ?? 'Save failed'}
                className="inline-flex max-w-[160px] items-center gap-1 truncate text-[#D44C47]"
              >
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{saveError ?? 'Error'}</span>
              </span>
            )}
            {saveState === 'idle' && hasUnsavedChanges && (
              <span className="text-[#9B9A97]">Unsaved</span>
            )}
            {saveState === 'idle' && !hasUnsavedChanges && (
              <span className="text-[#9B9A97]">Saved</span>
            )}
          </div>

          {/* </> Scripts toggle (usable in Build tab) */}
          {activeTab === 'build' && (
            <button
              type="button"
              onClick={handleToggleScripts}
              aria-pressed={isScriptsOpen}
              title="Toggle client.js, onSubmit.js & JSON Sync"
              className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-[13px] transition-colors ${
                isScriptsOpen
                  ? 'border-[#191919] bg-[#F5F5F4] font-medium text-[#37352F]'
                  : 'border-[#EBEBEA] bg-white text-[#37352F] hover:bg-[#F5F5F4]'
              }`}
            >
              <Code2 className="h-3.5 w-3.5 text-[#787774]" />
              <span className="hidden sm:inline">Scripts</span>
              {hasScripts && (
                <span
                  className="h-1.5 w-1.5 rounded-full bg-[#0F766E]"
                  title="Form has custom scripts"
                />
              )}
            </button>
          )}

          {/* Preview button */}
          <button
            type="button"
            onClick={() => void handlePreview()}
            disabled={isPreviewing || saveState === 'saving'}
            title="Save and open live preview with DevTools"
            className="inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[13px] text-[#787774] transition-colors hover:bg-[#F5F5F4] hover:text-[#37352F] disabled:opacity-50"
          >
            {isPreviewing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Eye className="h-3.5 w-3.5" />
            )}
            <span className="hidden sm:inline">Preview</span>
          </button>

          {/* Primary Save button */}
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saveState === 'saving'}
            title="Save changes (Cmd/Ctrl+S)"
            className="inline-flex h-7 items-center gap-1.5 rounded-md bg-[#191919] px-3 text-[13px] font-medium text-white transition-colors hover:bg-[#2F2F2E] disabled:opacity-60"
          >
            {saveState === 'saving' ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : null}
            <span>Save</span>
          </button>
        </div>
      </header>

      {/* Error banner on narrow screens */}
      {saveState === 'error' && saveError && (
        <div
          role="alert"
          className="flex items-center gap-2 border-b border-[#F5C2C2] bg-[#FDF2F2] px-4 py-1.5 text-[12px] text-[#D44C47] lg:hidden"
        >
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span>{saveError}</span>
        </div>
      )}

      {/* Workspace Body */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {activeTab === 'build' && (
          <>
            {/* Pure White Document Canvas */}
            <main
              onClick={() => {
                if (headerPopover) setHeaderPopover(null);
              }}
              className="min-w-0 flex-1 overflow-y-auto bg-white"
            >
              {/* Full-width Cover Strip */}
              <CoverBanner
                cover={theme.cover}
                onChangeCover={() => setHeaderPopover('cover')}
                onRemoveCover={() =>
                  setTheme((prev) => ({ ...prev, cover: undefined }))
                }
              />

              {/* Centered Document Column (extra left room on md+ for hover gutter) */}
              <div className="mx-auto max-w-[688px] px-6 pb-28 pt-8 md:pl-20 md:pr-6">
                {/* Cover, Icon & Customize Ghost Toolbar */}
                <div onClick={(e) => e.stopPropagation()}>
                  <HeaderCustomizer
                    theme={theme}
                    slug={slug}
                    openPopover={headerPopover}
                    onOpenPopoverChange={setHeaderPopover}
                    onThemeChange={setTheme}
                    onSlugChange={setSlug}
                  />
                </div>

                {/* Inline Borderless Form Title & Description */}
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="mb-8 space-y-2"
                >
                  <input
                    type="text"
                    aria-label="Form title"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Form title"
                    className="w-full bg-transparent text-[32px] font-bold leading-tight tracking-[-0.03em] text-[#37352F] placeholder:text-[#D3D1CB] focus:outline-none"
                  />
                  <textarea
                    aria-label="Form description"
                    rows={Math.max(
                      1,
                      Math.min(4, Math.ceil((description.length || 1) / 72))
                    )}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Add a description..."
                    className="w-full resize-none bg-transparent text-[15px] leading-relaxed text-[#787774] placeholder:text-[#C4C3BF] focus:outline-none"
                  />
                </div>

                {/* Borderless Document Block Flow */}
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="space-y-3"
                >
                  {blocks.map((block, idx) => (
                    <BlockCard
                      key={block.id}
                      block={block}
                      index={idx}
                      totalBlocks={blocks.length}
                      isInspectorOpen={isInspectorOpen}
                      selection={selection}
                      isDragging={dragIndex === idx}
                      dropIndicator={
                        dropTarget?.index === idx ? dropTarget.position : null
                      }
                      onSelectForFocus={handleSelectForFocus}
                      onToggleSettings={handleToggleSettings}
                      onOpenChildSettings={handleOpenChildSettings}
                      onJumpToCode={handleJumpToCode}
                      onUpdate={handleUpdateBlock}
                      onUpdateRepeaterChild={handleUpdateRepeaterChild}
                      onInsertBelow={handleInsertBelow}
                      onConvertBlock={handleConvertBlock}
                      onMove={handleMoveBlock}
                      onDuplicate={handleDuplicateBlock}
                      onDelete={handleDeleteBlock}
                      onAddRepeaterChild={handleAddRepeaterChild}
                      onMoveRepeaterChild={handleMoveRepeaterChild}
                      onDeleteRepeaterChild={handleDeleteRepeaterChild}
                      onDragStart={handleDragStart}
                      onDragOver={handleDragOver}
                      onDrop={handleDrop}
                      onDragEnd={handleDragEnd}
                    />
                  ))}
                </div>

                {/* Bottom Notion-Style Slash Command Line */}
                <div
                  ref={bottomCommandAreaRef}
                  onClick={(e) => e.stopPropagation()}
                  className="relative mt-4 pt-1"
                >
                  <div className="flex items-center gap-2 py-1.5">
                    <input
                      ref={bottomInputRef}
                      type="text"
                      aria-label="Type slash to insert a block"
                      value={bottomCmd}
                      onChange={(e) => handleBottomCmdChange(e.target.value)}
                      onKeyDown={handleBottomCmdKeyDown}
                      placeholder="Type '/' to insert a block..."
                      className="w-full bg-transparent text-[15px] text-[#37352F] placeholder:text-[#C4C3BF] focus:outline-none"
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

                  <div className="mt-2 flex items-center justify-between gap-4">
                    <button
                      type="button"
                      onClick={handleOpenAddBlockMenu}
                      className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[12.5px] text-[#9B9A97] transition-colors hover:bg-[#F5F5F4] hover:text-[#37352F]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add block
                    </button>
                  </div>

                  {/* Subtle Submit Button Preview (click to customize) */}
                  <div className="mt-8 pt-2">
                    <button
                      type="button"
                      onClick={() => setHeaderPopover('customize')}
                      title="Click to customize submit button label & accent color"
                      style={{ backgroundColor: accentColor }}
                      className="inline-flex h-10 items-center gap-2 rounded-md px-5 text-[14px] font-medium text-white transition-opacity hover:opacity-90"
                    >
                      <span>{submitLabel}</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            </main>

            {/* Right Pane: Scripts Split Drawer OR Contextual Block Settings */}
            {isScriptsOpen ? (
              <div className="fixed inset-0 top-12 z-30 flex md:static md:w-[50%] md:min-w-[440px] md:max-w-[720px] md:shrink-0">
                <ScriptsDrawer
                  formId={initialForm.id}
                  activeTab={activeScriptTab}
                  onTabChange={setActiveScriptTab}
                  draft={draft}
                  submissions={submissions}
                  revisions={revisions}
                  codeJump={codeJump}
                  onCycleJumpRef={handleCycleJumpRef}
                  onInsertOnChangeStub={handleInsertOnChangeStub}
                  onDismissCodeJump={() => setCodeJump(null)}
                  onClientScriptChange={setClientScript}
                  onServerScriptChange={setServerScript}
                  onFixturesChange={setFixtures}
                  onScriptConfigChange={setScriptConfig}
                  onRestoreRevision={handleRestoreRevision}
                  onSyncFromJson={handleSyncFromJson}
                  onClose={() => setIsScriptsOpen(false)}
                />
              </div>
            ) : isInspectorOpen && inspectorTarget.block ? (
              <div className="fixed inset-y-0 right-0 top-12 z-30 flex w-[300px] border-l border-[#EBEBEA] bg-[#FBFBFB] shadow-lg md:static md:shrink-0 md:shadow-none">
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
                  onClose={() => setIsInspectorOpen(false)}
                />
              </div>
            ) : null}
          </>
        )}

        {activeTab === 'responses' && (
          <div className="min-w-0 flex-1 overflow-hidden">
            <ResponsesTab
              formId={initialForm.id}
              slug={slug.trim() || initialForm.slug}
              blocks={blocks}
              submissions={submissions}
              onSubmissionsChange={setSubmissions}
              onGoToShare={() => switchTab('share')}
            />
          </div>
        )}

        {activeTab === 'share' && (
          <div className="min-w-0 flex-1 overflow-hidden">
            <ShareTab
              title={title}
              slug={slug}
              blocks={blocks}
              hasUnsavedSlug={hasUnsavedSlug}
              onSlugChange={setSlug}
              onSave={handleSave}
            />
          </div>
        )}
      </div>
    </div>
  );
}
