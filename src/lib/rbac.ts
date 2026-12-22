import type { Block, FormRecord, WorkspaceRole } from '@/lib/types';

export type FormPermission = 'view' | 'edit_blocks' | 'edit_scripts' | 'admin';

export function canRolePerform(
  role: WorkspaceRole | null | undefined,
  permission: FormPermission
): boolean {
  if (!role) return false;
  if (role === 'admin') return true;
  if (role === 'developer') {
    return permission !== 'admin';
  }
  return permission === 'view' || permission === 'edit_blocks';
}

export function stripSecretsForRole(
  form: FormRecord,
  role: WorkspaceRole
): FormRecord {
  if (canRolePerform(role, 'edit_scripts')) {
    return form;
  }
  return {
    ...form,
    scriptConfig: {
      allowedDomains: form.scriptConfig?.allowedDomains ?? [],
      secrets: {},
    },
  };
}

export type KeyReferenceLocation =
  | 'client.js'
  | 'server.js'
  | 'visibleIf'
  | 'expression';

export interface BrokenKeyReference {
  key: string;
  locations: KeyReferenceLocation[];
}

const IGNORED_KEYS = new Set([
  'result',
  'length',
  'toString',
  'valueOf',
  'hasOwnProperty',
  '__proto__',
  'constructor',
  'prototype',
]);

function collectActiveKeys(blocks: Block[], out: Set<string>): void {
  for (const block of blocks) {
    if (block.key && block.key.trim()) {
      out.add(block.key.trim());
    }
    if (block.type === 'section' && Array.isArray(block.children)) {
      collectActiveKeys(block.children, out);
    }
  }
}

function extractKeysFromScript(source: string): Set<string> {
  const keys = new Set<string>();
  if (!source) return keys;

  const patterns = [
    /\bvalues\.([A-Za-z_][A-Za-z0-9_]*)/g,
    /\bform\.(?:setValue|setError|setOptions|focus|scrollTo)\(\s*['"]([A-Za-z_][A-Za-z0-9_]*)['"]/g,
    /\bfieldKey\s*===\s*['"]([A-Za-z_][A-Za-z0-9_]*)['"]/g,
    /['"]([A-Za-z_][A-Za-z0-9_]*)['"]\s*===\s*fieldKey\b/g,
  ];

  for (const pattern of patterns) {
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(source)) !== null) {
      const key = match[1];
      if (key && !IGNORED_KEYS.has(key)) {
        keys.add(key);
      }
    }
  }
  return keys;
}

function extractValuesDotKeys(expr: string): string[] {
  if (!expr) return [];
  const found: string[] = [];
  const regex = /\bvalues\.([A-Za-z_][A-Za-z0-9_]*)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(expr)) !== null) {
    const key = match[1];
    if (key && !IGNORED_KEYS.has(key)) {
      found.push(key);
    }
  }
  return found;
}

export function findBrokenScriptKeyReferences(input: {
  currentBlocks: Block[];
  previousKeys?: string[];
  clientScript: string;
  serverScript: string;
}): BrokenKeyReference[] {
  const activeKeys = new Set<string>();
  collectActiveKeys(input.currentBlocks, activeKeys);

  const byKey = new Map<string, Set<KeyReferenceLocation>>();
  const addRef = (key: string, loc: KeyReferenceLocation) => {
    if (!key || activeKeys.has(key) || IGNORED_KEYS.has(key)) return;
    let set = byKey.get(key);
    if (!set) {
      set = new Set<KeyReferenceLocation>();
      byKey.set(key, set);
    }
    set.add(loc);
  };

  for (const k of extractKeysFromScript(input.clientScript)) {
    addRef(k, 'client.js');
  }
  for (const k of extractKeysFromScript(input.serverScript)) {
    addRef(k, 'server.js');
  }

  const scanBlocks = (list: Block[]) => {
    for (const block of list) {
      if (block.visibleIf) {
        for (const k of extractValuesDotKeys(block.visibleIf)) {
          addRef(k, 'visibleIf');
        }
      }
      if (block.expression) {
        for (const k of extractValuesDotKeys(block.expression)) {
          addRef(k, 'expression');
        }
      }
      if (block.amountExpression) {
        for (const k of extractValuesDotKeys(block.amountExpression)) {
          addRef(k, 'expression');
        }
      }
      if (block.type === 'section' && Array.isArray(block.children)) {
        scanBlocks(block.children);
      }
    }
  };
  scanBlocks(input.currentBlocks);

  return Array.from(byKey.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, locSet]) => ({
      key,
      locations: Array.from(locSet),
    }));
}
