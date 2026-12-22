'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import {
  AlertCircle,
  AlertTriangle,
  BookOpen,
  Braces,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Database,
  Eye,
  EyeOff,
  FlaskConical,
  Globe,
  History,
  KeyRound,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Server,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import {
  extractServerActionNames,
  generateTypedExport,
  lintFormScript,
  type LintDiagnostic,
} from '@/lib/script-intellisense';
import { SCRIPT_RECIPES, type ScriptRecipe } from '@/lib/script-recipes';
import {
  formJsonSchema,
  type Block,
  type FormEmailConfig,
  type FormTheme,
  type KvEntry,
  type ScriptConfig,
  type ScriptFixture,
  type ScriptRevision,
  type SubmissionRecord,
} from '@/lib/types';
import type { HighlightLineTarget } from './CodeEditor';
import { HistoryTab } from './HistoryTab';
import { TestBenchTab } from './TestBenchTab';

const CodeEditor = dynamic(
  () => import('./CodeEditor').then((mod) => mod.CodeEditor),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full items-center justify-center bg-[#282c34] font-mono text-xs text-zinc-400">
        Loading editor...
      </div>
    ),
  }
);

export type ScriptTab = 'client' | 'server' | 'test' | 'history' | 'json';

export interface FormDraftPayload {
  title: string;
  slug: string;
  description: string;
  blocks: Block[];
  clientScript: string;
  serverScript: string;
  theme: FormTheme;
  fixtures: ScriptFixture[];
  scriptConfig: ScriptConfig;
  emailConfig?: FormEmailConfig;
}

export interface CodeJumpState {
  block: Block;
  refs: Array<{ line: number; from: number; to: number }>;
  activeIndex: number;
  token: number;
}

interface ScriptsDrawerProps {
  formId: string;
  activeTab: ScriptTab;
  onTabChange: (tab: ScriptTab) => void;
  draft: FormDraftPayload;
  submissions: SubmissionRecord[];
  revisions: ScriptRevision[];
  codeJump: CodeJumpState | null;
  onCycleJumpRef: () => void;
  onInsertOnChangeStub: (block: Block) => void;
  onDismissCodeJump: () => void;
  onClientScriptChange: (next: string) => void;
  onServerScriptChange: (next: string) => void;
  onFixturesChange: (next: ScriptFixture[]) => void;
  onScriptConfigChange: (next: ScriptConfig) => void;
  onRestoreRevision: (revision: ScriptRevision) => void;
  onSyncFromJson: (next: FormDraftPayload) => void;
  onClose: () => void;
}

type JsonSubTab = 'sync' | 'types';
type TypedExportSection = 'typescript' | 'zod' | 'fetchSnippet' | 'curlSnippet';

const CLIENT_STARTER_TEMPLATE = `function onLoad(form) {
  console.log('[onLoad] Form ready');
}

function onChange(fieldKey, value, form) {
  console.log('[onChange]', fieldKey, value);
}

function onBeforeSubmit(form) {
  return true;
}
`;

const SERVER_STARTER_TEMPLATE = `async function onSubmit({ values, formMeta, ctx }) {
  console.log('[onSubmit] Received submission for', formMeta.slug);
  return {
    message: 'Submission received!',
    submittedKeys: Object.keys(values),
  };
}
`;

