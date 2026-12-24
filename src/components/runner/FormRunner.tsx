'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CornerDownLeft,
  Info,
  Loader2,
  Pencil,
  Terminal,
  X,
} from 'lucide-react';
import {
  computeDerivedValues,
  evaluateVisibility,
  interpolateText,
  runClientHookAsync,
  runReplExpressionAsync,
  type ClientCallActionResponse,
  type ClientProgressState,
} from '@/lib/engine';
import { EMBED_MESSAGE_SOURCE } from '@/lib/embed';
import { applyUrlPrefill } from '@/lib/prefill';
import { uploadFormFile } from '@/lib/upload-client';
import { BrandMark } from '@/components/marketing/BrandMark';
import {
  DEFAULT_ACCENT_COLOR,
  DEFAULT_SUBMIT_LABEL,
  resolveCoverPreset,
  type BeforeLoadResult,
  type Block,
  type BlockType,
  type CallActionOptions,
  type ClientUiCommand,
  type FieldUiOverride,
  type FormRecord,
  type ScriptToast,
  type ScriptToastTone,
  type SelectOption,
  type ServerActionResult,
  type ServerScriptResult,
  type SubmissionRecord,
} from '@/lib/types';
import { BlockInputRenderer } from './BlockInputRenderer';
import { DevToolsDrawer } from './DevToolsDrawer';
import { ThankYouView } from './ThankYouView';
import type { ComputedChangeEntry, ScriptRunRecord } from './types';

interface FormRunnerProps {
  form: FormRecord;
  ssrBootstrap?: BeforeLoadResult;
  initialDebug?: boolean;
  isEmbed?: boolean;
  embedTheme?: 'light' | 'dark';
  embedId?: string;
  transparentBg?: boolean;
  canEdit?: boolean;
  isStaging?: boolean;
  urlParams?: Record<string, string | string[] | undefined>;
}

interface RunnerMutableState {
  values: Record<string, unknown>;
  errors: Record<string, string | null>;
  optionsOverrides: Record<string, SelectOption[]>;
  fieldOverrides: Record<string, FieldUiOverride>;
}

interface EvaluatedBlockEntry {
  block: Block;
  interpolatedLabel: string;
  effectiveRequired: boolean;
  effectiveDisabled: boolean;
  effectiveLoading: boolean;
  effectiveHint: string | null;
  children?: EvaluatedBlockEntry[];
}

interface WizardPage {
  title?: string;
  blocks: Block[];
}

interface PendingActionDebounce {
  timer: number;
  resolvers: Array<(res: ClientCallActionResponse) => void>;
}

const BASIC_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DRAFT_DEBOUNCE_MS = 300;
const FIELD_DEBOUNCE_HOOK_MS = 300;
const TOAST_AUTO_DISMISS_MS = 4000;
const MAX_VISIBLE_TOASTS = 5;
const EMPTY_URL_PARAMS: Record<string, string | string[] | undefined> = {};

const NON_INPUT_BLOCK_TYPES = new Set<BlockType>([
  'heading',
  'paragraph',
  'divider',
  'page_break',
  'section',
  'callout',
  'markdown',
  'image',
  'embed',
  'computed',
  'payment',
  'hidden',
]);

function isInputBlock(block: Block): boolean {
  return Boolean(block.key) && !NON_INPUT_BLOCK_TYPES.has(block.type);
}

function getDraftStorageKey(slug: string): string {
  return `pergunta:draft:${slug}`;
}

function readStoredDraft(slug: string): Record<string, unknown> | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(getDraftStorageKey(slug));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

function writeStoredDraft(
  slug: string,
  values: Record<string, unknown>
): boolean {
  if (typeof window === 'undefined') return false;
  try {
    window.localStorage.setItem(
      getDraftStorageKey(slug),
      JSON.stringify(values)
    );
    return true;
  } catch {
    return false;
  }
}

function clearStoredDraft(slug: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(getDraftStorageKey(slug));
  } catch {
    // Ignore storage access errors in sandboxed iframes
  }
}

function flattenAllBlocks(blocks: Block[]): Block[] {
  const out: Block[] = [];
  for (const block of blocks) {
    out.push(block);
    if (block.type === 'section' && Array.isArray(block.children)) {
      out.push(...flattenAllBlocks(block.children));
    }
  }
  return out;
}

function buildInitialValues(blocks: Block[]): Record<string, unknown> {
  const initial: Record<string, unknown> = {};
  const walk = (list: Block[]) => {
    for (const block of list) {
      if (block.type === 'section' && Array.isArray(block.children)) {
        walk(block.children);
        continue;
      }
      if (!block.key) continue;
      switch (block.type) {
        case 'checkbox':
          if (!block.defaultValue) {
            initial[block.key] = false;
          }
          break;
        case 'repeater':
        case 'multiselect':
          initial[block.key] = [];
          break;
        case 'file':
          initial[block.key] = null;
          break;
        case 'heading':
        case 'paragraph':
        case 'divider':
        case 'page_break':
        case 'callout':
        case 'markdown':
        case 'image':
        case 'embed':
        case 'computed':
        case 'payment':
          break;
        default:
          initial[block.key] = '';
          break;
      }
    }
  };
  walk(blocks);
  return initial;
}

function finalizeCheckboxDefaults(
  blocks: Block[],
  values: Record<string, unknown>
): Record<string, unknown> {
  const next = { ...values };
  const walk = (list: Block[]) => {
    for (const block of list) {
      if (block.type === 'section' && Array.isArray(block.children)) {
        walk(block.children);
        continue;
      }
      if (
        block.key &&
        block.type === 'checkbox' &&
        next[block.key] === undefined
      ) {
        next[block.key] = false;
      }
    }
  };
  walk(blocks);
  return next;
}

function splitBlocksIntoPages(blocks: Block[]): WizardPage[] {
  const hasPageBreak = blocks.some((b) => b.type === 'page_break');
  if (!hasPageBreak) {
    return [{ blocks }];
  }
  const pages: WizardPage[] = [];
  let current: WizardPage = { blocks: [] };
  for (const block of blocks) {
    if (block.type === 'page_break') {
      pages.push(current);
      current = {
        title: block.label?.trim() || undefined,
        blocks: [],
      };
    } else {
      current.blocks.push(block);
    }
  }
  pages.push(current);
  return pages;
}

function makeRunId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function hasNonEmptyError(msg: string | null | undefined): msg is string {
  return typeof msg === 'string' && msg.trim().length > 0;
}

function cloneValuesSnapshot(
  values: Record<string, unknown>
): Record<string, unknown> {
  try {
    return JSON.parse(JSON.stringify(values)) as Record<string, unknown>;
  } catch {
    return { ...values };
  }
}

function formatTriggerLabel(fieldKey: string, value: unknown): string {
  if (Array.isArray(value)) {
    return `${fieldKey} (${value.length} ${value.length === 1 ? 'item' : 'items'})`;
  }
  if (typeof value === 'boolean' || typeof value === 'number') {
    return `${fieldKey} = ${String(value)}`;
  }
  if (typeof value === 'string') {
    if (value.startsWith('data:image/')) {
      return `${fieldKey} = [signature]`;
    }
    const compact = value.length > 26 ? `${value.slice(0, 23)}…` : value;
    return `${fieldKey} = "${compact}"`;
  }
  if (value === null || value === undefined) {
    return `${fieldKey} = ${String(value)}`;
  }
  return `${fieldKey} = {…}`;
}

function valuesAreEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (
    typeof a !== 'object' ||
    typeof b !== 'object' ||
    a === null ||
    b === null
  ) {
    return false;
  }
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

function computeVisibleKeySet(
  blocks: Block[],
  vals: Record<string, unknown>,
  overrides: Record<string, FieldUiOverride>
): Set<string> {
  const visible = new Set<string>();
  const walk = (list: Block[]) => {
    for (const block of list) {
      if (block.type === 'hidden' || block.type === 'page_break') continue;
      if (block.key && overrides[block.key]?.hidden === true) continue;
      if (!evaluateVisibility(block.visibleIf, vals).visible) continue;
      if (block.key) {
        visible.add(block.key);
      }
      if (block.type === 'section' && Array.isArray(block.children)) {
        walk(block.children);
      }
    }
  };
  walk(blocks);
  return visible;
}

function collectVisibleBlocks(
  blocks: Block[],
  vals: Record<string, unknown>,
  overrides: Record<string, FieldUiOverride>
): Block[] {
  const out: Block[] = [];
  const walk = (list: Block[]) => {
    for (const block of list) {
      if (block.type === 'hidden' || block.type === 'page_break') continue;
      if (block.key && overrides[block.key]?.hidden === true) continue;
      if (!evaluateVisibility(block.visibleIf, vals).visible) continue;
      if (block.type === 'section') {
        if (Array.isArray(block.children)) {
          walk(block.children);
        }
        continue;
      }
      out.push(block);
    }
  };
  walk(blocks);
  return out;
}

function validateVisibleBlocks(
  blocks: Block[],
  workingValues: Record<string, unknown>,
  fieldOverrides: Record<string, FieldUiOverride>,
  existingErrors: Record<string, string | null>
): {
  validationErrors: Record<string, string | null>;
  visibleKeySet: Set<string>;
} {
  const visibleBlocks = collectVisibleBlocks(
    blocks,
    workingValues,
    fieldOverrides
  );
  const visibleKeySet = new Set<string>();
  for (const b of visibleBlocks) {
    if (b.key) visibleKeySet.add(b.key);
  }

  const validationErrors: Record<string, string | null> = {};
  for (const [key, msg] of Object.entries(existingErrors)) {
    const rootKey = key.split('.')[0];
    if (visibleKeySet.has(rootKey) && hasNonEmptyError(msg)) {
      validationErrors[key] = msg;
    }
  }

  for (const block of visibleBlocks) {
    if (!isInputBlock(block)) continue;

    const override = fieldOverrides[block.key];
    const isRequired =
      typeof override?.required === 'boolean'
        ? override.required
        : Boolean(block.required);
    const rawLabel =
      typeof override?.label === 'string' ? override.label : block.label;

    const val = workingValues[block.key];
    const fieldLabel =
      interpolateText(rawLabel, workingValues).text.trim() || block.key;

    if (block.type === 'repeater') {
      const rows = Array.isArray(val)
        ? (val as Record<string, unknown>[])
        : [];
      if (isRequired && rows.length === 0) {
        if (!hasNonEmptyError(validationErrors[block.key])) {
          validationErrors[block.key] =
            `Please add at least one item to ${fieldLabel}.`;
        }
      }
      const children = block.children ?? [];
      rows.forEach((row, rowIndex) => {
        for (const child of children) {
          if (!isInputBlock(child)) continue;
          const childErrorKey = `${block.key}.${rowIndex}.${child.key}`;
          const childVal = row?.[child.key];
          const childLabel = child.label || child.key;

          if (child.type === 'checkbox') {
            if (child.required && childVal !== true) {
              validationErrors[childErrorKey] = `${childLabel} is required.`;
            }
          } else if (child.type === 'number') {
            if (
              child.required &&
              (childVal === '' ||
                childVal === null ||
                childVal === undefined ||
                Number.isNaN(Number(childVal)))
            ) {
              validationErrors[childErrorKey] = `${childLabel} is required.`;
            }
          } else if (child.type === 'rating') {
            const num = Number(childVal);
            if (
              child.required &&
              (!Number.isFinite(num) || num < 1 || num > 5)
            ) {
              validationErrors[childErrorKey] = `${childLabel} is required.`;
            }
          } else {
            const strVal = String(childVal ?? '').trim();
            if (child.required && strVal.length === 0) {
              validationErrors[childErrorKey] = `${childLabel} is required.`;
            } else if (
              child.type === 'email' &&
              strVal.length > 0 &&
              !BASIC_EMAIL_REGEX.test(strVal)
            ) {
              validationErrors[childErrorKey] =
                'Please enter a valid email address.';
            }
          }
        }
      });
    } else if (block.type === 'checkbox') {
      if (isRequired && val !== true) {
        if (!hasNonEmptyError(validationErrors[block.key])) {
          validationErrors[block.key] = 'This field is required.';
        }
      }
    } else if (block.type === 'multiselect') {
      const arr = Array.isArray(val) ? val : [];
      if (isRequired && arr.length === 0) {
        if (!hasNonEmptyError(validationErrors[block.key])) {
          validationErrors[block.key] = `${fieldLabel} is required.`;
        }
      }
    } else if (block.type === 'file') {
      const fileCandidate =
        val && typeof val === 'object'
          ? (val as { dataUrl?: unknown; key?: unknown })
          : null;
      const hasFile = Boolean(
        fileCandidate &&
          ((typeof fileCandidate.dataUrl === 'string' &&
            fileCandidate.dataUrl.length > 0) ||
            (typeof fileCandidate.key === 'string' &&
              fileCandidate.key.length > 0))
      );
      if (isRequired && !hasFile) {
        if (!hasNonEmptyError(validationErrors[block.key])) {
          validationErrors[block.key] = `${fieldLabel} is required.`;
        }
      }
    } else if (block.type === 'signature') {
      const sigObj =
        val && typeof val === 'object'
          ? (val as { key?: unknown })
          : null;
      const hasSig =
        (typeof val === 'string' && val.trim().startsWith('data:image/')) ||
        Boolean(sigObj && typeof sigObj.key === 'string' && sigObj.key.length > 0);
      if (isRequired && !hasSig) {
        if (!hasNonEmptyError(validationErrors[block.key])) {
          validationErrors[block.key] = `${fieldLabel} is required.`;
        }
      }
    } else if (
      block.type === 'number' ||
      block.type === 'slider' ||
      block.type === 'scale'
    ) {
      if (
        isRequired &&
        (val === '' ||
          val === null ||
          val === undefined ||
          Number.isNaN(Number(val)))
      ) {
        if (!hasNonEmptyError(validationErrors[block.key])) {
          validationErrors[block.key] = `${fieldLabel} is required.`;
        }
      }
    } else if (block.type === 'rating') {
      const num = Number(val);
      if (isRequired && (!Number.isFinite(num) || num < 1 || num > 5)) {
        if (!hasNonEmptyError(validationErrors[block.key])) {
          validationErrors[block.key] = `${fieldLabel} is required.`;
        }
      }
    } else {
      const strVal = String(val ?? '').trim();
      if (isRequired && strVal.length === 0) {
        if (!hasNonEmptyError(validationErrors[block.key])) {
          validationErrors[block.key] = `${fieldLabel} is required.`;
        }
      } else if (
        block.type === 'email' &&
        strVal.length > 0 &&
        !BASIC_EMAIL_REGEX.test(strVal)
      ) {
        if (!hasNonEmptyError(validationErrors[block.key])) {
          validationErrors[block.key] = 'Please enter a valid email address.';
        }
      }
    }
  }

  return { validationErrors, visibleKeySet };
}

