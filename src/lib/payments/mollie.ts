import type { PaymentStatus } from '@/lib/types';
import type {
  CreateCheckoutInput,
  CreateCheckoutResult,
  PaymentProvider,
  VerifyWebhookInput,
  VerifyWebhookResult,
} from './types';

interface MolliePaymentResponse {
  id?: string;
  status?: string;
  amount?: { currency?: string; value?: string };
  amountRefunded?: { currency?: string; value?: string };
  metadata?: Record<string, string>;
  _links?: {
    checkout?: { href?: string };
  };
  detail?: string;
  title?: string;
}

function parseMolliePaymentId(rawBody: string): string | null {
  const trimmed = rawBody.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as { id?: unknown };
      return typeof parsed.id === 'string' && parsed.id.trim()
        ? parsed.id.trim()
        : null;
    } catch {
      return null;
    }
  }

  const params = new URLSearchParams(trimmed);
  const id = params.get('id')?.trim();
  return id || null;
}

const ZERO_DECIMAL_CURRENCIES = new Set(['JPY', 'ISK', 'KRW', 'VND', 'CLP', 'PYG', 'UGX']);

function formatMollieAmount(amountCents: number, currency: string): string {
  const upper = currency.toUpperCase();
  if (ZERO_DECIMAL_CURRENCIES.has(upper)) {
    return String(Math.round(amountCents));
  }
  return (amountCents / 100).toFixed(2);
}

function mapMollieStatus(data: MolliePaymentResponse): PaymentStatus {
  const refundedVal = Number(data.amountRefunded?.value ?? 0);
  const paidVal = Number(data.amount?.value ?? 0);
  if (
    data.status === 'paid' &&
    Number.isFinite(refundedVal) &&
    Number.isFinite(paidVal) &&
    paidVal > 0 &&
    refundedVal >= paidVal
  ) {
    return 'refunded';
  }
  switch (data.status) {
    case 'paid':
      return 'paid';
    case 'failed':
      return 'failed';
    case 'expired':
      return 'expired';
    case 'canceled':
      return 'canceled';
    default:
      return 'pending';
  }
}

export const mollieProvider: PaymentProvider = {
  name: 'mollie',

  async createCheckout(
    input: CreateCheckoutInput
  ): Promise<CreateCheckoutResult> {
    const fetchFn = input.fetchImpl ?? globalThis.fetch;
    const currency = input.currency.toUpperCase();
    const value = formatMollieAmount(input.amountCents, currency);

    const res = await fetchFn('https://api.mollie.com/v2/payments', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${input.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: { currency, value },
        description: input.description,
        redirectUrl: input.redirectUrl,
        ...(input.cancelUrl ? { cancelUrl: input.cancelUrl } : {}),
        webhookUrl: input.webhookUrl,
        ...(input.metadata ? { metadata: input.metadata } : {}),
      }),
      signal: AbortSignal.timeout(15_000),
    });

    const data = (await res.json().catch(() => ({}))) as MolliePaymentResponse;
    if (!res.ok) {
      throw new Error(
        data.detail || data.title || `Mollie API error (HTTP ${res.status})`
      );
    }

    const externalId = data.id?.trim();
    const checkoutUrl = data._links?.checkout?.href?.trim();
    if (!externalId || !checkoutUrl) {
      throw new Error('Mollie response missing payment id or checkout URL');
    }

    return {
      externalId,
      checkoutUrl,
      status: 'pending',
      raw: data,
    };
  },

  async verifyWebhook(
    input: VerifyWebhookInput
  ): Promise<VerifyWebhookResult> {
    const paymentId = parseMolliePaymentId(input.rawBody);
    if (!paymentId) {
      return { verified: false, error: 'Missing Mollie payment id' };
    }
    if (!input.apiKey) {
      return { verified: false, error: 'Mollie API key not configured' };
    }

    const fetchFn = input.fetchImpl ?? globalThis.fetch;
    const res = await fetchFn(
      `https://api.mollie.com/v2/payments/${encodeURIComponent(paymentId)}`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${input.apiKey}`,
        },
        signal: AbortSignal.timeout(15_000),
      }
    );

    if (!res.ok) {
      return {
        verified: false,
        error: `Failed to verify Mollie payment (HTTP ${res.status})`,
      };
    }

    const data = (await res.json().catch(() => ({}))) as MolliePaymentResponse;
    const major = Number(data.amount?.value ?? NaN);
    const respCurrency = data.amount?.currency?.toUpperCase() ?? '';
    const amountCents = Number.isFinite(major)
      ? ZERO_DECIMAL_CURRENCIES.has(respCurrency)
        ? Math.round(major)
        : Math.round(major * 100)
      : undefined;

    return {
      verified: true,
      externalId: data.id || paymentId,
      status: mapMollieStatus(data),
      amountCents,
      currency: data.amount?.currency?.toUpperCase(),
      metadata:
        data.metadata && typeof data.metadata === 'object'
          ? data.metadata
          : undefined,
      raw: data,
    };
  },
};
