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
  ArrowRight,
  CheckCircle2,
  Info,
  Loader2,
  Pencil,
  Star,
  Terminal,
  X,
} from 'lucide-react';
import {
  computeDerivedValues,
  evaluateVisibility,
  interpolateText,
  runClientHookAsync,
  type ClientCallActionResponse,
  type ClientProgressState,
} from '@/lib/engine';
import { applyUrlPrefill } from '@/lib/prefill';
import {
  DEFAULT_ACCENT_COLOR,
  DEFAULT_SUBMIT_LABEL,
  normalizeOptions,
  resolveCoverPreset,
  type Block,
  type FieldUiOverride,
  type FormRecord,
  type ScriptToast,
  type ScriptToastTone,
  type SelectOption,
  type ServerActionResult,
  type ServerScriptResult,
  type SubmissionRecord,
} from '@/lib/types';
import { DevToolsDrawer } from './DevToolsDrawer';
import { RepeaterField } from './RepeaterField';
import { ThankYouView } from './ThankYouView';
import type { ComputedChangeEntry, ScriptRunRecord } from './types';

interface FormRunnerProps {
  form: FormRecord;
  initialDebug?: boolean;
  isEmbed?: boolean;
  urlParams?: Record<string, string | string[] | undefined>;
}

interface RunnerMutableState {
  values: Record<string, unknown>;
  errors: Record<string, string | null>;
  optionsOverrides: Record<string, SelectOption[]>;
  fieldOverrides: Record<string, FieldUiOverride>;
}

const BASIC_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DRAFT_DEBOUNCE_MS = 300;
const TOAST_AUTO_DISMISS_MS = 4000;
const MAX_VISIBLE_TOASTS = 5;
const EMPTY_URL_PARAMS: Record<string, string | string[] | undefined> = {};

function getDraftStorageKey(slug: string): string {
  return `scriptform:draft:${slug}`;
}

