import {
  normalizeOptions,
  type Block,
  type BlockType,
  type FormRecord,
  type NormalizedSelectOption,
} from './types';

export interface FieldSchemaInfo {
  key: string;
  type: BlockType;
  tsType: string;
  label: string;
  required: boolean;
  options?: NormalizedSelectOption[];
  children?: FieldSchemaInfo[];
}

export interface CompletionItem {
  label: string;
  type: 'property' | 'method' | 'keyword' | 'text';
  detail: string;
  info?: string;
  apply?: string;
}

export interface LintDiagnostic {
  from: number;
  to: number;
  severity: 'error' | 'warning';
  message: string;
}

const DISPLAY_ONLY_TYPES = new Set<BlockType>([
  'heading',
  'paragraph',
  'divider',
  'page_break',
  'section',
  'callout',
  'markdown',
  'image',
  'embed',
]);

const BUILTIN_JS_PROPS = new Set<string>([
  'length',
  'map',
  'filter',
  'reduce',
  'reduceRight',
  'forEach',
  'find',
  'findIndex',
  'some',
  'every',
  'includes',
  'indexOf',
  'lastIndexOf',
  'join',
  'slice',
  'splice',
  'push',
  'pop',
  'shift',
  'unshift',
  'concat',
  'flat',
  'flatMap',
  'sort',
  'reverse',
  'keys',
  'values',
  'entries',
  'hasOwnProperty',
  'isPrototypeOf',
  'propertyIsEnumerable',
  'toString',
  'valueOf',
  'toLocaleString',
  'trim',
  'trimStart',
  'trimEnd',
  'toLowerCase',
  'toUpperCase',
  'split',
  'replace',
  'replaceAll',
  'match',
  'matchAll',
  'search',
  'startsWith',
  'endsWith',
  'padStart',
  'padEnd',
  'repeat',
  'toFixed',
  'toPrecision',
  'toExponential',
  'charAt',
  'charCodeAt',
  'codePointAt',
  'substring',
  'substr',
  'at',
  'then',
  'catch',
  'finally',
]);

const CLIENT_FORM_COMPLETIONS: CompletionItem[] = [
  {
    label: 'values',
    type: 'property',
    detail: 'Record<string, unknown>',
    info: 'Live map of current form field values.',
  },
  {
    label: 'setValue',
    type: 'method',
    detail: '(key: string, value: unknown) => void',
    info: 'Update a field value programmatically.',
  },
  {
    label: 'setOptions',
    type: 'method',
    detail: '(key: string, options: SelectOption[]) => void',
    info: 'Dynamically replace the options of a select field.',
  },
  {
    label: 'setError',
    type: 'method',
    detail: '(key: string, message: string | null) => void',
    info: 'Set or clear (pass null) a validation error on a field.',
  },
  {
    label: 'setHidden',
    type: 'method',
    detail: '(key: string, hidden: boolean) => void',
    info: 'Dynamically hide or show a block.',
  },
  {
    label: 'setDisabled',
    type: 'method',
    detail: '(key: string, disabled: boolean) => void',
    info: 'Dynamically disable or enable an input field.',
  },
  {
    label: 'setRequired',
    type: 'method',
    detail: '(key: string, required: boolean) => void',
    info: 'Dynamically toggle whether a field is required.',
  },
  {
    label: 'setLabel',
    type: 'method',
    detail: '(key: string, label: string) => void',
    info: 'Dynamically override the visible label of a block.',
  },
  {
    label: 'setHint',
    type: 'method',
    detail: '(key: string, hint: string | null) => void',
    info: 'Show or clear a helper hint under a field.',
  },
  {
    label: 'setLoading',
    type: 'method',
    detail: '(key: string, loading: boolean) => void',
    info: 'Display a loading indicator on a field during async hooks.',
  },
  {
    label: 'toast',
    type: 'method',
    detail: "(message: string, tone?: 'info' | 'success' | 'warning' | 'error') => void",
    info: 'Display a transient notification toast in the form UI.',
  },
  {
    label: 'focus',
    type: 'method',
    detail: '(key: string) => void',
    info: 'Focus the input control for a field by key.',
  },
  {
    label: 'scrollTo',
    type: 'method',
    detail: '(key: string) => void',
    info: 'Smoothly scroll a block into view by key.',
  },
  {
    label: 'goToPage',
    type: 'method',
    detail: '(page: number) => void',
    info: 'Navigate to a 0-indexed page in a multi-step form.',
  },
  {
    label: 'callAction',
    type: 'method',
    detail:
      '(name: string, params?: Record<string, unknown>, options?: { debounceMs?: number; cacheTtlMs?: number }) => Promise<any>',
    info: 'Invoke a named server action defined in onSubmit.js via the sandboxed server bridge.',
  },
];

const CLIENT_HOOK_COMPLETIONS: CompletionItem[] = [
  {
    label: 'onLoad',
    type: 'method',
    detail: '(form: ClientFormApi) => void | Promise<void>',
    info: 'Runs once when the form mounts.',
  },
  {
    label: 'onChange',
    type: 'method',
    detail: '(fieldKey: string, value: unknown, form: ClientFormApi) => void | Promise<void>',
    info: 'Runs whenever any field value changes.',
  },
  {
    label: 'onDebouncedChange',
    type: 'method',
    detail: '(fieldKey: string, value: unknown, form: ClientFormApi) => void | Promise<void>',
    info: 'Runs after user input settles (debounced) for expensive lookups.',
  },
  {
    label: 'onBlur',
    type: 'method',
    detail: '(fieldKey: string, value: unknown, form: ClientFormApi) => void | Promise<void>',
    info: 'Runs when an input field loses focus.',
  },
  {
    label: 'onStepChange',
    type: 'method',
    detail: '(fromStep: number, toStep: number, form: ClientFormApi) => boolean | void | Promise<boolean | void>',
    info: 'Runs before navigating between pages; return false to block navigation.',
  },
  {
    label: 'onBeforeSubmit',
    type: 'method',
    detail: '(form: ClientFormApi) => boolean | void | Promise<boolean | void>',
    info: 'Runs before submission; return false or set an error to block.',
  },
];

