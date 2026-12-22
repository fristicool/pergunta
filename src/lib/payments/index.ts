import type {
  PaymentProviderName,
  WorkspacePaymentKeyStatus,
} from '@/lib/types';
import { mollieProvider } from './mollie';
import { stripeProvider } from './stripe';
import type { PaymentProvider } from './types';

export type {
  CreateCheckoutInput,
  CreateCheckoutResult,
  PaymentProvider,
  VerifyWebhookInput,
  VerifyWebhookResult,
} from './types';
export { mollieProvider } from './mollie';
export { stripeProvider, signStripeWebhookPayload } from './stripe';

export function getPaymentProvider(name: PaymentProviderName): PaymentProvider {
  return name === 'stripe' ? stripeProvider : mollieProvider;
}

export function isMultiTenantMode(): boolean {
  return process.env.PERGUNTA_MULTI_TENANT?.trim().toLowerCase() === 'true';
}

export function detectPaymentKeyMode(
  key: string
): 'live' | 'test' | 'unknown' {
  const trimmed = key.trim();
  if (/^(live_|sk_live_|rk_live_)/i.test(trimmed)) return 'live';
  if (/^(test_|sk_test_|rk_test_)/i.test(trimmed)) return 'test';
  return 'unknown';
}

export function maskSecretKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 8) {
    return `••••${trimmed.slice(-2)}`;
  }
  const prefixMatch = trimmed.match(/^(live_|test_|sk_live_|sk_test_|rk_live_|rk_test_|whsec_)/i);
  const prefix = prefixMatch ? prefixMatch[1] : `${trimmed.slice(0, 4)}`;
  const suffix = trimmed.slice(-4);
  return `${prefix}••••${suffix}`;
}

export function buildWorkspacePaymentStatus(input: {
  workspaceId: string;
  workspaceName: string;
  canManage: boolean;
  secrets: Record<string, string>;
}): WorkspacePaymentKeyStatus {
  const multiTenant = isMultiTenantMode();
  const mollieKey = input.secrets.MOLLIE_API_KEY?.trim() || '';
  const stripeKey = input.secrets.STRIPE_SECRET_KEY?.trim() || '';
  const stripeWebhook = input.secrets.STRIPE_WEBHOOK_SECRET?.trim() || '';

  return {
    workspaceId: input.workspaceId,
    workspaceName: input.workspaceName,
    canManage: input.canManage,
    multiTenant,
    envFallback: {
      mollie: !multiTenant && Boolean(process.env.MOLLIE_API_KEY?.trim()),
      stripe: !multiTenant && Boolean(process.env.STRIPE_SECRET_KEY?.trim()),
    },
    mollie: {
      configured: Boolean(mollieKey),
      mode: mollieKey ? detectPaymentKeyMode(mollieKey) : null,
      hint: mollieKey ? maskSecretKey(mollieKey) : null,
    },
    stripe: {
      configured: Boolean(stripeKey),
      mode: stripeKey ? detectPaymentKeyMode(stripeKey) : null,
      hint: stripeKey ? maskSecretKey(stripeKey) : null,
      webhookConfigured: Boolean(stripeWebhook),
      webhookHint: stripeWebhook ? maskSecretKey(stripeWebhook) : null,
    },
  };
}

export function resolvePaymentApiKey(
  provider: PaymentProviderName,
  secrets?: Record<string, string>
): string {
  const allowEnvFallback = !isMultiTenantMode();
  if (provider === 'stripe') {
    return (
      secrets?.STRIPE_SECRET_KEY?.trim() ||
      (allowEnvFallback ? process.env.STRIPE_SECRET_KEY?.trim() : '') ||
      ''
    );
  }
  return (
    secrets?.MOLLIE_API_KEY?.trim() ||
    (allowEnvFallback ? process.env.MOLLIE_API_KEY?.trim() : '') ||
    ''
  );
}

export function resolvePaymentWebhookSecret(
  provider: PaymentProviderName,
  secrets?: Record<string, string>
): string {
  const allowEnvFallback = !isMultiTenantMode();
  if (provider === 'stripe') {
    return (
      secrets?.STRIPE_WEBHOOK_SECRET?.trim() ||
      (allowEnvFallback ? process.env.STRIPE_WEBHOOK_SECRET?.trim() : '') ||
      ''
    );
  }
  return '';
}

export function formatCurrencyCents(
  amountCents: number,
  currency = 'EUR'
): string {
  const code = (currency || 'EUR').toUpperCase();
  try {
    return new Intl.NumberFormat('en-IE', {
      style: 'currency',
      currency: code,
    }).format(amountCents / 100);
  } catch {
    return `${code} ${(amountCents / 100).toFixed(2)}`;
  }
}
