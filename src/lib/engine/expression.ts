import type { Block } from '@/lib/types';
import {
  FORBIDDEN_CLIENT_GLOBALS,
  detectUnsafePattern,
  formatError,
  isDangerousKey,
  safeClone,
} from './sandbox';

export interface ExpressionResult {
  ok: boolean;
  value: unknown;
  error?: string;
}

export interface VisibilityResult {
  visible: boolean;
  error?: string;
}

export interface InterpolateResult {
  text: string;
  errors: string[];
}

export interface DerivedValuesResult {
  values: Record<string, unknown>;
  errors: Record<string, string>;
}

const UNDEFINED_GLOBAL_ARGS = FORBIDDEN_CLIENT_GLOBALS.map(() => undefined);

export function evaluateExpression(
  expr: string,
  values: Record<string, unknown>
): ExpressionResult {
  if (typeof expr !== 'string' || expr.trim().length === 0) {
    return { ok: true, value: undefined };
  }

  const trimmed = expr.trim();
  const unsafeReason = detectUnsafePattern(trimmed);
  if (unsafeReason) {
    return { ok: false, value: undefined, error: unsafeReason };
  }

  try {
    // Outer non-strict wrapper shadows forbidden globals (including `eval`) as `undefined`.
    // Inner strict-mode IIFE prevents sloppy `this` binding and accidental globals.
    const body = `return (function() {\n  "use strict";\n  return (\n${trimmed}\n  );\n})();`;
    const evaluator = new Function(
      'values',
      ...FORBIDDEN_CLIENT_GLOBALS,
      body
    );
    const clonedValues = safeClone(values ?? {});
    const value = evaluator(clonedValues, ...UNDEFINED_GLOBAL_ARGS);
    return { ok: true, value };
  } catch (err) {
    return {
      ok: false,
      value: undefined,
      error: formatError(err),
    };
  }
}

export function evaluateVisibility(
  visibleIf: string | undefined,
  values: Record<string, unknown>
): VisibilityResult {
  if (!visibleIf || visibleIf.trim().length === 0) {
    return { visible: true };
  }

  const result = evaluateExpression(visibleIf, values);
  if (!result.ok) {
    return { visible: false, error: result.error };
  }

  return { visible: Boolean(result.value) };
}

const INTERPOLATION_REGEX = /\{\{([\s\S]*?)\}\}/g;

export function interpolateText(
  template: string,
  values: Record<string, unknown>
): InterpolateResult {
  if (!template) {
    return { text: '', errors: [] };
  }

  const errors: string[] = [];
  const text = template.replace(INTERPOLATION_REGEX, (_match, rawExpr: string) => {
    const expr = rawExpr.trim();
    if (!expr) {
      return '';
    }

    const res = evaluateExpression(expr, values);
    if (!res.ok) {
      errors.push(res.error ?? `Failed to evaluate "${expr}"`);
      return '';
    }

    if (res.value === null || res.value === undefined) {
      return '';
    }

    if (typeof res.value === 'object') {
      try {
        return JSON.stringify(res.value);
      } catch {
        return String(res.value);
      }
    }

    return String(res.value);
  });

  return { text, errors };
}

export function computeDerivedValues(
  blocks: Block[],
  values: Record<string, unknown>
): DerivedValuesResult {
  const nextValues: Record<string, unknown> = safeClone(values ?? {});
  const errors: Record<string, string> = {};

  if (!Array.isArray(blocks)) {
    return { values: nextValues, errors };
  }

  const walk = (list: Block[]) => {
    for (const block of list) {
      if (block.type === 'section' && Array.isArray(block.children)) {
        walk(block.children);
        continue;
      }

      if (
        block.type !== 'computed' ||
        !block.expression ||
        block.expression.trim().length === 0
      ) {
        continue;
      }

      const res = evaluateExpression(block.expression, nextValues);
      if (res.ok) {
        if (block.key && !isDangerousKey(block.key)) {
          nextValues[block.key] = res.value;
        }
      } else if (block.key) {
        errors[block.key] =
          res.error ?? 'Failed to evaluate computed expression';
      }
    }
  };

  walk(blocks);

  return { values: nextValues, errors };
}