const SERVER_HOOK_COMPLETIONS: CompletionItem[] = [
  {
    label: 'onSubmit',
    type: 'method',
    detail: '({ values, formMeta, ctx }) => Record<string, unknown> | Promise<Record<string, unknown>>',
    info: 'Runs on the server when the form is submitted.',
  },
  {
    label: 'onBeforeLoad',
    type: 'method',
    detail: '({ formMeta, urlParams, ctx }) => { initialValues?, optionsOverrides?, fieldOverrides?, meta? }',
    info: 'Runs during SSR before rendering the public form to hydrate initial values or options.',
  },
];

const SERVER_META_COMPLETIONS: CompletionItem[] = [
  {
    label: 'id',
    type: 'property',
    detail: 'string',
    info: 'Unique form identifier (UUID).',
  },
  {
    label: 'slug',
    type: 'property',
    detail: 'string',
    info: 'Public URL slug for this form.',
  },
  {
    label: 'title',
    type: 'property',
    detail: 'string',
    info: 'Form title.',
  },
  {
    label: 'description',
    type: 'property',
    detail: 'string',
    info: 'Form description.',
  },
];

const SERVER_CTX_COMPLETIONS: CompletionItem[] = [
  {
    label: 'secrets',
    type: 'property',
    detail: 'Readonly<Record<string, string>>',
    info: 'Deep-frozen server secrets configured for this form.',
  },
  {
    label: 'fetch',
    type: 'method',
    detail: '(url: string, init?: RequestInit) => Promise<{ ok, status, statusText, text(), json() }>',
    info: 'Allowlisted async HTTP fetch bridge (requires domain in allowedDomains).',
  },
  {
    label: 'kv',
    type: 'property',
    detail: '{ get, set, incr, delete, list }',
    info: 'Per-form persistent PostgreSQL/PGlite key-value store (isolated overlay during dry runs).',
  },
  {
    label: 'webhook',
    type: 'method',
    detail: '(url: string, payload: Record<string, unknown>, options?: { secret?, maxRetries?, headers? }) => Promise<WebhookDelivery>',
    info: 'Send an HMAC-SHA256 signed webhook with automatic retries and delivery logging.',
  },
  {
    label: 'user',
    type: 'property',
    detail: '{ sub: string; name?: string | null; email?: string | null; picture?: string | null } | null',
    info: 'Currently authenticated user (or null for anonymous respondents).',
  },
];

const SERVER_KV_COMPLETIONS: CompletionItem[] = [
  {
    label: 'get',
    type: 'method',
    detail: '(key: string) => Promise<unknown>',
    info: 'Read a JSON value by key from this form KV store.',
  },
  {
    label: 'set',
    type: 'method',
    detail: '(key: string, value: unknown) => Promise<void>',
    info: 'Persist a JSON value under key in this form KV store.',
  },
  {
    label: 'incr',
    type: 'method',
    detail: '(key: string, delta?: number) => Promise<number>',
    info: 'Atomically increment (or decrement) a numeric counter and return the new value.',
  },
  {
    label: 'delete',
    type: 'method',
    detail: '(key: string) => Promise<boolean>',
    info: 'Delete a key from this form KV store.',
  },
  {
    label: 'list',
    type: 'method',
    detail: '(prefix?: string) => Promise<Array<{ key: string; value: unknown; updatedAt: string }>>',
    info: 'List KV entries for this form, optionally filtered by key prefix.',
  },
];

