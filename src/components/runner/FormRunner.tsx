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
  ArrowRight,
  Loader2,
  Pencil,
  Star,
  Terminal,
} from 'lucide-react';
import {
  computeDerivedValues,
  evaluateVisibility,
  interpolateText,
  runClientHook,
} from '@/lib/engine';
import { applyUrlPrefill } from '@/lib/prefill';
import {
  DEFAULT_ACCENT_COLOR,
  DEFAULT_SUBMIT_LABEL,
  normalizeOptions,
  resolveCoverPreset,
  type Block,
  type FormRecord,
  type SelectOption,
  type ServerScriptResult,
  type SubmissionRecord,
} from '@/lib/types';
import { DevToolsDrawer } from './DevToolsDrawer';
import { RepeaterField } from './RepeaterField';
import { ThankYouView } from './ThankYouView';
import type { ScriptRunRecord } from './types';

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
}

const BASIC_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DRAFT_DEBOUNCE_MS = 300;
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

const INPUT_BASE_CLASS =
  'w-full rounded-md border bg-white px-3 text-[15px] text-[#37352F] placeholder:text-[#B4B4B0] shadow-[0_1px_1px_rgba(0,0,0,0.02)] transition-[border-color,box-shadow] focus:outline-none';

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
  });

  const initializedFormIdRef = useRef<string | null>(null);
  const draftTimerRef = useRef<number | null>(null);

  const cancelPendingDraftSave = useCallback(() => {
    if (draftTimerRef.current !== null) {
      window.clearTimeout(draftTimerRef.current);
      draftTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      cancelPendingDraftSave();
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

  const runInitialLifecycle = useCallback(
    (clearPreviousRuns: boolean, options?: { skipDraft?: boolean }) => {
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

      // Run onLoad hook and recompute derived values
      const onLoadRes = runClientHook(form.clientScript, 'onLoad', {
        values: readyValues,
        errors: {},
        optionsOverrides: {},
      });
      const derived = computeDerivedValues(form.blocks, onLoadRes.values);

      stateRef.current = {
        values: derived.values,
        errors: onLoadRes.errors,
        optionsOverrides: onLoadRes.optionsOverrides,
      };

      setValues(derived.values);
      setErrors(onLoadRes.errors);
      setOptionsOverrides(onLoadRes.optionsOverrides);
      setComputedErrors(derived.errors);
      setHasSavedDraft(Boolean(storedDraft));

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
      if (hasClientScript || onLoadRes.logs.length > 0 || onLoadRes.error) {
        nextRuns.push({
          id: makeRunId('onLoad'),
          hook: 'onLoad',
          timestamp: Date.now(),
          durationMs: onLoadRes.durationMs,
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
    [form.blocks, form.clientScript, form.slug, urlParams]
  );

  useEffect(() => {
    if (initializedFormIdRef.current === form.id) {
      return;
    }
    initializedFormIdRef.current = form.id;
    runInitialLifecycle(true);
  }, [form.id, runInitialLifecycle]);

  const handleFieldChange = useCallback(
    (
      fieldKey: string,
      fieldValue: unknown,
      clearedErrorKeys?: string[]
    ) => {
      const current = stateRef.current;
      const nextRawValues: Record<string, unknown> = {
        ...current.values,
        [fieldKey]: fieldValue,
      };

      const clearedErrors: Record<string, string | null> = {
        ...current.errors,
      };
      delete clearedErrors[fieldKey];
      if (clearedErrorKeys) {
        for (const k of clearedErrorKeys) {
          delete clearedErrors[k];
        }
      }

      // Compute derived values BEFORE onChange so hook sees up-to-date computed fields
      const beforeDerived = computeDerivedValues(form.blocks, nextRawValues);

      // Run client onChange hook
      const hookResult = runClientHook(form.clientScript, 'onChange', {
        values: beforeDerived.values,
        errors: clearedErrors,
        optionsOverrides: current.optionsOverrides,
        fieldKey,
        fieldValue,
      });

      // Compute derived values AFTER onChange so any setValue mutations recalculate derived fields
      const afterDerived = computeDerivedValues(form.blocks, hookResult.values);

      stateRef.current = {
        values: afterDerived.values,
        errors: hookResult.errors,
        optionsOverrides: hookResult.optionsOverrides,
      };

      setValues(afterDerived.values);
      setErrors(hookResult.errors);
      setOptionsOverrides(hookResult.optionsOverrides);
      setComputedErrors(afterDerived.errors);
      setSubmitBannerError(null);
      scheduleDraftSave(afterDerived.values);

      if (
        form.clientScript.trim().length > 0 ||
        hookResult.logs.length > 0 ||
        hookResult.error
      ) {
        const changeRun: ScriptRunRecord = {
          id: makeRunId('onChange'),
          hook: 'onChange',
          timestamp: Date.now(),
          durationMs: hookResult.durationMs,
          fieldKey,
          logs: hookResult.logs,
          error: hookResult.error,
        };
        setScriptRuns((prev) => [...prev, changeRun]);
      }
    },
    [form.blocks, form.clientScript, scheduleDraftSave]
  );

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isSubmitting) return;

    setSubmitBannerError(null);

    const current = stateRef.current;
    const preDerived = computeDerivedValues(form.blocks, current.values);
    const workingValues = preDerived.values;

    // Determine visible blocks for validation
    const visibleBlocks: Block[] = [];
    const visibleKeySet = new Set<string>();
    for (const block of form.blocks) {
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

      const val = workingValues[block.key];
      const fieldLabel =
        interpolateText(block.label, workingValues).text.trim() || block.key;

      if (block.type === 'repeater') {
        const rows = Array.isArray(val)
          ? (val as Record<string, unknown>[])
          : [];
        if (block.required && rows.length === 0) {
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
        if (block.required && val !== true) {
          if (!hasNonEmptyError(validationErrors[block.key])) {
            validationErrors[block.key] = 'This field is required.';
          }
        }
      } else if (block.type === 'number') {
        if (
          block.required &&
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
        if (block.required && (!Number.isFinite(num) || num < 1 || num > 5)) {
          if (!hasNonEmptyError(validationErrors[block.key])) {
            validationErrors[block.key] = `${fieldLabel} is required.`;
          }
        }
      } else {
        const strVal = String(val ?? '').trim();
        if (block.required && strVal.length === 0) {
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

    // Run client onBeforeSubmit hook
    const beforeSubmitRes = runClientHook(form.clientScript, 'onBeforeSubmit', {
      values: workingValues,
      errors: validationErrors,
      optionsOverrides: current.optionsOverrides,
    });

    const postDerived = computeDerivedValues(
      form.blocks,
      beforeSubmitRes.values
    );

    const finalErrors: Record<string, string | null> = {
      ...validationErrors,
      ...beforeSubmitRes.errors,
    };

    if (
      form.clientScript.trim().length > 0 ||
      beforeSubmitRes.logs.length > 0 ||
      beforeSubmitRes.error ||
      beforeSubmitRes.blocked
    ) {
      const beforeSubmitRun: ScriptRunRecord = {
        id: makeRunId('onBeforeSubmit'),
        hook: 'onBeforeSubmit',
        timestamp: Date.now(),
        durationMs: beforeSubmitRes.durationMs,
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
    };
    setValues(postDerived.values);
    setErrors(finalErrors);
    setOptionsOverrides(beforeSubmitRes.optionsOverrides);
    setComputedErrors(postDerived.errors);

    // Recompute visible keys after onBeforeSubmit in case values changed
    const postVisibleKeys = new Set<string>();
    for (const block of form.blocks) {
      if (evaluateVisibility(block.visibleIf, postDerived.values).visible) {
        if (block.key) postVisibleKeys.add(block.key);
      }
    }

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
    runInitialLifecycle(true, { skipDraft: true });
  };

  // Evaluate visibility & collect any visibility/interpolation expression errors for DevTools
  const allExpressionErrors: Record<string, string> = { ...computedErrors };
  const visibleBlocksWithEval: Array<{
    block: Block;
    interpolatedLabel: string;
  }> = [];

  for (const block of form.blocks) {
    // Hidden fields are never rendered in the form UI
    if (block.type === 'hidden') continue;

    const vis = evaluateVisibility(block.visibleIf, values);
    if (vis.error) {
      allExpressionErrors[`${block.key || block.id}.visibleIf`] = vis.error;
    }
    if (!vis.visible) continue;

    const labelRes = interpolateText(block.label, values);
    if (labelRes.errors.length > 0) {
      allExpressionErrors[`${block.key || block.id}.label`] =
        labelRes.errors.join('; ');
    }
    visibleBlocksWithEval.push({
      block,
      interpolatedLabel: labelRes.text,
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
                ({ block, interpolatedLabel }, index) => {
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
                          <div className="flex items-baseline gap-2">
                            <span className="text-[15px] font-medium text-[#37352F]">
                              {interpolatedLabel}
                            </span>
                            <span
                              className="font-mono text-[10px] font-medium text-[#9B9A97]"
                              title="Computed value"
                            >
                              fx
                            </span>
                          </div>
                          <div
                            className="font-mono text-[16px] font-semibold tracking-tight text-[#37352F] tabular-nums"
                            aria-live="polite"
                          >
                            {rawComputed}
                          </div>
                        </div>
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
                        onChangeRows={(nextRows, clearedKeys) =>
                          handleFieldChange(block.key, nextRows, clearedKeys)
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
                          className="inline-flex cursor-pointer items-start gap-2.5 text-[15px] text-[#37352F] select-none"
                        >
                          <input
                            id={inputId}
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              handleFieldChange(block.key, e.target.checked)
                            }
                            className="mt-1 h-4 w-4 rounded border-[#DFDFDE] accent-[var(--form-accent)]"
                          />
                          <span className="leading-snug">
                            {interpolatedLabel}
                            {block.required && (
                              <span
                                className="ml-1 text-[#D44C47]"
                                aria-hidden="true"
                              >
                                *
                              </span>
                            )}
                          </span>
                        </label>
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
                    const hovered = ratingHover[block.key] ?? 0;
                    const displayRating = hovered || currentRating;

                    return (
                      <div
                        key={block.id}
                        data-block-key={block.key}
                        className="space-y-2"
                      >
                        <span className="block text-[15px] font-medium text-[#37352F]">
                          {interpolatedLabel}
                          {block.required && (
                            <span
                              className="ml-1 text-[#D44C47]"
                              aria-hidden="true"
                            >
                              *
                            </span>
                          )}
                        </span>
                        <div className="flex items-center gap-3">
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
                                  aria-label={`Rate ${star} out of 5`}
                                  aria-pressed={currentRating === star}
                                  onMouseEnter={() =>
                                    setRatingHover((prev) => ({
                                      ...prev,
                                      [block.key]: star,
                                    }))
                                  }
                                  onFocus={() =>
                                    setRatingHover((prev) => ({
                                      ...prev,
                                      [block.key]: star,
                                    }))
                                  }
                                  onBlur={() =>
                                    setRatingHover((prev) => ({
                                      ...prev,
                                      [block.key]: 0,
                                    }))
                                  }
                                  onClick={() =>
                                    handleFieldChange(block.key, star)
                                  }
                                  className="rounded-md p-1 transition-transform hover:scale-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--form-focus)]"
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
                          className="block text-[15px] font-medium text-[#37352F]"
                        >
                          {interpolatedLabel}
                          {block.required && (
                            <span
                              className="ml-1 text-[#D44C47]"
                              aria-hidden="true"
                            >
                              *
                            </span>
                          )}
                        </label>
                        <textarea
                          id={inputId}
                          value={strValue}
                          placeholder={block.placeholder}
                          aria-invalid={hasError}
                          rows={4}
                          onChange={(e) =>
                            handleFieldChange(block.key, e.target.value)
                          }
                          className={`${INPUT_BASE_CLASS} min-h-[96px] resize-y py-2.5 ${getInputBorderClass(hasError)}`}
                        />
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
                          className="block text-[15px] font-medium text-[#37352F]"
                        >
                          {interpolatedLabel}
                          {block.required && (
                            <span
                              className="ml-1 text-[#D44C47]"
                              aria-hidden="true"
                            >
                              *
                            </span>
                          )}
                        </label>
                        <select
                          id={inputId}
                          value={selectValue}
                          onChange={(e) =>
                            handleFieldChange(block.key, e.target.value)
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
                        className="block text-[15px] font-medium text-[#37352F]"
                      >
                        {interpolatedLabel}
                        {block.required && (
                          <span
                            className="ml-1 text-[#D44C47]"
                            aria-hidden="true"
                          >
                            *
                          </span>
                        )}
                      </label>
                      <input
                        id={inputId}
                        type={inputType}
                        value={strValue}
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
                            handleFieldChange(block.key, parsed);
                          } else {
                            handleFieldChange(block.key, e.target.value);
                          }
                        }}
                        className={`${INPUT_BASE_CLASS} h-10 ${getInputBorderClass(hasError)}`}
                      />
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
        computedErrors={allExpressionErrors}
        scriptRuns={scriptRuns}
        serverResult={serverResult}
        onClearLogs={() => setScriptRuns([])}
      />
    </div>
  );
}
