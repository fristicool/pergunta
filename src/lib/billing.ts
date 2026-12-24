import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { detectPaymentKeyMode, isMultiTenantMode } from '@/lib/payments';
import type { SubscriptionStatus, WorkspacePlan } from '@/lib/types';

export interface PlanDefinition {
  id: WorkspacePlan;
  name: string;
  priceEurMonthly: number;
  monthlySubmissionsLimit: number;
  hideBranding: boolean;
  payments: boolean;
  emails: boolean;
  publishAndAnalytics: boolean;
  teamRbac: boolean;
  maxWorkspaces: number | null;
}

export const PLAN_CATALOG: Record<WorkspacePlan, PlanDefinition> = {
  free: {
    id: 'free',
    name: 'Free',
    priceEurMonthly: 0,
    monthlySubmissionsLimit: 250,
    hideBranding: false,
    payments: false,
    emails: false,
    publishAndAnalytics: false,
    teamRbac: false,
    maxWorkspaces: 1,
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    priceEurMonthly: 29,
    monthlySubmissionsLimit: 5000,
    hideBranding: true,
    payments: true,
    emails: true,
    publishAndAnalytics: true,
    teamRbac: false,
    maxWorkspaces: 3,
  },
  team: {
    id: 'team',
    name: 'Team',
    priceEurMonthly: 79,
    monthlySubmissionsLimit: 25000,
    hideBranding: true,
    payments: true,
    emails: true,
    publishAndAnalytics: true,
    teamRbac: true,
    maxWorkspaces: null,
  },
};

export interface WorkspaceEntitlements {
  plan: WorkspacePlan;
  effectivePlan: WorkspacePlan;
  multiTenant: boolean;
  monthlySubmissionsLimit: number | null;
  hideBranding: boolean;
  payments: boolean;
  emails: boolean;
  publishAndAnalytics: boolean;
  teamRbac: boolean;
  maxWorkspaces: number | null;
}

const ACTIVE_SUBSCRIPTION_STATUSES = new Set<SubscriptionStatus>([
  'active',
  'trialing',
  'past_due',
]);

export function normalizeWorkspacePlan(raw?: string | null): WorkspacePlan {
  if (raw === 'pro' || raw === 'team' || raw === 'free') {
    return raw;
  }
  return 'free';
}

export function normalizeSubscriptionStatus(
  raw?: string | null
): SubscriptionStatus | null {
  switch (raw) {
    case 'active':
    case 'trialing':
    case 'past_due':
    case 'canceled':
    case 'incomplete':
    case 'unpaid':
      return raw;
    default:
      return null;
  }
}

export function resolveEffectivePlan(
  input: {
    plan?: string | null;
    subscriptionStatus?: string | null;
  },
  options?: { multiTenant?: boolean }
): WorkspacePlan {
  const multiTenant = options?.multiTenant ?? isMultiTenantMode();
  if (!multiTenant) {
    return 'team';
  }
  const plan = normalizeWorkspacePlan(input.plan);
  if (plan === 'free') {
    return 'free';
  }
  const status = normalizeSubscriptionStatus(input.subscriptionStatus);
  // Allow paid plans assigned directly (e.g. manual enterprise override) when status is null or active/trialing/past_due
  if (status === null || ACTIVE_SUBSCRIPTION_STATUSES.has(status)) {
    return plan;
  }
  return 'free';
}

export function getWorkspaceEntitlementsFromRow(
  input: {
    plan?: string | null;
    subscriptionStatus?: string | null;
  },
  options?: { multiTenant?: boolean }
): WorkspaceEntitlements {
  const multiTenant = options?.multiTenant ?? isMultiTenantMode();
  const plan = normalizeWorkspacePlan(input.plan);
  const effectivePlan = resolveEffectivePlan(input, { multiTenant });

  if (!multiTenant) {
    return {
      plan,
      effectivePlan: 'team',
      multiTenant: false,
      monthlySubmissionsLimit: null,
      hideBranding: true,
      payments: true,
      emails: true,
      publishAndAnalytics: true,
      teamRbac: true,
      maxWorkspaces: null,
    };
  }

  const def = PLAN_CATALOG[effectivePlan];
  return {
    plan,
    effectivePlan,
    multiTenant: true,
    monthlySubmissionsLimit: def.monthlySubmissionsLimit,
    hideBranding: def.hideBranding,
    payments: def.payments,
    emails: def.emails,
    publishAndAnalytics: def.publishAndAnalytics,
    teamRbac: def.teamRbac,
    maxWorkspaces: def.maxWorkspaces,
  };
}

export function canUsePaymentKeyOnPlan(
  entitlements: Pick<WorkspaceEntitlements, 'multiTenant' | 'payments'>,
  apiKey: string
): boolean {
  if (!entitlements.multiTenant || entitlements.payments) {
    return true;
  }
  return detectPaymentKeyMode(apiKey) === 'test';
}