function escapeSingleQuote(str: string): string {
  return str.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function isValidJsIdentifier(key: string): boolean {
  return /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(key);
}

function formatTsPropKey(key: string): string {
  return isValidJsIdentifier(key) ? key : `'${escapeSingleQuote(key)}'`;
}

function inferBlockTsType(block: Block, children?: FieldSchemaInfo[]): string {
  switch (block.type) {
    case 'text':
    case 'textarea':
    case 'email':
    case 'date':
    case 'hidden':
    case 'signature':
      return 'string';
    case 'number':
    case 'rating':
    case 'scale':
    case 'slider':
      return 'number';
    case 'checkbox':
      return 'boolean';
    case 'select':
    case 'radio':
    case 'combobox': {
      const normalized = normalizeOptions(block.options);
      if (normalized.length === 0 || block.allowOther || block.type === 'combobox') {
        if (normalized.length === 0) return 'string';
        const literals = normalized
          .map((opt) => `'${escapeSingleQuote(opt.value)}'`)
          .join(' | ');
        return block.allowOther || block.type === 'combobox'
          ? `${literals} | (string & {})`
          : literals;
      }
      return normalized
        .map((opt) => `'${escapeSingleQuote(opt.value)}'`)
        .join(' | ');
    }
    case 'multiselect': {
      const normalized = normalizeOptions(block.options);
      if (normalized.length === 0 || block.allowOther) return 'string[]';
      const literals = normalized
        .map((opt) => `'${escapeSingleQuote(opt.value)}'`)
        .join(' | ');
      return `Array<${literals}>`;
    }
    case 'file':
      return '{ name: string; type: string; size: number; dataUrl: string } | null';
    case 'computed':
      return 'string | number';
    case 'payment':
      return '{ status: string; amountCents: number; currency: string } | null';
    case 'repeater': {
      if (!children || children.length === 0) {
        return 'Array<Record<string, unknown>>';
      }
      const members = children
        .map(
          (child) =>
            `${formatTsPropKey(child.key)}${child.required ? '' : '?'}: ${child.tsType}`
        )
        .join('; ');
      return `Array<{ ${members} }>`;
    }
    default:
      return 'unknown';
  }
}

function collectDisplayBlocks(blocks: Block[]): Block[] {
  const result: Block[] = [];
  for (const block of blocks) {
    if (!block) continue;
    if (DISPLAY_ONLY_TYPES.has(block.type)) {
      result.push(block);
    }
    if (block.type === 'section' && Array.isArray(block.children)) {
      result.push(...collectDisplayBlocks(block.children));
    }
  }
  return result;
}

function collectAllBlockKeys(blocks: Block[]): Set<string> {
  const keys = new Set<string>();
  const walk = (list: Block[]) => {
    for (const block of list) {
      if (!block) continue;
      if (typeof block.key === 'string' && block.key.trim().length > 0) {
        keys.add(block.key.trim());
      }
      if (block.type === 'section' && Array.isArray(block.children)) {
        walk(block.children);
      }
    }
  };
  walk(blocks);
  return keys;
}

export function extractFieldSchemas(blocks: Block[]): FieldSchemaInfo[] {
  const result: FieldSchemaInfo[] = [];
  for (const block of blocks) {
    if (!block) continue;
    if (block.type === 'section' && Array.isArray(block.children)) {
      result.push(...extractFieldSchemas(block.children));
      continue;
    }
    if (DISPLAY_ONLY_TYPES.has(block.type)) continue;
    const key = typeof block.key === 'string' ? block.key.trim() : '';
    if (!key) continue;

    const options =
      block.type === 'select' ||
      block.type === 'radio' ||
      block.type === 'combobox' ||
      block.type === 'multiselect'
        ? normalizeOptions(block.options)
        : undefined;
    const children =
      block.type === 'repeater' && Array.isArray(block.children)
        ? extractFieldSchemas(block.children)
        : undefined;

    result.push({
      key,
      type: block.type,
      tsType: inferBlockTsType(block, children),
      label: block.label || key,
      required: Boolean(block.required),
      ...(options && options.length > 0 ? { options } : {}),
      ...(children && children.length > 0 ? { children } : {}),
    });
  }
  return result;
}

function filterByPrefix(
  items: CompletionItem[],
  prefix: string
): CompletionItem[] {
  const normalized = prefix.trim().toLowerCase();
  if (!normalized) return items;

  const startsWith: CompletionItem[] = [];
  const contains: CompletionItem[] = [];
  for (const item of items) {
    const lower = item.label.toLowerCase();
    if (lower.startsWith(normalized)) {
      startsWith.push(item);
    } else if (lower.includes(normalized)) {
      contains.push(item);
    }
  }
  return [...startsWith, ...contains];
}

function fieldToCompletionItem(
  field: FieldSchemaInfo,
  itemType: CompletionItem['type']
): CompletionItem {
  const reqSuffix = field.required ? ', required' : '';
  return {
    label: field.key,
    type: itemType,
    detail: field.tsType,
    info: `${field.label} (${field.type}${reqSuffix})`,
  };
}

export function extractServerActionNames(serverScript: string): string[] {
  if (typeof serverScript !== 'string' || serverScript.trim().length === 0) {
    return [];
  }

  const withoutComments = maskJsSource(serverScript, false);
  const found = new Set<string>();

  const addName = (raw: string) => {
    const trimmed = raw.trim();
    if (
      trimmed.length > 0 &&
      trimmed !== '__proto__' &&
      trimmed !== 'prototype' &&
      trimmed !== 'constructor'
    ) {
      found.add(trimmed);
    }
  };

  // 1. Scan top-level keys inside `const/let/var actions = { ... }`
  const actionsDeclRegex = /\b(?:const|let|var)\s+actions\s*=\s*\{/g;
  let declMatch: RegExpExecArray | null;
  while ((declMatch = actionsDeclRegex.exec(withoutComments)) !== null) {
    let i = declMatch.index + declMatch[0].length;
    const len = withoutComments.length;
    let braceDepth = 1;
    let parenDepth = 0;
    let bracketDepth = 0;
    let expectKey = true;

    const skipString = () => {
      const quote = withoutComments[i];
      i += 1;
      while (i < len) {
        if (withoutComments[i] === '\\' && i + 1 < len) {
          i += 2;
          continue;
        }
        if (withoutComments[i] === quote) {
          i += 1;
          break;
        }
        i += 1;
      }
    };

    while (i < len && braceDepth > 0) {
      const ch = withoutComments[i];

      if (ch === "'" || ch === '"' || ch === '`') {
        if (
          expectKey &&
          braceDepth === 1 &&
          parenDepth === 0 &&
          bracketDepth === 0 &&
          ch !== '`'
        ) {
          const quote = ch;
          const start = i + 1;
          i += 1;
          while (i < len) {
            if (withoutComments[i] === '\\' && i + 1 < len) {
              i += 2;
              continue;
            }
            if (withoutComments[i] === quote) {
              break;
            }
            i += 1;
          }
          const keyName = withoutComments.slice(start, i);
          if (i < len && withoutComments[i] === quote) {
            i += 1;
          }
          let j = i;
          while (j < len && /\s/.test(withoutComments[j])) j += 1;
          if (
            j < len &&
            (withoutComments[j] === ':' || withoutComments[j] === '(')
          ) {
            addName(keyName);
            expectKey = false;
          }
          continue;
        }
        skipString();
        continue;
      }

      if (
        expectKey &&
        braceDepth === 1 &&
        parenDepth === 0 &&
        bracketDepth === 0
      ) {
        if (/\s/.test(ch) || ch === ',') {
          i += 1;
          continue;
        }
        if (ch === '}') {
          braceDepth -= 1;
          i += 1;
          break;
        }
        if (/[a-zA-Z_$]/.test(ch)) {
          const identStart = i;
          while (i < len && /[a-zA-Z0-9_$]/.test(withoutComments[i])) {
            i += 1;
          }
          const ident = withoutComments.slice(identStart, i);
          let j = i;
          while (j < len && /\s/.test(withoutComments[j])) j += 1;
          const nextChar = j < len ? withoutComments[j] : '';

          if (
            ident === 'async' &&
            nextChar !== ':' &&
            nextChar !== '(' &&
            nextChar !== ',' &&
            nextChar !== '}'
          ) {
            i = j;
            continue;
          }

          if (
            nextChar === ':' ||
            nextChar === '(' ||
            nextChar === ',' ||
            nextChar === '}'
          ) {
            addName(ident);
            expectKey = false;
            if (nextChar === ',') {
              i = j + 1;
              expectKey = true;
            } else if (nextChar === '}') {
              i = j;
            }
          } else {
            expectKey = false;
          }
          continue;
        }
      }

      if (ch === '{') {
        braceDepth += 1;
      } else if (ch === '}') {
        braceDepth -= 1;
        if (braceDepth === 0) {
          i += 1;
          break;
        }
      } else if (ch === '(') {
        parenDepth += 1;
      } else if (ch === ')') {
        parenDepth = Math.max(0, parenDepth - 1);
      } else if (ch === '[') {
        bracketDepth += 1;
      } else if (ch === ']') {
        bracketDepth = Math.max(0, bracketDepth - 1);
      } else if (
        ch === ',' &&
        braceDepth === 1 &&
        parenDepth === 0 &&
        bracketDepth === 0
      ) {
        expectKey = true;
      }

      i += 1;
    }
  }

  // 2. Fallback: `function action_<name>(...)` or `const/let/var action_<name> = ...`
  const fallbackFnRegex =
    /\b(?:async\s+)?function\s+action_([a-zA-Z0-9_$]+)\s*\(/g;
  let fnMatch: RegExpExecArray | null;
  while ((fnMatch = fallbackFnRegex.exec(withoutComments)) !== null) {
    if (fnMatch[1]) addName(fnMatch[1]);
  }

  const fallbackVarRegex =
    /\b(?:const|let|var)\s+action_([a-zA-Z0-9_$]+)\s*=/g;
  let varMatch: RegExpExecArray | null;
  while ((varMatch = fallbackVarRegex.exec(withoutComments)) !== null) {
    if (varMatch[1]) addName(varMatch[1]);
  }

  return Array.from(found);
}

/**
 * Returns schema-driven completion items for the given cursor context.
 * `fromOffset` is the 0-based character index within `context.beforeCursor`
 * where the replacement begins.
 */
export function getSchemaCompletions(
  blocks: Block[],
  mode: 'client' | 'server',
  context: { prefix: string; beforeCursor: string },
  serverScript?: string
): { fromOffset: number; items: CompletionItem[] } | null {
  const before = context.beforeCursor ?? '';
  const fields = extractFieldSchemas(blocks);

  // 1. String key argument inside form.callAction('...', form.set*('...', or fieldKey === '...'
  if (mode === 'client') {
    const callActionMatch =
      /form\.callAction\(\s*(['"`])([^'"`]*)$/.exec(before);
    if (callActionMatch) {
      const typed = callActionMatch[2] ?? '';
      const actionNames = serverScript
        ? extractServerActionNames(serverScript)
        : [];
      const actionItems: CompletionItem[] = actionNames.map((name) => ({
        label: name,
        type: 'method',
        detail: 'server action',
        info: `Named server action "${name}" defined in onSubmit.js`,
      }));
      return {
        fromOffset: before.length - typed.length,
        items: filterByPrefix(actionItems, typed),
      };
    }

    const formMethodKeyMatch =
      /form\.(setValue|setOptions|setError|setHidden|setDisabled|setRequired|setLabel|setHint|setLoading|focus|scrollTo)\(\s*(['"`])([^'"`]*)$/.exec(
        before
      );
    if (formMethodKeyMatch) {
      const methodName = formMethodKeyMatch[1];
      const typed = formMethodKeyMatch[3] ?? '';
      const includeDisplayBlocks =
        methodName === 'setHidden' ||
        methodName === 'setLabel' ||
        methodName === 'setHint' ||
        methodName === 'scrollTo';

      const baseItems: CompletionItem[] = fields.map((f) =>
        fieldToCompletionItem(f, 'text')
      );
      if (includeDisplayBlocks) {
        const seen = new Set(fields.map((f) => f.key));
        for (const block of collectDisplayBlocks(blocks)) {
          if (block.key && !seen.has(block.key)) {
            seen.add(block.key);
            baseItems.push({
              label: block.key,
              type: 'text',
              detail: block.type,
              info: block.label || block.key,
            });
          }
        }
      }

      const items = filterByPrefix(baseItems, typed);
      return {
        fromOffset: before.length - typed.length,
        items,
      };
    }

    const fieldKeyCompareMatch =
      /\bfieldKey\s*[!=]==?\s*(['"`])([^'"`]*)$/.exec(before);
    if (fieldKeyCompareMatch) {
      const typed = fieldKeyCompareMatch[2] ?? '';
      const items = filterByPrefix(
        fields.map((f) => fieldToCompletionItem(f, 'text')),
        typed
      );
      return {
        fromOffset: before.length - typed.length,
        items,
      };
    }
  }

  // 2. form.values.<prefix> or values.<prefix>
  const valuesMatch =
    mode === 'client'
      ? /(?:^|[^\w$.])(?:form\.values|values)\.([a-zA-Z0-9_$]*)$/.exec(before)
      : /(?:^|[^\w$.])values\.([a-zA-Z0-9_$]*)$/.exec(before);
  if (valuesMatch) {
    const typed = valuesMatch[1] ?? '';
    const items = filterByPrefix(
      fields.map((f) => fieldToCompletionItem(f, 'property')),
      typed
    );
    return {
      fromOffset: before.length - typed.length,
      items,
    };
  }

  // 3. Server mode: formMeta.<prefix>
  if (mode === 'server') {
    const formMetaMatch = /(?:^|[^\w$.])formMeta\.([a-zA-Z0-9_$]*)$/.exec(
      before
    );
    if (formMetaMatch) {
      const typed = formMetaMatch[1] ?? '';
      return {
        fromOffset: before.length - typed.length,
        items: filterByPrefix(SERVER_META_COMPLETIONS, typed),
      };
    }

    // 4. Server mode: ctx.kv.<prefix> and ctx.<prefix>
    const ctxKvMatch = /(?:^|[^\w$.])ctx\.kv\.([a-zA-Z0-9_$]*)$/.exec(before);
    if (ctxKvMatch) {
      const typed = ctxKvMatch[1] ?? '';
      return {
        fromOffset: before.length - typed.length,
        items: filterByPrefix(SERVER_KV_COMPLETIONS, typed),
      };
    }

    const ctxMatch = /(?:^|[^\w$.])ctx\.([a-zA-Z0-9_$]*)$/.exec(before);
    if (ctxMatch) {
      const typed = ctxMatch[1] ?? '';
      return {
        fromOffset: before.length - typed.length,
        items: filterByPrefix(SERVER_CTX_COMPLETIONS, typed),
      };
    }
  }

  // 5. Client mode: form.<prefix>
  if (mode === 'client') {
    const formMatch = /(?:^|[^\w$.])form\.([a-zA-Z0-9_$]*)$/.exec(before);
    if (formMatch) {
      const typed = formMatch[1] ?? '';
      return {
        fromOffset: before.length - typed.length,
        items: filterByPrefix(CLIENT_FORM_COMPLETIONS, typed),
      };
    }
  }

  // 6. Lifecycle hook declaration completion: `function on...`
  const hookDeclMatch = /\bfunction\s+(on[a-zA-Z0-9_$]*)$/.exec(before);
  if (hookDeclMatch) {
    const typed = hookDeclMatch[1] ?? '';
    const hookPool =
      mode === 'client' ? CLIENT_HOOK_COMPLETIONS : SERVER_HOOK_COMPLETIONS;
    return {
      fromOffset: before.length - typed.length,
      items: filterByPrefix(hookPool, typed),
    };
  }

  return null;
}

/**
 * Replaces JS comments (and optionally string literal interiors) with spaces
 * while keeping newlines and exact character offsets intact.
 */
function maskJsSource(code: string, maskStrings: boolean): string {
  const chars = code.split('');
  const len = chars.length;
  let i = 0;

  while (i < len) {
    const ch = chars[i];
    const next = i + 1 < len ? chars[i + 1] : '';

    // Single-line comment
    if (ch === '/' && next === '/') {
      chars[i] = ' ';
      chars[i + 1] = ' ';
      i += 2;
      while (i < len && chars[i] !== '\n') {
        chars[i] = ' ';
        i += 1;
      }
      continue;
    }

    // Multi-line comment
    if (ch === '/' && next === '*') {
      chars[i] = ' ';
      chars[i + 1] = ' ';
      i += 2;
      while (i < len) {
        if (chars[i] === '*' && i + 1 < len && chars[i + 1] === '/') {
          chars[i] = ' ';
          chars[i + 1] = ' ';
          i += 2;
          break;
        }
        if (chars[i] !== '\n') {
          chars[i] = ' ';
        }
        i += 1;
      }
      continue;
    }

    // String or template literal
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch;
      i += 1;
      while (i < len) {
        if (chars[i] === '\\' && i + 1 < len) {
          if (maskStrings) {
            chars[i] = ' ';
            if (chars[i + 1] !== '\n') chars[i + 1] = ' ';
          }
          i += 2;
          continue;
        }
        if (chars[i] === quote) {
          i += 1;
          break;
        }
        if (maskStrings && chars[i] !== '\n') {
          chars[i] = ' ';
        }
        i += 1;
      }
      continue;
    }

    i += 1;
  }

  return chars.join('');
}

function levenshtein(a: string, b: string): number {
  const la = a.length;
  const lb = b.length;
  if (la === 0) return lb;
  if (lb === 0) return la;

  const prev = new Array<number>(lb + 1);
  const curr = new Array<number>(lb + 1);
  for (let j = 0; j <= lb; j++) prev[j] = j;

  for (let i = 1; i <= la; i++) {
    curr[0] = i;
    for (let j = 1; j <= lb; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        prev[j] + 1,
        curr[j - 1] + 1,
        prev[j - 1] + cost
      );
    }
    for (let j = 0; j <= lb; j++) prev[j] = curr[j];
  }
  return prev[lb];
}

function findClosestKey(
  unknownKey: string,
  validKeys: Iterable<string>
): string | null {
  const target = unknownKey.toLowerCase();
  let bestKey: string | null = null;
  let bestDist = Infinity;

  for (const candidate of validKeys) {
    const dist = levenshtein(target, candidate.toLowerCase());
    if (dist < bestDist) {
      bestDist = dist;
      bestKey = candidate;
    }
  }

  if (bestKey === null) return null;
  const maxDist = Math.max(
    2,
    Math.floor(Math.max(unknownKey.length, bestKey.length) / 2)
  );
  return bestDist <= maxDist ? bestKey : null;
}

const SANDBOX_BLOCKED_GLOBALS: Array<{ name: string; hint: string }> = [
  { name: 'window', hint: 'Browser global "window" is blocked in the script sandbox.' },
  { name: 'document', hint: 'DOM global "document" is blocked in the script sandbox.' },
  { name: 'localStorage', hint: 'Browser storage "localStorage" is blocked in the script sandbox.' },
  { name: 'sessionStorage', hint: 'Browser storage "sessionStorage" is blocked in the script sandbox.' },
  { name: 'process', hint: 'Node global "process" is blocked in the sandbox. Use ctx.secrets on the server instead.' },
  { name: 'require', hint: 'Node "require" is blocked in the script sandbox.' },
  { name: 'fs', hint: 'Filesystem access via "fs" is blocked in the script sandbox.' },
  { name: 'globalThis', hint: 'Global object "globalThis" is blocked in the script sandbox.' },
  { name: 'eval', hint: 'Dynamic code execution via "eval" is blocked in the script sandbox.' },
  { name: 'Function', hint: 'Dynamic code execution via "Function" is blocked in the script sandbox.' },
];

export function lintFormScript(
  code: string,
  blocks: Block[],
  mode: 'client' | 'server',
  serverScript?: string
): LintDiagnostic[] {
  if (typeof code !== 'string' || code.trim().length === 0) {
    return [];
  }

  const diagnostics: LintDiagnostic[] = [];

  // 1. Parse-only JS syntax check (never executes code)
  try {
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    new Function(code);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'JavaScript syntax error';
    const trimmedLen = code.trimEnd().length;
    const from = Math.max(0, Math.min(trimmedLen - 1, 0));
    const to = Math.min(code.length, Math.max(1, trimmedLen));
    diagnostics.push({
      from,
      to,
      severity: 'error',
      message: `Syntax error: ${message}`,
    });
  }

  const withoutComments = maskJsSource(code, false);
  const withoutCommentsOrStrings = maskJsSource(code, true);

  // 2. Sandbox escape patterns (always errors)
  const escapePatterns: Array<{ regex: RegExp; message: string }> = [
    {
      regex: /\b__proto__\b/g,
      message: 'Blocked sandbox escape pattern "__proto__".',
    },
    {
      regex: /\bconstructor\s*\.\s*constructor\b/g,
      message: 'Blocked sandbox escape pattern "constructor.constructor".',
    },
    {
      regex: /\.\s*constructor\b/g,
      message: 'Blocked sandbox escape pattern ".constructor".',
    },
    {
      regex: /\[\s*['"`]constructor['"`]\s*\]/g,
      message: 'Blocked sandbox escape pattern "[\'constructor\']".',
    },
  ];

  const seenEscapeSpans = new Set<string>();
  for (const { regex, message } of escapePatterns) {
    // Run bracket-string check on withoutComments, others on withoutCommentsOrStrings
    const target = regex.source.includes('\\[')
      ? withoutComments
      : withoutCommentsOrStrings;
    regex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(target)) !== null) {
      const from = m.index;
      const to = m.index + m[0].length;
      const spanKey = `${from}:${to}`;
      if (seenEscapeSpans.has(spanKey)) continue;
      // Avoid double-reporting `.constructor` inside `constructor.constructor`
      let overlaps = false;
      for (const existing of diagnostics) {
        if (
          existing.severity === 'error' &&
          from >= existing.from &&
          to <= existing.to &&
          existing.message.includes('constructor')
        ) {
          overlaps = true;
          break;
        }
      }
      if (overlaps) continue;
      seenEscapeSpans.add(spanKey);
      diagnostics.push({ from, to, severity: 'error', message });
    }
  }

  // 3. Sandbox-blocked globals
  for (const { name, hint } of SANDBOX_BLOCKED_GLOBALS) {
    const regex = new RegExp(`(^|[^\\w$.])(${name})\\b(?!\\s*:)`, 'g');
    let m: RegExpExecArray | null;
    while ((m = regex.exec(withoutCommentsOrStrings)) !== null) {
      const leadingLen = m[1]?.length ?? 0;
      const from = m.index + leadingLen;
      const to = from + name.length;
      diagnostics.push({
        from,
        to,
        severity: 'warning',
        message: hint,
      });
    }
  }

  // Flag bare global fetch() (not ctx.fetch)
  const bareFetchRegex = /(^|[^\w$.])(fetch)\s*\(/g;
  let fetchMatch: RegExpExecArray | null;
  while ((fetchMatch = bareFetchRegex.exec(withoutCommentsOrStrings)) !== null) {
    const leadingLen = fetchMatch[1]?.length ?? 0;
    const from = fetchMatch.index + leadingLen;
    const to = from + 'fetch'.length;
    diagnostics.push({
      from,
      to,
      severity: 'warning',
      message:
        mode === 'server'
          ? 'Global "fetch" is blocked in the sandbox. Use "ctx.fetch(url, init)" with allowedDomains instead.'
          : 'Global "fetch" is blocked in the client script sandbox.',
    });
  }

  // 4. Unknown field key references with Levenshtein suggestions
  const fieldSchemas = extractFieldSchemas(blocks);
  const valueKeys = new Set(fieldSchemas.map((f) => f.key));
  const allBlockKeys = collectAllBlockKeys(blocks);

  if (allBlockKeys.size > 0) {
    const warnUnknownKey = (
      key: string,
      from: number,
      to: number,
      validSet: Set<string>
    ) => {
      if (validSet.has(key)) return;
      const suggestion = findClosestKey(key, validSet);
      const message = suggestion
        ? `Unknown field key "${key}". Did you mean "${suggestion}"?`
        : `Unknown field key "${key}".`;
      diagnostics.push({
        from,
        to,
        severity: 'warning',
        message,
      });
    };

    // 4a. form.set*( 'key', ... ), form.focus('key'), form.scrollTo('key')
    if (mode === 'client') {
      const formCallRegex =
        /\bform\.(setValue|setOptions|setError|setHidden|setDisabled|setRequired|setLabel|setHint|setLoading|focus|scrollTo)\(\s*(['"])([^'"]+)\2/g;
      let m: RegExpExecArray | null;
      while ((m = formCallRegex.exec(withoutComments)) !== null) {
        const methodName = m[1];
        const key = m[3];
        const keyStartInMatch = m[0].lastIndexOf(key);
        const from = m.index + keyStartInMatch;
        const to = from + key.length;
        const validSet =
          methodName === 'setHidden' ||
          methodName === 'setLabel' ||
          methodName === 'setHint' ||
          methodName === 'scrollTo'
            ? allBlockKeys
            : valueKeys;
        warnUnknownKey(key, from, to, validSet);
      }

      // 4b. fieldKey === 'key'
      const fieldKeyRegex = /\bfieldKey\s*[!=]==?\s*(['"])([^'"]+)\1/g;
      while ((m = fieldKeyRegex.exec(withoutComments)) !== null) {
        const key = m[2];
        const keyStartInMatch = m[0].lastIndexOf(key);
        const from = m.index + keyStartInMatch;
        const to = from + key.length;
        warnUnknownKey(key, from, to, valueKeys);
      }
    }

    // 4c. form.values.<prop> and values.<prop>
    const valuesAccessRegex =
      /(?:^|[^\w$.])(?:form\.values|values)\.([a-zA-Z_$][a-zA-Z0-9_$]*)\b/g;
    let vmMatch: RegExpExecArray | null;
    while ((vmMatch = valuesAccessRegex.exec(withoutCommentsOrStrings)) !== null) {
      const prop = vmMatch[1];
      if (!prop || BUILTIN_JS_PROPS.has(prop)) continue;
      const dotIdx = vmMatch[0].lastIndexOf('.');
      const from = vmMatch.index + dotIdx + 1;
      const to = from + prop.length;
      warnUnknownKey(prop, from, to, valueKeys);
    }
  }

  // 5. Unknown server action references in form.callAction('...')
  if (mode === 'client' && typeof serverScript === 'string') {
    const definedActions = new Set(extractServerActionNames(serverScript));
    const callActionRegex = /\bform\.callAction\(\s*(['"])([^'"]+)\1/g;
    let actMatch: RegExpExecArray | null;
    while ((actMatch = callActionRegex.exec(withoutComments)) !== null) {
      const actionName = actMatch[2];
      if (definedActions.has(actionName)) continue;
      const nameStartInMatch = actMatch[0].lastIndexOf(actionName);
      const from = actMatch.index + nameStartInMatch;
      const to = from + actionName.length;
      const suggestion = findClosestKey(actionName, definedActions);
      const message = suggestion
        ? `Unknown server action "${actionName}". Did you mean "${suggestion}"?`
        : `Unknown server action "${actionName}" is not defined in onSubmit.js.`;
      diagnostics.push({
        from,
        to,
        severity: 'warning',
        message,
      });
    }
  }

  return diagnostics.sort((a, b) => a.from - b.from || a.to - b.to);
}

function buildZodExpression(field: FieldSchemaInfo): string {
  let base: string;
  switch (field.type) {
    case 'email':
      base = 'z.string().email()';
      break;
    case 'text':
    case 'textarea':
    case 'date':
    case 'hidden':
    case 'signature':
      base = field.required ? 'z.string().min(1)' : 'z.string()';
      break;
    case 'number':
    case 'slider':
      base = 'z.number()';
      break;
    case 'rating':
      base = 'z.number().min(1).max(5)';
      break;
    case 'scale':
      base = 'z.number().min(0).max(10)';
      break;
    case 'checkbox':
      base = 'z.boolean()';
      break;
    case 'select':
    case 'radio': {
      if (field.options && field.options.length > 0 && !field.tsType.includes('(string & {})')) {
        const literals = field.options
          .map((opt) => `'${escapeSingleQuote(opt.value)}'`)
          .join(', ');
        base = `z.enum([${literals}])`;
      } else {
        base = field.required ? 'z.string().min(1)' : 'z.string()';
      }
      break;
    }
    case 'combobox':
      base = field.required ? 'z.string().min(1)' : 'z.string()';
      break;
    case 'multiselect': {
      if (field.options && field.options.length > 0 && !field.tsType.startsWith('string[]')) {
        const literals = field.options
          .map((opt) => `'${escapeSingleQuote(opt.value)}'`)
          .join(', ');
        base = `z.array(z.enum([${literals}]))`;
      } else {
        base = 'z.array(z.string())';
      }
      break;
    }
    case 'file':
      base =
        'z.object({ name: z.string(), type: z.string(), size: z.number(), dataUrl: z.string() }).nullable()';
      break;
    case 'computed':
      base = 'z.union([z.string(), z.number()])';
      break;
    case 'payment':
      base =
        'z.object({ status: z.string(), amountCents: z.number(), currency: z.string() }).nullable()';
      break;
    case 'repeater': {
      if (field.children && field.children.length > 0) {
        const inner = field.children
          .map((child) => `    ${formatTsPropKey(child.key)}: ${buildZodExpression(child)},`)
          .join('\n');
        base = `z.array(z.object({\n${inner}\n  }))`;
      } else {
        base = 'z.array(z.record(z.string(), z.unknown()))';
      }
      break;
    }
    default:
      base = 'z.unknown()';
  }

  return field.required ? base : `${base}.optional()`;
}

function buildSampleValue(field: FieldSchemaInfo): unknown {
  switch (field.type) {
    case 'email':
      return 'ada@example.com';
    case 'text':
    case 'textarea':
      return field.label || 'Sample';
    case 'date':
      return '2026-06-15';
    case 'hidden':
      return 'direct';
    case 'signature':
      return 'data:image/png;base64,iVBORw0KGgo=';
    case 'number':
    case 'slider':
      return 1;
    case 'rating':
      return 5;
    case 'scale':
      return 8;
    case 'checkbox':
      return true;
    case 'select':
    case 'radio':
    case 'combobox':
      return field.options?.[0]?.value ?? 'Option 1';
    case 'multiselect':
      return field.options && field.options.length > 0
        ? [field.options[0].value]
        : ['Option 1'];
    case 'file':
      return {
        name: 'document.pdf',
        type: 'application/pdf',
        size: 1024,
        dataUrl: 'data:application/pdf;base64,JVBERi0x',
      };
    case 'computed':
      return '0.00';
    case 'payment':
      return null;
    case 'repeater': {
      if (field.children && field.children.length > 0) {
        const item: Record<string, unknown> = {};
        for (const child of field.children) {
          item[child.key] = buildSampleValue(child);
        }
        return [item];
      }
      return [];
    }
    default:
      return '';
  }
}

export function generateTypedExport(
  form: Pick<FormRecord, 'id' | 'slug' | 'title' | 'blocks'>
): {
  typescript: string;
  zod: string;
  fetchSnippet: string;
  curlSnippet: string;
} {
  const fields = extractFieldSchemas(form.blocks);

  const fieldKeyUnion =
    fields.length > 0
      ? fields.map((f) => `'${escapeSingleQuote(f.key)}'`).join(' | ')
      : 'never';

  const interfaceBody =
    fields.length > 0
      ? fields
          .map(
            (f) =>
              `  ${formatTsPropKey(f.key)}${f.required ? '' : '?'}: ${f.tsType};`
          )
          .join('\n')
      : '  [key: string]: unknown;';

  const typescript = [
    `// Generated types for "${form.title}" (${form.slug})`,
    `export type FieldKey = ${fieldKeyUnion};`,
    '',
    'export interface FormValues {',
    interfaceBody,
    '}',
  ].join('\n');

  const zodFields = fields
    .map((f) => `  ${formatTsPropKey(f.key)}: ${buildZodExpression(f)},`)
    .join('\n');

  const zod = [
    "import { z } from 'zod';",
    '',
    `// Generated Zod schema for "${form.title}" (${form.slug})`,
    'export const submissionSchema = z.object({',
    zodFields,
    '});',
    '',
    'export type SubmissionValues = z.infer<typeof submissionSchema>;',
  ].join('\n');

  const sampleValues: Record<string, unknown> = {};
  for (const field of fields) {
    if (field.type === 'computed') continue;
    sampleValues[field.key] = buildSampleValue(field);
  }

  const prettyValues = JSON.stringify(sampleValues, null, 2)
    .split('\n')
    .map((line, idx) => (idx === 0 ? line : `  ${line}`))
    .join('\n');

  const fetchSnippet = [
    `const values: FormValues = ${prettyValues};`,
    '',
    `const response = await fetch('/api/forms/${form.id}/submit', {`,
    "  method: 'POST',",
    "  headers: { 'Content-Type': 'application/json' },",
    '  body: JSON.stringify({ values }),',
    '});',
    '',
    'const result = await response.json();',
    'console.log(result);',
  ].join('\n');

  const compactPayload = JSON.stringify({ values: sampleValues }).replace(
    /'/g,
    "'\\''"
  );
  const curlSnippet = `curl -X POST http://localhost:3000/api/forms/${form.id}/submit \\\n  -H "Content-Type: application/json" \\\n  -d '${compactPayload}'`;

  return {
    typescript,
    zod,
    fetchSnippet,
    curlSnippet,
  };
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function lineNumberAt(code: string, offset: number): number {
  let line = 1;
  for (let i = 0; i < offset && i < code.length; i++) {
    if (code.charCodeAt(i) === 10) {
      line += 1;
    }
  }
  return line;
}

export function findKeyReferences(
  code: string,
  key: string
): { line: number; from: number; to: number }[] {
  if (!code || !key || !key.trim()) {
    return [];
  }

  const withoutComments = maskJsSource(code, false);
  const escaped = escapeRegExp(key);
  const results: Array<{ line: number; from: number; to: number }> = [];
  const seen = new Set<string>();

  const addMatch = (from: number, to: number) => {
    const id = `${from}:${to}`;
    if (seen.has(id)) return;
    seen.add(id);
    results.push({
      line: lineNumberAt(code, from),
      from,
      to,
    });
  };

  // 1. Property access: values.<key> or form.values.<key>
  if (isValidJsIdentifier(key)) {
    const propRegex = new RegExp(
      `(?:^|[^\\w$.])(?:form\\.values|values)\\.(${escaped})\\b`,
      'g'
    );
    let m: RegExpExecArray | null;
    while ((m = propRegex.exec(withoutComments)) !== null) {
      const dotIdx = m[0].lastIndexOf('.');
      const from = m.index + dotIdx + 1;
      addMatch(from, from + key.length);
    }
  }

  // 2. Quoted key literals: 'key', "key", `key`
  const quotedRegex = new RegExp(`(['"\`])(${escaped})\\1`, 'g');
  let qm: RegExpExecArray | null;
  while ((qm = quotedRegex.exec(withoutComments)) !== null) {
    const from = qm.index + 1;
    addMatch(from, from + key.length);
  }

  return results.sort((a, b) => a.from - b.from || a.to - b.to);
}

export function buildOnChangeStub(block: Block): string {
  const key = block.key || 'field';
  const safeKey = escapeSingleQuote(key);
  const label = block.label || key;

  if (block.type === 'checkbox') {
    return [
      `  if (fieldKey === '${safeKey}') {`,
      `    // React to "${label}" toggle`,
      `    console.log('[onChange] ${safeKey}:', Boolean(value));`,
      '  }',
    ].join('\n');
  }

  if (
    block.type === 'select' ||
    block.type === 'radio' ||
    block.type === 'combobox'
  ) {
    return [
      `  if (fieldKey === '${safeKey}') {`,
      `    // React to "${label}" selection`,
      `    form.setHint('${safeKey}', value ? 'Selected: ' + value : null);`,
      '  }',
    ].join('\n');
  }

  if (
    block.type === 'number' ||
    block.type === 'rating' ||
    block.type === 'scale' ||
    block.type === 'slider'
  ) {
    return [
      `  if (fieldKey === '${safeKey}') {`,
      `    // Validate or react to "${label}"`,
      `    const num = Number(value);`,
      `    form.setError('${safeKey}', Number.isNaN(num) ? 'Please enter a valid number' : null);`,
      '  }',
    ].join('\n');
  }

  return [
    `  if (fieldKey === '${safeKey}') {`,
    `    // Handle changes to "${label}"`,
    `    const next = String(value || '').trim();`,
    `    form.setError('${safeKey}', null);`,
    `    console.log('[onChange] ${safeKey}:', next);`,
    '  }',
  ].join('\n');
}