function offsetToLine(code: string, offset: number): number {
  let line = 1;
  const limit = Math.min(offset, code.length);
  for (let i = 0; i < limit; i++) {
    if (code.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

function parseKvInputValue(raw: string): unknown {
  const trimmed = raw.trim();
  if (trimmed === '') return '';
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (
      typeof parsed === 'number' ||
      typeof parsed === 'boolean' ||
      (typeof parsed === 'object' && parsed !== null)
    ) {
      return parsed;
    }
    if (typeof parsed === 'string' || parsed === null) {
      return parsed;
    }
    return raw;
  } catch {
    return raw;
  }
}

function formatKvValue(value: unknown): string {
  if (typeof value === 'string') return JSON.stringify(value);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function formatKvUpdatedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function buildPublicJsonDraft(draft: FormDraftPayload) {
  // Never serialize scriptConfig.secrets into JSON Sync!
  return {
    title: draft.title,
    slug: draft.slug,
    description: draft.description,
    blocks: draft.blocks,
    clientScript: draft.clientScript,
    serverScript: draft.serverScript,
    theme: draft.theme,
    fixtures: draft.fixtures,
    scriptConfig: {
      allowedDomains: draft.scriptConfig.allowedDomains,
    },
  };
}

function LintStatusPill({
  diagnostics,
  isOpen,
  onToggle,
}: {
  diagnostics: LintDiagnostic[];
  isOpen: boolean;
  onToggle: () => void;
}) {
  const errorCount = diagnostics.filter((d) => d.severity === 'error').length;
  const warningCount = diagnostics.filter(
    (d) => d.severity === 'warning'
  ).length;

  if (diagnostics.length === 0) {
    return (
      <span className="inline-flex items-center gap-1 rounded border border-[#EBEBEA] bg-white px-2 py-0.5 text-[11px] font-medium text-[#0F766E]">
        <Check className="h-3 w-3" />
        0 issues
      </span>
    );
  }

  const labelParts: string[] = [];
  if (errorCount > 0) {
    labelParts.push(`${errorCount} ${errorCount === 1 ? 'error' : 'errors'}`);
  }
  if (warningCount > 0) {
    labelParts.push(
      `${warningCount} ${warningCount === 1 ? 'warning' : 'warnings'}`
    );
  }

  const hasError = errorCount > 0;

  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={isOpen}
      title="Click to inspect diagnostics"
      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium transition-colors ${
        hasError
          ? 'border-[#F5C2C2] bg-[#FDF2F2] text-[#D44C47] hover:bg-[#FCE8E8]'
          : 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
      }`}
    >
      {hasError ? (
        <AlertCircle className="h-3 w-3" />
      ) : (
        <AlertTriangle className="h-3 w-3" />
      )}
      <span>{labelParts.join(', ')}</span>
    </button>
  );
}

function RecipesDropdown({
  mode,
  hasExistingCode,
  onInsert,
  onReplace,
}: {
  mode: 'client' | 'server';
  hasExistingCode: boolean;
  onInsert: (code: string) => void;
  onReplace: (code: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const recipes = useMemo(
    () => SCRIPT_RECIPES.filter((r) => r.mode === mode),
    [mode]
  );

  useEffect(() => {
    if (!open) return;
    function handleOutside(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }
    function handleEsc(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className="inline-flex items-center gap-1 rounded border border-[#EBEBEA] bg-white px-2 py-0.5 text-[11px] font-medium text-[#37352F] transition-colors hover:bg-[#F5F5F4]"
      >
        <Sparkles className="h-3 w-3 text-[#787774]" />
        <span>Recipes</span>
        <ChevronDown className="h-3 w-3 text-[#9B9A97]" />
      </button>

      {open && (
        <div
          role="menu"
          aria-label={`${mode} script recipes`}
          className="absolute right-0 top-full z-40 mt-1 w-72 overflow-hidden rounded-lg border border-[#DFDFDE] bg-white p-1.5 shadow-[0_8px_24px_rgba(15,15,15,0.1)]"
        >
          <div className="px-2 py-1 text-[10.5px] font-medium uppercase tracking-wide text-[#9B9A97]">
            {mode === 'client' ? 'Client.js Recipes' : 'onSubmit.js Recipes'}
          </div>
          <div className="max-h-72 space-y-1 overflow-y-auto">
            {recipes.map((recipe: ScriptRecipe) => (
              <div
                key={recipe.id}
                className="rounded-md border border-transparent p-2 transition-colors hover:border-[#EBEBEA] hover:bg-[#FBFBFB]"
              >
                <div className="text-[12px] font-medium text-[#37352F]">
                  {recipe.title}
                </div>
                <p className="mt-0.5 text-[11px] leading-snug text-[#787774]">
                  {recipe.description}
                </p>
                <div className="mt-1.5 flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      onInsert(recipe.code);
                      setOpen(false);
                    }}
                    className="rounded border border-[#DFDFDE] bg-white px-2 py-0.5 text-[10.5px] font-medium text-[#37352F] hover:bg-[#F5F5F4]"
                  >
                    {hasExistingCode ? 'Append' : 'Insert'}
                  </button>
                  {hasExistingCode && (
                    <button
                      type="button"
                      onClick={() => {
                        onReplace(recipe.code);
                        setOpen(false);
                      }}
                      className="rounded border border-[#191919] bg-[#191919] px-2 py-0.5 text-[10.5px] font-medium text-white hover:bg-[#2F2F2E]"
                    >
                      Replace
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function ScriptsDrawer({
  formId,
  activeTab,
  onTabChange,
  draft,
  submissions,
  revisions,
  codeJump,
  onCycleJumpRef,
  onInsertOnChangeStub,
  onDismissCodeJump,
  onClientScriptChange,
  onServerScriptChange,
  onFixturesChange,
  onScriptConfigChange,
  onRestoreRevision,
  onSyncFromJson,
  onClose,
}: ScriptsDrawerProps) {
  const [showClientApiRef, setShowClientApiRef] = useState(false);
  const [showServerApiRef, setShowServerApiRef] = useState(false);
  const [showClientLintPanel, setShowClientLintPanel] = useState(false);
  const [showServerLintPanel, setShowServerLintPanel] = useState(false);
  const [showSecretsPanel, setShowSecretsPanel] = useState(false);
  const [showKvPanel, setShowKvPanel] = useState(false);

  // KV Store panel state
  const [kvEntries, setKvEntries] = useState<KvEntry[]>([]);
  const [kvLoaded, setKvLoaded] = useState(false);
  const [isLoadingKv, setIsLoadingKv] = useState(false);
  const [kvError, setKvError] = useState<string | null>(null);
  const [newKvKey, setNewKvKey] = useState('');
  const [newKvValue, setNewKvValue] = useState('');
  const [isSavingKv, setIsSavingKv] = useState(false);
  const [deletingKvKey, setDeletingKvKey] = useState<string | null>(null);
  const fetchedKvForFormRef = useRef<string | null>(null);

  const fetchKvEntries = useCallback(async () => {
    setIsLoadingKv(true);
    setKvError(null);
    try {
      const res = await fetch(`/api/forms/${formId}/kv`, { cache: 'no-store' });
      const data = (await res.json().catch(() => ({}))) as {
        entries?: KvEntry[];
        error?: string;
      };
      if (!res.ok || !Array.isArray(data.entries)) {
        setKvError(data.error || 'Failed to load KV store entries');
        return;
      }
      setKvEntries(data.entries);
      setKvLoaded(true);
      fetchedKvForFormRef.current = formId;
    } catch (err) {
      setKvError(
        err instanceof Error ? err.message : 'Network error loading KV store'
      );
    } finally {
      setIsLoadingKv(false);
    }
  }, [formId]);

  useEffect(() => {
    if (!showKvPanel) return;
    if (fetchedKvForFormRef.current === formId) return;
    void fetchKvEntries();
  }, [showKvPanel, formId, fetchKvEntries]);

  const handleSetKvEntry = async () => {
    const key = newKvKey.trim();
    if (!key) return;
    setIsSavingKv(true);
    setKvError(null);
    try {
      const value = parseKvInputValue(newKvValue);
      const res = await fetch(`/api/forms/${formId}/kv`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, value }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        entry?: KvEntry;
        error?: string;
      };
      if (!res.ok || !data.entry) {
        setKvError(data.error || `Failed to save key "${key}"`);
        return;
      }
      const saved = data.entry;
      setKvEntries((prev) => {
        const exists = prev.some((e) => e.key === saved.key);
        const next = exists
          ? prev.map((e) => (e.key === saved.key ? saved : e))
          : [...prev, saved];
        return next.sort((a, b) => a.key.localeCompare(b.key));
      });
      setKvLoaded(true);
      fetchedKvForFormRef.current = formId;
      setNewKvKey('');
      setNewKvValue('');
    } catch (err) {
      setKvError(
        err instanceof Error ? err.message : 'Network error saving KV entry'
      );
    } finally {
      setIsSavingKv(false);
    }
  };

  const handleDeleteKvEntry = async (key: string) => {
    setDeletingKvKey(key);
    setKvError(null);
    try {
      const res = await fetch(
        `/api/forms/${formId}/kv?key=${encodeURIComponent(key)}`,
        { method: 'DELETE' }
      );
      const data = (await res.json().catch(() => ({}))) as {
        deleted?: boolean;
        error?: string;
      };
      if (!res.ok) {
        setKvError(data.error || `Failed to delete key "${key}"`);
        return;
      }
      setKvEntries((prev) => prev.filter((e) => e.key !== key));
    } catch (err) {
      setKvError(
        err instanceof Error ? err.message : 'Network error deleting KV entry'
      );
    } finally {
      setDeletingKvKey(null);
    }
  };

  // Local highlight targets for diagnostic-click jumping
  const [clientDiagHighlight, setClientDiagHighlight] =
    useState<HighlightLineTarget | null>(null);
  const [serverDiagHighlight, setServerDiagHighlight] =
    useState<HighlightLineTarget | null>(null);

  // Secrets & Domains panel inputs
  const [newDomain, setNewDomain] = useState('');
  const [newSecretKey, setNewSecretKey] = useState('');
  const [newSecretVal, setNewSecretVal] = useState('');
  const [showNewSecretVal, setShowNewSecretVal] = useState(false);
  const [revealedSecrets, setRevealedSecrets] = useState<
    Record<string, boolean>
  >({});

  // JSON & Types tab state
  const [jsonSubTab, setJsonSubTab] = useState<JsonSubTab>('sync');
  const [typedSection, setTypedSection] =
    useState<TypedExportSection>('typescript');
  const [copiedJson, setCopiedJson] = useState(false);
  const [copiedTypedKey, setCopiedTypedKey] = useState<string | null>(null);

  // Live lint diagnostics for client.js & onSubmit.js
  const clientDiagnostics = useMemo(
    () =>
      lintFormScript(
        draft.clientScript,
        draft.blocks,
        'client',
        draft.serverScript
      ),
    [draft.clientScript, draft.blocks, draft.serverScript]
  );

  const serverDiagnostics = useMemo(
    () => lintFormScript(draft.serverScript, draft.blocks, 'server'),
    [draft.serverScript, draft.blocks]
  );

  const detectedServerActions = useMemo(
    () => extractServerActionNames(draft.serverScript),
    [draft.serverScript]
  );

  // Compute active highlight line for client.js (prefer most recent token between Canvas Jump and Lint click)
  const clientHighlightLine = useMemo<HighlightLineTarget | null>(() => {
    const jumpTarget =
      codeJump && codeJump.refs.length > 0
        ? {
            line: codeJump.refs[codeJump.activeIndex]?.line ?? 1,
            from: codeJump.refs[codeJump.activeIndex]?.from,
            to: codeJump.refs[codeJump.activeIndex]?.to,
            token: codeJump.token,
          }
        : null;

    if (jumpTarget && clientDiagHighlight) {
      return jumpTarget.token >= clientDiagHighlight.token
        ? jumpTarget
        : clientDiagHighlight;
    }
    return jumpTarget ?? clientDiagHighlight;
  }, [codeJump, clientDiagHighlight]);

  // JSON Sync (strictly omitting scriptConfig.secrets!)
  const canonicalJson = useMemo(
    () => JSON.stringify(buildPublicJsonDraft(draft), null, 2),
    [draft]
  );
  const [jsonText, setJsonText] = useState(canonicalJson);
  const [jsonError, setJsonError] = useState<string | null>(null);
  const lastJsonSyncedCanonicalRef = useRef<string | null>(null);

  useEffect(() => {
    if (lastJsonSyncedCanonicalRef.current === canonicalJson) {
      lastJsonSyncedCanonicalRef.current = null;
      return;
    }
    setJsonText(canonicalJson);
    setJsonError(null);
  }, [canonicalJson]);

  const typedExport = useMemo(
    () =>
      generateTypedExport({
        id: formId,
        slug: draft.slug,
        title: draft.title,
        blocks: draft.blocks,
      }),
    [formId, draft.slug, draft.title, draft.blocks]
  );

  const handleJsonEditorChange = (nextText: string) => {
    setJsonText(nextText);

    let parsed: unknown;
    try {
      parsed = JSON.parse(nextText);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid JSON syntax';
      setJsonError(`JSON syntax error: ${msg}`);
      return;
    }

    const validated = formJsonSchema.safeParse(parsed);
    if (!validated.success) {
      const firstIssue = validated.error.issues[0];
      const pathStr =
        firstIssue && firstIssue.path.length > 0
          ? `${firstIssue.path.join('.')}: `
          : '';
      setJsonError(
        `Schema error — ${pathStr}${firstIssue?.message ?? 'Invalid form schema'}`
      );
      return;
    }

    const nextPayload: FormDraftPayload = {
      title: validated.data.title,
      slug: validated.data.slug ?? draft.slug,
      description: validated.data.description ?? '',
      blocks: validated.data.blocks,
      clientScript: validated.data.clientScript ?? draft.clientScript,
      serverScript: validated.data.serverScript ?? draft.serverScript,
      theme: validated.data.theme ?? draft.theme,
      fixtures: validated.data.fixtures ?? draft.fixtures,
      // Always preserve existing server-only secrets when syncing from JSON!
      scriptConfig: {
        allowedDomains:
          validated.data.scriptConfig?.allowedDomains ??
          draft.scriptConfig.allowedDomains,
        secrets: draft.scriptConfig.secrets,
      },
    };

    lastJsonSyncedCanonicalRef.current = JSON.stringify(
      buildPublicJsonDraft(nextPayload),
      null,
      2
    );
    setJsonError(null);
    onSyncFromJson(nextPayload);
  };

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(jsonText);
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleFormatJson = () => {
    try {
      const parsed = JSON.parse(jsonText);
      setJsonText(JSON.stringify(parsed, null, 2));
    } catch {
      // Cannot format invalid JSON
    }
  };

  const handleCopyTyped = async (key: TypedExportSection, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedTypedKey(key);
      setTimeout(() => setCopiedTypedKey(null), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleAppendScript = (
    current: string,
    snippet: string,
    onChange: (next: string) => void
  ) => {
    const trimmed = current.trim();
    if (!trimmed) {
      onChange(snippet);
    } else {
      onChange(`${current.trimEnd()}\n\n${snippet}`);
    }
  };

  // Secrets & Domains handlers
  const handleAddDomain = () => {
    const cleaned = newDomain
      .trim()
      .replace(/^https?:\/\//i, '')
      .replace(/\/.*$/, '');
    if (!cleaned) return;
    if (draft.scriptConfig.allowedDomains.includes(cleaned)) {
      setNewDomain('');
      return;
    }
    onScriptConfigChange({
      ...draft.scriptConfig,
      allowedDomains: [...draft.scriptConfig.allowedDomains, cleaned],
    });
    setNewDomain('');
  };

  const handleRemoveDomain = (domain: string) => {
    onScriptConfigChange({
      ...draft.scriptConfig,
      allowedDomains: draft.scriptConfig.allowedDomains.filter(
        (d) => d !== domain
      ),
    });
  };

  const handleAddSecret = () => {
    const k = newSecretKey.trim();
    if (!k) return;
    onScriptConfigChange({
      ...draft.scriptConfig,
      secrets: {
        ...draft.scriptConfig.secrets,
        [k]: newSecretVal,
      },
    });
    setNewSecretKey('');
    setNewSecretVal('');
    setShowNewSecretVal(false);
  };

  const handleRemoveSecret = (key: string) => {
    const nextSecrets = { ...draft.scriptConfig.secrets };
    delete nextSecrets[key];
    onScriptConfigChange({
      ...draft.scriptConfig,
      secrets: nextSecrets,
    });
  };

  const secretEntries = Object.entries(draft.scriptConfig.secrets);
  const secretsConfigCount =
    draft.scriptConfig.allowedDomains.length + secretEntries.length;

  const activeJumpRef =
    codeJump && codeJump.refs.length > 0
      ? codeJump.refs[codeJump.activeIndex] ?? codeJump.refs[0]
      : null;

  return (
    <section
      aria-label="Scripts and schema Mini-IDE"
      className="flex h-full w-full flex-col border-l border-[#EBEBEA] bg-white"
    >
      {/* Monochrome Tally 5-Tab Header */}
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-[#EBEBEA] bg-white px-3">
        <div
          role="tablist"
          aria-label="Mini-IDE tabs"
          className="flex h-full min-w-0 items-center gap-3 overflow-x-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'client'}
            onClick={() => onTabChange('client')}
            className={`inline-flex h-full shrink-0 items-center gap-1 border-b-2 text-[11.5px] transition-colors ${
              activeTab === 'client'
                ? 'border-[#191919] font-medium text-[#37352F]'
                : 'border-transparent text-[#787774] hover:text-[#37352F]'
            }`}
          >
            <Code2 className="h-3.5 w-3.5" />
            <span className="font-mono">client.js</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'server'}
            onClick={() => onTabChange('server')}
            className={`inline-flex h-full shrink-0 items-center gap-1 border-b-2 text-[11.5px] transition-colors ${
              activeTab === 'server'
                ? 'border-[#191919] font-medium text-[#37352F]'
                : 'border-transparent text-[#787774] hover:text-[#37352F]'
            }`}
          >
            <Server className="h-3.5 w-3.5" />
            <span className="font-mono">onSubmit.js</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'test'}
            onClick={() => onTabChange('test')}
            className={`inline-flex h-full shrink-0 items-center gap-1 border-b-2 text-[11.5px] transition-colors ${
              activeTab === 'test'
                ? 'border-[#191919] font-medium text-[#37352F]'
                : 'border-transparent text-[#787774] hover:text-[#37352F]'
            }`}
          >
            <FlaskConical className="h-3.5 w-3.5" />
            <span>Test Bench</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'history'}
            onClick={() => onTabChange('history')}
            className={`inline-flex h-full shrink-0 items-center gap-1 border-b-2 text-[11.5px] transition-colors ${
              activeTab === 'history'
                ? 'border-[#191919] font-medium text-[#37352F]'
                : 'border-transparent text-[#787774] hover:text-[#37352F]'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            <span>History</span>
            {revisions.length > 0 && (
              <span className="text-[10.5px] tabular-nums text-[#9B9A97]">
                {revisions.length}
              </span>
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'json'}
            onClick={() => onTabChange('json')}
            className={`inline-flex h-full shrink-0 items-center gap-1 border-b-2 text-[11.5px] transition-colors ${
              activeTab === 'json'
                ? 'border-[#191919] font-medium text-[#37352F]'
                : 'border-transparent text-[#787774] hover:text-[#37352F]'
            }`}
          >
            <Braces className="h-3.5 w-3.5" />
            <span>JSON & Types</span>
            {jsonError && (
              <span
                className="h-1.5 w-1.5 rounded-full bg-[#D44C47]"
                title="JSON has validation errors"
              />
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          title="Close scripts"
          aria-label="Close scripts drawer"
          className="shrink-0 rounded-md p-1 text-[#9B9A97] transition-colors hover:bg-[#F5F5F4] hover:text-[#37352F]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* TAB 1: client.js */}
      {activeTab === 'client' && (
        <>
          {/* Canvas -> Code Jump Inline Banner / Chip */}
          {codeJump && (
            <div className="flex items-center justify-between gap-2 border-b border-[#EBEBEA] bg-[#F5F8FC] px-3 py-1.5 text-[11.5px]">
              {activeJumpRef ? (
                <div className="flex min-w-0 items-center gap-2 text-[#37352F]">
                  <span className="truncate font-mono">
                    Jumped to line {activeJumpRef.line}
                    {codeJump.refs.length > 1
                      ? ` (${codeJump.activeIndex + 1}/${codeJump.refs.length} refs for ${codeJump.block.key})`
                      : ` (${codeJump.block.key})`}
                  </span>
                  {codeJump.refs.length > 1 && (
                    <button
                      type="button"
                      onClick={onCycleJumpRef}
                      className="shrink-0 rounded border border-[#C9DCF5] bg-white px-1.5 py-0.5 text-[10.5px] font-medium text-[#0070D7] hover:bg-[#EDF4FC]"
                    >
                      Next ref
                    </button>
                  )}
                </div>
              ) : (
                <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-[#37352F]">
                  <span className="truncate">
                    <code className="font-mono font-medium">
                      {codeJump.block.key}
                    </code>{' '}
                    not referenced in <code className="font-mono">client.js</code>
                  </span>
                  <span className="text-[#9B9A97]">·</span>
                  <button
                    type="button"
                    onClick={() => onInsertOnChangeStub(codeJump.block)}
                    className="inline-flex shrink-0 items-center gap-1 rounded border border-[#C9DCF5] bg-white px-2 py-0.5 text-[11px] font-medium text-[#0070D7] transition-colors hover:bg-[#EDF4FC]"
                  >
                    + Insert onChange stub
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={onDismissCodeJump}
                aria-label="Dismiss jump notice"
                className="shrink-0 rounded p-0.5 text-[#9B9A97] hover:bg-white hover:text-[#37352F]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* client.js Action Strip */}
          <div className="border-b border-[#EBEBEA] bg-[#FBFBFB] px-3 py-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <LintStatusPill
                  diagnostics={clientDiagnostics}
                  isOpen={showClientLintPanel}
                  onToggle={() => setShowClientLintPanel((prev) => !prev)}
                />
                <button
                  type="button"
                  onClick={() => setShowClientApiRef((prev) => !prev)}
                  className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[#787774] hover:text-[#37352F]"
                >
                  {showClientApiRef ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                  <BookOpen className="h-3 w-3" />
                  API
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                {draft.clientScript.trim().length === 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      onClientScriptChange(CLIENT_STARTER_TEMPLATE)
                    }
                    className="inline-flex items-center gap-1 rounded border border-[#EBEBEA] bg-white px-2 py-0.5 text-[11px] font-medium text-[#787774] hover:text-[#37352F]"
                  >
                    Starter
                  </button>
                )}
                <RecipesDropdown
                  mode="client"
                  hasExistingCode={draft.clientScript.trim().length > 0}
                  onInsert={(code) =>
                    handleAppendScript(
                      draft.clientScript,
                      code,
                      onClientScriptChange
                    )
                  }
                  onReplace={onClientScriptChange}
                />
              </div>
            </div>

            {/* Clickable Lint Diagnostics Inspector */}
            {showClientLintPanel && clientDiagnostics.length > 0 && (
              <div className="mt-2 max-h-32 space-y-1 overflow-y-auto border-t border-[#EBEBEA] pt-2">
                {clientDiagnostics.map((d, idx) => {
                  const line = offsetToLine(draft.clientScript, d.from);
                  return (
                    <button
                      key={`${d.from}:${d.to}:${idx}`}
                      type="button"
                      onClick={() =>
                        setClientDiagHighlight({
                          line,
                          from: d.from,
                          to: d.to,
                          token: Date.now(),
                        })
                      }
                      className="flex w-full items-start gap-2 rounded px-1.5 py-1 text-left text-[11px] transition-colors hover:bg-[#F5F5F4]"
                    >
                      <span
                        className={`shrink-0 font-mono text-[10.5px] ${
                          d.severity === 'error'
                            ? 'text-[#D44C47]'
                            : 'text-amber-700'
                        }`}
                      >
                        L{line}
                      </span>
                      <span className="min-w-0 flex-1 text-[#37352F]">
                        {d.message}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Collapsible Client API Cheat-Sheet */}
            {showClientApiRef && (
              <div className="mt-2 space-y-1 border-t border-[#EBEBEA] pt-2 text-[11px] text-[#787774]">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="font-medium text-[#37352F]">Hooks:</span>
                  <code>onLoad(form)</code>
                  <code>onChange(fieldKey, value, form)</code>
                  <code>onDebouncedChange(fieldKey, value, form)</code>
                  <code>onBlur(fieldKey, value, form)</code>
                  <code>onStepChange(fromStep, toStep, form)</code>
                  <code>onBeforeSubmit(form)</code>
                  <code>async + await sleep(ms)</code>
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="font-medium text-[#37352F]">Data:</span>
                  <code>form.values</code>
                  <code>form.setValue(k, v)</code>
                  <code>form.setOptions(k, opts)</code>
                  <code>form.setError(k, msg | null)</code>
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="font-medium text-[#37352F]">UI:</span>
                  <code>form.setHidden(k, bool)</code>
                  <code>form.setDisabled(k, bool)</code>
                  <code>form.setRequired(k, bool)</code>
                  <code>form.setLabel(k, str)</code>
                  <code>form.setHint(k, str | null)</code>
                  <code>form.setLoading(k, bool)</code>
                  <code>form.toast(msg, tone?)</code>
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="font-medium text-[#37352F]">Navigation:</span>
                  <code>form.focus(k)</code>
                  <code>form.scrollTo(k)</code>
                  <code>form.goToPage(pageIndex)</code>
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="font-medium text-[#37352F]">Actions:</span>
                  <code>
                    {'await form.callAction(name, params, { debounceMs, cacheTtlMs })'}
                  </code>
                </div>
              </div>
            )}
          </div>

          <div className="min-h-0 flex-1 bg-[#282c34]">
            <CodeEditor
              key="client-editor"
              value={draft.clientScript}
              onChange={onClientScriptChange}
              language="javascript"
              blocks={draft.blocks}
              scriptMode="client"
              serverScript={draft.serverScript}
              highlightLine={clientHighlightLine}
              ariaLabel="Client script editor"
              placeholder="// Define onLoad, onChange, onDebouncedChange, onBlur, onStepChange, onBeforeSubmit"
            />
          </div>
        </>
      )}

      {/* TAB 2: onSubmit.js */}
      {activeTab === 'server' && (
        <>
          <div className="border-b border-[#EBEBEA] bg-[#FBFBFB] px-3 py-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <LintStatusPill
                  diagnostics={serverDiagnostics}
                  isOpen={showServerLintPanel}
                  onToggle={() => setShowServerLintPanel((prev) => !prev)}
                />

                <button
                  type="button"
                  onClick={() => setShowSecretsPanel((prev) => !prev)}
                  aria-expanded={showSecretsPanel}
                  className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                    showSecretsPanel
                      ? 'border-[#191919] bg-[#F5F5F4] text-[#37352F]'
                      : 'border-[#EBEBEA] bg-white text-[#37352F] hover:bg-[#F5F5F4]'
                  }`}
                >
                  <KeyRound className="h-3 w-3 text-[#787774]" />
                  <span>Secrets & Domains</span>
                  {secretsConfigCount > 0 && (
                    <span className="font-mono text-[10px] text-[#787774]">
                      ({secretsConfigCount})
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setShowKvPanel((prev) => !prev)}
                  aria-expanded={showKvPanel}
                  className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                    showKvPanel
                      ? 'border-[#191919] bg-[#F5F5F4] text-[#37352F]'
                      : 'border-[#EBEBEA] bg-white text-[#37352F] hover:bg-[#F5F5F4]'
                  }`}
                >
                  <Database className="h-3 w-3 text-[#787774]" />
                  <span>KV Store</span>
                  {kvLoaded && kvEntries.length > 0 && (
                    <span className="font-mono text-[10px] text-[#787774]">
                      ({kvEntries.length})
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setShowServerApiRef((prev) => !prev)}
                  className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[#787774] hover:text-[#37352F]"
                >
                  {showServerApiRef ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                  <BookOpen className="h-3 w-3" />
                  API
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                {draft.serverScript.trim().length === 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      onServerScriptChange(SERVER_STARTER_TEMPLATE)
                    }
                    className="inline-flex items-center gap-1 rounded border border-[#EBEBEA] bg-white px-2 py-0.5 text-[11px] font-medium text-[#787774] hover:text-[#37352F]"
                  >
                    Starter
                  </button>
                )}
                <RecipesDropdown
                  mode="server"
                  hasExistingCode={draft.serverScript.trim().length > 0}
                  onInsert={(code) =>
                    handleAppendScript(
                      draft.serverScript,
                      code,
                      onServerScriptChange
                    )
                  }
                  onReplace={onServerScriptChange}
                />
              </div>
            </div>

            {/* Server Lint Inspector */}
            {showServerLintPanel && serverDiagnostics.length > 0 && (
              <div className="mt-2 max-h-32 space-y-1 overflow-y-auto border-t border-[#EBEBEA] pt-2">
                {serverDiagnostics.map((d, idx) => {
                  const line = offsetToLine(draft.serverScript, d.from);
                  return (
                    <button
                      key={`${d.from}:${d.to}:${idx}`}
                      type="button"
                      onClick={() =>
                        setServerDiagHighlight({
                          line,
                          from: d.from,
                          to: d.to,
                          token: Date.now(),
                        })
                      }
                      className="flex w-full items-start gap-2 rounded px-1.5 py-1 text-left text-[11px] transition-colors hover:bg-[#F5F5F4]"
                    >
                      <span
                        className={`shrink-0 font-mono text-[10.5px] ${
                          d.severity === 'error'
                            ? 'text-[#D44C47]'
                            : 'text-amber-700'
                        }`}
                      >
                        L{line}
                      </span>
                      <span className="min-w-0 flex-1 text-[#37352F]">
                        {d.message}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Collapsible Secrets & Domains Panel */}
            {showSecretsPanel && (
              <div className="mt-2 space-y-3 border-t border-[#EBEBEA] pt-2.5 text-[11.5px]">
                {/* Allowed Domains */}
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 font-medium text-[#37352F]">
                    <Globe className="h-3.5 w-3.5 text-[#787774]" />
                    <span>Allowed Outbound Domains (ctx.fetch)</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      aria-label="Allowed domain hostname"
                      value={newDomain}
                      onChange={(e) => setNewDomain(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddDomain();
                        }
                      }}
                      placeholder="hooks.slack.com or *.example.com"
                      className="h-7 min-w-0 flex-1 rounded border border-[#DFDFDE] bg-white px-2 font-mono text-[11.5px] text-[#37352F] placeholder:text-[#C4C3BF] focus:border-[#37352F] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleAddDomain}
                      disabled={!newDomain.trim()}
                      className="inline-flex h-7 items-center gap-1 rounded border border-[#DFDFDE] bg-white px-2 text-[11px] font-medium text-[#37352F] hover:bg-[#F5F5F4] disabled:opacity-40"
                    >
                      <Plus className="h-3 w-3" />
                      Add
                    </button>
                  </div>
                  {draft.scriptConfig.allowedDomains.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {draft.scriptConfig.allowedDomains.map((domain) => (
                        <span
                          key={domain}
                          className="inline-flex items-center gap-1 rounded border border-[#DFDFDE] bg-white px-2 py-0.5 font-mono text-[11px] text-[#37352F]"
                        >
                          {domain}
                          <button
                            type="button"
                            onClick={() => handleRemoveDomain(domain)}
                            aria-label={`Remove domain ${domain}`}
                            className="text-[#9B9A97] hover:text-[#D44C47]"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Server Secrets */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-medium text-[#37352F]">
                      <Lock className="h-3.5 w-3.5 text-[#787774]" />
                      <span>Server Secrets (ctx.secrets)</span>
                    </div>
                    <span className="text-[10.5px] text-[#9B9A97]">
                      Server-only · Never exposed to /f/[slug]
                    </span>
                  </div>

                  {secretEntries.length > 0 && (
                    <div className="divide-y divide-[#EBEBEA] rounded border border-[#EBEBEA] bg-white">
                      {secretEntries.map(([key, val]) => {
                        const revealed = Boolean(revealedSecrets[key]);
                        return (
                          <div
                            key={key}
                            className="flex items-center justify-between gap-2 px-2 py-1.5 font-mono text-[11px]"
                          >
                            <span className="shrink-0 font-medium text-[#37352F]">
                              {key}
                            </span>
                            <span className="min-w-0 flex-1 truncate text-right text-[#787774]">
                              {revealed ? val : '••••••••••••'}
                            </span>
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  setRevealedSecrets((prev) => ({
                                    ...prev,
                                    [key]: !prev[key],
                                  }))
                                }
                                title={revealed ? 'Hide secret' : 'Reveal secret'}
                                aria-label={
                                  revealed
                                    ? `Hide secret ${key}`
                                    : `Reveal secret ${key}`
                                }
                                className="rounded p-0.5 text-[#9B9A97] hover:text-[#37352F]"
                              >
                                {revealed ? (
                                  <EyeOff className="h-3 w-3" />
                                ) : (
                                  <Eye className="h-3 w-3" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemoveSecret(key)}
                                title="Delete secret"
                                aria-label={`Delete secret ${key}`}
                                className="rounded p-0.5 text-[#9B9A97] hover:text-[#D44C47]"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      aria-label="Secret key name"
                      value={newSecretKey}
                      onChange={(e) => setNewSecretKey(e.target.value)}
                      placeholder="KEY_NAME"
                      className="h-7 w-32 shrink-0 rounded border border-[#DFDFDE] bg-white px-2 font-mono text-[11px] text-[#37352F] placeholder:text-[#C4C3BF] focus:border-[#37352F] focus:outline-none"
                    />
                    <div className="relative min-w-0 flex-1">
                      <input
                        type={showNewSecretVal ? 'text' : 'password'}
                        aria-label="Secret value"
                        value={newSecretVal}
                        onChange={(e) => setNewSecretVal(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddSecret();
                          }
                        }}
                        placeholder="Secret value"
                        className="h-7 w-full rounded border border-[#DFDFDE] bg-white pl-2 pr-7 font-mono text-[11px] text-[#37352F] placeholder:text-[#C4C3BF] focus:border-[#37352F] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewSecretVal((prev) => !prev)}
                        aria-label={
                          showNewSecretVal
                            ? 'Hide secret input'
                            : 'Show secret input'
                        }
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[#9B9A97] hover:text-[#37352F]"
                      >
                        {showNewSecretVal ? (
                          <EyeOff className="h-3 w-3" />
                        ) : (
                          <Eye className="h-3 w-3" />
                        )}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={handleAddSecret}
                      disabled={!newSecretKey.trim()}
                      className="inline-flex h-7 shrink-0 items-center gap-1 rounded border border-[#DFDFDE] bg-white px-2 text-[11px] font-medium text-[#37352F] hover:bg-[#F5F5F4] disabled:opacity-40"
                    >
                      <Plus className="h-3 w-3" />
                      Add
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Collapsible KV Store Manager Panel */}
            {showKvPanel && (
              <div className="mt-2 space-y-2.5 border-t border-[#EBEBEA] pt-2.5 text-[11.5px]">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-medium text-[#37352F]">
                    <Database className="h-3.5 w-3.5 text-[#787774]" />
                    <span>Per-Form KV Store (ctx.kv)</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void fetchKvEntries()}
                    disabled={isLoadingKv}
                    className="inline-flex items-center gap-1 rounded border border-[#EBEBEA] bg-white px-2 py-0.5 text-[10.5px] font-medium text-[#787774] transition-colors hover:bg-[#F5F5F4] hover:text-[#37352F] disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${isLoadingKv ? 'animate-spin' : ''}`}
                    />
                    Refresh
                  </button>
                </div>

                {kvError && (
                  <div
                    role="alert"
                    className="flex items-start gap-1.5 rounded border border-[#F5C2C2] bg-[#FDF2F2] px-2 py-1.5 text-[11px] text-[#D44C47]"
                  >
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span className="whitespace-pre-wrap break-words">
                      {kvError}
                    </span>
                  </div>
                )}

                {isLoadingKv && !kvLoaded ? (
                  <div className="flex items-center gap-1.5 py-2 text-[11px] text-[#787774]">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    Loading KV entries...
                  </div>
                ) : kvEntries.length === 0 ? (
                  <div className="rounded border border-dashed border-[#DFDFDE] bg-white px-2.5 py-2 text-[11px] text-[#787774]">
                    No KV keys yet. Seed live state like{' '}
                    <code className="font-mono text-[#37352F]">
                      seats_left = 12
                    </code>{' '}
                    or{' '}
                    <code className="font-mono text-[#37352F]">
                      invoice_seq = 1000
                    </code>{' '}
                    below.
                  </div>
                ) : (
                  <div className="max-h-40 divide-y divide-[#EBEBEA] overflow-y-auto rounded border border-[#EBEBEA] bg-white">
                    {kvEntries.map((entry) => {
                      const isDeleting = deletingKvKey === entry.key;
                      return (
                        <div
                          key={entry.key}
                          className="flex items-center justify-between gap-2 px-2 py-1.5 font-mono text-[11px]"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setNewKvKey(entry.key);
                              setNewKvValue(
                                typeof entry.value === 'string'
                                  ? entry.value
                                  : JSON.stringify(entry.value)
                              );
                            }}
                            title="Click to edit value"
                            className="shrink-0 font-medium text-[#37352F] hover:underline"
                          >
                            {entry.key}
                          </button>
                          <span
                            title={formatKvValue(entry.value)}
                            className="min-w-0 flex-1 truncate text-right text-[#787774]"
                          >
                            {formatKvValue(entry.value)}
                          </span>
                          <span
                            suppressHydrationWarning
                            className="hidden shrink-0 font-sans text-[10px] text-[#9B9A97] sm:inline"
                          >
                            {formatKvUpdatedAt(entry.updatedAt)}
                          </span>
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => void handleDeleteKvEntry(entry.key)}
                            title={`Delete ${entry.key}`}
                            aria-label={`Delete KV key ${entry.key}`}
                            className="shrink-0 rounded p-0.5 text-[#9B9A97] hover:bg-[#FDF2F2] hover:text-[#D44C47] disabled:opacity-40"
                          >
                            {isDeleting ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Trash2 className="h-3 w-3" />
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Inline Add / Set Key Form */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10.5px] text-[#787774]">
                    <span className="font-medium text-[#37352F]">
                      Add / Set Key
                    </span>
                    <span className="text-[#9B9A97]">
                      JSON parsed for numbers, booleans, objects & arrays
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      aria-label="KV key"
                      value={newKvKey}
                      onChange={(e) => setNewKvKey(e.target.value)}
                      placeholder="seats_left"
                      className="h-7 w-32 shrink-0 rounded border border-[#DFDFDE] bg-white px-2 font-mono text-[11px] text-[#37352F] placeholder:text-[#C4C3BF] focus:border-[#37352F] focus:outline-none"
                    />
                    <input
                      type="text"
                      aria-label="KV value"
                      value={newKvValue}
                      onChange={(e) => setNewKvValue(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleSetKvEntry();
                        }
                      }}
                      placeholder='12 or {"active":true} or string'
                      className="h-7 min-w-0 flex-1 rounded border border-[#DFDFDE] bg-white px-2 font-mono text-[11px] text-[#37352F] placeholder:text-[#C4C3BF] focus:border-[#37352F] focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={!newKvKey.trim() || isSavingKv}
                      onClick={() => void handleSetKvEntry()}
                      className="inline-flex h-7 shrink-0 items-center gap-1 rounded border border-[#DFDFDE] bg-white px-2 text-[11px] font-medium text-[#37352F] hover:bg-[#F5F5F4] disabled:opacity-40"
                    >
                      {isSavingKv ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Plus className="h-3 w-3" />
                      )}
                      Set
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Detected Server Action Chips */}
            {detectedServerActions.length > 0 && (
              <div className="mt-1.5 flex flex-wrap items-center gap-1 border-t border-[#EBEBEA] pt-1.5 text-[10.5px]">
                <span className="font-medium text-[#787774]">Actions:</span>
                {detectedServerActions.map((name) => (
                  <span
                    key={name}
                    className="inline-flex items-center rounded border border-[#DFDFDE] bg-white px-1.5 py-0.5 font-mono text-[10.5px] text-[#37352F]"
                  >
                    {name}
                  </span>
                ))}
              </div>
            )}

            {/* Collapsible Server API Cheat-Sheet */}
            {showServerApiRef && (
              <div className="mt-2 space-y-1 border-t border-[#EBEBEA] pt-2 text-[11px] text-[#787774]">
                <code className="block text-[#37352F]">
                  {'async function onBeforeLoad({ formMeta, urlParams, ctx }) { return { initialValues?, optionsOverrides?, fieldOverrides?, meta? }; }'}
                </code>
                <code className="block text-[#37352F]">
                  {'async function onSubmit({ values, formMeta, ctx }) { return { ... }; }'}
                </code>
                <code className="block text-[#37352F]">
                  {'const actions = { async myAction(params, ctx) { return { ... }; } };'}
                </code>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="font-medium text-[#37352F]">KV Store:</span>
                  <code>await ctx.kv.get(k)</code>
                  <code>await ctx.kv.set(k, v)</code>
                  <code>await ctx.kv.incr(k, delta?)</code>
                  <code>await ctx.kv.delete(k)</code>
                  <code>await ctx.kv.list(prefix?)</code>
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="font-medium text-[#37352F]">
                    Webhooks &amp; HTTP:
                  </span>
                  <code>await ctx.webhook(url, payload, opts?)</code>
                  <code>await ctx.fetch(url, init)</code>
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="font-medium text-[#37352F]">Context:</span>
                  <code>formMeta.slug</code>
                  <code>ctx.values</code>
                  <code>ctx.secrets</code>
                </div>
                {detectedServerActions.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1 pt-0.5">
                    <span className="font-medium text-[#37352F]">
                      Detected actions:
                    </span>
                    {detectedServerActions.map((name) => (
                      <span
                        key={name}
                        className="rounded border border-[#DFDFDE] bg-white px-1.5 py-0.5 font-mono text-[10px] text-[#37352F]"
                      >
                        {name}
                      </span>
                    ))}
                  </div>
                )}
                <p className="text-[#9B9A97]">
                  Runs in an isolated QuickJS-NG WebAssembly sandbox. Call named actions from{' '}
                  <code>client.js</code> via{' '}
                  <code>
                    {'await form.callAction(name, params, { debounceMs, cacheTtlMs })'}
                  </code>
                  .
                </p>
              </div>
            )}
          </div>

          <div className="min-h-0 flex-1 bg-[#282c34]">
            <CodeEditor
              key="server-editor"
              value={draft.serverScript}
              onChange={onServerScriptChange}
              language="javascript"
              blocks={draft.blocks}
              scriptMode="server"
              highlightLine={serverDiagHighlight}
              ariaLabel="Server script editor"
              placeholder="// Define onBeforeLoad({ formMeta, urlParams, ctx }), onSubmit({ values, formMeta, ctx }), or const actions = { ... }"
            />
          </div>
        </>
      )}

      {/* TAB 3: Test Bench */}
      {activeTab === 'test' && (
        <div className="min-h-0 flex-1 overflow-hidden">
          <TestBenchTab
            formId={formId}
            blocks={draft.blocks}
            clientScript={draft.clientScript}
            serverScript={draft.serverScript}
            scriptConfig={draft.scriptConfig}
            fixtures={draft.fixtures}
            submissions={submissions}
            onFixturesChange={onFixturesChange}
          />
        </div>
      )}

      {/* TAB 4: History */}
      {activeTab === 'history' && (
        <div className="min-h-0 flex-1 overflow-hidden">
          <HistoryTab
            revisions={revisions}
            currentClientScript={draft.clientScript}
            currentServerScript={draft.serverScript}
            onRestoreRevision={onRestoreRevision}
          />
        </div>
      )}

      {/* TAB 5: JSON & Types */}
      {activeTab === 'json' && (
        <>
          <div className="border-b border-[#EBEBEA] bg-[#FBFBFB] px-3 py-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {/* Segmented sub-toggle: JSON Sync | Typed Export */}
              <div
                role="tablist"
                aria-label="JSON and Typed Export switcher"
                className="inline-flex rounded-md border border-[#DFDFDE] bg-white p-0.5 text-[11px]"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={jsonSubTab === 'sync'}
                  onClick={() => setJsonSubTab('sync')}
                  className={`rounded px-2 py-0.5 font-medium transition-colors ${
                    jsonSubTab === 'sync'
                      ? 'bg-[#191919] text-white'
                      : 'text-[#787774] hover:text-[#37352F]'
                  }`}
                >
                  JSON Sync
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={jsonSubTab === 'types'}
                  onClick={() => setJsonSubTab('types')}
                  className={`rounded px-2 py-0.5 font-medium transition-colors ${
                    jsonSubTab === 'types'
                      ? 'bg-[#191919] text-white'
                      : 'text-[#787774] hover:text-[#37352F]'
                  }`}
                >
                  Typed Export
                </button>
              </div>

              {jsonSubTab === 'sync' && (
                <div className="flex items-center gap-1.5">
                  <div className="text-[11px]">
                    {jsonError ? (
                      <span className="inline-flex items-center gap-1 font-medium text-[#D44C47]">
                        <AlertCircle className="h-3 w-3" />
                        Invalid
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[#787774]">
                        <Check className="h-3 w-3 text-[#0F766E]" />
                        Synced
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={handleFormatJson}
                    disabled={Boolean(jsonError)}
                    className="inline-flex items-center gap-1 rounded border border-[#EBEBEA] bg-white px-2 py-0.5 text-[11px] font-medium text-[#787774] hover:text-[#37352F] disabled:opacity-40"
                  >
                    <Wand2 className="h-3 w-3" />
                    Format
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopyJson()}
                    className="inline-flex items-center gap-1 rounded border border-[#EBEBEA] bg-white px-2 py-0.5 text-[11px] font-medium text-[#787774] hover:text-[#37352F]"
                  >
                    {copiedJson ? (
                      <>
                        <Check className="h-3 w-3 text-[#0F766E]" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>

            {jsonSubTab === 'sync' && jsonError && (
              <div
                role="alert"
                className="mt-2 flex items-start gap-1.5 rounded-md border border-[#F5C2C2] bg-[#FDF2F2] px-2.5 py-1.5 text-[11px] text-[#D44C47]"
              >
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span className="whitespace-pre-wrap break-words font-mono">
                  {jsonError}
                </span>
              </div>
            )}
          </div>

          {jsonSubTab === 'sync' ? (
            <div className="min-h-0 flex-1 bg-[#282c34]">
              <CodeEditor
                key="json-editor"
                value={jsonText}
                onChange={handleJsonEditorChange}
                language="json"
                ariaLabel="Bidirectional JSON schema editor"
              />
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-white">
              {/* Typed Export Section Selector */}
              <div className="flex items-center justify-between gap-2 border-b border-[#EBEBEA] bg-white px-3 py-2">
                <div className="flex flex-wrap items-center gap-1">
                  {(
                    [
                      { id: 'typescript', label: 'TypeScript' },
                      { id: 'zod', label: 'Zod Schema' },
                      { id: 'fetchSnippet', label: 'Typed fetch()' },
                      { id: 'curlSnippet', label: 'curl' },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setTypedSection(item.id)}
                      className={`rounded-md px-2 py-1 text-[11.5px] font-medium transition-colors ${
                        typedSection === item.id
                          ? 'bg-[#F5F5F4] text-[#37352F]'
                          : 'text-[#787774] hover:bg-[#FBFBFB] hover:text-[#37352F]'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() =>
                    void handleCopyTyped(typedSection, typedExport[typedSection])
                  }
                  className="inline-flex shrink-0 items-center gap-1 rounded border border-[#DFDFDE] bg-white px-2 py-0.5 text-[11px] font-medium text-[#37352F] hover:bg-[#F5F5F4]"
                >
                  {copiedTypedKey === typedSection ? (
                    <>
                      <Check className="h-3 w-3 text-[#0F766E]" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3 text-[#787774]" />
                      Copy
                    </>
                  )}
                </button>
              </div>

              <div className="min-h-0 flex-1 overflow-auto bg-[#282c34] p-3">
                <pre className="whitespace-pre font-mono text-[12px] leading-relaxed text-[#ABB2BF]">
                  <code>{typedExport[typedSection]}</code>
                </pre>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
