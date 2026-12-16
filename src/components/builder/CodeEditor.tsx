'use client';

import React, { useMemo } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { javascript } from '@codemirror/lang-javascript';
import { json } from '@codemirror/lang-json';
import { oneDark } from '@codemirror/theme-one-dark';

export interface CodeEditorProps {
  value: string;
  onChange: (value: string) => void;
  language: 'javascript' | 'json';
  placeholder?: string;
  ariaLabel?: string;
}

export function CodeEditor({
  value,
  onChange,
  language,
  placeholder,
  ariaLabel,
}: CodeEditorProps) {
  const extensions = useMemo(() => {
    return language === 'json' ? [json()] : [javascript()];
  }, [language]);

  return (
    <div
      className="h-full w-full overflow-hidden text-[13px]"
      aria-label={ariaLabel}
    >
      <CodeMirror
        value={value}
        height="100%"
        theme={oneDark}
        extensions={extensions}
        onChange={onChange}
        placeholder={placeholder}
        basicSetup={{
          lineNumbers: true,
          highlightActiveLineGutter: true,
          highlightActiveLine: true,
          foldGutter: true,
          autocompletion: true,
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