function buildCausalTrace(params: {
  blocks: Block[];
  prevVisible: Set<string>;
  nextVisible: Set<string>;
  prevValues: Record<string, unknown>;
  nextValues: Record<string, unknown>;
  prevErrors: Record<string, string | null>;
  nextErrors: Record<string, string | null>;
  prevOverrides: Record<string, FieldUiOverride>;
  nextOverrides: Record<string, FieldUiOverride>;
  prevOptions: Record<string, SelectOption[]>;
  nextOptions: Record<string, SelectOption[]>;
}): {
  revealedKeys?: string[];
  hiddenKeys?: string[];
  computedChanges?: ComputedChangeEntry[];
  overrideChanges?: string[];
} {
  const revealedKeys: string[] = [];
  const hiddenKeys: string[] = [];

  for (const key of params.nextVisible) {
    if (!params.prevVisible.has(key)) {
      revealedKeys.push(key);
    }
  }
  for (const key of params.prevVisible) {
    if (!params.nextVisible.has(key)) {
      hiddenKeys.push(key);
    }
  }

  const computedChanges: ComputedChangeEntry[] = [];
  for (const block of flattenAllBlocks(params.blocks)) {
    if (block.type !== 'computed' || !block.key) continue;
    const before = params.prevValues[block.key];
    const after = params.nextValues[block.key];
    if (!valuesAreEqual(before, after) && after !== undefined) {
      computedChanges.push({ key: block.key, value: after });
    }
  }

  const overrideChanges: string[] = [];
  const overrideKeys = new Set<string>([
    ...Object.keys(params.prevOverrides),
    ...Object.keys(params.nextOverrides),
  ]);
  for (const key of overrideKeys) {
    const prev = params.prevOverrides[key];
    const next = params.nextOverrides[key];
    if (prev?.hidden !== next?.hidden && next?.hidden !== undefined) {
      overrideChanges.push(next.hidden ? `hidden(${key})` : `shown(${key})`);
    }
    if (prev?.disabled !== next?.disabled && next?.disabled !== undefined) {
      overrideChanges.push(
        next.disabled ? `disabled(${key})` : `enabled(${key})`
      );
    }
    if (prev?.required !== next?.required && next?.required !== undefined) {
      overrideChanges.push(
        next.required ? `required(${key})` : `optional(${key})`
      );
    }
    if (prev?.label !== next?.label && next?.label !== undefined) {
      overrideChanges.push(`label(${key})`);
    }
    if (prev?.hint !== next?.hint) {
      if (typeof next?.hint === 'string' && next.hint.trim().length > 0) {
        overrideChanges.push(`hint(${key})`);
      } else if (
        typeof prev?.hint === 'string' &&
        prev.hint.trim().length > 0
      ) {
        overrideChanges.push(`clearHint(${key})`);
      }
    }
    if (prev?.loading !== next?.loading && next?.loading === true) {
      overrideChanges.push(`loading(${key})`);
    }
  }

  const optionKeys = new Set<string>([
    ...Object.keys(params.prevOptions),
    ...Object.keys(params.nextOptions),
  ]);
  for (const key of optionKeys) {
    if (!valuesAreEqual(params.prevOptions[key], params.nextOptions[key])) {
      overrideChanges.push(`options(${key})`);
    }
  }

  const errorKeys = new Set<string>([
    ...Object.keys(params.prevErrors),
    ...Object.keys(params.nextErrors),
  ]);
  for (const key of errorKeys) {
    const prevMsg = params.prevErrors[key];
    const nextMsg = params.nextErrors[key];
    if (hasNonEmptyError(nextMsg) && prevMsg !== nextMsg) {
      overrideChanges.push(`error(${key})`);
    }
  }

  return {
    ...(revealedKeys.length > 0 ? { revealedKeys } : {}),
    ...(hiddenKeys.length > 0 ? { hiddenKeys } : {}),
    ...(computedChanges.length > 0 ? { computedChanges } : {}),
    ...(overrideChanges.length > 0 ? { overrideChanges } : {}),
  };
}

function evaluateEntries(
  blocks: Block[],
  values: Record<string, unknown>,
  fieldOverrides: Record<string, FieldUiOverride>,
  exprErrors: Record<string, string>
): EvaluatedBlockEntry[] {
  const result: EvaluatedBlockEntry[] = [];

  for (const block of blocks) {
    if (block.type === 'hidden' || block.type === 'page_break') continue;

    const override = block.key ? fieldOverrides[block.key] : undefined;
    if (override?.hidden === true) continue;

    const vis = evaluateVisibility(block.visibleIf, values);
    if (vis.error) {
      exprErrors[`${block.key || block.id}.visibleIf`] = vis.error;
    }
    if (!vis.visible) continue;

    const rawLabel =
      typeof override?.label === 'string' ? override.label : block.label;
    const labelRes = interpolateText(rawLabel, values);
    if (labelRes.errors.length > 0) {
      exprErrors[`${block.key || block.id}.label`] = labelRes.errors.join('; ');
    }

    const effectiveRequired =
      typeof override?.required === 'boolean'
        ? override.required
        : Boolean(block.required);
    const effectiveDisabled = override?.disabled === true;
    const effectiveLoading = override?.loading === true;
    const effectiveHint =
      typeof override?.hint === 'string' && override.hint.trim().length > 0
        ? override.hint.trim()
        : null;

    if (block.type === 'section') {
      const evaluatedChildren = evaluateEntries(
        block.children ?? [],
        values,
        fieldOverrides,
        exprErrors
      );
      result.push({
        block,
        interpolatedLabel: labelRes.text,
        effectiveRequired,
        effectiveDisabled,
        effectiveLoading,
        effectiveHint,
        children: evaluatedChildren,
      });
      continue;
    }

    result.push({
      block,
      interpolatedLabel: labelRes.text,
      effectiveRequired,
      effectiveDisabled,
      effectiveLoading,
      effectiveHint,
    });
  }

  return result;
}

function groupEntriesIntoRows(
  entries: EvaluatedBlockEntry[]
): EvaluatedBlockEntry[][] {
  const rows: EvaluatedBlockEntry[][] = [];
  let i = 0;
  while (i < entries.length) {
    const entry = entries[i];
    const rowId = entry.block.rowId?.trim() || '';
    if (!rowId || entry.block.type === 'section') {
      rows.push([entry]);
      i += 1;
      continue;
    }
    const group: EvaluatedBlockEntry[] = [entry];
    let j = i + 1;
    while (j < entries.length) {
      const next = entries[j];
      const nextRowId = next.block.rowId?.trim() || '';
      if (nextRowId === rowId && next.block.type !== 'section') {
        group.push(next);
        j += 1;
      } else {
        break;
      }
    }
    rows.push(group);
    i = j;
  }
  return rows;
}

function flattenFocusedQuestionEntries(
  entries: EvaluatedBlockEntry[]
): EvaluatedBlockEntry[] {
  const out: EvaluatedBlockEntry[] = [];
  const walk = (list: EvaluatedBlockEntry[]) => {
    for (const entry of list) {
      if (entry.block.type === 'section') {
        if (entry.children) walk(entry.children);
        continue;
      }
      if (isInputBlock(entry.block)) {
        out.push(entry);
      }
    }
  };
  walk(entries);
  return out;
}

function buildBeforeLoadRunRecord(
  ssrBootstrap: BeforeLoadResult | undefined,
  snapshot: Record<string, unknown>
): ScriptRunRecord | null {
  if (!ssrBootstrap) return null;
  const hasPayload = Boolean(
    ssrBootstrap.durationMs > 0 ||
      ssrBootstrap.logs.length > 0 ||
      ssrBootstrap.error ||
      (ssrBootstrap.initialValues &&
        Object.keys(ssrBootstrap.initialValues).length > 0) ||
      (ssrBootstrap.optionsOverrides &&
        Object.keys(ssrBootstrap.optionsOverrides).length > 0) ||
      (ssrBootstrap.fieldOverrides &&
        Object.keys(ssrBootstrap.fieldOverrides).length > 0) ||
      (ssrBootstrap.kvChanges && ssrBootstrap.kvChanges.length > 0) ||
      (ssrBootstrap.outboundRequests &&
        ssrBootstrap.outboundRequests.length > 0)
  );
  if (!hasPayload) return null;

  const overrideChanges: string[] = [];
  if (ssrBootstrap.initialValues) {
    for (const key of Object.keys(ssrBootstrap.initialValues)) {
      overrideChanges.push(`seed(${key})`);
    }
  }
  if (ssrBootstrap.optionsOverrides) {
    for (const key of Object.keys(ssrBootstrap.optionsOverrides)) {
      overrideChanges.push(`options(${key})`);
    }
  }
  if (ssrBootstrap.fieldOverrides) {
    for (const key of Object.keys(ssrBootstrap.fieldOverrides)) {
      overrideChanges.push(`override(${key})`);
    }
  }

  return {
    id: makeRunId('onBeforeLoad'),
    hook: 'onBeforeLoad',
    timestamp: Date.now(),
    durationMs: ssrBootstrap.durationMs,
    trigger: 'SSR onBeforeLoad',
    ...(overrideChanges.length > 0 ? { overrideChanges } : {}),
    ...(ssrBootstrap.outboundRequests?.length
      ? { outboundRequests: ssrBootstrap.outboundRequests }
      : {}),
    ...(ssrBootstrap.kvChanges?.length
      ? { kvChanges: ssrBootstrap.kvChanges }
      : {}),
    valuesSnapshot: cloneValuesSnapshot(snapshot),
    logs: ssrBootstrap.logs ?? [],
    error: ssrBootstrap.error,
  };
}

function getToastToneClasses(tone: ScriptToastTone, isDark: boolean): string {
  if (isDark) {
    switch (tone) {
      case 'success':
        return 'border-[#1E4D3F] bg-[#132922]/95 text-[#D1FAE5]';
      case 'warning':
        return 'border-[#574119] bg-[#292013]/95 text-[#FEF3C7]';
      case 'error':
        return 'border-[#5C2626] bg-[#2B1717]/95 text-[#FEE2E2]';
      default:
        return 'border-[#2F2F2F] bg-[#232323]/95 text-[#EBEBEA]';
    }
  }
  switch (tone) {
    case 'success':
      return 'border-[#B7E1CD] bg-[#F3FAF6]/95 text-[#14532D]';
    case 'warning':
      return 'border-[#F4D9A0] bg-[#FFFBEB]/95 text-[#78350F]';
    case 'error':
      return 'border-[#F5C2C2] bg-[#FDF2F2]/95 text-[#991B1B]';
    default:
      return 'border-[#EBEBEA] bg-white/95 text-[#37352F]';
  }
}

function ToastToneIcon({ tone }: { tone: ScriptToastTone }) {
  switch (tone) {
    case 'success':
      return <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0F766E]" />;
    case 'warning':
      return <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" />;
    case 'error':
      return <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#D44C47]" />;
    default:
      return <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#787774]" />;
  }
}

