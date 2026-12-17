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
import { formJsonSchema, type Block, type FormTheme } from '@/lib/types';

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
  theme: FormTheme;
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
  const [showApiRef, setShowApiRef] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);

  const canonicalJson = useMemo(() => JSON.stringify(draft, null, 2), [draft]);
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

  return (
    <section
      aria-label="Scripts and JSON schema drawer"
      className="flex h-full w-full flex-col border-l border-[#EBEBEA] bg-white"
    >
      {/* Monochrome Tally Header Tabs */}
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-[#EBEBEA] bg-white px-3">
        <div
          role="tablist"
          aria-label="Script editor tabs"
          className="flex h-full items-center gap-4"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'client'}
            onClick={() => onTabChange('client')}
            className={`inline-flex h-full items-center gap-1.5 border-b-2 text-[12px] transition-colors ${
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
            className={`inline-flex h-full items-center gap-1.5 border-b-2 text-[12px] transition-colors ${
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
            aria-selected={activeTab === 'json'}
            onClick={() => onTabChange('json')}
            className={`inline-flex h-full items-center gap-1.5 border-b-2 text-[12px] transition-colors ${
              activeTab === 'json'
                ? 'border-[#191919] font-medium text-[#37352F]'
                : 'border-transparent text-[#787774] hover:text-[#37352F]'
            }`}
          >
            <Braces className="h-3.5 w-3.5" />
            <span>JSON Sync</span>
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
          className="rounded-md p-1 text-[#9B9A97] transition-colors hover:bg-[#F5F5F4] hover:text-[#37352F]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Sub-header toolbar */}
      {activeTab === 'client' && (
        <div className="border-b border-[#EBEBEA] bg-[#FBFBFB] px-3 py-1.5">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowApiRef((prev) => !prev)}
              className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[#787774] hover:text-[#37352F]"
            >
              {showApiRef ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
              <BookOpen className="h-3 w-3" />
              API Reference
            </button>

            {draft.clientScript.trim().length === 0 && (
              <button
                type="button"
                onClick={() => onClientScriptChange(CLIENT_STARTER_TEMPLATE)}
                className="inline-flex items-center gap-1 rounded border border-[#EBEBEA] bg-white px-2 py-0.5 text-[11px] font-medium text-[#787774] hover:text-[#37352F]"
              >
                <Sparkles className="h-3 w-3" />
                Insert starter
              </button>
            )}
          </div>

          {showApiRef && (
            <div className="mt-2 space-y-1 border-t border-[#EBEBEA] pt-2 text-[11px] text-[#787774]">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-medium text-[#37352F]">Hooks:</span>
                <code>onLoad(form)</code>
                <code>onChange(key, value, form)</code>
                <code>onBeforeSubmit(form)</code>
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-medium text-[#37352F]">Form:</span>
                <code>form.values</code>
                <code>form.setValue(k, v)</code>
                <code>form.setOptions(k, opts)</code>
                <code>form.setError(k, msg)</code>
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'server' && (
        <div className="border-b border-[#EBEBEA] bg-[#FBFBFB] px-3 py-1.5">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowApiRef((prev) => !prev)}
              className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[#787774] hover:text-[#37352F]"
            >
              {showApiRef ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
              <BookOpen className="h-3 w-3" />
              API Reference
            </button>

            {draft.serverScript.trim().length === 0 && (
              <button
                type="button"
                onClick={() => onServerScriptChange(SERVER_STARTER_TEMPLATE)}
                className="inline-flex items-center gap-1 rounded border border-[#EBEBEA] bg-white px-2 py-0.5 text-[11px] font-medium text-[#787774] hover:text-[#37352F]"
              >
                <Sparkles className="h-3 w-3" />
                Insert starter
              </button>
            )}
          </div>

          {showApiRef && (
            <div className="mt-2 space-y-1 border-t border-[#EBEBEA] pt-2 text-[11px] text-[#787774]">
              <code className="block text-[#37352F]">
                {'function onSubmit({ values, formMeta }) { return { ... }; }'}
              </code>
              <p className="text-[#9B9A97]">
                Runs in an isolated Node VM (2000ms timeout). Returned JSON is
                stored with the submission and rendered on the Thank You screen.
              </p>
            </div>
          )}
        </div>
      )}

      {activeTab === 'json' && (
        <div className="border-b border-[#EBEBEA] bg-[#FBFBFB] px-3 py-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="text-[11.5px]">
              {jsonError ? (
                <span className="inline-flex items-center gap-1 font-medium text-[#D44C47]">
                  <AlertCircle className="h-3 w-3" />
                  Invalid JSON
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[#787774]">
                  <Check className="h-3 w-3 text-[#0F766E]" />
                  Synced with canvas
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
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
          </div>

          {jsonError && (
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
