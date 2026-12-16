'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowRight,
  Loader2,
  Pencil,
  Terminal,
} from 'lucide-react';
import {
  computeDerivedValues,
  evaluateVisibility,
  interpolateText,
  runClientHook,
} from '@/lib/engine';
import {
  normalizeOptions,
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
}

interface RunnerMutableState {
  values: Record<string, unknown>;
  errors: Record<string, string | null>;
  optionsOverrides: Record<string, SelectOption[]>;
}

const BASIC_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function buildInitialValues(blocks: Block[]): Record<string, unknown> {
  const initial: Record<string, unknown> = {};
  for (const block of blocks) {
    if (!block.key) continue;
    switch (block.type) {
      case 'checkbox':
        initial[block.key] = false;
        break;
      case 'repeater':
        initial[block.key] = [];
        break;
      case 'heading':
      case 'paragraph':
      case 'computed':
        break;
      default:
        initial[block.key] = '';
        break;
    }
  }
  return initial;
}

function makeRunId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function hasNonEmptyError(msg: string | null | undefined): msg is string {
  return typeof msg === 'string' && msg.trim().length > 0;
}

export function FormRunner({ form, initialDebug = false }: FormRunnerProps) {
  const initialSeedValues = (() => {
    const base = buildInitialValues(form.blocks);
    return computeDerivedValues(form.blocks, base);
  })();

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

  const stateRef = useRef<RunnerMutableState>({
    values: initialSeedValues.values,
    errors: {},
    optionsOverrides: {},
  });

  const initializedFormIdRef = useRef<string | null>(null);

  const runInitialLifecycle = useCallback(
    (clearPreviousRuns: boolean) => {
      const baseValues = buildInitialValues(form.blocks);
      const onLoadRes = runClientHook(form.clientScript, 'onLoad', {
        values: baseValues,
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

      const hasClientScript = form.clientScript.trim().length > 0;
      if (hasClientScript || onLoadRes.logs.length > 0 || onLoadRes.error) {
        const loadRun: ScriptRunRecord = {
          id: makeRunId('onLoad'),
          hook: 'onLoad',
          timestamp: Date.now(),
          durationMs: onLoadRes.durationMs,
          logs: onLoadRes.logs,
          error: onLoadRes.error,
        };
        setScriptRuns((prev) =>
          clearPreviousRuns ? [loadRun] : [...prev, loadRun]
        );
      } else if (clearPreviousRuns) {
        setScriptRuns([]);
      }
    },
    [form.blocks, form.clientScript]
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
    [form.blocks, form.clientScript]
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

    // Built-in required & email validation on visible blocks
    for (const block of visibleBlocks) {
      if (
        !block.key ||
        block.type === 'heading' ||
        block.type === 'paragraph' ||
        block.type === 'computed'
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
            validationErrors[block.key] = `Please add at least one item to ${fieldLabel}.`;
          }
        }
        const children = block.children ?? [];
        rows.forEach((row, rowIndex) => {
          for (const child of children) {
            if (!child.key) continue;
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
        return postVisibleKeys.has(rootKey) || !form.blocks.some((b) => b.key === rootKey);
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

  const handleReset = () => {
    setSubmission(null);
    setServerResult(null);
    setSubmitBannerError(null);
    runInitialLifecycle(true);
  };

  // Evaluate visibility & collect any visibility/interpolation expression errors for DevTools
  const allExpressionErrors: Record<string, string> = { ...computedErrors };
  const visibleBlocksWithEval: Array<{
    block: Block;
    interpolatedLabel: string;
  }> = [];

  for (const block of form.blocks) {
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

  // DevTools badge count (logs + script errors + active field errors)
  const logEntryCount = scriptRuns.reduce(
    (acc, run) => acc + run.logs.length + (run.error ? 1 : 0),
    0
  );
  const activeFieldErrorCount = Object.values(errors).filter(
    hasNonEmptyError
  ).length;
  const hasAnyError =
    activeFieldErrorCount > 0 ||
    scriptRuns.some((r) => Boolean(r.error)) ||
    Object.keys(allExpressionErrors).length > 0 ||
    Boolean(serverResult && !serverResult.ok);
  const badgeCount = logEntryCount + activeFieldErrorCount;

  const firstVisibleEntry = visibleBlocksWithEval[0];
  const firstHeadingMatchesTitle =
    firstVisibleEntry?.block.type === 'heading' &&
    firstVisibleEntry.interpolatedLabel.trim().toLowerCase() ===
      form.title.trim().toLowerCase();

  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg-page)] text-[var(--fg-primary)]">
      {/* Minimal Top Chrome */}
      <header className="sticky top-0 z-20 flex h-12 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-page)]/90 px-4 backdrop-blur-sm sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-sm font-semibold tracking-tight text-[var(--fg-primary)] transition-opacity hover:opacity-75"
          >
            <span className="inline-flex h-5 w-5 items-center justify-center rounded bg-[var(--accent)] font-mono text-[11px] font-bold text-[var(--accent-fg)]">
              S
            </span>
            <span>ScriptForm</span>
          </Link>
          <span className="text-[var(--border-strong)]" aria-hidden="true">
            /
          </span>
          <span className="truncate text-xs text-[var(--fg-muted)]">
            {form.title}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Link
            href={`/builder/${form.id}`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2.5 py-1.5 text-xs font-medium text-[var(--fg-secondary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
          >
            <Pencil className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Edit in Builder</span>
            <span className="sm:hidden">Edit</span>
          </Link>

          <button
            type="button"
            onClick={() => setDevToolsOpen((prev) => !prev)}
            aria-expanded={devToolsOpen}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
              devToolsOpen
                ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-page)] text-[var(--fg-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
            }`}
          >
            <Terminal className="h-3.5 w-3.5" />
            <span>DevTools</span>
            {badgeCount > 0 && (
              <span
                className={`inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 font-mono text-[10px] font-semibold tabular-nums ${
                  hasAnyError
                    ? 'bg-red-500 text-white'
                    : devToolsOpen
                      ? 'bg-white/20 text-white'
                      : 'bg-[var(--bg-muted)] text-[var(--fg-primary)]'
                }`}
              >
                {badgeCount}
              </span>
            )}
          </button>
        </div>
      </header>

      {/* Main Content + Split/Docked DevTools */}
      <div className="flex flex-1 flex-col lg:flex-row">
        <main
          className={`flex-1 px-4 sm:px-8 ${
            devToolsOpen ? 'pb-[390px] lg:pb-16' : 'pb-16'
          }`}
        >
          {submission ? (
            <ThankYouView
              form={form}
              submission={submission}
              serverOutput={
                serverResult?.output ?? submission.serverOutput ?? null
              }
              onReset={handleReset}
            />
          ) : (
            <div className="mx-auto w-full max-w-[640px] pt-10 sm:pt-16">
              {!firstHeadingMatchesTitle && (
                <div className="mb-8 space-y-2">
                  <h1 className="text-3xl font-semibold tracking-tight text-[var(--fg-primary)] sm:text-[34px]">
                    {form.title}
                  </h1>
                  {form.description && (
                    <p className="text-[15px] leading-relaxed text-[var(--fg-secondary)]">
                      {form.description}
                    </p>
                  )}
                </div>
              )}

              <form onSubmit={handleSubmit} noValidate className="space-y-6">
                {visibleBlocksWithEval.map(({ block, interpolatedLabel }, index) => {
                  const fieldError = block.key ? errors[block.key] : null;
                  const fieldValue = block.key ? values[block.key] : undefined;
                  const inputId = `field-${block.id}`;

                  if (block.type === 'heading') {
                    const isTopHeading = index === 0 && firstHeadingMatchesTitle;
                    return isTopHeading ? (
                      <h1
                        key={block.id}
                        className="text-3xl font-semibold tracking-tight text-[var(--fg-primary)] sm:text-[34px]"
                      >
                        {interpolatedLabel}
                      </h1>
                    ) : (
                      <h2
                        key={block.id}
                        className="pt-2 text-xl font-semibold tracking-tight text-[var(--fg-primary)] sm:text-2xl"
                      >
                        {interpolatedLabel}
                      </h2>
                    );
                  }

                  if (block.type === 'paragraph') {
                    return (
                      <p
                        key={block.id}
                        className="text-[15px] leading-relaxed text-[var(--fg-secondary)]"
                      >
                        {interpolatedLabel}
                      </p>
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
                        className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-4 py-3.5"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2">
                            <span className="inline-flex h-5 items-center justify-center rounded-md border border-[var(--border-strong)] bg-[var(--bg-page)] px-1.5 font-mono text-[10.5px] font-semibold text-[var(--fg-secondary)]">
                              fx
                            </span>
                            <span className="text-sm font-medium text-[var(--fg-secondary)]">
                              {interpolatedLabel}
                            </span>
                          </div>
                          <div
                            className="font-mono text-lg font-semibold tracking-tight text-[var(--fg-primary)] tabular-nums"
                            aria-live="polite"
                          >
                            {rawComputed}
                          </div>
                        </div>
                        {exprError && (
                          <p className="mt-2 font-mono text-xs text-amber-700">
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
                        className="space-y-1.5 pt-1"
                      >
                        <label
                          htmlFor={inputId}
                          className="inline-flex cursor-pointer items-start gap-3 text-[15px] text-[var(--fg-primary)] select-none"
                        >
                          <input
                            id={inputId}
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              handleFieldChange(block.key, e.target.checked)
                            }
                            className="mt-0.5 h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--accent)]"
                          />
                          <span className="font-medium">
                            {interpolatedLabel}
                            {block.required && (
                              <span
                                className="ml-1 text-[var(--danger)]"
                                aria-hidden="true"
                              >
                                *
                              </span>
                            )}
                          </span>
                        </label>
                        {hasNonEmptyError(fieldError) && (
                          <p
                            className="text-sm text-[var(--danger)]"
                            role="alert"
                          >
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
                          className="block text-[15px] font-medium text-[var(--fg-primary)]"
                        >
                          {interpolatedLabel}
                          {block.required && (
                            <span
                              className="ml-1 text-[var(--danger)]"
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
                          aria-invalid={hasNonEmptyError(fieldError)}
                          className={`w-full rounded-lg border bg-[var(--bg-page)] px-3.5 py-2.5 text-[15px] text-[var(--fg-primary)] outline-none transition-colors focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/10 ${
                            hasNonEmptyError(fieldError)
                              ? 'border-[var(--danger)] bg-[var(--danger-bg)]/30'
                              : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                          }`}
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
                        {hasNonEmptyError(fieldError) && (
                          <p
                            className="text-sm text-[var(--danger)]"
                            role="alert"
                          >
                            {fieldError}
                          </p>
                        )}
                      </div>
                    );
                  }

                  // text | number | email
                  const inputType =
                    block.type === 'number'
                      ? 'number'
                      : block.type === 'email'
                        ? 'email'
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
                        className="block text-[15px] font-medium text-[var(--fg-primary)]"
                      >
                        {interpolatedLabel}
                        {block.required && (
                          <span
                            className="ml-1 text-[var(--danger)]"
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
                        aria-invalid={hasNonEmptyError(fieldError)}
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
                        className={`w-full rounded-lg border bg-[var(--bg-page)] px-3.5 py-2.5 text-[15px] text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)] outline-none transition-colors focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/10 ${
                          hasNonEmptyError(fieldError)
                            ? 'border-[var(--danger)] bg-[var(--danger-bg)]/30'
                            : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                        }`}
                      />
                      {hasNonEmptyError(fieldError) && (
                        <p
                          className="text-sm text-[var(--danger)]"
                          role="alert"
                        >
                          {fieldError}
                        </p>
                      )}
                    </div>
                  );
                })}

                {/* Validation / Server Error Summary Banner */}
                {submitBannerError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-xl border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-3 text-sm text-[var(--danger)]"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{submitBannerError}</span>
                  </div>
                )}

                {/* Submit Action */}
                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-5 py-2.5 text-sm font-medium text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Submitting...
                      </>
                    ) : (
                      <>
                        Submit
                        <ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          )}
        </main>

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
    </div>
  );
}
