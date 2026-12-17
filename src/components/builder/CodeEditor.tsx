'use client';

import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import CodeMirror, {
  EditorView,
  type Extension,
  type ReactCodeMirrorRef,
} from '@uiw/react-codemirror';
import {
  autocompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete';
import { javascript } from '@codemirror/lang-javascript';
import { json } from '@codemirror/lang-json';
import { linter, lintGutter, type Diagnostic } from '@codemirror/lint';
import { oneDark } from '@codemirror/theme-one-dark';
import {
  extractServerActionNames,
  getSchemaCompletions,
  lintFormScript,
} from '@/lib/script-intellisense';
import type { Block } from '@/lib/types';

export interface HighlightLineTarget {
  line: number;
  from?: number;
  to?: number;
  token: number;
}

export interface CodeEditorProps {
  value: string;
  onChange: (value: string) => void;
  language: 'javascript' | 'json';
  blocks?: Block[];
  scriptMode?: 'client' | 'server';
  serverScript?: string;
  highlightLine?: HighlightLineTarget | null;
  placeholder?: string;
  ariaLabel?: string;
  readOnly?: boolean;
}

function buildSchemaSignature(blocks?: Block[]): string {
  if (!blocks || blocks.length === 0) return '';
  return blocks
    .map((b) => {
      const opts = Array.isArray(b.options)
        ? b.options
            .map((o) => (typeof o === 'string' ? o : `${o.value}:${o.label}`))
            .join(',')
        : '';
      const children = b.children ? buildSchemaSignature(b.children) : '';
      return `${b.key}:${b.type}:${b.required ? '1' : '0'}:${b.allowOther ? '1' : '0'}:${b.actionName ?? ''}:${b.label}:${opts}[${children}]`;
    })
    .join('|');
}

export function CodeEditor({
  value,
  onChange,
  language,
  blocks,
  scriptMode,
  serverScript,
  highlightLine,
  placeholder,
  ariaLabel,
  readOnly = false,
}: CodeEditorProps) {
  const cmRef = useRef<ReactCodeMirrorRef>(null);
  const viewRef = useRef<EditorView | null>(null);
  const lastAppliedTokenRef = useRef<number | null>(null);

  const blocksRef = useRef<Block[] | undefined>(blocks);
  blocksRef.current = blocks;

  const scriptModeRef = useRef<'client' | 'server' | undefined>(scriptMode);
  scriptModeRef.current = scriptMode;

  const serverScriptRef = useRef<string | undefined>(serverScript);
  serverScriptRef.current = serverScript;

  const highlightLineRef = useRef<HighlightLineTarget | null | undefined>(
    highlightLine
  );
  highlightLineRef.current = highlightLine;

  const schemaSignature = useMemo(() => buildSchemaSignature(blocks), [blocks]);
  const serverActionsSignature = useMemo(
    () =>
      scriptMode === 'client' && serverScript
        ? extractServerActionNames(serverScript).join('|')
        : '',
    [scriptMode, serverScript]
  );

  const applyHighlight = useCallback(
    (view: EditorView, target: HighlightLineTarget) => {
      const lineCount = view.state.doc.lines;
      if (lineCount === 0) return;

      const clampedLine = Math.max(1, Math.min(target.line, lineCount));
      const lineInfo = view.state.doc.line(clampedLine);
      const docLen = view.state.doc.length;

      const anchor =
        typeof target.from === 'number'
          ? Math.max(0, Math.min(target.from, docLen))
          : lineInfo.from;
      const head =
        typeof target.to === 'number'
          ? Math.max(anchor, Math.min(target.to, docLen))
          : lineInfo.to;

      view.dispatch({
        selection: { anchor, head },
        effects: EditorView.scrollIntoView(anchor, { y: 'center' }),
      });
      view.focus();
      lastAppliedTokenRef.current = target.token;
    },
    []
  );

  useEffect(() => {
    if (!highlightLine) return;
    if (lastAppliedTokenRef.current === highlightLine.token) return;
    const view = viewRef.current ?? cmRef.current?.view ?? null;
    if (!view) return;
    const raf = requestAnimationFrame(() => {
      applyHighlight(view, highlightLine);
    });
    return () => cancelAnimationFrame(raf);
  }, [highlightLine, value, applyHighlight]);

  const handleCreateEditor = useCallback(
    (view: EditorView) => {
      viewRef.current = view;
      const pending = highlightLineRef.current;
      if (pending && lastAppliedTokenRef.current !== pending.token) {
        requestAnimationFrame(() => {
          applyHighlight(view, pending);
        });
      }
    },
    [applyHighlight]
  );

  const hasSchemaIntelligence =
    language === 'javascript' && Boolean(blocks) && Boolean(scriptMode);

  const extensions = useMemo<Extension[]>(() => {
    if (language === 'json') {
      return [json()];
    }

    const list: Extension[] = [javascript()];

    if (blocks && scriptMode) {
      // Schema-driven autocompletion
      const schemaCompletionSource = (
        context: CompletionContext
      ): CompletionResult | null => {
        const activeBlocks = blocksRef.current;
        const activeMode = scriptModeRef.current;
        if (!activeBlocks || !activeMode) return null;

        const line = context.state.doc.lineAt(context.pos);
        const beforeCursor = line.text.slice(0, context.pos - line.from);
        const wordMatch = context.matchBefore(/[\w$]*/);
        const prefix = wordMatch ? wordMatch.text : '';

        const activeServerScript =
          activeMode === 'client' ? serverScriptRef.current : undefined;
        const result = getSchemaCompletions(
          activeBlocks,
          activeMode,
          {
            prefix,
            beforeCursor,
          },
          activeServerScript
        );

        if (!result || result.items.length === 0) {
          return null;
        }

        const from = line.from + result.fromOffset;
        const options: Completion[] = result.items.map((item) => ({
          label: item.label,
          type: item.type,
          detail: item.detail,
          info: item.info,
          ...(item.apply ? { apply: item.apply } : {}),
        }));

        return {
          from,
          options,
          filter: false,
        };
      };

      list.push(
        autocompletion({
          activateOnTyping: true,
          override: [schemaCompletionSource],
        })
      );

      // Live linter + lint gutter (debounced 300ms)
      const schemaLinter = linter(
        (view): Diagnostic[] => {
          const activeBlocks = blocksRef.current ?? [];
          const activeMode = scriptModeRef.current;
          if (!activeMode) return [];

          const code = view.state.doc.toString();
          const docLen = view.state.doc.length;
          const activeServerScript =
            activeMode === 'client' ? serverScriptRef.current : undefined;
          const rawDiagnostics = lintFormScript(
            code,
            activeBlocks,
            activeMode,
            activeServerScript
          );

          return rawDiagnostics.map((d) => {
            const from = Math.max(0, Math.min(d.from, docLen));
            const to = Math.max(from, Math.min(d.to, docLen));
            return {
              from,
              to,
              severity: d.severity,
              message: d.message,
              source: 'ScriptForm',
            };
          });
        },
        { delay: 300 }
      );

      list.push(schemaLinter, lintGutter());
    }

    return list;
    // schemaSignature & serverActionsSignature trigger linter re-evaluation when blocks or server actions change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language, scriptMode, Boolean(blocks), schemaSignature, serverActionsSignature]);

  return (
    <div
      className="h-full w-full overflow-hidden text-[13px]"
      aria-label={ariaLabel}
    >
      <CodeMirror
        ref={cmRef}
        value={value}
        height="100%"
        theme={oneDark}
        extensions={extensions}
        onChange={onChange}
        onCreateEditor={handleCreateEditor}
        placeholder={placeholder}
        readOnly={readOnly}
        editable={!readOnly}
        basicSetup={{
          lineNumbers: true,
          highlightActiveLineGutter: true,
          highlightActiveLine: true,
          foldGutter: true,
          autocompletion: !hasSchemaIntelligence,
          bracketMatching: true,
          closeBrackets: true,
          indentOnInput: true,
          tabSize: 2,
        }}
        className="h-full [&_.cm-editor]:h-full [&_.cm-scroller]:font-mono [&_.cm-scroller]:text-[12.5px] [&_.cm-scroller]:leading-relaxed"
      />
    </div>
  );
}