export function FormRunner({
  form,
  ssrBootstrap,
  initialDebug = false,
  isEmbed = false,
  embedTheme,
  embedId,
  transparentBg = false,
  canEdit = false,
  isStaging = false,
  urlParams = EMPTY_URL_PARAMS,
}: FormRunnerProps) {
  const layout = form.theme?.layout || 'doc';
  const font = form.theme?.font || 'sans';
  const isDark = embedTheme
    ? embedTheme === 'dark'
    : form.theme?.colorMode === 'dark';
  const fontClass = `font-tally-${font}`;

  const accentColor = form.theme?.accentColor?.trim() || DEFAULT_ACCENT_COLOR;
  const isDarkInkAccent =
    isDark && accentColor.trim().toLowerCase() === '#191919';
  const buttonBgColor = isDarkInkAccent ? '#EBEBEA' : accentColor;
  const buttonTextColor = isDarkInkAccent ? '#191919' : '#FFFFFF';
  const progressBarColor = isDarkInkAccent ? '#EBEBEA' : accentColor;

  const focusColor =
    form.theme?.accentColor?.trim() &&
    form.theme.accentColor.trim().toLowerCase() !== '#191919'
      ? form.theme.accentColor.trim()
      : isDark
        ? '#4DA3FF'
        : '#0070D7';
  const submitLabel = form.theme?.submitLabel?.trim() || DEFAULT_SUBMIT_LABEL;
  const cover = form.theme?.cover?.trim() || '';
  const coverPreset = useMemo(() => resolveCoverPreset(cover), [cover]);
  const icon = form.theme?.icon?.trim() || '';

  const hasDebouncedChangeHook = useMemo(
    () => /\bonDebouncedChange\b/.test(form.clientScript),
    [form.clientScript]
  );
  const hasBlurHook = useMemo(
    () => /\bonBlur\b/.test(form.clientScript),
    [form.clientScript]
  );
  const hasStepChangeHook = useMemo(
    () => /\bonStepChange\b/.test(form.clientScript),
    [form.clientScript]
  );

  const hiddenKeySet = useMemo(() => {
    const set = new Set<string>();
    for (const b of flattenAllBlocks(form.blocks)) {
      if (b.type === 'hidden' && b.key) set.add(b.key);
    }
    return set;
  }, [form.blocks]);

  const pages = useMemo(() => splitBlocksIntoPages(form.blocks), [form.blocks]);
  const isMultiPage = layout !== 'focused' && pages.length > 1;
  const totalPages = pages.length;

  const runnerRootRef = useRef<HTMLElement | null>(null);
  const lastEmbedHeightRef = useRef<number>(0);
  const analyticsSessionIdRef = useRef<string>('');
  const analyticsStartedRef = useRef<boolean>(false);

  const getAnalyticsSessionId = useCallback(() => {
    if (!analyticsSessionIdRef.current) {
      analyticsSessionIdRef.current =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `sess-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    }
    return analyticsSessionIdRef.current;
  }, []);

  const sendAnalyticsEvent = useCallback(
    (
      eventType: 'view' | 'start' | 'step' | 'submit',
      extra?: { stepIndex?: number; partialValues?: Record<string, unknown> }
    ) => {
      if (initialDebug || typeof window === 'undefined') return;
      void fetch(`/api/forms/${encodeURIComponent(form.id)}/events`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
        body: JSON.stringify({
          sessionId: getAnalyticsSessionId(),
          eventType,
          ...(extra?.stepIndex !== undefined ? { stepIndex: extra.stepIndex } : {}),
          ...(extra?.partialValues ? { partialValues: extra.partialValues } : {}),
        }),
      }).catch(() => {
        // Non-blocking analytics beacon
      });
    },
    [form.id, getAnalyticsSessionId, initialDebug]
  );

  useEffect(() => {
    sendAnalyticsEvent('view', { stepIndex: 0 });
  }, [sendAnalyticsEvent]);

  const postEmbedEvent = useCallback(
    (type: string, payload?: Record<string, unknown>) => {
      if (!isEmbed || typeof window === 'undefined' || window.parent === window) {
        return;
      }
      window.parent.postMessage(
        {
          source: EMBED_MESSAGE_SOURCE,
          embedId: embedId ?? null,
          slug: form.slug,
          type,
          ...(payload ?? {}),
        },
        '*'
      );
    },
    [embedId, form.slug, isEmbed]
  );

  useEffect(() => {
    if (!isEmbed) return;
    postEmbedEvent('pergunta:ready', {
      formId: form.id,
      totalSteps: totalPages,
    });
  }, [form.id, isEmbed, postEmbedEvent, totalPages]);

  useEffect(() => {
    if (!isEmbed || typeof window === 'undefined') return;
    const node = runnerRootRef.current;
    if (!node) return;

    const emitHeight = () => {
      const nextHeight = Math.ceil(node.scrollHeight);
      if (nextHeight > 0 && nextHeight !== lastEmbedHeightRef.current) {
        lastEmbedHeightRef.current = nextHeight;
        postEmbedEvent('pergunta:resize', { height: nextHeight });
      }
    };

    emitHeight();
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(emitHeight);
      observer.observe(node);
    }
    window.addEventListener('resize', emitHeight);

    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', emitHeight);
    };
  }, [isEmbed, postEmbedEvent]);

  // SSR bootstrap hydration on initial render (zero loading flash!)
  const initialSeed = useMemo(() => {
    const base = buildInitialValues(form.blocks);
    const withSsr = ssrBootstrap?.initialValues
      ? { ...base, ...ssrBootstrap.initialValues }
      : base;
    const prefilled = applyUrlPrefill(form.blocks, withSsr, urlParams);
    const normalized = finalizeCheckboxDefaults(form.blocks, prefilled.values);
    const derived = computeDerivedValues(form.blocks, normalized);
    return {
      values: derived.values,
      computedErrors: derived.errors,
      optionsOverrides: ssrBootstrap?.optionsOverrides ?? {},
      fieldOverrides: ssrBootstrap?.fieldOverrides ?? {},
    };
  }, [form.blocks, ssrBootstrap, urlParams]);

  const [values, setValues] = useState<Record<string, unknown>>(
    () => initialSeed.values
  );
  const [errors, setErrors] = useState<Record<string, string | null>>({});
  const [optionsOverrides, setOptionsOverrides] = useState<
    Record<string, SelectOption[]>
  >(() => initialSeed.optionsOverrides);
  const [fieldOverrides, setFieldOverrides] = useState<
    Record<string, FieldUiOverride>
  >(() => initialSeed.fieldOverrides);
  const [toasts, setToasts] = useState<ScriptToast[]>([]);
  const [computedErrors, setComputedErrors] = useState<Record<string, string>>(
    () => initialSeed.computedErrors
  );
  const [scriptRuns, setScriptRuns] = useState<ScriptRunRecord[]>(() => {
    const ssrRun = buildBeforeLoadRunRecord(ssrBootstrap, initialSeed.values);
    return ssrRun ? [ssrRun] : [];
  });
  const [serverResult, setServerResult] = useState<ServerScriptResult | null>(
    null
  );
  const [submission, setSubmission] = useState<SubmissionRecord | null>(null);
  const [invoiceDownloadUrl, setInvoiceDownloadUrl] = useState<string | null>(
    null
  );
  const [paymentReturnState, setPaymentReturnState] = useState<{
    submissionId: string;
    status: string;
    provider?: string | null;
    amountCents?: number | null;
    currency?: string | null;
    serverOutput?: Record<string, unknown> | null;
    invoiceDownloadUrl?: string | null;
  } | null>(null);

  useEffect(() => {
    const rawReturn = urlParams.payment_return;
    const submissionId =
      typeof rawReturn === 'string'
        ? rawReturn.trim()
        : Array.isArray(rawReturn)
          ? rawReturn[0]?.trim()
          : '';
    if (!submissionId) return;

    const rawToken = urlParams.token;
    const statusToken =
      typeof rawToken === 'string'
        ? rawToken.trim()
        : Array.isArray(rawToken)
          ? rawToken[0]?.trim()
          : '';

    let cancelled = false;
    let pollTimer: number | undefined;
    let attempts = 0;
    const MAX_POLL_ATTEMPTS = 15;

    const pollStatus = () => {
      attempts += 1;
      const qs = statusToken ? `?token=${encodeURIComponent(statusToken)}` : '';
      fetch(
        `/api/forms/${encodeURIComponent(form.id)}/submissions/${encodeURIComponent(submissionId)}/status${qs}`,
        { cache: 'no-store' }
      )
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (cancelled || !data) return;
          const nextStatus: string = data.paymentStatus || 'pending';
          setPaymentReturnState({
            submissionId,
            status: nextStatus,
            provider: data.paymentProvider,
            amountCents: data.paymentAmountCents,
            currency: data.paymentCurrency,
            serverOutput: data.serverOutput ?? null,
            invoiceDownloadUrl: data.invoiceDownloadUrl ?? null,
          });
          if (nextStatus === 'paid') {
            if (typeof data.invoiceDownloadUrl === 'string') {
              setInvoiceDownloadUrl(data.invoiceDownloadUrl);
            }
            if (isEmbed && typeof window !== 'undefined' && window.parent !== window) {
              window.parent.postMessage(
                {
                  source: EMBED_MESSAGE_SOURCE,
                  embedId: embedId ?? null,
                  slug: form.slug,
                  type: 'pergunta:submit',
                  submissionId,
                  output: data.serverOutput ?? null,
                },
                '*'
              );
            }
            return;
          }
          if (nextStatus === 'pending' && attempts < MAX_POLL_ATTEMPTS) {
            pollTimer = window.setTimeout(pollStatus, 2000);
          }
        })
        .catch(() => {
          if (!cancelled && attempts < MAX_POLL_ATTEMPTS) {
            pollTimer = window.setTimeout(pollStatus, 2000);
          }
        });
    };

    pollStatus();

    return () => {
      cancelled = true;
      if (pollTimer !== undefined) {
        window.clearTimeout(pollTimer);
      }
    };
  }, [embedId, form.id, form.slug, isEmbed, urlParams.payment_return, urlParams.token]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isTransitioningStep, setIsTransitioningStep] = useState(false);
  const [submitBannerError, setSubmitBannerError] = useState<string | null>(
    null
  );
  const [devToolsOpen, setDevToolsOpen] = useState<boolean>(initialDebug);
  const [hasSavedDraft, setHasSavedDraft] = useState<boolean>(false);
  const [currentPage, setCurrentPage] = useState<number>(0);
  const [focusedIndex, setFocusedIndex] = useState<number>(0);
  const [collapsedSections, setCollapsedSections] = useState<
    Record<string, boolean>
  >(() => {
    const map: Record<string, boolean> = {};
    for (const block of flattenAllBlocks(form.blocks)) {
      if (block.type === 'section' && block.collapsible) {
        map[block.id] = Boolean(block.defaultCollapsed);
      }
    }
    return map;
  });

  const stateRef = useRef<RunnerMutableState>({
    values: initialSeed.values,
    errors: {},
    optionsOverrides: initialSeed.optionsOverrides,
    fieldOverrides: initialSeed.fieldOverrides,
  });

  const runIdRef = useRef<number>(0);
  const initializedFormIdRef = useRef<string | null>(null);
  const draftTimerRef = useRef<number | null>(null);
  const toastTimersRef = useRef<Map<string, number>>(new Map());
  const debouncedChangeTimersRef = useRef<Map<string, number>>(new Map());
  const actionCacheRef = useRef<
    Map<string, { expiresAt: number; response: ClientCallActionResponse }>
  >(new Map());
  const actionDebounceRef = useRef<Map<string, PendingActionDebounce>>(
    new Map()
  );
  const formContainerRef = useRef<HTMLDivElement | null>(null);

  const cancelPendingDraftSave = useCallback(() => {
    if (draftTimerRef.current !== null) {
      window.clearTimeout(draftTimerRef.current);
      draftTimerRef.current = null;
    }
  }, []);

  const clearDebouncedChangeTimers = useCallback(() => {
    for (const handle of debouncedChangeTimersRef.current.values()) {
      window.clearTimeout(handle);
    }
    debouncedChangeTimersRef.current.clear();
  }, []);

  const dismissToast = useCallback((toastId: string) => {
    const timer = toastTimersRef.current.get(toastId);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      toastTimersRef.current.delete(toastId);
    }
    setToasts((prev) => prev.filter((item) => item.id !== toastId));
  }, []);

  const pushToasts = useCallback((incoming: ScriptToast[]) => {
    if (!incoming || incoming.length === 0) return;
    setToasts((prev) => {
      const existingIds = new Set(prev.map((item) => item.id));
      const deduped = incoming.filter((item) => !existingIds.has(item.id));
      if (deduped.length === 0) return prev;
      const next = [...prev, ...deduped];
      if (next.length > MAX_VISIBLE_TOASTS) {
        const evicted = next.slice(0, next.length - MAX_VISIBLE_TOASTS);
        for (const item of evicted) {
          const timer = toastTimersRef.current.get(item.id);
          if (timer !== undefined) {
            window.clearTimeout(timer);
            toastTimersRef.current.delete(item.id);
          }
        }
        return next.slice(next.length - MAX_VISIBLE_TOASTS);
      }
      return next;
    });
    for (const toast of incoming) {
      if (toastTimersRef.current.has(toast.id)) continue;
      const handle = window.setTimeout(() => {
        toastTimersRef.current.delete(toast.id);
        setToasts((prev) => prev.filter((item) => item.id !== toast.id));
      }, TOAST_AUTO_DISMISS_MS);
      toastTimersRef.current.set(toast.id, handle);
    }
  }, []);

  useEffect(() => {
    const toastTimers = toastTimersRef.current;
    const actionTimers = actionDebounceRef.current;
    return () => {
      cancelPendingDraftSave();
      clearDebouncedChangeTimers();
      for (const handle of toastTimers.values()) {
        window.clearTimeout(handle);
      }
      toastTimers.clear();
      for (const entry of actionTimers.values()) {
        window.clearTimeout(entry.timer);
      }
      actionTimers.clear();
    };
  }, [cancelPendingDraftSave, clearDebouncedChangeTimers]);

  const scheduleDraftSave = useCallback(
    (nextValues: Record<string, unknown>) => {
      cancelPendingDraftSave();
      draftTimerRef.current = window.setTimeout(() => {
        draftTimerRef.current = null;
        if (writeStoredDraft(form.slug, nextValues)) {
          setHasSavedDraft(true);
        }
      }, DRAFT_DEBOUNCE_MS);
    },
    [cancelPendingDraftSave, form.slug]
  );

  // Execute UI commands (focus, scrollTo, goToPage) cleanly
  const executeUiCommands = useCallback(
    (commands?: ClientUiCommand[]) => {
      if (!commands || commands.length === 0) return;

      for (const cmd of commands) {
        if (cmd.type === 'goToPage') {
          if (layout === 'focused') {
            setFocusedIndex(Math.max(0, Math.floor(cmd.page)));
          } else {
            const clamped = Math.min(
              Math.max(0, Math.floor(cmd.page)),
              Math.max(0, totalPages - 1)
            );
            setCurrentPage(clamped);
          }
          continue;
        }

        if (typeof document === 'undefined') continue;

        if (cmd.type === 'scrollTo') {
          const targetKey = cmd.key;
          window.requestAnimationFrame(() => {
            const selector = `[data-field-key="${CSS.escape(targetKey)}"]`;
            const el = document.querySelector(selector);
            if (el && typeof el.scrollIntoView === 'function') {
              el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
          });
          continue;
        }

        if (cmd.type === 'focus') {
          const targetKey = cmd.key;
          window.requestAnimationFrame(() => {
            const selector = `[data-field-key="${CSS.escape(targetKey)}"]`;
            const container = document.querySelector(selector);
            if (!container) return;
            const focusable = container.querySelector<HTMLElement>(
              'input:not([type="hidden"]):not(:disabled), textarea:not(:disabled), select:not(:disabled), canvas[tabindex="0"], button:not(:disabled), [tabindex]:not([tabindex="-1"])'
            );
            if (focusable) {
              focusable.focus({ preventScroll: false });
            }
          });
        }
      }
    },
    [layout, totalPages]
  );

  // Server action bridge with built-in TTL cache & per-action debounce
  const callServerAction = useCallback(
    async (
      actionName: string,
      params?: Record<string, unknown>,
      currentValues?: Record<string, unknown>,
      options?: CallActionOptions
    ): Promise<ClientCallActionResponse> => {
      const normalizedParams = params ?? {};
      const cacheTtlMs =
        typeof options?.cacheTtlMs === 'number' && options.cacheTtlMs > 0
          ? options.cacheTtlMs
          : 0;
      const debounceMs =
        typeof options?.debounceMs === 'number' && options.debounceMs > 0
          ? options.debounceMs
          : 0;

      let cacheKey = '';
      if (cacheTtlMs > 0) {
        try {
          cacheKey = `${actionName}::${JSON.stringify(normalizedParams)}`;
        } catch {
          cacheKey = `${actionName}::`;
        }
        const cached = actionCacheRef.current.get(cacheKey);
        if (cached && cached.expiresAt > Date.now()) {
          return {
            ...cached.response,
            durationMs: 0,
          };
        }
      }

      const executeFetch = async (): Promise<ClientCallActionResponse> => {
        try {
          const response = await fetch(`/api/forms/${form.id}/action`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              action: actionName,
              params: normalizedParams,
              values: currentValues ?? stateRef.current.values,
              ...(isStaging ? { staging: true } : {}),
            }),
          });

          const payload = (await response.json().catch(() => null)) as
            | {
                actionResult?: ServerActionResult;
                error?: string;
              }
            | null;

          let result: ClientCallActionResponse;
          if (payload?.actionResult) {
            const { actionResult } = payload;
            result = {
              ok: actionResult.ok,
              data: actionResult.data,
              durationMs: actionResult.durationMs,
              error: actionResult.error,
              outboundRequests: actionResult.outboundRequests,
            };
          } else {
            result = {
              ok: false,
              data: null,
              error:
                payload?.error ||
                `Server action "${actionName}" failed (HTTP ${response.status}).`,
            };
          }

          if (result.ok && cacheTtlMs > 0 && cacheKey) {
            actionCacheRef.current.set(cacheKey, {
              expiresAt: Date.now() + cacheTtlMs,
              response: result,
            });
          }

          return result;
        } catch (err) {
          return {
            ok: false,
            data: null,
            error:
              err instanceof Error
                ? err.message
                : `Network error calling action "${actionName}".`,
          };
        }
      };

      if (debounceMs <= 0) {
        return executeFetch();
      }

      return new Promise<ClientCallActionResponse>((resolve) => {
        const existing = actionDebounceRef.current.get(actionName);
        const resolvers = existing ? existing.resolvers : [];
        if (existing) {
          window.clearTimeout(existing.timer);
        }
        resolvers.push(resolve);

        const timer = window.setTimeout(() => {
          actionDebounceRef.current.delete(actionName);
          void executeFetch().then((res) => {
            for (const fn of resolvers) {
              fn(res);
            }
          });
        }, debounceMs);

        actionDebounceRef.current.set(actionName, { timer, resolvers });
      });
    },
    [form.id]
  );

  const createHookExecutionBridge = useCallback(
    (myRunId: number, initialValues: Record<string, unknown>) => {
      let latestValues = initialValues;
      const flushedToastIds = new Set<string>();
      let flushedCommandCount = 0;

      const flushNewToasts = (incoming: ScriptToast[]) => {
        if (!incoming || incoming.length === 0) return;
        const fresh = incoming.filter((t) => !flushedToastIds.has(t.id));
        if (fresh.length === 0) return;
        for (const t of fresh) {
          flushedToastIds.add(t.id);
        }
        pushToasts(fresh);
      };

      const flushNewCommands = (incoming?: ClientUiCommand[]) => {
        if (!incoming || incoming.length <= flushedCommandCount) return;
        const fresh = incoming.slice(flushedCommandCount);
        flushedCommandCount = incoming.length;
        executeUiCommands(fresh);
      };

      const onProgress = (partial: ClientProgressState) => {
        if (runIdRef.current !== myRunId) {
          return;
        }
        const derived = computeDerivedValues(form.blocks, partial.values);
        latestValues = derived.values;
        stateRef.current = {
          values: derived.values,
          errors: partial.errors,
          optionsOverrides: partial.optionsOverrides,
          fieldOverrides: partial.fieldOverrides,
        };
        setValues(derived.values);
        setErrors(partial.errors);
        setOptionsOverrides(partial.optionsOverrides);
        setFieldOverrides(partial.fieldOverrides);
        setComputedErrors(derived.errors);
        flushNewToasts(partial.toasts);
        flushNewCommands(partial.uiCommands);
      };

      const callAction = (
        actionName: string,
        params?: Record<string, unknown>,
        options?: CallActionOptions
      ) => callServerAction(actionName, params, latestValues, options);

      return { callAction, onProgress, flushNewToasts, flushNewCommands };
    },
    [callServerAction, executeUiCommands, form.blocks, pushToasts]
  );

  const runInitialLifecycle = useCallback(
    async (clearPreviousRuns: boolean, options?: { skipDraft?: boolean }) => {
      const myRunId = ++runIdRef.current;
      clearDebouncedChangeTimers();

      const baseValues = buildInitialValues(form.blocks);
      const ssrInitial = ssrBootstrap?.initialValues ?? {};
      const ssrOptions = ssrBootstrap?.optionsOverrides ?? {};
      const ssrFieldOverrides = ssrBootstrap?.fieldOverrides ?? {};

      const storedDraft = options?.skipDraft
        ? null
        : readStoredDraft(form.slug);

      // Merge SSR initialValues under draft for visible user fields, while keeping live SSR hidden values fresh
      let mergedBase: Record<string, unknown> = { ...baseValues, ...ssrInitial };
      if (storedDraft) {
        const filteredDraft: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(storedDraft)) {
          if (
            hiddenKeySet.has(k) &&
            Object.prototype.hasOwnProperty.call(ssrInitial, k)
          ) {
            continue;
          }
          filteredDraft[k] = v;
        }
        mergedBase = { ...mergedBase, ...filteredDraft };
      }

      // Apply URL query params on top so explicit URL params always win
      const prefillRes = applyUrlPrefill(form.blocks, mergedBase, urlParams);
      const readyValues = finalizeCheckboxDefaults(
        form.blocks,
        prefillRes.values
      );
      const preDerived = computeDerivedValues(form.blocks, readyValues);
      const prevVisible = computeVisibleKeySet(
        form.blocks,
        preDerived.values,
        ssrFieldOverrides
      );

      stateRef.current = {
        values: preDerived.values,
        errors: {},
        optionsOverrides: ssrOptions,
        fieldOverrides: ssrFieldOverrides,
      };
      setValues(preDerived.values);
      setErrors({});
      setOptionsOverrides(ssrOptions);
      setFieldOverrides(ssrFieldOverrides);
      setComputedErrors(preDerived.errors);
      setHasSavedDraft(Boolean(storedDraft));

      const onLoadBridge = createHookExecutionBridge(
        myRunId,
        preDerived.values
      );
      const onLoadRes = await runClientHookAsync(form.clientScript, 'onLoad', {
        values: preDerived.values,
        errors: {},
        optionsOverrides: ssrOptions,
        fieldOverrides: ssrFieldOverrides,
        callAction: onLoadBridge.callAction,
        onProgress: onLoadBridge.onProgress,
      });

      if (runIdRef.current !== myRunId) {
        return;
      }

      const derived = computeDerivedValues(form.blocks, onLoadRes.values);
      const nextVisible = computeVisibleKeySet(
        form.blocks,
        derived.values,
        onLoadRes.fieldOverrides
      );

      const trace = buildCausalTrace({
        blocks: form.blocks,
        prevVisible,
        nextVisible,
        prevValues: preDerived.values,
        nextValues: derived.values,
        prevErrors: {},
        nextErrors: onLoadRes.errors,
        prevOverrides: ssrFieldOverrides,
        nextOverrides: onLoadRes.fieldOverrides,
        prevOptions: ssrOptions,
        nextOptions: onLoadRes.optionsOverrides,
      });

      stateRef.current = {
        values: derived.values,
        errors: onLoadRes.errors,
        optionsOverrides: onLoadRes.optionsOverrides,
        fieldOverrides: onLoadRes.fieldOverrides,
      };

      setValues(derived.values);
      setErrors(onLoadRes.errors);
      setOptionsOverrides(onLoadRes.optionsOverrides);
      setFieldOverrides(onLoadRes.fieldOverrides);
      setComputedErrors(derived.errors);
      setHasSavedDraft(Boolean(storedDraft));
      onLoadBridge.flushNewToasts(onLoadRes.toasts);
      onLoadBridge.flushNewCommands(onLoadRes.uiCommands);

      const nextRuns: ScriptRunRecord[] = [];
      const now = Date.now();

      const beforeLoadRun = buildBeforeLoadRunRecord(
        ssrBootstrap,
        preDerived.values
      );
      if (beforeLoadRun) {
        nextRuns.push(beforeLoadRun);
      }

      if (prefillRes.prefilledKeys.length > 0) {
        const prefillDetails = prefillRes.prefilledKeys.map(
          (key) => `${key}=${JSON.stringify(prefillRes.values[key])}`
        );
        nextRuns.push({
          id: makeRunId('prefill'),
          hook: 'prefill',
          timestamp: now,
          durationMs: 0,
          trigger: 'prefill',
          valuesSnapshot: cloneValuesSnapshot(preDerived.values),
          logs: [
            {
              level: 'log',
              args: [
                `Applied ${prefillRes.prefilledKeys.length} URL prefill param(s):`,
                prefillDetails.join(', '),
              ],
              timestamp: now,
              hook: 'prefill',
            },
          ],
        });
      }

      const hasClientScript = form.clientScript.trim().length > 0;
      const onLoadActionCalls =
        onLoadRes.actionCalls && onLoadRes.actionCalls.length > 0
          ? onLoadRes.actionCalls
          : undefined;
      if (
        hasClientScript ||
        onLoadRes.logs.length > 0 ||
        onLoadRes.error ||
        Boolean(onLoadActionCalls)
      ) {
        nextRuns.push({
          id: makeRunId('onLoad'),
          hook: 'onLoad',
          timestamp: Date.now(),
          durationMs: onLoadRes.durationMs,
          trigger: 'onLoad',
          ...trace,
          ...(onLoadActionCalls ? { actionCalls: onLoadActionCalls } : {}),
          valuesSnapshot: cloneValuesSnapshot(derived.values),
          logs: onLoadRes.logs,
          error: onLoadRes.error,
        });
      }

      if (nextRuns.length > 0) {
        setScriptRuns((prev) =>
          clearPreviousRuns ? nextRuns : [...prev, ...nextRuns]
        );
      } else if (clearPreviousRuns) {
        setScriptRuns([]);
      }
    },
    [
      clearDebouncedChangeTimers,
      createHookExecutionBridge,
      form.blocks,
      form.clientScript,
      form.slug,
      hiddenKeySet,
      ssrBootstrap,
      urlParams,
    ]
  );

  useEffect(() => {
    if (initializedFormIdRef.current === form.id) {
      return;
    }
    initializedFormIdRef.current = form.id;
    void runInitialLifecycle(true);
  }, [form.id, runInitialLifecycle]);

  const scheduleDebouncedChangeHook = useCallback(
    (fieldKey: string, fieldValue: unknown) => {
      if (!hasDebouncedChangeHook) return;

      const existing = debouncedChangeTimersRef.current.get(fieldKey);
      if (existing !== undefined) {
        window.clearTimeout(existing);
      }

      const timer = window.setTimeout(() => {
        debouncedChangeTimersRef.current.delete(fieldKey);
        void (async () => {
          const myRunId = ++runIdRef.current;
          const current = stateRef.current;
          const prevValues = current.values;
          const prevErrors = current.errors;
          const prevOptions = current.optionsOverrides;
          const prevOverrides = current.fieldOverrides;
          const prevVisible = computeVisibleKeySet(
            form.blocks,
            prevValues,
            prevOverrides
          );

          const bridge = createHookExecutionBridge(myRunId, prevValues);
          const hookRes = await runClientHookAsync(
            form.clientScript,
            'onDebouncedChange',
            {
              values: prevValues,
              errors: prevErrors,
              optionsOverrides: prevOptions,
              fieldOverrides: prevOverrides,
              fieldKey,
              fieldValue,
              callAction: bridge.callAction,
              onProgress: bridge.onProgress,
            }
          );

          if (runIdRef.current !== myRunId) return;

          const afterDerived = computeDerivedValues(
            form.blocks,
            hookRes.values
          );
          const nextVisible = computeVisibleKeySet(
            form.blocks,
            afterDerived.values,
            hookRes.fieldOverrides
          );

          const trace = buildCausalTrace({
            blocks: form.blocks,
            prevVisible,
            nextVisible,
            prevValues,
            nextValues: afterDerived.values,
            prevErrors,
            nextErrors: hookRes.errors,
            prevOverrides,
            nextOverrides: hookRes.fieldOverrides,
            prevOptions,
            nextOptions: hookRes.optionsOverrides,
          });

          stateRef.current = {
            values: afterDerived.values,
            errors: hookRes.errors,
            optionsOverrides: hookRes.optionsOverrides,
            fieldOverrides: hookRes.fieldOverrides,
          };

          setValues(afterDerived.values);
          setErrors(hookRes.errors);
          setOptionsOverrides(hookRes.optionsOverrides);
          setFieldOverrides(hookRes.fieldOverrides);
          setComputedErrors(afterDerived.errors);
          bridge.flushNewToasts(hookRes.toasts);
          bridge.flushNewCommands(hookRes.uiCommands);
          scheduleDraftSave(afterDerived.values);

          const actionCalls =
            hookRes.actionCalls && hookRes.actionCalls.length > 0
              ? hookRes.actionCalls
              : undefined;

          setScriptRuns((prev) => [
            ...prev,
            {
              id: makeRunId('onDebouncedChange'),
              hook: 'onDebouncedChange',
              timestamp: Date.now(),
              durationMs: hookRes.durationMs,
              fieldKey,
              trigger: formatTriggerLabel(fieldKey, fieldValue),
              ...trace,
              ...(actionCalls ? { actionCalls } : {}),
              valuesSnapshot: cloneValuesSnapshot(afterDerived.values),
              logs: hookRes.logs,
              error: hookRes.error,
            },
          ]);
        })();
      }, FIELD_DEBOUNCE_HOOK_MS);

      debouncedChangeTimersRef.current.set(fieldKey, timer);
    },
    [
      createHookExecutionBridge,
      form.blocks,
      form.clientScript,
      hasDebouncedChangeHook,
      scheduleDraftSave,
    ]
  );

  const handleFieldChange = useCallback(
    async (
      fieldKey: string,
      fieldValue: unknown,
      clearedErrorKeys?: string[]
    ) => {
      const myRunId = ++runIdRef.current;

      if (!analyticsStartedRef.current) {
        analyticsStartedRef.current = true;
        sendAnalyticsEvent('start', { stepIndex: currentPage });
      }

      const current = stateRef.current;
      const prevValues = current.values;
      const prevErrors = current.errors;
      const prevOptions = current.optionsOverrides;
      const prevOverrides = current.fieldOverrides;
      const prevVisible = computeVisibleKeySet(
        form.blocks,
        prevValues,
        prevOverrides
      );

      const nextRawValues: Record<string, unknown> = {
        ...prevValues,
        [fieldKey]: fieldValue,
      };

      const clearedErrors: Record<string, string | null> = {
        ...prevErrors,
      };
      delete clearedErrors[fieldKey];
      if (clearedErrorKeys) {
        for (const k of clearedErrorKeys) {
          delete clearedErrors[k];
        }
      }

      const beforeDerived = computeDerivedValues(form.blocks, nextRawValues);

      stateRef.current = {
        values: beforeDerived.values,
        errors: clearedErrors,
        optionsOverrides: prevOptions,
        fieldOverrides: prevOverrides,
      };
      setValues(beforeDerived.values);
      setErrors(clearedErrors);
      setComputedErrors(beforeDerived.errors);
      setSubmitBannerError(null);

      // Schedule debounced change hook (if declared in clientScript)
      scheduleDebouncedChangeHook(fieldKey, fieldValue);

      const changeBridge = createHookExecutionBridge(
        myRunId,
        beforeDerived.values
      );
      const hookResult = await runClientHookAsync(
        form.clientScript,
        'onChange',
        {
          values: beforeDerived.values,
          errors: clearedErrors,
          optionsOverrides: prevOptions,
          fieldOverrides: prevOverrides,
          fieldKey,
          fieldValue,
          callAction: changeBridge.callAction,
          onProgress: changeBridge.onProgress,
        }
      );

      if (runIdRef.current !== myRunId) {
        return;
      }

      const afterDerived = computeDerivedValues(form.blocks, hookResult.values);
      const nextVisible = computeVisibleKeySet(
        form.blocks,
        afterDerived.values,
        hookResult.fieldOverrides
      );

      const trace = buildCausalTrace({
        blocks: form.blocks,
        prevVisible,
        nextVisible,
        prevValues,
        nextValues: afterDerived.values,
        prevErrors: clearedErrors,
        nextErrors: hookResult.errors,
        prevOverrides,
        nextOverrides: hookResult.fieldOverrides,
        prevOptions,
        nextOptions: hookResult.optionsOverrides,
      });

      stateRef.current = {
        values: afterDerived.values,
        errors: hookResult.errors,
        optionsOverrides: hookResult.optionsOverrides,
        fieldOverrides: hookResult.fieldOverrides,
      };

      setValues(afterDerived.values);
      setErrors(hookResult.errors);
      setOptionsOverrides(hookResult.optionsOverrides);
      setFieldOverrides(hookResult.fieldOverrides);
      setComputedErrors(afterDerived.errors);
      changeBridge.flushNewToasts(hookResult.toasts);
      changeBridge.flushNewCommands(hookResult.uiCommands);
      scheduleDraftSave(afterDerived.values);

      const hasTraceChanges = Boolean(
        trace.revealedKeys?.length ||
          trace.hiddenKeys?.length ||
          trace.computedChanges?.length ||
          trace.overrideChanges?.length
      );
      const changeActionCalls =
        hookResult.actionCalls && hookResult.actionCalls.length > 0
          ? hookResult.actionCalls
          : undefined;

      if (
        form.clientScript.trim().length > 0 ||
        hookResult.logs.length > 0 ||
        hookResult.error ||
        hasTraceChanges ||
        Boolean(changeActionCalls)
      ) {
        const changeRun: ScriptRunRecord = {
          id: makeRunId('onChange'),
          hook: 'onChange',
          timestamp: Date.now(),
          durationMs: hookResult.durationMs,
          fieldKey,
          trigger: formatTriggerLabel(fieldKey, fieldValue),
          ...trace,
          ...(changeActionCalls ? { actionCalls: changeActionCalls } : {}),
          valuesSnapshot: cloneValuesSnapshot(afterDerived.values),
          logs: hookResult.logs,
          error: hookResult.error,
        };
        setScriptRuns((prev) => [...prev, changeRun]);
      }
    },
    [
      createHookExecutionBridge,
      form.blocks,
      form.clientScript,
      scheduleDebouncedChangeHook,
      scheduleDraftSave,
    ]
  );

  const handleFieldBlur = useCallback(
    async (fieldKey: string, fieldValue: unknown) => {
      if (!hasBlurHook) return;

      const myRunId = ++runIdRef.current;
      const current = stateRef.current;
      const prevValues = current.values;
      const prevErrors = current.errors;
      const prevOptions = current.optionsOverrides;
      const prevOverrides = current.fieldOverrides;
      const prevVisible = computeVisibleKeySet(
        form.blocks,
        prevValues,
        prevOverrides
      );

      const latestFieldValue = Object.prototype.hasOwnProperty.call(
        prevValues,
        fieldKey
      )
        ? prevValues[fieldKey]
        : fieldValue;

      const bridge = createHookExecutionBridge(myRunId, prevValues);
      const hookResult = await runClientHookAsync(form.clientScript, 'onBlur', {
        values: prevValues,
        errors: prevErrors,
        optionsOverrides: prevOptions,
        fieldOverrides: prevOverrides,
        fieldKey,
        fieldValue: latestFieldValue,
        callAction: bridge.callAction,
        onProgress: bridge.onProgress,
      });

      if (runIdRef.current !== myRunId) return;

      const afterDerived = computeDerivedValues(form.blocks, hookResult.values);
      const nextVisible = computeVisibleKeySet(
        form.blocks,
        afterDerived.values,
        hookResult.fieldOverrides
      );

      const trace = buildCausalTrace({
        blocks: form.blocks,
        prevVisible,
        nextVisible,
        prevValues,
        nextValues: afterDerived.values,
        prevErrors,
        nextErrors: hookResult.errors,
        prevOverrides,
        nextOverrides: hookResult.fieldOverrides,
        prevOptions,
        nextOptions: hookResult.optionsOverrides,
      });

      stateRef.current = {
        values: afterDerived.values,
        errors: hookResult.errors,
        optionsOverrides: hookResult.optionsOverrides,
        fieldOverrides: hookResult.fieldOverrides,
      };

      setValues(afterDerived.values);
      setErrors(hookResult.errors);
      setOptionsOverrides(hookResult.optionsOverrides);
      setFieldOverrides(hookResult.fieldOverrides);
      setComputedErrors(afterDerived.errors);
      bridge.flushNewToasts(hookResult.toasts);
      bridge.flushNewCommands(hookResult.uiCommands);

      const actionCalls =
        hookResult.actionCalls && hookResult.actionCalls.length > 0
          ? hookResult.actionCalls
          : undefined;

      const hasInterestingActivity = Boolean(
        hookResult.logs.length > 0 ||
          hookResult.error ||
          actionCalls ||
          trace.overrideChanges?.length ||
          trace.revealedKeys?.length ||
          trace.hiddenKeys?.length ||
          trace.computedChanges?.length
      );

      if (hasInterestingActivity) {
        setScriptRuns((prev) => [
          ...prev,
          {
            id: makeRunId('onBlur'),
            hook: 'onBlur',
            timestamp: Date.now(),
            durationMs: hookResult.durationMs,
            fieldKey,
            trigger: `blur(${fieldKey})`,
            ...trace,
            ...(actionCalls ? { actionCalls } : {}),
            valuesSnapshot: cloneValuesSnapshot(afterDerived.values),
            logs: hookResult.logs,
            error: hookResult.error,
          },
        ]);
      }
    },
    [createHookExecutionBridge, form.blocks, form.clientScript, hasBlurHook]
  );

  // DevTools Interactive Console REPL handler
  const handleRunRepl = useCallback(
    async (expression: string) => {
      const myRunId = ++runIdRef.current;
      const current = stateRef.current;
      const prevValues = current.values;
      const prevErrors = current.errors;
      const prevOptions = current.optionsOverrides;
      const prevOverrides = current.fieldOverrides;
      const prevVisible = computeVisibleKeySet(
        form.blocks,
        prevValues,
        prevOverrides
      );

      const bridge = createHookExecutionBridge(myRunId, prevValues);
      const replRes = await runReplExpressionAsync(expression, {
        values: prevValues,
        errors: prevErrors,
        optionsOverrides: prevOptions,
        fieldOverrides: prevOverrides,
        callAction: bridge.callAction,
        onProgress: bridge.onProgress,
      });

      const afterDerived = computeDerivedValues(form.blocks, replRes.values);
      const nextVisible = computeVisibleKeySet(
        form.blocks,
        afterDerived.values,
        replRes.fieldOverrides
      );

      const trace = buildCausalTrace({
        blocks: form.blocks,
        prevVisible,
        nextVisible,
        prevValues,
        nextValues: afterDerived.values,
        prevErrors,
        nextErrors: replRes.errors,
        prevOverrides,
        nextOverrides: replRes.fieldOverrides,
        prevOptions,
        nextOptions: replRes.optionsOverrides,
      });

      stateRef.current = {
        values: afterDerived.values,
        errors: replRes.errors,
        optionsOverrides: replRes.optionsOverrides,
        fieldOverrides: replRes.fieldOverrides,
      };

      setValues(afterDerived.values);
      setErrors(replRes.errors);
      setOptionsOverrides(replRes.optionsOverrides);
      setFieldOverrides(replRes.fieldOverrides);
      setComputedErrors(afterDerived.errors);
      bridge.flushNewToasts(replRes.toasts);
      bridge.flushNewCommands(replRes.uiCommands);
      scheduleDraftSave(afterDerived.values);

      const actionCalls =
        replRes.actionCalls && replRes.actionCalls.length > 0
          ? replRes.actionCalls
          : undefined;

      setScriptRuns((prev) => [
        ...prev,
        {
          id: makeRunId('repl'),
          hook: 'repl',
          timestamp: Date.now(),
          durationMs: replRes.durationMs,
          replExpression: expression,
          replResult: replRes.result,
          ...trace,
          ...(actionCalls ? { actionCalls } : {}),
          valuesSnapshot: cloneValuesSnapshot(afterDerived.values),
          logs: replRes.logs,
          error: replRes.error,
        },
      ]);
    },
    [createHookExecutionBridge, form.blocks, scheduleDraftSave]
  );

  const handleRewind = useCallback(
    (snapshot: Record<string, unknown>) => {
      runIdRef.current += 1;
      clearDebouncedChangeTimers();
      const cloned = cloneValuesSnapshot(snapshot);
      const derived = computeDerivedValues(form.blocks, cloned);

      stateRef.current = {
        values: derived.values,
        errors: {},
        optionsOverrides: stateRef.current.optionsOverrides,
        fieldOverrides: {},
      };

      setValues(derived.values);
      setErrors({});
      setFieldOverrides({});
      setComputedErrors(derived.errors);
      setSubmitBannerError(null);
      setSubmission(null);
      scheduleDraftSave(derived.values);
    },
    [clearDebouncedChangeTimers, form.blocks, scheduleDraftSave]
  );

  // Multi-page step transition (validates current page + runs onStepChange)
  const handleStepTransition = useCallback(
    async (targetPage: number) => {
      if (isTransitioningStep || isSubmitting) return;
      const clampedTarget = Math.min(Math.max(0, targetPage), totalPages - 1);
      if (clampedTarget === currentPage) return;

      const isAdvancing = clampedTarget > currentPage;
      setSubmitBannerError(null);

      const current = stateRef.current;
      const preDerived = computeDerivedValues(form.blocks, current.values);
      const workingValues = preDerived.values;

      let stepErrors: Record<string, string | null> = { ...current.errors };
      let stepVisibleKeys = new Set<string>();

      if (isAdvancing) {
        const pageBlocks = pages[currentPage]?.blocks ?? [];
        const validated = validateVisibleBlocks(
          pageBlocks,
          workingValues,
          current.fieldOverrides,
          current.errors
        );
        stepErrors = { ...current.errors, ...validated.validationErrors };
        stepVisibleKeys = validated.visibleKeySet;
      }

      if (hasStepChangeHook) {
        setIsTransitioningStep(true);
        const myRunId = ++runIdRef.current;
        const prevVisible = computeVisibleKeySet(
          form.blocks,
          workingValues,
          current.fieldOverrides
        );
        const stepBridge = createHookExecutionBridge(myRunId, workingValues);

        const stepRes = await runClientHookAsync(
          form.clientScript,
          'onStepChange',
          {
            values: workingValues,
            errors: stepErrors,
            optionsOverrides: current.optionsOverrides,
            fieldOverrides: current.fieldOverrides,
            fromStep: currentPage,
            toStep: clampedTarget,
            callAction: stepBridge.callAction,
            onProgress: stepBridge.onProgress,
          }
        );

        setIsTransitioningStep(false);

        if (runIdRef.current !== myRunId) return;

        const postDerived = computeDerivedValues(form.blocks, stepRes.values);
        const mergedErrors: Record<string, string | null> = {
          ...stepErrors,
          ...stepRes.errors,
        };
        const nextVisible = computeVisibleKeySet(
          form.blocks,
          postDerived.values,
          stepRes.fieldOverrides
        );

        const trace = buildCausalTrace({
          blocks: form.blocks,
          prevVisible,
          nextVisible,
          prevValues: workingValues,
          nextValues: postDerived.values,
          prevErrors: current.errors,
          nextErrors: mergedErrors,
          prevOverrides: current.fieldOverrides,
          nextOverrides: stepRes.fieldOverrides,
          prevOptions: current.optionsOverrides,
          nextOptions: stepRes.optionsOverrides,
        });

        const actionCalls =
          stepRes.actionCalls && stepRes.actionCalls.length > 0
            ? stepRes.actionCalls
            : undefined;

        stateRef.current = {
          values: postDerived.values,
          errors: mergedErrors,
          optionsOverrides: stepRes.optionsOverrides,
          fieldOverrides: stepRes.fieldOverrides,
        };
        setValues(postDerived.values);
        setErrors(mergedErrors);
        setOptionsOverrides(stepRes.optionsOverrides);
        setFieldOverrides(stepRes.fieldOverrides);
        setComputedErrors(postDerived.errors);
        stepBridge.flushNewToasts(stepRes.toasts);
        stepBridge.flushNewCommands(stepRes.uiCommands);

        setScriptRuns((prev) => [
          ...prev,
          {
            id: makeRunId('onStepChange'),
            hook: 'onStepChange',
            timestamp: Date.now(),
            durationMs: stepRes.durationMs,
            trigger: `step ${currentPage + 1} → ${clampedTarget + 1}`,
            ...trace,
            ...(actionCalls ? { actionCalls } : {}),
            valuesSnapshot: cloneValuesSnapshot(postDerived.values),
            logs: stepRes.logs,
            error: stepRes.error,
            blocked: stepRes.blocked,
          },
        ]);

        const activeStepErrors = isAdvancing
          ? Object.entries(mergedErrors).filter(
              ([key, msg]) =>
                hasNonEmptyError(msg) && stepVisibleKeys.has(key.split('.')[0])
            )
          : [];

        if (stepRes.blocked || stepRes.error || activeStepErrors.length > 0) {
          if (stepRes.error) {
            setSubmitBannerError(
              `Client script error in onStepChange: ${stepRes.error}`
            );
          } else if (activeStepErrors.length > 0) {
            setSubmitBannerError(
              'Please fix the highlighted fields before continuing.'
            );
          }
          return;
        }
      } else if (isAdvancing) {
        const activeStepErrors = Object.entries(stepErrors).filter(
          ([key, msg]) =>
            hasNonEmptyError(msg) && stepVisibleKeys.has(key.split('.')[0])
        );
        if (activeStepErrors.length > 0) {
          stateRef.current = {
            ...current,
            errors: stepErrors,
          };
          setErrors(stepErrors);
          setSubmitBannerError(
            'Please fix the highlighted fields before continuing.'
          );
          return;
        }
      }

      setCurrentPage(clampedTarget);
      if (!analyticsStartedRef.current) {
        analyticsStartedRef.current = true;
        sendAnalyticsEvent('start', { stepIndex: currentPage });
      }
      sendAnalyticsEvent('step', {
        stepIndex: clampedTarget,
        partialValues: stateRef.current.values,
      });
      postEmbedEvent('pergunta:stepChange', {
        fromStep: currentPage,
        toStep: clampedTarget,
        totalSteps: totalPages,
      });
      if (formContainerRef.current) {
        formContainerRef.current.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
      }
    },
    [
      createHookExecutionBridge,
      currentPage,
      form.blocks,
      form.clientScript,
      hasStepChangeHook,
      isSubmitting,
      isTransitioningStep,
      pages,
      postEmbedEvent,
      sendAnalyticsEvent,
      totalPages,
    ]
  );

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isSubmitting) return;

    // If pressing Enter on an intermediate wizard page or focused question, advance instead of submitting early
    if (isMultiPage && currentPage < totalPages - 1) {
      void handleStepTransition(currentPage + 1);
      return;
    }
    if (
      layout === 'focused' &&
      focusedQuestions.length > 0 &&
      safeFocusedIndex < focusedQuestions.length - 1
    ) {
      handleFocusedAdvance();
      return;
    }

    setSubmitBannerError(null);

    const myRunId = ++runIdRef.current;

    const current = stateRef.current;
    const preDerived = computeDerivedValues(form.blocks, current.values);
    const workingValues = preDerived.values;

    const { validationErrors, visibleKeySet } = validateVisibleBlocks(
      form.blocks,
      workingValues,
      current.fieldOverrides,
      current.errors
    );

    const beforeSubmitBridge = createHookExecutionBridge(
      myRunId,
      workingValues
    );
    const beforeSubmitRes = await runClientHookAsync(
      form.clientScript,
      'onBeforeSubmit',
      {
        values: workingValues,
        errors: validationErrors,
        optionsOverrides: current.optionsOverrides,
        fieldOverrides: current.fieldOverrides,
        callAction: beforeSubmitBridge.callAction,
        onProgress: beforeSubmitBridge.onProgress,
      }
    );

    if (runIdRef.current !== myRunId) {
      return;
    }

    const postDerived = computeDerivedValues(
      form.blocks,
      beforeSubmitRes.values
    );

    const finalErrors: Record<string, string | null> = {
      ...validationErrors,
      ...beforeSubmitRes.errors,
    };

    const postVisibleKeys = computeVisibleKeySet(
      form.blocks,
      postDerived.values,
      beforeSubmitRes.fieldOverrides
    );

    const beforeSubmitTrace = buildCausalTrace({
      blocks: form.blocks,
      prevVisible: visibleKeySet,
      nextVisible: postVisibleKeys,
      prevValues: workingValues,
      nextValues: postDerived.values,
      prevErrors: current.errors,
      nextErrors: finalErrors,
      prevOverrides: current.fieldOverrides,
      nextOverrides: beforeSubmitRes.fieldOverrides,
      prevOptions: current.optionsOverrides,
      nextOptions: beforeSubmitRes.optionsOverrides,
    });

    const beforeSubmitActionCalls =
      beforeSubmitRes.actionCalls && beforeSubmitRes.actionCalls.length > 0
        ? beforeSubmitRes.actionCalls
        : undefined;

    if (
      form.clientScript.trim().length > 0 ||
      beforeSubmitRes.logs.length > 0 ||
      beforeSubmitRes.error ||
      beforeSubmitRes.blocked ||
      Boolean(beforeSubmitActionCalls)
    ) {
      const beforeSubmitRun: ScriptRunRecord = {
        id: makeRunId('onBeforeSubmit'),
        hook: 'onBeforeSubmit',
        timestamp: Date.now(),
        durationMs: beforeSubmitRes.durationMs,
        trigger: 'onBeforeSubmit',
        ...beforeSubmitTrace,
        ...(beforeSubmitActionCalls
          ? { actionCalls: beforeSubmitActionCalls }
          : {}),
        valuesSnapshot: cloneValuesSnapshot(postDerived.values),
        logs: beforeSubmitRes.logs,
        error: beforeSubmitRes.error,
        blocked: beforeSubmitRes.blocked,
      };
      setScriptRuns((prev) => [...prev, beforeSubmitRun]);
    }

    stateRef.current = {
      values: postDerived.values,
      errors: finalErrors,
      optionsOverrides: beforeSubmitRes.optionsOverrides,
      fieldOverrides: beforeSubmitRes.fieldOverrides,
    };
    setValues(postDerived.values);
    setErrors(finalErrors);
    setOptionsOverrides(beforeSubmitRes.optionsOverrides);
    setFieldOverrides(beforeSubmitRes.fieldOverrides);
    setComputedErrors(postDerived.errors);
    beforeSubmitBridge.flushNewToasts(beforeSubmitRes.toasts);
    beforeSubmitBridge.flushNewCommands(beforeSubmitRes.uiCommands);

    const allKnownKeys = new Set(
      flattenAllBlocks(form.blocks)
        .map((b) => b.key)
        .filter(Boolean)
    );
    const visibleActiveErrors = Object.entries(finalErrors).filter(
      ([key, msg]) => {
        if (!hasNonEmptyError(msg)) return false;
        const rootKey = key.split('.')[0];
        return postVisibleKeys.has(rootKey) || !allKnownKeys.has(rootKey);
      }
    );

    if (
      beforeSubmitRes.blocked ||
      visibleActiveErrors.length > 0 ||
      Boolean(beforeSubmitRes.error)
    ) {
      if (beforeSubmitRes.error) {
        setSubmitBannerError(
          `Client script error in onBeforeSubmit: ${beforeSubmitRes.error}`
        );
      } else if (visibleActiveErrors.length > 0) {
        setSubmitBannerError(
          'Please fix the highlighted fields before submitting.'
        );
      } else {
        setSubmitBannerError('Submission was blocked by form validation.');
      }
      return;
    }

    // Submit to server (uploading signature PNGs to R2 if configured)
    setIsSubmitting(true);
    try {
      const submitValues = { ...postDerived.values };
      for (const blk of flattenAllBlocks(form.blocks)) {
        if (blk.type !== 'signature') continue;
        const sigVal = submitValues[blk.key];
        if (
          typeof sigVal === 'string' &&
          sigVal.startsWith('data:image/')
        ) {
          const blob = await (await fetch(sigVal)).blob();
          const uploadedSig = await uploadFormFile(
            form.id,
            blk.key,
            blob,
            `${blk.key}-signature.png`
          );
          if (uploadedSig.mode === 'r2') {
            submitValues[blk.key] = {
              name: uploadedSig.name,
              size: uploadedSig.size,
              type: uploadedSig.type,
              key: uploadedSig.key,
            };
          }
        }
      }

      const hasVisiblePaymentBlock = (() => {
        const currentOverrides = stateRef.current.fieldOverrides;
        const findVisiblePayment = (list: Block[]): boolean => {
          for (const b of list) {
            if (b.key && currentOverrides[b.key]?.hidden === true) {
              continue;
            }
            if (b.type === 'payment') {
              if (!b.visibleIf || evaluateVisibility(b.visibleIf, submitValues).visible) {
                return true;
              }
            }
            if (b.type === 'section' && Array.isArray(b.children)) {
              if (
                (!b.visibleIf || evaluateVisibility(b.visibleIf, submitValues).visible) &&
                findVisiblePayment(b.children)
              ) {
                return true;
              }
            }
          }
          return false;
        };
        return findVisiblePayment(form.blocks);
      })();

      if (hasVisiblePaymentBlock) {
        const checkoutRes = await fetch(`/api/forms/${form.id}/checkout`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            values: submitValues,
            analyticsSessionId: getAnalyticsSessionId(),
            ...(isStaging ? { staging: true } : {}),
          }),
        });
        const checkoutPayload = (await checkoutRes.json().catch(() => null)) as
          | { checkoutUrl?: string; error?: string }
          | null;
        if (!checkoutRes.ok || !checkoutPayload?.checkoutUrl) {
          setSubmitBannerError(
            checkoutPayload?.error ||
              `Checkout failed (HTTP ${checkoutRes.status}).`
          );
          return;
        }
        cancelPendingDraftSave();
        clearStoredDraft(form.slug);
        if (window.top && window.top !== window.self) {
          try {
            window.top.location.href = checkoutPayload.checkoutUrl;
          } catch {
            const opened = window.open(checkoutPayload.checkoutUrl, '_top');
            if (!opened) {
              window.location.assign(checkoutPayload.checkoutUrl);
            }
          }
        } else {
          window.location.assign(checkoutPayload.checkoutUrl);
        }
        return;
      }

      const response = await fetch(`/api/forms/${form.id}/submit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          values: submitValues,
          analyticsSessionId: getAnalyticsSessionId(),
          ...(isStaging ? { staging: true } : {}),
        }),
      });

      const payload = (await response.json().catch(() => null)) as
        | {
            submission?: SubmissionRecord;
            invoiceDownloadUrl?: string;
            serverResult?: ServerScriptResult;
            error?: string;
          }
        | null;

      if (payload?.serverResult) {
        setServerResult(payload.serverResult);
        const submitRun: ScriptRunRecord = {
          id: makeRunId('onSubmit'),
          hook: 'onSubmit',
          timestamp: Date.now(),
          durationMs: payload.serverResult.durationMs,
          trigger: 'onSubmit',
          ...(payload.serverResult.kvChanges?.length
            ? { kvChanges: payload.serverResult.kvChanges }
            : {}),
          valuesSnapshot: cloneValuesSnapshot(postDerived.values),
          logs: payload.serverResult.logs,
          error: payload.serverResult.error,
        };
        setScriptRuns((prev) => [...prev, submitRun]);
      }

      if (!response.ok || !payload?.submission) {
        const message =
          payload?.error ||
          payload?.serverResult?.error ||
          `Submission failed (HTTP ${response.status}).`;
        setSubmitBannerError(message);
        return;
      }

      cancelPendingDraftSave();
      clearStoredDraft(form.slug);
      setHasSavedDraft(false);

      setSubmission(payload.submission);
      setInvoiceDownloadUrl(payload.invoiceDownloadUrl ?? null);
      setSubmitBannerError(null);
      postEmbedEvent('pergunta:submit', {
        submissionId: payload.submission.id,
        output: payload.submission.serverOutput,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Network error during submission.';
      setSubmitBannerError(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleClearDraftAndReset = () => {
    cancelPendingDraftSave();
    clearDebouncedChangeTimers();
    clearStoredDraft(form.slug);
    setHasSavedDraft(false);
    setSubmission(null);
    setInvoiceDownloadUrl(null);
    setServerResult(null);
    setSubmitBannerError(null);
    setCurrentPage(0);
    setFocusedIndex(0);
    void runInitialLifecycle(true, { skipDraft: true });
  };

  // Evaluate visibility, overrides & collect expression errors for DevTools
  const allExpressionErrors: Record<string, string> = { ...computedErrors };
  const evaluatedAllEntries = evaluateEntries(
    form.blocks,
    values,
    fieldOverrides,
    allExpressionErrors
  );

  // Active page entries (for doc/split wizard)
  const activePageBlocks = isMultiPage
    ? (pages[currentPage]?.blocks ?? [])
    : form.blocks;
  const activePageEntries = isMultiPage
    ? evaluateEntries(activePageBlocks, values, fieldOverrides, {})
    : evaluatedAllEntries;

  // Focused mode entries
  const focusedQuestions = useMemo(
    () => flattenFocusedQuestionEntries(evaluatedAllEntries),
    [evaluatedAllEntries]
  );
  const safeFocusedIndex =
    focusedQuestions.length > 0
      ? Math.min(Math.max(0, focusedIndex), focusedQuestions.length - 1)
      : 0;
  const activeFocusedEntry = focusedQuestions[safeFocusedIndex];

  const handleFocusedAdvance = useCallback(() => {
    if (!activeFocusedEntry) return;
    const { validationErrors } = validateVisibleBlocks(
      [activeFocusedEntry.block],
      stateRef.current.values,
      stateRef.current.fieldOverrides,
      stateRef.current.errors
    );
    const key = activeFocusedEntry.block.key;
    if (key && hasNonEmptyError(validationErrors[key])) {
      const nextErrs = { ...stateRef.current.errors, ...validationErrors };
      stateRef.current = { ...stateRef.current, errors: nextErrs };
      setErrors(nextErrs);
      return;
    }
    if (safeFocusedIndex < focusedQuestions.length - 1) {
      setFocusedIndex(safeFocusedIndex + 1);
      setSubmitBannerError(null);
    }
  }, [activeFocusedEntry, focusedQuestions.length, safeFocusedIndex]);

  // Keyboard shortcuts in focused mode (↑/↓ navigation and Enter to advance)
  useEffect(() => {
    if (layout !== 'focused' || submission || focusedQuestions.length === 0) {
      return;
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName ?? '';
      const isTextInput =
        tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      const isCombobox = target?.getAttribute('role') === 'combobox';

      if (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey) {
        if (tag === 'TEXTAREA' || isCombobox) return;
        if (tag === 'BUTTON') return;
        if (safeFocusedIndex < focusedQuestions.length - 1) {
          e.preventDefault();
          handleFocusedAdvance();
        }
        return;
      }

      if (e.key === 'ArrowDown' && (!isTextInput || e.altKey)) {
        if (safeFocusedIndex < focusedQuestions.length - 1) {
          e.preventDefault();
          handleFocusedAdvance();
        }
        return;
      }

      if (e.key === 'ArrowUp' && (!isTextInput || e.altKey)) {
        if (safeFocusedIndex > 0) {
          e.preventDefault();
          setFocusedIndex(safeFocusedIndex - 1);
          setSubmitBannerError(null);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    focusedQuestions.length,
    handleFocusedAdvance,
    layout,
    safeFocusedIndex,
    submission,
  ]);

  // Error badge count for discreet DevTools pill
  const activeFieldErrorCount = Object.values(errors).filter(
    hasNonEmptyError
  ).length;
  const scriptErrorCount = scriptRuns.filter((r) => Boolean(r.error)).length;
  const expressionErrorCount = Object.keys(allExpressionErrors).length;
  const serverErrorCount = serverResult && !serverResult.ok ? 1 : 0;
  const totalErrorCount =
    activeFieldErrorCount +
    scriptErrorCount +
    expressionErrorCount +
    serverErrorCount;

  const firstVisibleEntry = activePageEntries[0];
  const firstHeadingMatchesTitle =
    (!isMultiPage || currentPage === 0) &&
    firstVisibleEntry?.block.type === 'heading' &&
    firstVisibleEntry.interpolatedLabel.trim().toLowerCase() ===
      form.title.trim().toLowerCase();

  const showCornerPill = !isEmbed || initialDebug;

  const themeStyle = {
    '--form-accent': accentColor,
    '--form-focus': focusColor,
    ...(isDark
      ? {
          '--runner-bg': '#191919',
          '--runner-surface': '#202020',
          '--runner-input': '#232323',
          '--runner-hover': '#2A2A2A',
          '--runner-disabled': '#1D1D1D',
          '--runner-text': '#EBEBEA',
          '--runner-muted': '#A1A19E',
          '--runner-subtle-text': '#7A7A77',
          '--runner-placeholder': '#636360',
          '--runner-border': '#2F2F2F',
          '--runner-input-border': '#383836',
          '--runner-input-hover': '#4C4C49',
        }
      : {
          '--runner-bg': '#FFFFFF',
          '--runner-surface': '#FBFBFB',
          '--runner-input': '#FFFFFF',
          '--runner-hover': '#F5F5F4',
          '--runner-disabled': '#F7F7F5',
          '--runner-text': '#37352F',
          '--runner-muted': '#787774',
          '--runner-subtle-text': '#9B9A97',
          '--runner-placeholder': '#B4B4B0',
          '--runner-border': '#EBEBEA',
          '--runner-input-border': '#DFDFDE',
          '--runner-input-hover': '#C9C9C6',
        }),
  } as CSSProperties;

  const renderSingleEntry = (entry: EvaluatedBlockEntry) => {
    const {
      block,
      interpolatedLabel,
      effectiveRequired,
      effectiveDisabled,
      effectiveLoading,
      effectiveHint,
      children,
    } = entry;

    if (block.type === 'section') {
      const isCollapsible = Boolean(block.collapsible);
      const isCollapsed = isCollapsible && Boolean(collapsedSections[block.id]);
      const childRows = groupEntriesIntoRows(children ?? []);

      return (
        <section
          key={block.id}
          data-field-key={block.key || undefined}
          data-block-key={block.key || undefined}
          className="rounded-lg border border-[var(--runner-border)] bg-[var(--runner-surface)]/70"
        >
          {isCollapsible ? (
            <button
              type="button"
              aria-expanded={!isCollapsed}
              onClick={() =>
                setCollapsedSections((prev) => ({
                  ...prev,
                  [block.id]: !prev[block.id],
                }))
              }
              className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--runner-hover)]"
            >
              <span className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--runner-text)]">
                {interpolatedLabel || 'Section'}
              </span>
              {isCollapsed ? (
                <ChevronRight className="h-4 w-4 shrink-0 text-[var(--runner-muted)]" />
              ) : (
                <ChevronDown className="h-4 w-4 shrink-0 text-[var(--runner-muted)]" />
              )}
            </button>
          ) : interpolatedLabel ? (
            <div className="border-b border-[var(--runner-border)] px-4 py-3">
              <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--runner-text)]">
                {interpolatedLabel}
              </h3>
            </div>
          ) : null}

          {!isCollapsed && (
            <div className="space-y-5 p-4">
              {childRows.map((rowGroup, rIdx) => renderRowGroup(rowGroup, `${block.id}-row-${rIdx}`))}
            </div>
          )}
        </section>
      );
    }

    const fieldError = block.key ? errors[block.key] : null;
    const fieldValue = block.key ? values[block.key] : undefined;

    return (
      <BlockInputRenderer
        key={block.id}
        formId={form.id}
        block={block}
        interpolatedLabel={interpolatedLabel}
        value={fieldValue}
        values={values}
        error={fieldError}
        errors={errors}
        computedErrors={computedErrors}
        optionsOverrides={optionsOverrides}
        accentColor={accentColor}
        isDark={isDark}
        effectiveRequired={effectiveRequired}
        effectiveDisabled={effectiveDisabled}
        effectiveLoading={effectiveLoading}
        effectiveHint={effectiveHint}
        onFieldChange={(key, val, clearedKeys) =>
          void handleFieldChange(key, val, clearedKeys)
        }
        onFieldBlur={(key, val) => void handleFieldBlur(key, val)}
      />
    );
  };

  const renderRowGroup = (group: EvaluatedBlockEntry[], rowKey: string) => {
    if (group.length === 1) {
      return <div key={rowKey}>{renderSingleEntry(group[0])}</div>;
    }
    const gridColsClass =
      group.length === 2
        ? 'grid-cols-1 md:grid-cols-2'
        : 'grid-cols-1 md:grid-cols-3';
    return (
      <div key={rowKey} className={`grid gap-4 ${gridColsClass}`}>
        {group.map((entry) => (
          <div key={entry.block.id} className="min-w-0">
            {renderSingleEntry(entry)}
          </div>
        ))}
      </div>
    );
  };

  // Prepare rows for the active page (skipping duplicate heading matching form.title)
  const filteredPageEntries = activePageEntries.filter(
    (_entry, idx) => !(idx === 0 && firstHeadingMatchesTitle)
  );
  const pageRowGroups = groupEntriesIntoRows(filteredPageEntries);

  const progressPercent =
    layout === 'focused'
      ? focusedQuestions.length > 0
        ? ((safeFocusedIndex + 1) / focusedQuestions.length) * 100
        : 100
      : isMultiPage
        ? ((currentPage + 1) / totalPages) * 100
        : 0;

  const showTopProgressBar =
    !submission && (isMultiPage || (layout === 'focused' && focusedQuestions.length > 0));

  const renderFormControls = () => (
    <>
      {/* Validation / Server Error Summary Banner */}
      {submitBannerError && (
        <div
          role="alert"
          className={`flex items-start gap-2.5 rounded-md border px-3.5 py-2.5 text-[13px] ${
            isDark
              ? 'border-[#5C2626] bg-[#2B1717] text-[#FCA5A5]'
              : 'border-[#F5C2C2] bg-[#FDF2F2] text-[#D44C47]'
          }`}
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{submitBannerError}</span>
        </div>
      )}

      {/* Navigation / Submit Footer */}
      {layout === 'focused' ? (
        <div className="space-y-6 pt-3">
          <div className="flex flex-wrap items-center gap-3">
            {safeFocusedIndex < focusedQuestions.length - 1 ? (
              <>
                <button
                  key="focused-next-btn"
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    handleFocusedAdvance();
                  }}
                  style={{
                    backgroundColor: buttonBgColor,
                    color: buttonTextColor,
                  }}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-md px-5 text-[14px] font-medium transition-opacity hover:opacity-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--form-focus)] focus-visible:ring-offset-2"
                >
                  <span>OK</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
                <span className="inline-flex items-center gap-1 text-[12px] text-[var(--runner-subtle-text)]">
                  <span>press</span>
                  <kbd className="inline-flex items-center gap-0.5 rounded border border-[var(--runner-border)] bg-[var(--runner-surface)] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[var(--runner-muted)]">
                    Enter
                    <CornerDownLeft className="h-3 w-3" />
                  </kbd>
                </span>
              </>
            ) : (
              <button
                key="focused-submit-btn"
                type="submit"
                disabled={isSubmitting}
                style={{
                  backgroundColor: buttonBgColor,
                  color: buttonTextColor,
                }}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-md px-5 text-[14px] font-medium transition-opacity hover:opacity-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--form-focus)] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Submitting...
                  </>
                ) : (
                  <>
                    {submitLabel}
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            )}
          </div>

          <div className="flex items-center justify-between border-t border-[var(--runner-border)] pt-4">
            <span className="font-mono text-[12px] text-[var(--runner-subtle-text)] tabular-nums">
              {safeFocusedIndex + 1} / {focusedQuestions.length}
            </span>
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                disabled={safeFocusedIndex <= 0}
                onClick={() => {
                  setFocusedIndex((prev) => Math.max(0, prev - 1));
                  setSubmitBannerError(null);
                }}
                aria-label="Previous question"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[var(--runner-input-border)] bg-[var(--runner-input)] text-[var(--runner-text)] transition-colors hover:bg-[var(--runner-hover)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronUp className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={safeFocusedIndex >= focusedQuestions.length - 1}
                onClick={handleFocusedAdvance}
                aria-label="Next question"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[var(--runner-input-border)] bg-[var(--runner-input)] text-[var(--runner-text)] transition-colors hover:bg-[var(--runner-hover)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronDown className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
          <div className="flex flex-wrap items-center gap-3">
            {isMultiPage && currentPage > 0 && (
              <button
                type="button"
                disabled={isTransitioningStep || isSubmitting}
                onClick={() => void handleStepTransition(currentPage - 1)}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-md border border-[var(--runner-input-border)] bg-[var(--runner-input)] px-4 text-[14px] font-medium text-[var(--runner-text)] transition-colors hover:bg-[var(--runner-hover)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <ArrowLeft className="h-4 w-4" />
                Back
              </button>
            )}

            {isMultiPage && currentPage < totalPages - 1 ? (
              <button
                key="wizard-next-btn"
                type="button"
                disabled={isTransitioningStep}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  void handleStepTransition(currentPage + 1);
                }}
                style={{
                  backgroundColor: buttonBgColor,
                  color: buttonTextColor,
                }}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-md px-5 text-[14px] font-medium transition-opacity hover:opacity-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--form-focus)] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isTransitioningStep ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Checking...
                  </>
                ) : (
                  <>
                    Next
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            ) : (
              <button
                key="wizard-submit-btn"
                type="submit"
                disabled={isSubmitting}
                style={{
                  backgroundColor: buttonBgColor,
                  color: buttonTextColor,
                }}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-md px-5 text-[14px] font-medium transition-opacity hover:opacity-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--form-focus)] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Submitting...
                  </>
                ) : (
                  <>
                    {submitLabel}
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            )}
          </div>

          {hasSavedDraft && (
            <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--runner-subtle-text)]">
              <span>Draft saved</span>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={handleClearDraftAndReset}
                className="underline decoration-[var(--runner-input-border)] underline-offset-2 transition-colors hover:text-[var(--runner-text)]"
              >
                Reset
              </button>
            </span>
          )}
        </div>
      )}
    </>
  );

  const renderFormBody = () => (
    <form onSubmit={handleSubmit} noValidate className="space-y-6">
      {isMultiPage && layout !== 'split' && (
        <div className="flex items-center justify-between gap-3 border-b border-[var(--runner-border)] pb-3">
          <span className="font-mono text-[12px] font-medium text-[var(--runner-muted)] tabular-nums">
            Step {currentPage + 1} of {totalPages}
          </span>
          {pages[currentPage]?.title && (
            <span className="truncate text-[13px] font-medium text-[var(--runner-text)]">
              {pages[currentPage].title}
            </span>
          )}
        </div>
      )}

      {layout === 'focused' && activeFocusedEntry ? (
        <div className="space-y-4">
          <div className="inline-flex items-center gap-1.5 font-mono text-[12px] font-semibold text-[var(--runner-muted)] tabular-nums">
            <span>{safeFocusedIndex + 1}</span>
            <ArrowRight className="h-3 w-3" />
          </div>
          {renderSingleEntry(activeFocusedEntry)}
        </div>
      ) : (
        pageRowGroups.map((group, idx) =>
          renderRowGroup(group, `page-${currentPage}-row-${idx}`)
        )
      )}

      {renderFormControls()}
    </form>
  );

  return (
    <div
      style={themeStyle}
      className={`${fontClass} ${isDark ? 'tally-dark' : ''} flex flex-col ${
        isEmbed ? '' : 'min-h-screen'
      } ${
        isEmbed && transparentBg ? 'bg-transparent' : 'bg-[var(--runner-bg)]'
      } text-[var(--runner-text)] lg:flex-row`}
    >
      {/* Pure Tally Form Canvas */}
      <main
        ref={runnerRootRef}
        className={`relative flex min-w-0 flex-1 flex-col ${
          isEmbed && transparentBg ? 'bg-transparent' : 'bg-[var(--runner-bg)]'
        } ${devToolsOpen ? 'pb-[360px] lg:pb-0' : ''}`}
      >
        {/* Thin 2px Top Progress Bar (Multi-page wizard or Focused layout) */}
        {showTopProgressBar && (
          <div
            role="progressbar"
            aria-valuenow={Math.round(progressPercent)}
            aria-valuemin={0}
            aria-valuemax={100}
            className="sticky top-0 z-20 h-[2px] w-full bg-[var(--runner-border)]"
          >
            <div
              className="h-full transition-[width] duration-300 ease-out"
              style={{
                width: `${Math.min(100, Math.max(0, progressPercent))}%`,
                backgroundColor: progressBarColor,
              }}
            />
          </div>
        )}

        {paymentReturnState && !submission && paymentReturnState.status !== 'paid' && (
          <div className="mx-auto mt-8 w-full max-w-[600px] px-6">
            <div
              className={`rounded-xl border p-4 text-[13.5px] ${
                paymentReturnState.status === 'pending'
                  ? 'border-amber-200 bg-amber-50 text-amber-900'
                  : 'border-red-200 bg-red-50 text-red-900'
              }`}
            >
              <div className="font-semibold">
                {paymentReturnState.status === 'pending'
                  ? 'Payment is still processing...'
                  : `Payment ${paymentReturnState.status}`}
              </div>
              {typeof paymentReturnState.amountCents === 'number' && (
                <div className="mt-1 font-mono text-[12px] opacity-85">
                  {(paymentReturnState.amountCents / 100).toFixed(2)}{' '}
                  {(paymentReturnState.currency ?? 'EUR').toUpperCase()}
                  {paymentReturnState.provider
                    ? ` via ${paymentReturnState.provider}`
                    : ''}
                </div>
              )}
            </div>
          </div>
        )}

        {submission ? (
          <ThankYouView
            form={form}
            submission={submission}
            serverOutput={
              serverResult?.output ?? submission.serverOutput ?? null
            }
            invoiceDownloadUrl={invoiceDownloadUrl}
            onReset={handleClearDraftAndReset}
            accentColor={buttonBgColor}
            isEmbed={isEmbed}
          />
        ) : paymentReturnState?.status === 'paid' ? (
          <ThankYouView
            form={form}
            submission={{
              id: paymentReturnState.submissionId,
              formId: form.id,
              values: {},
              serverOutput: paymentReturnState.serverOutput ?? null,
              paymentStatus: 'paid',
              paymentAmountCents: paymentReturnState.amountCents ?? null,
              paymentCurrency: paymentReturnState.currency ?? null,
              createdAt: new Date().toISOString(),
            }}
            serverOutput={paymentReturnState.serverOutput ?? null}
            invoiceDownloadUrl={paymentReturnState.invoiceDownloadUrl ?? invoiceDownloadUrl}
            onReset={() => {
              setPaymentReturnState(null);
              handleClearDraftAndReset();
            }}
            accentColor={buttonBgColor}
            isEmbed={isEmbed}
          />
        ) : layout === 'split' ? (
          /* Split Editorial Layout: 40% sticky left cover/brand panel + 60% scrollable form canvas */
          <div className={`grid flex-1 grid-cols-1 lg:grid-cols-12 ${isEmbed ? '' : 'min-h-screen'}`}>
            <aside className={`relative flex flex-col justify-between overflow-hidden border-b border-[var(--runner-border)] bg-[var(--runner-surface)] lg:col-span-5 lg:border-b-0 lg:border-r ${isEmbed ? '' : 'lg:sticky lg:top-0 lg:h-screen'}`}>
              {cover && (
                <div className="h-44 w-full shrink-0 overflow-hidden border-b border-[var(--runner-border)] lg:h-56">
                  {coverPreset ? (
                    <div
                      className="h-full w-full"
                      style={{ background: coverPreset.background }}
                      aria-hidden="true"
                    />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={cover}
                      alt=""
                      className="h-full w-full object-cover"
                    />
                  )}
                </div>
              )}
              <div className="flex flex-1 flex-col justify-between p-8 lg:p-10">
                <header className="space-y-3">
                  {icon && (
                    <div
                      className="text-4xl leading-none select-none"
                      aria-hidden="true"
                    >
                      {icon}
                    </div>
                  )}
                  <h1 className="text-[30px] font-bold leading-[1.18] tracking-[-0.03em] text-[var(--runner-text)]">
                    {firstHeadingMatchesTitle
                      ? firstVisibleEntry.interpolatedLabel
                      : form.title}
                  </h1>
                  {form.description && (
                    <p className="text-[15px] leading-relaxed text-[var(--runner-muted)]">
                      {form.description}
                    </p>
                  )}
                </header>

                {isMultiPage && (
                  <div className="mt-8 space-y-2 pt-6">
                    <div className="flex items-center justify-between text-[12px] text-[var(--runner-muted)]">
                      <span className="font-mono tabular-nums">
                        Step {currentPage + 1} of {totalPages}
                      </span>
                      <span className="font-mono tabular-nums">
                        {Math.round(progressPercent)}%
                      </span>
                    </div>
                    <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--runner-border)]">
                      <div
                        className="h-full transition-[width] duration-300"
                        style={{
                          width: `${progressPercent}%`,
                          backgroundColor: progressBarColor,
                        }}
                      />
                    </div>
                  </div>
                )}
              </div>
            </aside>

            <div
              ref={formContainerRef}
              className="lg:col-span-7"
            >
              <div
                className={`mx-auto w-full max-w-[600px] px-6 sm:px-10 ${
                  isEmbed ? 'py-8' : 'py-12 lg:py-16 pb-24'
                }`}
              >
                {renderFormBody()}
              </div>
            </div>
          </div>
        ) : (
          /* Classic Tally Doc Layout OR One-at-a-Time Focused Layout */
          <>
            {cover && layout === 'doc' && (
              <div className="h-44 w-full shrink-0 overflow-hidden border-b border-[var(--runner-border)]">
                {coverPreset ? (
                  <div
                    className="h-full w-full"
                    style={{ background: coverPreset.background }}
                    aria-hidden="true"
                  />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={cover}
                    alt=""
                    className="h-full w-full object-cover"
                  />
                )}
              </div>
            )}

            <div
              ref={formContainerRef}
              className={`mx-auto w-full max-w-[600px] px-6 ${
                layout === 'focused'
                  ? 'flex flex-1 flex-col justify-center py-12 pb-24'
                  : isEmbed
                    ? 'py-8'
                    : 'pt-14 pb-24'
              }`}
            >
              {/* Form Header */}
              <header className={layout === 'focused' ? 'mb-10' : 'mb-8'}>
                {icon && (
                  <div
                    className="mb-3 text-4xl leading-none select-none"
                    aria-hidden="true"
                  >
                    {icon}
                  </div>
                )}
                <h1
                  className={`${
                    layout === 'focused' ? 'text-[26px]' : 'text-[32px]'
                  } font-bold leading-[1.2] tracking-[-0.03em] text-[var(--runner-text)]`}
                >
                  {firstHeadingMatchesTitle
                    ? firstVisibleEntry.interpolatedLabel
                    : form.title}
                </h1>
                {form.description && (
                  <p className="mt-2.5 text-[15px] leading-relaxed text-[var(--runner-muted)]">
                    {form.description}
                  </p>
                )}
              </header>

              {renderFormBody()}
            </div>
          </>
        )}
      </main>

      {/* Floating Tally-Style Toast Stack */}
      {toasts.length > 0 && (
        <div
          aria-label="Notifications"
          className={`pointer-events-none fixed top-4 z-50 flex w-[min(360px,calc(100vw-2rem))] flex-col gap-2 transition-[right] ${
            devToolsOpen
              ? 'right-4 lg:right-[436px] xl:right-[476px]'
              : 'right-4'
          }`}
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              role={toast.tone === 'error' ? 'alert' : 'status'}
              aria-live={toast.tone === 'error' ? 'assertive' : 'polite'}
              className={`pointer-events-auto flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-[13px] leading-snug shadow-[0_4px_16px_rgba(0,0,0,0.12)] backdrop-blur-sm ${getToastToneClasses(toast.tone, isDark)}`}
            >
              <ToastToneIcon tone={toast.tone} />
              <span className="min-w-0 flex-1 break-words">{toast.message}</span>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label="Dismiss notification"
                className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-current/60 transition-colors hover:bg-black/5 hover:text-current"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Discreet "Made with Pergunta" branding pill (hidden inside embeds or when hideBranding is enabled) */}
      {!isEmbed && !form.theme?.hideBranding && (
        <Link
          href="/?utm_source=form_badge&utm_medium=referral"
          target="_blank"
          rel="noopener noreferrer"
          className="fixed bottom-4 left-4 z-20 inline-flex items-center gap-1.5 rounded-md border border-[var(--runner-border)] bg-[var(--runner-bg)]/95 px-2.5 py-1 text-[11.5px] font-medium text-[var(--runner-muted)] shadow-sm backdrop-blur transition-colors hover:text-[var(--runner-text)]"
        >
          <BrandMark size="xs" />
          <span>Made with Pergunta</span>
        </Link>
      )}

      {/* Discreet Floating Corner Pill */}
      {showCornerPill && (
        <div
          className={`fixed bottom-4 z-30 items-center gap-1 rounded-md border border-[var(--runner-border)] bg-[var(--runner-bg)]/95 px-2 py-1 text-[12px] text-[var(--runner-muted)] shadow-sm backdrop-blur ${
            devToolsOpen
              ? 'hidden lg:flex lg:right-[436px] xl:right-[476px]'
              : 'right-4 flex'
          }`}
        >
          {canEdit && (
            <>
              <Link
                href={`/builder/${form.id}`}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 transition-colors hover:bg-[var(--runner-hover)] hover:text-[var(--runner-text)]"
              >
                <Pencil className="h-3 w-3" />
                <span>Edit</span>
              </Link>

              <span
                className="h-3.5 w-px bg-[var(--runner-border)]"
                aria-hidden="true"
              />
            </>
          )}

          <button
            type="button"
            onClick={() => setDevToolsOpen((prev) => !prev)}
            aria-expanded={devToolsOpen}
            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium transition-colors ${
              devToolsOpen
                ? 'bg-[var(--runner-hover)] text-[var(--runner-text)]'
                : 'hover:bg-[var(--runner-hover)] hover:text-[var(--runner-text)]'
            }`}
          >
            <Terminal className="h-3 w-3" />
            <span>DevTools</span>
            {totalErrorCount > 0 && (
              <span className="ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#D44C47] px-1 font-mono text-[10px] font-semibold text-white tabular-nums">
                {totalErrorCount}
              </span>
            )}
          </button>
        </div>
      )}

      {/* Form DevTools Drawer with Interactive Console REPL */}
      <DevToolsDrawer
        open={devToolsOpen}
        onClose={() => setDevToolsOpen(false)}
        values={values}
        errors={errors}
        optionsOverrides={optionsOverrides}
        fieldOverrides={fieldOverrides}
        computedErrors={allExpressionErrors}
        scriptRuns={scriptRuns}
        serverResult={serverResult}
        onClearLogs={() => setScriptRuns([])}
        onRewind={handleRewind}
        onRunRepl={handleRunRepl}
      />
    </div>
  );
}
