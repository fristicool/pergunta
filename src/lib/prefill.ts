import { normalizeOptions, type Block, type BlockType } from './types';

export const RESERVED_PREFILL_PARAMS = new Set(['debug', 'preview', 'embed']);

const PREFILLABLE_TYPES = new Set<BlockType>([
  'text',
  'textarea',
  'email',
  'date',
  'select',
  'number',
  'rating',
  'checkbox',
  'hidden',
]);

function coerceBlockValue(
  block: Block,
  raw: string
): { ok: true; value: unknown } | { ok: false } {
  switch (block.type) {
    case 'text':
    case 'textarea':
    case 'hidden': {
      if (raw === '') return { ok: false };
      return { ok: true, value: raw };
    }
    case 'email':
    case 'date': {
      const trimmed = raw.trim();
      if (!trimmed) return { ok: false };
      return { ok: true, value: trimmed };
    }
    case 'select': {
      const trimmed = raw.trim();
      if (!trimmed) return { ok: false };
      const options = normalizeOptions(block.options);
      if (options.length === 0) {
        return { ok: true, value: trimmed };
      }
      const exact = options.find((opt) => opt.value === trimmed);
      if (exact) {
        return { ok: true, value: exact.value };
      }
      const lower = trimmed.toLowerCase();
      const matched = options.find(
        (opt) =>
          opt.value.toLowerCase() === lower || opt.label.toLowerCase() === lower
      );
      if (matched) {
        return { ok: true, value: matched.value };
      }
      return { ok: false };
    }
    case 'number': {
      const trimmed = raw.trim();
      if (!trimmed) return { ok: false };
      const num = Number(trimmed);
      if (!Number.isFinite(num)) return { ok: false };
      return { ok: true, value: num };
    }
    case 'rating': {
      const trimmed = raw.trim();
      if (!trimmed) return { ok: false };
      const num = Number(trimmed);
      if (!Number.isFinite(num)) return { ok: false };
      const rounded = Math.round(num);
      if (rounded < 1 || rounded > 5) return { ok: false };
      return { ok: true, value: rounded };
    }
    case 'checkbox': {
      const lower = raw.trim().toLowerCase();
      if (lower === 'true' || lower === '1' || lower === 'yes') {
        return { ok: true, value: true };
      }
      if (lower === 'false' || lower === '0' || lower === 'no') {
        return { ok: true, value: false };
      }
      return { ok: false };
    }
    default:
      return { ok: false };
  }
}

function isUnsetValue(value: unknown): boolean {
  return value === undefined || value === null || value === '';
}

function extractFirstParam(
  entry: string | string[] | undefined
): string | undefined {
  if (typeof entry === 'string') {
    return entry;
  }
  if (Array.isArray(entry)) {
    return entry.find((item): item is string => typeof item === 'string');
  }
  return undefined;
}

export function applyUrlPrefill(
  blocks: Block[],
  baseValues: Record<string, unknown>,
  params: Record<string, string | string[] | undefined>
): { values: Record<string, unknown>; prefilledKeys: string[] } {
  const values: Record<string, unknown> = { ...baseValues };
  const prefilledKeys: string[] = [];
  const seenPrefilled = new Set<string>();

  // 1. Seed defaultValue on hidden & input blocks when not already set
  for (const block of blocks) {
    if (!block.key || !PREFILLABLE_TYPES.has(block.type)) {
      continue;
    }
    if (
      block.defaultValue !== undefined &&
      block.defaultValue !== '' &&
      isUnsetValue(values[block.key])
    ) {
      const coerced = coerceBlockValue(block, block.defaultValue);
      if (coerced.ok) {
        values[block.key] = coerced.value;
      }
    }
  }

  // 2. Apply matching URL query parameters
  for (const block of blocks) {
    if (!block.key || !PREFILLABLE_TYPES.has(block.type)) {
      continue;
    }
    if (RESERVED_PREFILL_PARAMS.has(block.key)) {
      continue;
    }
    if (!Object.prototype.hasOwnProperty.call(params, block.key)) {
      continue;
    }

    const raw = extractFirstParam(params[block.key]);
    if (raw === undefined) {
      continue;
    }

    const coerced = coerceBlockValue(block, raw);
    if (coerced.ok) {
      values[block.key] = coerced.value;
      if (!seenPrefilled.has(block.key)) {
        seenPrefilled.add(block.key);
        prefilledKeys.push(block.key);
      }
    }
  }

  return { values, prefilledKeys };
}
