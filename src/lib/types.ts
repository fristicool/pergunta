import { z } from 'zod';

export const BLOCK_TYPES = [
  'heading',
  'paragraph',
  'text',
  'number',
  'email',
  'select',
  'checkbox',
  'repeater',
  'computed',
] as const;

export type BlockType = (typeof BLOCK_TYPES)[number];

export type SelectOption = string | { label: string; value: string };

export interface NormalizedSelectOption {
  label: string;
  value: string;
}

export function normalizeOptions(
  options?: SelectOption[]
): NormalizedSelectOption[] {
  if (!options || !Array.isArray(options)) {
    return [];
  }
  return options.map((opt) =>
    typeof opt === 'string'
      ? { label: opt, value: opt }
      : { label: opt.label, value: opt.value }
  );
}

export interface Block {
  id: string;
  key: string;
  type: BlockType;
  label: string;
  placeholder?: string;
  required?: boolean;
  options?: SelectOption[];
  visibleIf?: string;
  expression?: string;
  children?: Block[];
}

export interface FormRecord {
  id: string;
  slug: string;
  title: string;
  description: string;
  blocks: Block[];
  clientScript: string;
  serverScript: string;
  createdAt: string;
  updatedAt: string;
}

export type Form = FormRecord;

export interface FormWithCount extends FormRecord {
  submissionCount: number;
}

export interface FormMeta {
  id: string;
  slug: string;
  title: string;
  description: string;
}

export interface SubmissionRecord {
  id: string;
  formId: string;
  values: Record<string, unknown>;
  serverOutput: Record<string, unknown> | null;
  createdAt: string;
}

export type Submission = SubmissionRecord;

export interface ScriptLogEntry {
  level: 'log' | 'warn' | 'error';
  args: unknown[];
  timestamp: number;
  hook?: string;
  durationMs?: number;
}

export interface ClientHookResult {
  values: Record<string, unknown>;
  errors: Record<string, string | null>;
  optionsOverrides: Record<string, SelectOption[]>;
  logs: ScriptLogEntry[];
  durationMs: number;
  blocked?: boolean;
  error?: string;
}

export interface ServerScriptResult {
  ok: boolean;
  output: Record<string, unknown> | null;
  logs: ScriptLogEntry[];
  durationMs: number;
  error?: string;
}

export const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function slugify(input: string): string {
  const base = input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return base || 'untitled-form';
}

export const blockTypeSchema = z.enum(BLOCK_TYPES);

export const selectOptionSchema: z.ZodType<SelectOption> = z.union([
  z.string(),
  z.object({
    label: z.string(),
    value: z.string(),
  }),
]);

export const blockSchema: z.ZodType<Block> = z.lazy(() =>
  z.object({
    id: z.string().min(1, 'Block id is required'),
    key: z.string(),
    type: blockTypeSchema,
    label: z.string(),
    placeholder: z.string().optional(),
    required: z.boolean().optional(),
    options: z.array(selectOptionSchema).optional(),
    visibleIf: z.string().optional(),
    expression: z.string().optional(),
    children: z.array(blockSchema).optional(),
  })
);

export const formInputSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(200),
  slug: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .regex(SLUG_REGEX, 'Slug must be lowercase letters, numbers, and hyphens')
    .optional(),
  description: z.string().max(2000).optional().default(''),
  blocks: z.array(blockSchema).optional().default([]),
  clientScript: z.string().optional().default(''),
  serverScript: z.string().optional().default(''),
});

export type FormInput = z.infer<typeof formInputSchema>;

export const formUpdateSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(200).optional(),
  slug: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .regex(SLUG_REGEX, 'Slug must be lowercase letters, numbers, and hyphens')
    .optional(),
  description: z.string().max(2000).optional(),
  blocks: z.array(blockSchema).optional(),
  clientScript: z.string().optional(),
  serverScript: z.string().optional(),
});

export type FormUpdateInput = z.infer<typeof formUpdateSchema>;

export const formJsonSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(200),
  slug: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .regex(SLUG_REGEX, 'Slug must be lowercase letters, numbers, and hyphens')
    .optional(),
  description: z.string().max(2000).optional().default(''),
  blocks: z.array(blockSchema),
  clientScript: z.string().optional(),
  serverScript: z.string().optional(),
});

export type FormJsonInput = z.infer<typeof formJsonSchema>;

export const submissionInputSchema = z.object({
  values: z.record(z.string(), z.unknown()),
});

export type SubmissionInput = z.infer<typeof submissionInputSchema>;