export function planFeatureBlockedResponse(input: {
  message: string;
  code?: 'PLAN_LIMIT_REACHED' | 'PLAN_FEATURE_LOCKED';
  currentPlan: WorkspacePlan;
  requiredPlan: WorkspacePlan;
}) {
  return NextResponse.json(
    {
      error: input.message,
      code: input.code ?? 'PLAN_FEATURE_LOCKED',
      currentPlan: input.currentPlan,
      requiredPlan: input.requiredPlan,
      upgradeUrl: `/dashboard?view=billing&plan=${input.requiredPlan}`,
    },
    { status: 402 }
  );
}

// ---------------------------------------------------------------------------
// Pergunta Cloud Stripe Billing (separate from tenant form payment keys)
// ---------------------------------------------------------------------------

export function getBillingStripeSecretKey(): string {
  return process.env.STRIPE_BILLING_SECRET_KEY?.trim() || '';
}

export function getBillingStripeWebhookSecret(): string {
  return process.env.STRIPE_BILLING_WEBHOOK_SECRET?.trim() || '';
}

export function getBillingPriceId(plan: 'pro' | 'team'): string {
  if (plan === 'pro') {
    return process.env.STRIPE_PRICE_PRO_MONTHLY?.trim() || '';
  }
  return process.env.STRIPE_PRICE_TEAM_MONTHLY?.trim() || '';
}

export function resolvePlanFromPriceId(
  priceId?: string | null
): WorkspacePlan | null {
  const trimmed = priceId?.trim();
  if (!trimmed) return null;
  const proId = getBillingPriceId('pro');
  const teamId = getBillingPriceId('team');
  if (teamId && trimmed === teamId) return 'team';
  if (proId && trimmed === proId) return 'pro';
  return null;
}

export function isBillingConfigured(): boolean {
  return Boolean(
    getBillingStripeSecretKey() &&
      getBillingPriceId('pro') &&
      getBillingPriceId('team')
  );
}

export function getMissingBillingEnvVars(): string[] {
  const missing: string[] = [];
  if (!getBillingStripeSecretKey()) missing.push('STRIPE_BILLING_SECRET_KEY');
  if (!getBillingStripeWebhookSecret())
    missing.push('STRIPE_BILLING_WEBHOOK_SECRET');
  if (!getBillingPriceId('pro')) missing.push('STRIPE_PRICE_PRO_MONTHLY');
  if (!getBillingPriceId('team')) missing.push('STRIPE_PRICE_TEAM_MONTHLY');
  return missing;
}

export function resolveAppBaseUrl(request?: Request): string {
  const configured = process.env.APP_BASE_URL?.trim().replace(/\/+$/, '');
  if (configured) return configured;
  if (request) {
    try {
      return new URL(request.url).origin;
    } catch {
      // fall through
    }
  }
  return 'http://localhost:3000';
}

interface StripeApiErrorBody {
  error?: { message?: string };
}

export async function createBillingCheckoutSession(input: {
  workspaceId: string;
  workspaceName: string;
  plan: 'pro' | 'team';
  customerId?: string | null;
  customerEmail?: string | null;
  successUrl: string;
  cancelUrl: string;
  fetchImpl?: typeof fetch;
}): Promise<{ sessionId: string; url: string }> {
  const apiKey = getBillingStripeSecretKey();
  if (!apiKey) {
    throw new Error('STRIPE_BILLING_SECRET_KEY is not configured');
  }
  const priceId = getBillingPriceId(input.plan);
  if (!priceId) {
    throw new Error(
      `STRIPE_PRICE_${input.plan.toUpperCase()}_MONTHLY is not configured`
    );
  }

  const body = new URLSearchParams();
  body.set('mode', 'subscription');
  body.set('line_items[0][price]', priceId);
  body.set('line_items[0][quantity]', '1');
  body.set('success_url', input.successUrl);
  body.set('cancel_url', input.cancelUrl);
  body.set('allow_promotion_codes', 'true');
  body.set('client_reference_id', input.workspaceId);
  body.set('metadata[workspaceId]', input.workspaceId);
  body.set('metadata[workspaceName]', input.workspaceName.slice(0, 120));
  body.set('metadata[plan]', input.plan);
  body.set('subscription_data[metadata][workspaceId]', input.workspaceId);
  body.set('subscription_data[metadata][plan]', input.plan);

  if (input.customerId?.trim()) {
    body.set('customer', input.customerId.trim());
  } else if (input.customerEmail?.trim()) {
    body.set('customer_email', input.customerEmail.trim());
  }

  if (
    process.env.STRIPE_BILLING_AUTOMATIC_TAX?.trim().toLowerCase() === 'true'
  ) {
    body.set('automatic_tax[enabled]', 'true');
    body.set('billing_address_collection', 'required');
    body.set('tax_id_collection[enabled]', 'true');
  }

  const fetchFn = input.fetchImpl ?? globalThis.fetch;
  const res = await fetchFn('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
    signal: AbortSignal.timeout(15_000),
  });

  const data = (await res.json().catch(() => ({}))) as {
    id?: string;
    url?: string;
  } & StripeApiErrorBody;
  if (!res.ok) {
    throw new Error(
      data.error?.message || `Stripe Checkout API error (HTTP ${res.status})`
    );
  }
  if (!data.id?.trim() || !data.url?.trim()) {
    throw new Error('Stripe response missing checkout session id or URL');
  }

  return { sessionId: data.id.trim(), url: data.url.trim() };
}