function readStoredDraft(slug: string): Record<string, unknown> | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(getDraftStorageKey(slug));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed)
    ) {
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

function buildInitialValues(blocks: Block[]): Record<string, unknown> {
  const initial: Record<string, unknown> = {};
  for (const block of blocks) {
    if (!block.key) continue;
    switch (block.type) {
      case 'checkbox':
        // Leave unset when defaultValue is specified so applyUrlPrefill can coerce it
        if (!block.defaultValue) {
          initial[block.key] = false;
        }
        break;
      case 'repeater':
        initial[block.key] = [];
        break;
      case 'heading':
      case 'paragraph':
      case 'divider':
      case 'computed':
        break;
      default:
        initial[block.key] = '';
        break;
    }
  }
  return initial;
}

function finalizeCheckboxDefaults(
  blocks: Block[],
  values: Record<string, unknown>
): Record<string, unknown> {
  const next = { ...values };
  for (const block of blocks) {
    if (block.key && block.type === 'checkbox' && next[block.key] === undefined) {
      next[block.key] = false;
    }
  }
  return next;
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
    const compact =
      value.length > 26 ? `${value.slice(0, 23)}…` : value;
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
  for (const block of blocks) {
    if (block.type === 'hidden' || !block.key) continue;
    if (overrides[block.key]?.hidden === true) continue;
    if (evaluateVisibility(block.visibleIf, vals).visible) {
      visible.add(block.key);
    }
  }
  return visible;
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
  for (const block of params.blocks) {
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
      } else if (typeof prev?.hint === 'string' && prev.hint.trim().length > 0) {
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

function getToastToneClasses(tone: ScriptToastTone): string {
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

const INPUT_BASE_CLASS =
  'w-full rounded-md border bg-white px-3 text-[15px] text-[#37352F] placeholder:text-[#B4B4B0] shadow-[0_1px_1px_rgba(0,0,0,0.02)] transition-[border-color,box-shadow] focus:outline-none disabled:cursor-not-allowed disabled:bg-[#F7F7F5] disabled:opacity-60';

function getInputBorderClass(hasError: boolean): string {
  return hasError
    ? 'border-[#D44C47] focus:border-[#D44C47] focus:shadow-[0_0_0_3px_rgba(212,76,71,0.14)]'
    : 'border-[#DFDFDE] hover:border-[#C9C9C6] focus:border-[var(--form-focus)] focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--form-focus)_16%,transparent)]';
}

export function FormRunner({
  form,
  initialDebug = false,
  isEmbed = false,
  urlParams = EMPTY_URL_PARAMS,
}: FormRunnerProps) {
  const accentColor = form.theme?.accentColor?.trim() || DEFAULT_ACCENT_COLOR;
  const focusColor =
    form.theme?.accentColor?.trim() &&
    form.theme.accentColor.trim().toLowerCase() !== '#191919'
      ? form.theme.accentColor.trim()
      : '#0070D7';
  const submitLabel = form.theme?.submitLabel?.trim() || DEFAULT_SUBMIT_LABEL;
  const cover = form.theme?.cover?.trim() || '';
  const coverPreset = useMemo(() => resolveCoverPreset(cover), [cover]);
  const icon = form.theme?.icon?.trim() || '';

  const initialSeedValues = useMemo(() => {
    const base = buildInitialValues(form.blocks);
    const prefilled = applyUrlPrefill(form.blocks, base, urlParams);
    const normalized = finalizeCheckboxDefaults(form.blocks, prefilled.values);
    return computeDerivedValues(form.blocks, normalized);
  }, [form.blocks, urlParams]);

  const [values, setValues] = useState<Record<string, unknown>>(
    () => initialSeedValues.values
  );
  const [errors, setErrors] = useState<Record<string, string | null>>({});
  const [optionsOverrides, setOptionsOverrides] = useState<
    Record<string, SelectOption[]>
  >({});
  const [fieldOverrides, setFieldOverrides] = useState<
    Record<string, FieldUiOverride>
  >({});
  const [toasts, setToasts] = useState<ScriptToast[]>([]);
  const [computedErrors, setComputedErrors] = useState<Record<string, string>>(
    () => initialSeedValues.errors
  );
  const [scriptRuns, setScriptRuns] = useState<ScriptRunRecord[]>([]);
  const [serverResult, setServerResult] = useState<ServerScriptResult | null>(
    null
  );
  const [submission, setSubmission] = useState<SubmissionRecord | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitBannerError, setSubmitBannerError] = useState<string | null>(
    null
  );
  const [devToolsOpen, setDevToolsOpen] = useState<boolean>(initialDebug);
  const [hasSavedDraft, setHasSavedDraft] = useState<boolean>(false);
  const [ratingHover, setRatingHover] = useState<Record<string, number>>({});

  const stateRef = useRef<RunnerMutableState>({
    values: initialSeedValues.values,
    errors: {},
    optionsOverrides: {},
    fieldOverrides: {},
  });

  const runIdRef = useRef<number>(0);
  const initializedFormIdRef = useRef<string | null>(null);
  const draftTimerRef = useRef<number | null>(null);
  const toastTimersRef = useRef<Map<string, number>>(new Map());

  const cancelPendingDraftSave = useCallback(() => {
    if (draftTimerRef.current !== null) {
      window.clearTimeout(draftTimerRef.current);
      draftTimerRef.current = null;
    }
  }, []);

  const dismissToast = useCallback((toastId: string) => {
    const timer = toastTimersRef.current.get(toastId);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      toastTimersRef.current.delete(toastId);
    }
    setToasts((prev) => prev.filter((item) => item.id !== toastId));
  }, []);

  const pushToasts = useCallback(
    (incoming: ScriptToast[]) => {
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
    },
    []
  );

  useEffect(() => {
    const timersMap = toastTimersRef.current;
    return () => {
      cancelPendingDraftSave();
      for (const handle of timersMap.values()) {
        window.clearTimeout(handle);
      }
      timersMap.clear();
    };
  }, [cancelPendingDraftSave]);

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

  const callServerAction = useCallback(
    async (
      actionName: string,
      params?: Record<string, unknown>,
      currentValues?: Record<string, unknown>
    ): Promise<ClientCallActionResponse> => {
      try {
        const response = await fetch(`/api/forms/${form.id}/action`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            action: actionName,
            params: params ?? {},
            values: currentValues ?? stateRef.current.values,
          }),
        });

        const payload = (await response.json().catch(() => null)) as
          | {
              actionResult?: ServerActionResult;
              error?: string;
            }
          | null;

        if (payload?.actionResult) {
          const { actionResult } = payload;
          return {
            ok: actionResult.ok,
            data: actionResult.data,
            durationMs: actionResult.durationMs,
            error: actionResult.error,
            outboundRequests: actionResult.outboundRequests,
          };
        }

        return {
          ok: false,
          data: null,
          error:
            payload?.error ||
            `Server action "${actionName}" failed (HTTP ${response.status}).`,
        };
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
    },
    [form.id]
  );

  const createHookExecutionBridge = useCallback(
    (myRunId: number, initialValues: Record<string, unknown>) => {
      let latestValues = initialValues;
      const flushedToastIds = new Set<string>();

      const flushNewToasts = (incoming: ScriptToast[]) => {
        if (!incoming || incoming.length === 0) return;
        const fresh = incoming.filter((t) => !flushedToastIds.has(t.id));
        if (fresh.length === 0) return;
        for (const t of fresh) {
          flushedToastIds.add(t.id);
        }
        pushToasts(fresh);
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
      };

      const callAction = (
        actionName: string,
        params?: Record<string, unknown>
      ) => callServerAction(actionName, params, latestValues);

      return { callAction, onProgress, flushNewToasts };
    },
    [callServerAction, form.blocks, pushToasts]
  );

  const runInitialLifecycle = useCallback(
    async (clearPreviousRuns: boolean, options?: { skipDraft?: boolean }) => {
      const myRunId = ++runIdRef.current;

      const baseValues = buildInitialValues(form.blocks);
      const storedDraft = options?.skipDraft
        ? null
        : readStoredDraft(form.slug);
      const mergedBase = storedDraft
        ? { ...baseValues, ...storedDraft }
        : baseValues;

      // Apply URL query params on top of defaults/drafts so URL params always win
      const prefillRes = applyUrlPrefill(form.blocks, mergedBase, urlParams);
      const readyValues = finalizeCheckboxDefaults(
        form.blocks,
        prefillRes.values
      );
      const preDerived = computeDerivedValues(form.blocks, readyValues);
      const prevVisible = computeVisibleKeySet(
        form.blocks,
        preDerived.values,
        {}
      );

      // Reflect prefilled/draft state immediately before any async onLoad settles
      stateRef.current = {
        values: preDerived.values,
        errors: {},
        optionsOverrides: {},
        fieldOverrides: {},
      };
      setValues(preDerived.values);
      setErrors({});
      setOptionsOverrides({});
      setFieldOverrides({});
      setComputedErrors(preDerived.errors);
      setHasSavedDraft(Boolean(storedDraft));

      // Run async onLoad hook and recompute derived values
      const onLoadBridge = createHookExecutionBridge(
        myRunId,
        preDerived.values
      );
      const onLoadRes = await runClientHookAsync(form.clientScript, 'onLoad', {
        values: preDerived.values,
        errors: {},
        optionsOverrides: {},
        fieldOverrides: {},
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
        prevOverrides: {},
        nextOverrides: onLoadRes.fieldOverrides,
        prevOptions: {},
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

      const nextRuns: ScriptRunRecord[] = [];
      const now = Date.now();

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
      createHookExecutionBridge,
      form.blocks,
      form.clientScript,
      form.slug,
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

  const handleFieldChange = useCallback(
    async (
      fieldKey: string,
      fieldValue: unknown,
      clearedErrorKeys?: string[]
    ) => {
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

      // Compute derived values BEFORE onChange so UI stays instant and hook sees up-to-date computed fields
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

      // Run async client onChange hook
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

      // Drop stale async results if a newer change, submit, reset, or rewind occurred
      if (runIdRef.current !== myRunId) {
        return;
      }

      // Compute derived values AFTER onChange so any setValue mutations recalculate derived fields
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
      scheduleDraftSave,
    ]
  );

  const handleRewind = useCallback(
    (snapshot: Record<string, unknown>) => {
      runIdRef.current += 1;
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
    [form.blocks, scheduleDraftSave]
  );

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isSubmitting) return;

    setSubmitBannerError(null);

    const myRunId = ++runIdRef.current;

    const current = stateRef.current;
    const preDerived = computeDerivedValues(form.blocks, current.values);
    const workingValues = preDerived.values;

    // Determine visible blocks for validation (combining visibleIf + fieldOverrides.hidden)
    const visibleBlocks: Block[] = [];
    const visibleKeySet = new Set<string>();
    for (const block of form.blocks) {
      if (block.key && current.fieldOverrides[block.key]?.hidden === true) {
        continue;
      }
      const vis = evaluateVisibility(block.visibleIf, workingValues);
      if (vis.visible) {
        visibleBlocks.push(block);
        if (block.key) {
          visibleKeySet.add(block.key);
        }
      }
    }

    // Start from existing client errors (preserving script-set errors on visible fields)
    const validationErrors: Record<string, string | null> = {};
    for (const [key, msg] of Object.entries(current.errors)) {
      const rootKey = key.split('.')[0];
      if (visibleKeySet.has(rootKey) && hasNonEmptyError(msg)) {
        validationErrors[key] = msg;
      }
    }

    // Built-in required & email validation on visible input blocks
    for (const block of visibleBlocks) {
      if (
        !block.key ||
        block.type === 'heading' ||
        block.type === 'paragraph' ||
        block.type === 'divider' ||
        block.type === 'computed' ||
        block.type === 'hidden'
      ) {
        continue;
      }

      const override = current.fieldOverrides[block.key];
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
            if (
              !child.key ||
              child.type === 'heading' ||
              child.type === 'paragraph' ||
              child.type === 'divider' ||
              child.type === 'computed' ||
              child.type === 'hidden'
            ) {
              continue;
            }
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
      } else if (block.type === 'number') {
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
            validationErrors[block.key] =
              'Please enter a valid email address.';
          }
        }
      }
    }

    // Run async client onBeforeSubmit hook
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

    const visibleActiveErrors = Object.entries(finalErrors).filter(
      ([key, msg]) => {
        if (!hasNonEmptyError(msg)) return false;
        const rootKey = key.split('.')[0];
        return (
          postVisibleKeys.has(rootKey) ||
          !form.blocks.some((b) => b.key === rootKey)
        );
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

    // Submit to server
    setIsSubmitting(true);
    try {
      const response = await fetch(`/api/forms/${form.id}/submit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ values: postDerived.values }),
      });

      const payload = (await response.json().catch(() => null)) as
        | {
            submission?: SubmissionRecord;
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

      // Clear local draft automatically on successful submission
      cancelPendingDraftSave();
      clearStoredDraft(form.slug);
      setHasSavedDraft(false);

      setSubmission(payload.submission);
      setSubmitBannerError(null);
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
    clearStoredDraft(form.slug);
    setHasSavedDraft(false);
    setSubmission(null);
    setServerResult(null);
    setSubmitBannerError(null);
    void runInitialLifecycle(true, { skipDraft: true });
  };

  // Evaluate visibility, overrides & collect expression errors for DevTools
  const allExpressionErrors: Record<string, string> = { ...computedErrors };
  const visibleBlocksWithEval: Array<{
    block: Block;
    interpolatedLabel: string;
    effectiveRequired: boolean;
    effectiveDisabled: boolean;
    effectiveLoading: boolean;
    effectiveHint: string | null;
  }> = [];

  for (const block of form.blocks) {
    // Hidden fields are never rendered in the form UI
    if (block.type === 'hidden') continue;

    const override = block.key ? fieldOverrides[block.key] : undefined;
    if (override?.hidden === true) continue;

    const vis = evaluateVisibility(block.visibleIf, values);
    if (vis.error) {
      allExpressionErrors[`${block.key || block.id}.visibleIf`] = vis.error;
    }
    if (!vis.visible) continue;

    const rawLabel =
      typeof override?.label === 'string' ? override.label : block.label;
    const labelRes = interpolateText(rawLabel, values);
    if (labelRes.errors.length > 0) {
      allExpressionErrors[`${block.key || block.id}.label`] =
        labelRes.errors.join('; ');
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

    visibleBlocksWithEval.push({
      block,
      interpolatedLabel: labelRes.text,
      effectiveRequired,
      effectiveDisabled,
      effectiveLoading,
      effectiveHint,
    });
  }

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

  const firstVisibleEntry = visibleBlocksWithEval[0];
  const firstHeadingMatchesTitle =
    firstVisibleEntry?.block.type === 'heading' &&
    firstVisibleEntry.interpolatedLabel.trim().toLowerCase() ===
      form.title.trim().toLowerCase();

  const showCornerPill = !isEmbed || initialDebug;

  const themeStyle = {
    '--form-accent': accentColor,
    '--form-focus': focusColor,
  } as CSSProperties;

  return (
    <div
      style={themeStyle}
      className="flex min-h-screen flex-col bg-white text-[#37352F] lg:flex-row"
    >
      {/* Pure Tally Form Canvas */}
      <main
        className={`flex min-w-0 flex-1 flex-col bg-white ${
          devToolsOpen ? 'pb-[360px] lg:pb-0' : ''
        }`}
      >
        {/* Optional Full-Width Theme Cover */}
        {cover && (
          <div className="h-44 w-full shrink-0 overflow-hidden border-b border-[#EBEBEA]">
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

        {submission ? (
          <ThankYouView
            form={form}
            submission={submission}
            serverOutput={
              serverResult?.output ?? submission.serverOutput ?? null
            }
            onReset={handleClearDraftAndReset}
            accentColor={accentColor}
            isEmbed={isEmbed}
          />
        ) : (
          <div
            className={`mx-auto w-full max-w-[600px] px-6 ${
              isEmbed ? 'py-8' : 'pt-14 pb-24'
            }`}
          >
            {/* Form Header (icon + title + description, deduplicated against matching first heading) */}
            <header className="mb-8">
              {icon && (
                <div
                  className="mb-3 text-4xl leading-none select-none"
                  aria-hidden="true"
                >
                  {icon}
                </div>
              )}
              <h1 className="text-[32px] font-bold leading-[1.2] tracking-[-0.03em] text-[#37352F]">
                {firstHeadingMatchesTitle
                  ? firstVisibleEntry.interpolatedLabel
                  : form.title}
              </h1>
              {form.description && (
                <p className="mt-2.5 text-[15px] leading-relaxed text-[#787774]">
                  {form.description}
                </p>
              )}
            </header>

            <form onSubmit={handleSubmit} noValidate className="space-y-6">
              {visibleBlocksWithEval.map(
                (
                  {
                    block,
                    interpolatedLabel,
                    effectiveRequired,
                    effectiveDisabled,
                    effectiveLoading,
                    effectiveHint,
                  },
                  index
                ) => {
                  // Avoid printing duplicate <h1>/<h2> when first heading matches form.title
                  if (index === 0 && firstHeadingMatchesTitle) {
                    return null;
                  }

                  const fieldError = block.key ? errors[block.key] : null;
                  const hasError = hasNonEmptyError(fieldError);
                  const fieldValue = block.key ? values[block.key] : undefined;
                  const inputId = `field-${block.id}`;

                  if (block.type === 'heading') {
                    return (
                      <h2
                        key={block.id}
                        className="pt-2 text-[22px] font-bold leading-[1.3] tracking-[-0.02em] text-[#37352F]"
                      >
                        {interpolatedLabel}
                      </h2>
                    );
                  }

                  if (block.type === 'paragraph') {
                    return (
                      <p
                        key={block.id}
                        className="text-[15px] leading-relaxed text-[#787774]"
                      >
                        {interpolatedLabel}
                      </p>
                    );
                  }

                  if (block.type === 'divider') {
                    return (
                      <hr
                        key={block.id}
                        aria-label={interpolatedLabel || undefined}
                        className="my-2 border-0 border-t border-[#EBEBEA]"
                      />
                    );
                  }

                  if (block.type === 'computed') {
                    const rawComputed =
                      block.placeholder && block.placeholder.includes('{{')
                        ? interpolateText(block.placeholder, values).text
                        : fieldValue !== undefined &&
                            fieldValue !== null &&
                            fieldValue !== ''
                          ? String(fieldValue)
                          : (block.placeholder ?? '—');
                    const exprError = block.key
                      ? computedErrors[block.key]
                      : undefined;

                    return (
                      <div
                        key={block.id}
                        data-block-key={block.key}
                        className="border-y border-[#EBEBEA] py-3.5"
                      >
                        <div className="flex items-baseline justify-between gap-4">
                          <div className="flex items-center gap-2">
                            <span className="text-[15px] font-medium text-[#37352F]">
                              {interpolatedLabel}
                            </span>
                            <span
                              className="font-mono text-[10px] font-medium text-[#9B9A97]"
                              title="Computed value"
                            >
                              fx
                            </span>
                            {effectiveLoading && (
                              <Loader2
                                className="h-3.5 w-3.5 shrink-0 animate-spin text-[#787774]"
                                aria-label="Loading"
                              />
                            )}
                          </div>
                          <div
                            className="font-mono text-[16px] font-semibold tracking-tight text-[#37352F] tabular-nums"
                            aria-live="polite"
                          >
                            {rawComputed}
                          </div>
                        </div>
                        {effectiveHint && (
                          <p className="mt-1.5 text-[12px] text-[#787774]">
                            {effectiveHint}
                          </p>
                        )}
                        {exprError && (
                          <p className="mt-1.5 font-mono text-[12px] text-amber-700">
                            Expression error: {exprError}
                          </p>
                        )}
                      </div>
                    );
                  }

                  if (block.type === 'repeater') {
                    const rows = Array.isArray(fieldValue)
                      ? (fieldValue as Record<string, unknown>[])
                      : [];
                    return (
                      <RepeaterField
                        key={block.id}
                        block={block}
                        label={interpolatedLabel}
                        rows={rows}
                        error={fieldError}
                        errors={errors}
                        accentColor={accentColor}
                        required={effectiveRequired}
                        disabled={effectiveDisabled}
                        loading={effectiveLoading}
                        hint={effectiveHint}
                        onChangeRows={(nextRows, clearedKeys) =>
                          void handleFieldChange(block.key, nextRows, clearedKeys)
                        }
                      />
                    );
                  }

                  if (block.type === 'checkbox') {
                    const checked = Boolean(fieldValue);
                    return (
                      <div
                        key={block.id}
                        data-block-key={block.key}
                        className="space-y-1.5 pt-0.5"
                      >
                        <label
                          htmlFor={inputId}
                          className={`inline-flex items-start gap-2.5 text-[15px] text-[#37352F] select-none ${
                            effectiveDisabled
                              ? 'cursor-not-allowed opacity-60'
                              : 'cursor-pointer'
                          }`}
                        >
                          <input
                            id={inputId}
                            type="checkbox"
                            disabled={effectiveDisabled}
                            checked={checked}
                            onChange={(e) =>
                              void handleFieldChange(
                                block.key,
                                e.target.checked
                              )
                            }
                            className="mt-1 h-4 w-4 rounded border-[#DFDFDE] accent-[var(--form-accent)] disabled:cursor-not-allowed"
                          />
                          <span className="inline-flex items-center gap-1.5 leading-snug">
                            <span>
                              {interpolatedLabel}
                              {effectiveRequired && (
                                <span
                                  className="ml-1 text-[#D44C47]"
                                  aria-hidden="true"
                                >
                                  *
                                </span>
                              )}
                            </span>
                            {effectiveLoading && (
                              <Loader2
                                className="h-3.5 w-3.5 shrink-0 animate-spin text-[#787774]"
                                aria-label="Loading"
                              />
                            )}
                          </span>
                        </label>
                        {effectiveHint && (
                          <p className="mt-1.5 text-[12px] text-[#787774]">
                            {effectiveHint}
                          </p>
                        )}
                        {hasError && (
                          <p className="text-[13px] text-[#D44C47]" role="alert">
                            {fieldError}
                          </p>
                        )}
                      </div>
                    );
                  }

                  if (block.type === 'rating') {
                    const numeric = Number(fieldValue);
                    const currentRating =
                      Number.isFinite(numeric) && numeric >= 1 && numeric <= 5
                        ? Math.round(numeric)
                        : 0;
                    const hovered = effectiveDisabled
                      ? 0
                      : (ratingHover[block.key] ?? 0);
                    const displayRating = hovered || currentRating;

                    return (
                      <div
                        key={block.id}
                        data-block-key={block.key}
                        className="space-y-2"
                      >
                        <span className="inline-flex items-center gap-1.5 text-[15px] font-medium text-[#37352F]">
                          <span>
                            {interpolatedLabel}
                            {effectiveRequired && (
                              <span
                                className="ml-1 text-[#D44C47]"
                                aria-hidden="true"
                              >
                                *
                              </span>
                            )}
                          </span>
                          {effectiveLoading && (
                            <Loader2
                              className="h-3.5 w-3.5 shrink-0 animate-spin text-[#787774]"
                              aria-label="Loading"
                            />
                          )}
                        </span>
                        <div
                          className={`flex items-center gap-3 ${
                            effectiveDisabled ? 'opacity-60' : ''
                          }`}
                        >
                          <div
                            className="inline-flex items-center gap-1"
                            role="radiogroup"
                            aria-label={interpolatedLabel}
                            onMouseLeave={() =>
                              setRatingHover((prev) => ({
                                ...prev,
                                [block.key]: 0,
                              }))
                            }
                          >
                            {[1, 2, 3, 4, 5].map((star) => {
                              const filled = star <= displayRating;
                              return (
                                <button
                                  key={star}
                                  type="button"
                                  disabled={effectiveDisabled}
                                  aria-label={`Rate ${star} out of 5`}
                                  aria-pressed={currentRating === star}
                                  onMouseEnter={() => {
                                    if (effectiveDisabled) return;
                                    setRatingHover((prev) => ({
                                      ...prev,
                                      [block.key]: star,
                                    }));
                                  }}
                                  onFocus={() => {
                                    if (effectiveDisabled) return;
                                    setRatingHover((prev) => ({
                                      ...prev,
                                      [block.key]: star,
                                    }));
                                  }}
                                  onBlur={() =>
                                    setRatingHover((prev) => ({
                                      ...prev,
                                      [block.key]: 0,
                                    }))
                                  }
                                  onClick={() => {
                                    if (effectiveDisabled) return;
                                    void handleFieldChange(block.key, star);
                                  }}
                                  className={`rounded-md p-1 transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--form-focus)] ${
                                    effectiveDisabled
                                      ? 'cursor-not-allowed'
                                      : 'hover:scale-110'
                                  }`}
                                >
                                  <Star
                                    className="h-6 w-6 transition-colors"
                                    style={{
                                      color: filled ? accentColor : '#D3D3D0',
                                      fill: filled ? accentColor : 'transparent',
                                    }}
                                    strokeWidth={1.75}
                                  />
                                </button>
                              );
                            })}
                          </div>
                          <span className="font-mono text-[13px] text-[#787774] tabular-nums">
                            {currentRating > 0
                              ? `${currentRating} / 5`
                              : '— / 5'}
                          </span>
                        </div>
                        {effectiveHint && (
                          <p className="mt-1.5 text-[12px] text-[#787774]">
                            {effectiveHint}
                          </p>
                        )}
                        {hasError && (
                          <p className="text-[13px] text-[#D44C47]" role="alert">
                            {fieldError}
                          </p>
                        )}
                      </div>
                    );
                  }

                  if (block.type === 'textarea') {
                    const strValue =
                      fieldValue === undefined || fieldValue === null
                        ? ''
                        : String(fieldValue);

                    return (
                      <div
                        key={block.id}
                        data-block-key={block.key}
                        className="space-y-1.5"
                      >
                        <label
                          htmlFor={inputId}
                          className="inline-flex items-center gap-1.5 text-[15px] font-medium text-[#37352F]"
                        >
                          <span>
                            {interpolatedLabel}
                            {effectiveRequired && (
                              <span
                                className="ml-1 text-[#D44C47]"
                                aria-hidden="true"
                              >
                                *
                              </span>
                            )}
                          </span>
                          {effectiveLoading && (
                            <Loader2
                              className="h-3.5 w-3.5 shrink-0 animate-spin text-[#787774]"
                              aria-label="Loading"
                            />
                          )}
                        </label>
                        <textarea
                          id={inputId}
                          value={strValue}
                          disabled={effectiveDisabled}
                          placeholder={block.placeholder}
                          aria-invalid={hasError}
                          rows={4}
                          onChange={(e) =>
                            void handleFieldChange(block.key, e.target.value)
                          }
                          className={`${INPUT_BASE_CLASS} min-h-[96px] resize-y py-2.5 ${getInputBorderClass(hasError)}`}
                        />
                        {effectiveHint && (
                          <p className="mt-1.5 text-[12px] text-[#787774]">
                            {effectiveHint}
                          </p>
                        )}
                        {hasError && (
                          <p className="text-[13px] text-[#D44C47]" role="alert">
                            {fieldError}
                          </p>
                        )}
                      </div>
                    );
                  }

                  if (block.type === 'select') {
                    const effectiveOptions = normalizeOptions(
                      (block.key ? optionsOverrides[block.key] : undefined) ??
                        block.options
                    );
                    const selectValue =
                      fieldValue === undefined || fieldValue === null
                        ? ''
                        : String(fieldValue);

                    return (
                      <div
                        key={block.id}
                        data-block-key={block.key}
                        className="space-y-1.5"
                      >
                        <label
                          htmlFor={inputId}
                          className="inline-flex items-center gap-1.5 text-[15px] font-medium text-[#37352F]"
                        >
                          <span>
                            {interpolatedLabel}
                            {effectiveRequired && (
                              <span
                                className="ml-1 text-[#D44C47]"
                                aria-hidden="true"
                              >
                                *
                              </span>
                            )}
                          </span>
                          {effectiveLoading && (
                            <Loader2
                              className="h-3.5 w-3.5 shrink-0 animate-spin text-[#787774]"
                              aria-label="Loading"
                            />
                          )}
                        </label>
                        <select
                          id={inputId}
                          value={selectValue}
                          disabled={effectiveDisabled}
                          onChange={(e) =>
                            void handleFieldChange(block.key, e.target.value)
                          }
                          aria-invalid={hasError}
                          className={`${INPUT_BASE_CLASS} h-10 ${getInputBorderClass(hasError)}`}
                        >
                          <option value="">
                            {block.placeholder || 'Select an option...'}
                          </option>
                          {effectiveOptions.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                        {effectiveHint && (
                          <p className="mt-1.5 text-[12px] text-[#787774]">
                            {effectiveHint}
                          </p>
                        )}
                        {hasError && (
                          <p className="text-[13px] text-[#D44C47]" role="alert">
                            {fieldError}
                          </p>
                        )}
                      </div>
                    );
                  }

                  // text | email | number | date
                  const inputType =
                    block.type === 'number'
                      ? 'number'
                      : block.type === 'email'
                        ? 'email'
                        : block.type === 'date'
                          ? 'date'
                          : 'text';
                  const strValue =
                    fieldValue === undefined || fieldValue === null
                      ? ''
                      : String(fieldValue);

                  return (
                    <div
                      key={block.id}
                      data-block-key={block.key}
                      className="space-y-1.5"
                    >
                      <label
                        htmlFor={inputId}
                        className="inline-flex items-center gap-1.5 text-[15px] font-medium text-[#37352F]"
                      >
                        <span>
                          {interpolatedLabel}
                          {effectiveRequired && (
                            <span
                              className="ml-1 text-[#D44C47]"
                              aria-hidden="true"
                            >
                              *
                            </span>
                          )}
                        </span>
                        {effectiveLoading && (
                          <Loader2
                            className="h-3.5 w-3.5 shrink-0 animate-spin text-[#787774]"
                            aria-label="Loading"
                          />
                        )}
                      </label>
                      <input
                        id={inputId}
                        type={inputType}
                        value={strValue}
                        disabled={effectiveDisabled}
                        placeholder={block.placeholder}
                        aria-invalid={hasError}
                        onChange={(e) => {
                          if (block.type === 'number') {
                            const raw = e.target.value;
                            const parsed =
                              raw === ''
                                ? ''
                                : Number.isNaN(Number(raw))
                                  ? raw
                                  : Number(raw);
                            void handleFieldChange(block.key, parsed);
                          } else {
                            void handleFieldChange(block.key, e.target.value);
                          }
                        }}
                        className={`${INPUT_BASE_CLASS} h-10 ${getInputBorderClass(hasError)}`}
                      />
                      {effectiveHint && (
                        <p className="mt-1.5 text-[12px] text-[#787774]">
                          {effectiveHint}
                        </p>
                      )}
                      {hasError && (
                        <p className="text-[13px] text-[#D44C47]" role="alert">
                          {fieldError}
                        </p>
                      )}
                    </div>
                  );
                }
              )}

              {/* Validation / Server Error Summary Banner */}
              {submitBannerError && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-md border border-[#F5C2C2] bg-[#FDF2F2] px-3.5 py-2.5 text-[13px] text-[#D44C47]"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{submitBannerError}</span>
                </div>
              )}

              {/* Primary Submit Button + Whisper-Quiet Draft Status */}
              <div className="flex flex-wrap items-center gap-4 pt-2">
                <button
                  type="submit"
                  disabled={isSubmitting}
                  style={{ backgroundColor: accentColor }}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-md px-5 text-[14px] font-medium text-white transition-opacity hover:opacity-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--form-focus)] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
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

                {hasSavedDraft && (
                  <span className="inline-flex items-center gap-1.5 text-[11px] text-[#9B9A97]">
                    <span>Draft saved</span>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={handleClearDraftAndReset}
                      className="underline decoration-[#DFDFDE] underline-offset-2 transition-colors hover:text-[#37352F]"
                    >
                      Reset
                    </button>
                  </span>
                )}
              </div>
            </form>
          </div>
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
              className={`pointer-events-auto flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-[13px] leading-snug shadow-[0_4px_16px_rgba(0,0,0,0.08)] backdrop-blur-sm ${getToastToneClasses(toast.tone)}`}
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

      {/* Discreet Floating Corner Pill (replaces heavy top chrome) */}
      {showCornerPill && (
        <div
          className={`fixed bottom-4 z-30 items-center gap-1 rounded-md border border-[#EBEBEA] bg-white/95 px-2 py-1 text-[12px] text-[#787774] shadow-sm backdrop-blur ${
            devToolsOpen
              ? 'hidden lg:flex lg:right-[436px] xl:right-[476px]'
              : 'right-4 flex'
          }`}
        >
          <Link
            href={`/builder/${form.id}`}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 transition-colors hover:bg-[#F5F5F4] hover:text-[#37352F]"
          >
            <Pencil className="h-3 w-3" />
            <span>Edit</span>
          </Link>

          <span className="h-3.5 w-px bg-[#EBEBEA]" aria-hidden="true" />

          <button
            type="button"
            onClick={() => setDevToolsOpen((prev) => !prev)}
            aria-expanded={devToolsOpen}
            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium transition-colors ${
              devToolsOpen
                ? 'bg-[#F5F5F4] text-[#37352F]'
                : 'hover:bg-[#F5F5F4] hover:text-[#37352F]'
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

      {/* Form DevTools Drawer */}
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
      />
    </div>
  );
}
