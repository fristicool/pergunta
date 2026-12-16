'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import {
  AlertCircle,
  BookOpen,
  Braces,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Server,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import { formJsonSchema, type Block } from '@/lib/types';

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

export type ScriptTab = 'client' | 'server' | 'json';

export interface FormDraftPayload {
  title: string;
  slug: string;
  description: string;
  blocks: Block[];
  clientScript: string;
  serverScript: string;
}

interface ScriptsDrawerProps {
  activeTab: ScriptTab;
  onTabChange: (tab: ScriptTab) => void;
  draft: FormDraftPayload;
  onClientScriptChange: (next: string) => void;
  onServerScriptChange: (next: string) => void;
  onSyncFromJson: (next: FormDraftPayload) => void;
  onClose: () => void;
}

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

const SERVER_STARTER_TEMPLATE = `function onSubmit({ values, formMeta }) {
  console.log('[onSubmit] Received submission for', formMeta.slug);
  return {
    message: 'Submission received!',
    submittedKeys: Object.keys(values),
  };
}
`;

export function ScriptsDrawer({
  activeTab,
  onTabChange,
  draft,
  onClientScriptChange,
  onServerScriptChange,
  onSyncFromJson,
  onClose,
}: ScriptsDrawerProps) {
  const [showApiRef, setShowApiRef] = useState(true);
  const [copiedJson, setCopiedJson] = useState(false);

  const canonicalJson = useMemo(() => JSON.stringify(draft, null, 2), [draft]);
  const [jsonText, setJsonText] = useState(canonicalJson);
  const [jsonError, setJsonError] = useState<string | null>(null);
  const lastJsonSyncedCanonicalRef = useRef<string | null>(null);

  // Sync canvas / script edits -> JSON editor unless the update originated from JSON editor
  useEffect(() => {
    if (lastJsonSyncedCanonicalRef.current === canonicalJson) {
      lastJsonSyncedCanonicalRef.current = null;
      return;
    }
    setJsonText(canonicalJson);
    setJsonError(null);
  }, [canonicalJson]);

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
    };

    lastJsonSyncedCanonicalRef.current = JSON.stringify(nextPayload, null, 2);
    setJsonError(null);
    onSyncFromJson(nextPayload);
  };

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(jsonText);
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 1800);
    } catch {
      // Fallback ignored if clipboard is unavailable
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

  return (
    <section
      aria-label="Scripts and JSON schema drawer"
      className="flex h-full w-full flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-page)]"
    >
      {/* Drawer Header & Tabs */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-2">
        <div
          role="tablist"
          aria-label="Script editor tabs"
          className="flex items-center gap-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'client'}
            onClick={() => onTabChange('client')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
              activeTab === 'client'
                ? 'bg-[var(--bg-page)] text-[var(--fg-primary)] shadow-xs ring-1 ring-[var(--border-subtle)]'
                : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-muted)] hover:text-[var(--fg-primary)]'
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
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
              activeTab === 'server'
                ? 'bg-[var(--bg-page)] text-[var(--fg-primary)] shadow-xs ring-1 ring-[var(--border-subtle)]'
                : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-muted)] hover:text-[var(--fg-primary)]'
            }`}
          >
            <Server className="h-3.5 w-3.5" />
            <span className="font-mono">onSubmit.js</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'json'}
            onClick={() => onTabChange('json')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
              activeTab === 'json'
                ? 'bg-[var(--bg-page)] text-[var(--fg-primary)] shadow-xs ring-1 ring-[var(--border-subtle)]'
                : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-muted)] hover:text-[var(--fg-primary)]'
            }`}
          >
            <Braces className="h-3.5 w-3.5" />
            <span>JSON Sync</span>
            {jsonError && (
              <span
                className="h-1.5 w-1.5 rounded-full bg-[var(--danger)]"
                title="JSON has validation errors"
              />
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          title="Close scripts drawer"
          aria-label="Close scripts drawer"
          className="rounded-md p-1.5 text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-muted)] hover:text-[var(--fg-primary)]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Sub-header toolbar per tab */}
      {activeTab === 'client' && (
        <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-page)] px-3.5 py-2">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowApiRef((prev) => !prev)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]"
            >
              {showApiRef ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
              <BookOpen className="h-3.5 w-3.5" />
              Client Hooks API
            </button>

            {draft.clientScript.trim().length === 0 && (
              <button
                type="button"
                onClick={() => onClientScriptChange(CLIENT_STARTER_TEMPLATE)}
                className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--fg-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--fg-primary)]"
              >
                <Sparkles className="h-3 w-3" />
                Insert starter
              </button>
            )}
          </div>

          {showApiRef && (
            <div className="mt-2 space-y-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-2 text-[11px] text-[var(--fg-secondary)]">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-semibold text-[var(--fg-primary)]">
                  Hooks:
                </span>
                <code className="rounded bg-[var(--bg-page)] px-1 py-0.5 text-[10.5px]">
                  onLoad(form)
                </code>
                <code className="rounded bg-[var(--bg-page)] px-1 py-0.5 text-[10.5px]">
                  onChange(fieldKey, value, form)
                </code>
                <code className="rounded bg-[var(--bg-page)] px-1 py-0.5 text-[10.5px]">
                  onBeforeSubmit(form)
                </code>
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-semibold text-[var(--fg-primary)]">
                  API:
                </span>
                <code className="rounded bg-[var(--bg-page)] px-1 py-0.5 text-[10.5px]">
                  form.values
                </code>
                <code className="rounded bg-[var(--bg-page)] px-1 py-0.5 text-[10.5px]">
                  form.setValue(key, val)
                </code>
                <code className="rounded bg-[var(--bg-page)] px-1 py-0.5 text-[10.5px]">
                  form.setOptions(key, opts)
                </code>
                <code className="rounded bg-[var(--bg-page)] px-1 py-0.5 text-[10.5px]">
                  form.setError(key, msg | null)
                </code>
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'server' && (
        <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-page)] px-3.5 py-2">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowApiRef((prev) => !prev)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]"
            >
              {showApiRef ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
              <BookOpen className="h-3.5 w-3.5" />
              Server Handler API
            </button>

            {draft.serverScript.trim().length === 0 && (
              <button
                type="button"
                onClick={() => onServerScriptChange(SERVER_STARTER_TEMPLATE)}
                className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--fg-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--fg-primary)]"
              >
                <Sparkles className="h-3 w-3" />
                Insert starter
              </button>
            )}
          </div>

          {showApiRef && (
            <div className="mt-2 space-y-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-2 text-[11px] text-[var(--fg-secondary)]">
              <div>
                <code className="rounded bg-[var(--bg-page)] px-1.5 py-0.5 text-[10.5px] text-[var(--fg-primary)]">
                  {'function onSubmit({ values, formMeta }) { return { ... }; }'}
                </code>
              </div>
              <p className="text-[11px] text-[var(--fg-muted)]">
                Executes in an isolated Node VM sandbox (2000ms timeout, no{' '}
                <code>fs</code>/<code>process</code>/<code>fetch</code>).
                Returned JSON is saved with the submission and shown on the
                Thank You screen.
              </p>
            </div>
          )}
        </div>
      )}

      {activeTab === 'json' && (
        <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-page)] px-3.5 py-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {jsonError ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-[var(--danger-border)] bg-[var(--danger-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--danger)]">
                  <AlertCircle className="h-3 w-3" />
                  Invalid JSON
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full border border-[var(--success-border)] bg-[var(--success-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--success)]">
                  <Check className="h-3 w-3" />
                  Synced with canvas
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleFormatJson}
                disabled={Boolean(jsonError)}
                className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] px-2 py-1 text-[11px] font-medium text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--fg-primary)] disabled:opacity-40"
              >
                <Wand2 className="h-3 w-3" />
                Format
              </button>
              <button
                type="button"
                onClick={handleCopyJson}
                className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] px-2 py-1 text-[11px] font-medium text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--fg-primary)]"
              >
                {copiedJson ? (
                  <>
                    <Check className="h-3 w-3 text-[var(--success)]" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    Copy JSON
                  </>
                )}
              </button>
            </div>
          </div>

          {jsonError && (
            <div
              role="alert"
              className="mt-2 flex items-start gap-2 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-2.5 py-2 text-xs text-[var(--danger)]"
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span className="break-words font-mono text-[11px]">
                {jsonError}
              </span>
            </div>
          )}
        </div>
      )}

      {/* CodeMirror Editor Body */}
      <div className="min-h-0 flex-1 bg-[#282c34]">
        {activeTab === 'client' && (
          <CodeEditor
            key="client-editor"
            value={draft.clientScript}
            onChange={onClientScriptChange}
            language="javascript"
            ariaLabel="Client script editor"
            placeholder="// Define onLoad(form), onChange(fieldKey, value, form), onBeforeSubmit(form)"
          />
        )}

        {activeTab === 'server' && (
          <CodeEditor
            key="server-editor"
            value={draft.serverScript}
            onChange={onServerScriptChange}
            language="javascript"
            ariaLabel="Server script editor"
            placeholder="// Define function onSubmit({ values, formMeta }) { return { ... }; }"
          />
        )}

        {activeTab === 'json' && (
          <CodeEditor
            key="json-editor"
            value={jsonText}
            onChange={handleJsonEditorChange}
            language="json"
            ariaLabel="Bidirectional JSON schema editor"
          />
        )}
      </div>
    </section>
  );
}
