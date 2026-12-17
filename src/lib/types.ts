import { z } from 'zod';

export const BLOCK_TYPES = [
  'heading',
  'paragraph',
  'divider',
  'text',
  'textarea',
  'number',
  'email',
  'select',
  'checkbox',
  'date',
  'rating',
  'repeater',
  'computed',
  'hidden',
] as const;

export type BlockType = (typeof BLOCK_TYPES)[number];

export const COVER_PRESETS = [
  {
    id: 'preset:sand',
    label: 'Warm Sand',
    background: 'linear-gradient(135deg, #f6f1e7 0%, #ebe2d2 55%, #e5d8c3 100%)',
  },
  {
    id: 'preset:mist',
    label: 'Cool Mist',
    background: 'linear-gradient(135deg, #f3f5f8 0%, #e4e9f0 55%, #d9e1ec 100%)',
  },
  {
    id: 'preset:rose',
    label: 'Soft Rose',
    background: 'linear-gradient(135deg, #faf0f3 0%, #f3dfe6 55%, #ecd0da 100%)',
  },
  {
    id: 'preset:sage',
    label: 'Quiet Sage',
    background: 'linear-gradient(135deg, #eef4f0 0%, #ddeae2 55%, #cfe0d5 100%)',
  },
  {
    id: 'preset:ink',
    label: 'Editorial Ink',
    background: 'linear-gradient(135deg, #272726 0%, #1d1d1c 55%, #141413 100%)',
  },
  {
    id: 'preset:sky',
    label: 'Pale Sky',
    background: 'linear-gradient(135deg, #eef5fc 0%, #dceaf9 55%, #cde0f5 100%)',
  },
] as const;

export type CoverPreset = (typeof COVER_PRESETS)[number];
export type CoverPresetId = CoverPreset['id'];

export const ACCENT_PRESETS = [
  { id: 'ink', label: 'Ink', value: '#191919' },
  { id: 'blue', label: 'Tally Blue', value: '#0070D7' },
  { id: 'forest', label: 'Forest', value: '#0F766E' },
  { id: 'berry', label: 'Berry', value: '#BE185D' },
  { id: 'indigo', label: 'Indigo', value: '#4F46E5' },
] as const;

export type AccentPreset = (typeof ACCENT_PRESETS)[number];

export const DEFAULT_ACCENT_COLOR = '#191919';
export const DEFAULT_SUBMIT_LABEL = 'Submit';

export interface FormTheme {
  cover?: string;
  icon?: string;
  accentColor?: string;
  submitLabel?: string;
}

const COVER_PRESET_MAP = new Map<string, CoverPreset>(
  COVER_PRESETS.map((preset) => [preset.id, preset])
);

export function resolveCoverPreset(cover?: string): CoverPreset | undefined {
  if (!cover) return undefined;
  return COVER_PRESET_MAP.get(cover);
}

export function isValidCoverValue(value: string): boolean {
  if (value === '') return true;
  if (COVER_PRESET_MAP.has(value)) return true;
  return /^(https?:\/\/|data:)/i.test(value);
}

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
  defaultValue?: string;
  required?: boolean;
  options?: SelectOption[];
  visibleIf?: string;
  expression?: string;
  children?: Block[];
}

export interface FieldUiOverride {
  hidden?: boolean;
  disabled?: boolean;
  required?: boolean;
  label?: string;
  hint?: string | null;
  loading?: boolean;
}

export type ScriptToastTone = 'info' | 'success' | 'warning' | 'error';

export interface ScriptToast {
  id: string;
  message: string;
  tone: ScriptToastTone;
}

export interface OutboundRequestLog {
  method: string;
  url: string;
  status?: number;
  ok: boolean;
  durationMs: number;
  error?: string;
  responsePreview?: string;
}

export interface ScriptFixture {
  id: string;
  name: string;
  values: Record<string, unknown>;
  expectBlocked?: boolean;
  expectErrorKeys?: string[];
  expectOutputKeys?: string[];
}

