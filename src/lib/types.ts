import { z } from 'zod';

export const BLOCK_TYPES = [
  'heading',
  'paragraph',
  'divider',
  'page_break',
  'section',
  'callout',
  'markdown',
  'image',
  'embed',
  'text',
  'textarea',
  'number',
  'email',
  'select',
  'combobox',
  'radio',
  'multiselect',
  'checkbox',
  'date',
  'rating',
  'scale',
  'slider',
  'file',
  'signature',
  'repeater',
  'computed',
  'payment',
  'hidden',
] as const;

export type BlockType = (typeof BLOCK_TYPES)[number];

export type PaymentProviderName = 'mollie' | 'stripe';

export type PaymentStatus =
  | 'pending'
  | 'paid'
  | 'failed'
  | 'refunded'
  | 'expired'
  | 'canceled';

export interface PaymentReservation {
  kvKey: string;
  quantity: number;
  released?: boolean;
}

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
  { id: 'vermilion', label: 'Vermilion', value: '#E04826' },
  { id: 'blue', label: 'Ocean Blue', value: '#0070D7' },
  { id: 'forest', label: 'Forest', value: '#0F766E' },
  { id: 'berry', label: 'Berry', value: '#BE185D' },
  { id: 'indigo', label: 'Indigo', value: '#4F46E5' },
] as const;

export type AccentPreset = (typeof ACCENT_PRESETS)[number];

export const DEFAULT_ACCENT_COLOR = '#191919';
export const DEFAULT_SUBMIT_LABEL = 'Submit';

export type FormLayout = 'doc' | 'split' | 'focused';
export type FormFont = 'sans' | 'serif' | 'mono';
export type FormColorMode = 'light' | 'dark';