export async function createBillingPortalSession(input: {
  customerId: string;
  returnUrl: string;
  fetchImpl?: typeof fetch;
}): Promise<{ url: string }> {
  const apiKey = getBillingStripeSecretKey();
  if (!apiKey) {
    throw new Error('STRIPE_BILLING_SECRET_KEY is not configured');
  }

  const body = new URLSearchParams();
  body.set('customer', input.customerId.trim());
  body.set('return_url', input.returnUrl);

  const fetchFn = input.fetchImpl ?? globalThis.fetch;
  const res = await fetchFn(
    'https://api.stripe.com/v1/billing_portal/sessions',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
      signal: AbortSignal.timeout(15_000),
    }
  );

  const data = (await res.json().catch(() => ({}))) as {
    url?: string;
  } & StripeApiErrorBody;
  if (!res.ok) {
    throw new Error(
      data.error?.message ||
        `Stripe Billing Portal API error (HTTP ${res.status})`
    );
  }
  if (!data.url?.trim()) {
    throw new Error('Stripe response missing billing portal URL');
  }

  return { url: data.url.trim() };
}

export interface StripeBillingEventObject {
  id?: string;
  customer?: string | { id?: string };
  subscription?: string | { id?: string };
  client_reference_id?: string;
  status?: string;
  payment_status?: string;
  current_period_end?: number;
  metadata?: Record<string, string>;
  lines?: {
    data?: Array<{
      period?: {
        end?: number;
      };
    }>;
  };
  items?: {
    data?: Array<{
      price?: {
        id?: string;
      };
      current_period_end?: number;
    }>;
  };
}

export interface StripeBillingWebhookEvent {
  id?: string;
  type?: string;
  data?: {
    object?: StripeBillingEventObject;
  };
}

const STRIPE_SIGNATURE_TOLERANCE_SECONDS = 300;

function parseStripeSignature(header: string): {
  timestamp: string;
  signatures: string[];
} | null {
  let timestamp = '';
  const signatures: string[] = [];
  for (const part of header.split(',')) {
    const [rawKey, ...rest] = part.trim().split('=');
    const key = rawKey?.trim();
    const val = rest.join('=').trim();
    if (key === 't' && val) timestamp = val;
    else if (key === 'v1' && val) signatures.push(val);
  }
  if (!timestamp || signatures.length === 0) return null;
  return { timestamp, signatures };
}

function safeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

export function verifyStripeBillingWebhook(input: {
  rawBody: string;
  signatureHeader: string;
  webhookSecret?: string;
}):
  | { ok: true; event: StripeBillingWebhookEvent }
  | { ok: false; error: string } {
  const secret = (
    input.webhookSecret ?? getBillingStripeWebhookSecret()
  ).trim();
  if (!secret) {
    return { ok: false, error: 'STRIPE_BILLING_WEBHOOK_SECRET not configured' };
  }
  const parsedSig = parseStripeSignature(input.signatureHeader);
  if (!parsedSig) {
    return { ok: false, error: 'Missing or invalid Stripe-Signature header' };
  }
  const tsNum = Number(parsedSig.timestamp);
  const nowSec = Math.floor(Date.now() / 1000);
  if (
    !Number.isFinite(tsNum) ||
    Math.abs(nowSec - tsNum) > STRIPE_SIGNATURE_TOLERANCE_SECONDS
  ) {
    return { ok: false, error: 'Stripe webhook timestamp out of tolerance' };
  }

  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${parsedSig.timestamp}.${input.rawBody}`, 'utf8')
    .digest('hex');

  if (!parsedSig.signatures.some((sig) => safeHexEqual(expected, sig))) {
    return { ok: false, error: 'Invalid Stripe webhook signature' };
  }

  try {
    const event = JSON.parse(input.rawBody) as StripeBillingWebhookEvent;
    return { ok: true, event };
  } catch {
    return { ok: false, error: 'Invalid JSON in Stripe webhook body' };
  }
}

export function extractStripeId(
  value?: string | { id?: string } | null
): string | null {
  if (!value) return null;
  if (typeof value === 'string') return value.trim() || null;
  if (typeof value.id === 'string') return value.id.trim() || null;
  return null;
}

export function epochToIsoString(epochSec?: number | null): string | null {
  if (typeof epochSec !== 'number' || !Number.isFinite(epochSec) || epochSec <= 0) {
    return null;
  }
  return new Date(epochSec * 1000).toISOString();
}