export interface ScriptConfig {
  allowedDomains: string[];
  secrets: Record<string, string>;
}

export interface ScriptRevision {
  id: string;
  formId: string;
  clientScript: string;
  serverScript: string;
  note: string;
  createdAt: string;
}

export interface FormRecord {
  id: string;
  slug: string;
  title: string;
  description: string;
  blocks: Block[];
  clientScript: string;
  serverScript: string;
  theme: FormTheme;
  fixtures?: ScriptFixture[];
  scriptConfig?: ScriptConfig;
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

export interface ActionCallLog {
  action: string;
  ok: boolean;
  durationMs: number;
  error?: string;
  outboundRequests?: OutboundRequestLog[];
}

export interface ClientHookResult {
  values: Record<string, unknown>;
  errors: Record<string, string | null>;
  optionsOverrides: Record<string, SelectOption[]>;
  fieldOverrides: Record<string, FieldUiOverride>;
  toasts: ScriptToast[];
  logs: ScriptLogEntry[];
  actionCalls?: ActionCallLog[];
  durationMs: number;
  blocked?: boolean;
  error?: string;
}

export interface ServerScriptResult {
  ok: boolean;
  output: Record<string, unknown> | null;
  logs: ScriptLogEntry[];
  outboundRequests?: OutboundRequestLog[];
  durationMs: number;
  error?: string;
}

export interface ServerActionResult {
  ok: boolean;
  action: string;
  data: unknown;
  logs: ScriptLogEntry[];
  outboundRequests: OutboundRequestLog[];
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

export const formThemeSchema: z.ZodType<FormTheme> = z.object({
  cover: z
    .string()
    .max(200_000)
    .refine(isValidCoverValue, {
      message: 'Cover must be a preset token or an http(s)/data URL',
    })
    .optional(),
  icon: z.string().max(32).optional(),
  accentColor: z.string().max(32).optional(),
  submitLabel: z.string().max(80).optional(),
});

export const blockSchema: z.ZodType<Block> = z.lazy(() =>
  z.object({
    id: z.string().min(1, 'Block id is required'),
    key: z.string(),
    type: blockTypeSchema,
    label: z.string(),
    placeholder: z.string().optional(),
    defaultValue: z.string().optional(),
    required: z.boolean().optional(),
    options: z.array(selectOptionSchema).optional(),
    visibleIf: z.string().optional(),
    expression: z.string().optional(),
    children: z.array(blockSchema).optional(),
  })
);

export const scriptFixtureSchema: z.ZodType<ScriptFixture> = z.object({
  id: z.string().min(1, 'Fixture id is required'),
  name: z.string().trim().min(1, 'Fixture name is required').max(120),
  values: z.record(z.string(), z.unknown()),
  expectBlocked: z.boolean().optional(),
  expectErrorKeys: z.array(z.string()).optional(),
  expectOutputKeys: z.array(z.string()).optional(),
});

export const scriptConfigSchema = z.object({
  allowedDomains: z.array(z.string().trim().min(1).max(255)).default([]),
  secrets: z.record(z.string(), z.string()).default({}),
});

export const formJsonScriptConfigSchema = z.object({
  allowedDomains: z.array(z.string().trim().min(1).max(255)).default([]),
});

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
  theme: formThemeSchema.optional(),
  fixtures: z.array(scriptFixtureSchema).optional(),
  scriptConfig: scriptConfigSchema.optional(),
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
  theme: formThemeSchema.optional(),
  fixtures: z.array(scriptFixtureSchema).optional(),
  scriptConfig: scriptConfigSchema.optional(),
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
  theme: formThemeSchema.optional(),
  fixtures: z.array(scriptFixtureSchema).optional(),
  scriptConfig: formJsonScriptConfigSchema.optional(),
});

export type FormJsonInput = z.infer<typeof formJsonSchema>;

export const submissionInputSchema = z.object({
  values: z.record(z.string(), z.unknown()),
});

export type SubmissionInput = z.infer<typeof submissionInputSchema>;