export interface FormTheme {
  cover?: string;
  icon?: string;
  accentColor?: string;
  submitLabel?: string;
  layout?: FormLayout;
  font?: FormFont;
  colorMode?: FormColorMode;
  hideBranding?: boolean;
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
  if (value.startsWith('/api/uploads/asset?')) return true;
  if (/^https?:\/\//i.test(value)) return true;
  return /^data:image\/(png|jpeg|jpg|webp|gif|avif);base64,/i.test(value);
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

export type CalloutTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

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
  // Layout/row
  rowId?: string;
  // Adornments
  prefix?: string;
  suffix?: string;
  // Choice/Scale/Slider
  allowOther?: boolean;
  min?: number;
  max?: number;
  step?: number;
  minLabel?: string;
  maxLabel?: string;
  // Combobox
  actionName?: string;
  debounceMs?: number;
  // Callout
  calloutTone?: CalloutTone;
  calloutIcon?: string;
  // Section
  collapsible?: boolean;
  defaultCollapsed?: boolean;
  // File
  accept?: string;
  maxFileSizeMb?: number;
  // Media (image/embed)
  mediaUrl?: string;
  embedHeight?: number;
  // Payment
  paymentProvider?: PaymentProviderName;
  currency?: string;
  amountExpression?: string;
  paymentDescription?: string;
  reserveKvKey?: string;
  reserveQuantityKey?: string;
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

export type EmailProviderName = 'auto' | 'smtp' | 'resend' | 'postmark';
export type EmailDeliveryKind = 'owner_notification' | 'respondent_receipt';

export interface EmailRuleConfig {
  enabled: boolean;
  to: string;
  subject: string;
  body: string;
  replyTo?: string;
  attachPdfReceipt?: boolean;
}

export interface FormEmailConfig {
  provider?: EmailProviderName;
  from?: string;
  ownerNotification?: EmailRuleConfig;
  respondentReceipt?: EmailRuleConfig;
}

export interface EmailDeliveryRecord {
  id: string;
  formId: string;
  submissionId: string | null;
  kind: EmailDeliveryKind;
  provider: string;
  to: string;
  subject: string;
  bodyText: string;
  ok: boolean;
  statusCode: number | null;
  providerMessageId: string | null;
  error: string | null;
  attempts: number;
  createdAt: string;
}

export interface ScriptRevision {
  id: string;
  formId: string;
  clientScript: string;
  serverScript: string;
  note: string;
  createdAt: string;
}

export interface PublicAuthUser {
  sub: string;
  name?: string | null;
  email?: string | null;
  picture?: string | null;
}

export type WorkspaceRole = 'admin' | 'developer' | 'editor';

export type WorkspacePlan = 'free' | 'pro' | 'team';

export type SubscriptionStatus =
  | 'active'
  | 'trialing'
  | 'past_due'
  | 'canceled'
  | 'incomplete'
  | 'unpaid';

export interface WorkspaceRecord {
  id: string;
  name: string;
  slug: string;
  ownerId: string;
  role: WorkspaceRole;
  memberCount?: number;
  plan?: WorkspacePlan;
  subscriptionStatus?: SubscriptionStatus | null;
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
  billingCurrentPeriodEnd?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceBillingSnapshot {
  workspaceId: string;
  workspaceName: string;
  canManage: boolean;
  multiTenant: boolean;
  billingConfigured: boolean;
  plan: WorkspacePlan;
  effectivePlan: WorkspacePlan;
  subscriptionStatus: SubscriptionStatus | null;
  hasCustomer: boolean;
  hasSubscription: boolean;
  currentPeriodEnd: string | null;
  entitlements: {
    monthlySubmissionsLimit: number | null;
    hideBranding: boolean;
    payments: boolean;
    emails: boolean;
    publishAndAnalytics: boolean;
    teamRbac: boolean;
    maxWorkspaces: number | null;
  };
  usage: {
    submissionsThisMonth: number;
    formsCount: number;
    membersCount: number;
  };
  hostEmailConfigured: boolean;
}

export interface WorkspacePaymentKeyStatus {
  workspaceId: string;
  workspaceName: string;
  canManage: boolean;
  multiTenant: boolean;
  envFallback: {
    mollie: boolean;
    stripe: boolean;
  };
  mollie: {
    configured: boolean;
    mode: 'live' | 'test' | 'unknown' | null;
    hint: string | null;
  };
  stripe: {
    configured: boolean;
    mode: 'live' | 'test' | 'unknown' | null;
    hint: string | null;
    webhookConfigured: boolean;
    webhookHint: string | null;
  };
}

export interface WorkspaceMemberRecord {
  id: string;
  workspaceId: string;
  userId: string | null;
  email: string;
  role: WorkspaceRole;
  inviteToken?: string | null;
  createdAt: string;
}

export interface PublishedFormSnapshot {
  title: string;
  description: string;
  blocks: Block[];
  clientScript: string;
  serverScript: string;
  theme: FormTheme;
  fixtures?: ScriptFixture[];
  emailConfig?: FormEmailConfig;
  publishedAt: string;
}

export interface ApiTokenRecord {
  id: string;
  userId: string;
  name: string;
  prefix: string;
  lastUsedAt: string | null;
  createdAt: string;
}

export type AnalyticsEventType = 'view' | 'start' | 'step' | 'submit';

export interface PartialSubmissionRecord {
  id: string;
  formId: string;
  sessionId: string;
  stepIndex: number;
  values: Record<string, unknown>;
  updatedAt: string;
  createdAt: string;
}

export interface FormAnalyticsStepStat {
  stepIndex: number;
  views: number;
  dropOffRate: number;
}

export interface FormAnalyticsSummary {
  views: number;
  starts: number;
  submissions: number;
  startRate: number;
  completionRate: number;
  steps: FormAnalyticsStepStat[];
  partialCount: number;
}

export interface FormRecord {
  id: string;
  ownerId?: string | null;
  workspaceId?: string | null;
  slug: string;
  title: string;
  description: string;
  blocks: Block[];
  clientScript: string;
  serverScript: string;
  theme: FormTheme;
  fixtures?: ScriptFixture[];
  scriptConfig?: ScriptConfig;
  emailConfig?: FormEmailConfig;
  publishedSnapshot?: PublishedFormSnapshot | null;
  publishedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export type Form = FormRecord;

export interface FormWithCount extends FormRecord {
  submissionCount: number;
  role?: WorkspaceRole;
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
  paymentStatus?: PaymentStatus | null;
  paymentProvider?: PaymentProviderName | null;
  paymentExternalId?: string | null;
  paymentAmountCents?: number | null;
  paymentCurrency?: string | null;
  paymentCheckoutUrl?: string | null;
  paymentReservation?: PaymentReservation | null;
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

export type ClientUiCommand =
  | { type: 'focus' | 'scrollTo'; key: string }
  | { type: 'goToPage'; page: number };

export interface CallActionOptions {
  debounceMs?: number;
  cacheTtlMs?: number;
}

export interface WebhookDeliveryRecord {
  id: string;
  formId: string;
  submissionId: string | null;
  url: string;
  payload: Record<string, unknown>;
  signature: string;
  statusCode: number | null;
  ok: boolean;
  attempts: number;
  durationMs: number;
  responsePreview: string | null;
  error: string | null;
  createdAt: string;
}

export interface KvChangeLog {
  op: 'set' | 'incr' | 'delete';
  key: string;
  value?: unknown;
}

export interface KvEntry {
  key: string;
  value: unknown;
  updatedAt: string;
}

export interface BeforeLoadResult {
  ok: boolean;
  initialValues?: Record<string, unknown>;
  optionsOverrides?: Record<string, SelectOption[]>;
  fieldOverrides?: Record<string, FieldUiOverride>;
  meta?: Record<string, unknown>;
  logs: ScriptLogEntry[];
  outboundRequests: OutboundRequestLog[];
  kvChanges?: KvChangeLog[];
  durationMs: number;
  error?: string;
}

export interface ClientHookResult {
  values: Record<string, unknown>;
  errors: Record<string, string | null>;
  optionsOverrides: Record<string, SelectOption[]>;
  fieldOverrides: Record<string, FieldUiOverride>;
  toasts: ScriptToast[];
  uiCommands?: ClientUiCommand[];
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
  kvChanges?: KvChangeLog[];
  webhookDeliveries?: WebhookDeliveryRecord[];
  durationMs: number;
  error?: string;
}

export interface ServerActionResult {
  ok: boolean;
  action: string;
  data: unknown;
  logs: ScriptLogEntry[];
  outboundRequests: OutboundRequestLog[];
  kvChanges?: KvChangeLog[];
  webhookDeliveries?: WebhookDeliveryRecord[];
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
      message: 'Cover must be a preset token, http(s) URL, or raster image data URL',
    })
    .optional(),
  icon: z.string().max(32).optional(),
  accentColor: z
    .string()
    .max(32)
    .regex(/^#[0-9a-fA-F]{3,8}$/, 'Accent color must be a valid hex color')
    .optional(),
  submitLabel: z.string().max(80).optional(),
  layout: z.enum(['doc', 'split', 'focused']).optional(),
  font: z.enum(['sans', 'serif', 'mono']).optional(),
  colorMode: z.enum(['light', 'dark']).optional(),
  hideBranding: z.boolean().optional(),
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
    rowId: z.string().max(120).optional(),
    prefix: z.string().max(32).optional(),
    suffix: z.string().max(32).optional(),
    allowOther: z.boolean().optional(),
    min: z.number().optional(),
    max: z.number().optional(),
    step: z.number().positive().optional(),
    minLabel: z.string().max(80).optional(),
    maxLabel: z.string().max(80).optional(),
    actionName: z.string().max(120).optional(),
    debounceMs: z.number().min(0).max(10_000).optional(),
    calloutTone: z.enum(['neutral', 'info', 'success', 'warning', 'danger']).optional(),
    calloutIcon: z.string().max(32).optional(),
    collapsible: z.boolean().optional(),
    defaultCollapsed: z.boolean().optional(),
    accept: z.string().max(255).optional(),
    maxFileSizeMb: z.number().positive().max(100).optional(),
    mediaUrl: z.string().max(200_000).optional(),
    embedHeight: z.number().int().min(80).max(2000).optional(),
    paymentProvider: z.enum(['mollie', 'stripe']).optional(),
    currency: z.string().trim().min(3).max(3).optional(),
    amountExpression: z.string().max(500).optional(),
    paymentDescription: z.string().max(200).optional(),
    reserveKvKey: z.string().max(120).optional(),
    reserveQuantityKey: z.string().max(120).optional(),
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

export const scriptConfigUpdateSchema = z.object({
  allowedDomains: z.array(z.string().trim().min(1).max(255)).default([]),
  secrets: z.record(z.string(), z.string()).optional(),
});

export const emailRuleConfigSchema: z.ZodType<EmailRuleConfig> = z.object({
  enabled: z.boolean().default(false),
  to: z.string().max(500).default(''),
  subject: z.string().max(300).default(''),
  body: z.string().max(20_000).default(''),
  replyTo: z.string().max(300).optional(),
  attachPdfReceipt: z.boolean().optional(),
});

export const formEmailConfigSchema: z.ZodType<FormEmailConfig> = z.object({
  provider: z.enum(['auto', 'smtp', 'resend', 'postmark']).optional(),
  from: z.string().max(300).optional(),
  ownerNotification: emailRuleConfigSchema.optional(),
  respondentReceipt: emailRuleConfigSchema.optional(),
});

const MAX_TOTAL_BLOCKS = 500;
const MAX_BLOCK_DEPTH = 6;
const MAX_SCRIPT_LENGTH = 200_000;

function checkBlocksDepthAndCount(blocks: Block[]): boolean {
  let count = 0;
  const walk = (list: Block[], depth: number): boolean => {
    if (depth > MAX_BLOCK_DEPTH) return false;
    for (const block of list) {
      count += 1;
      if (count > MAX_TOTAL_BLOCKS) return false;
      if (Array.isArray(block.children) && block.children.length > 0) {
        if (!walk(block.children, depth + 1)) return false;
      }
    }
    return true;
  };
  return walk(blocks, 1);
}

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
  blocks: z
    .array(blockSchema)
    .refine(checkBlocksDepthAndCount, {
      message: `Blocks must not exceed ${MAX_TOTAL_BLOCKS} total blocks or ${MAX_BLOCK_DEPTH} nesting levels`,
    })
    .optional()
    .default([]),
  clientScript: z.string().max(MAX_SCRIPT_LENGTH).optional().default(''),
  serverScript: z.string().max(MAX_SCRIPT_LENGTH).optional().default(''),
  theme: formThemeSchema.optional(),
  fixtures: z.array(scriptFixtureSchema).optional(),
  scriptConfig: scriptConfigSchema.optional(),
  emailConfig: formEmailConfigSchema.optional(),
  workspaceId: z.string().min(1).max(120).nullable().optional(),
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
  blocks: z
    .array(blockSchema)
    .refine(checkBlocksDepthAndCount, {
      message: `Blocks must not exceed ${MAX_TOTAL_BLOCKS} total blocks or ${MAX_BLOCK_DEPTH} nesting levels`,
    })
    .optional(),
  clientScript: z.string().max(MAX_SCRIPT_LENGTH).optional(),
  serverScript: z.string().max(MAX_SCRIPT_LENGTH).optional(),
  theme: formThemeSchema.optional(),
  fixtures: z.array(scriptFixtureSchema).optional(),
  scriptConfig: scriptConfigUpdateSchema.optional(),
  emailConfig: formEmailConfigSchema.optional(),
  workspaceId: z.string().min(1).max(120).nullable().optional(),
});

export type FormUpdateInput = z.infer<typeof formUpdateSchema>;

export const formJsonScriptConfigSchema = z.object({
  allowedDomains: z.array(z.string().trim().min(1).max(255)).default([]),
});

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
  analyticsSessionId: z.string().trim().max(120).optional(),
  staging: z.boolean().optional(),
});

export type SubmissionInput = z.infer<typeof submissionInputSchema>;
