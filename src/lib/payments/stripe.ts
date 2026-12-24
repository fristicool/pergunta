import crypto from 'node:crypto';
import type { PaymentStatus } from '@/lib/types';
import type {
  CreateCheckoutInput,
  CreateCheckoutResult,
  PaymentProvider,
  VerifyWebhookInput,
  VerifyWebhookResult,
} from './types';

const STRIPE_TOLERANCE_SECONDS = 300;

interface StripeSessionResponse {
  id?: string;
  url?: string;
  error?: { message?: string };
}

interface StripeWebhookEvent {
  type?: string;
  data?: {
    object?: {
      id?: string;
      payment_status?: string;
      amount_total?: number;
      amount?: number;
      currency?: string;
      metadata?: Record<string, string>;
    };
  };
}

function parseStripeSignatureHeader(header: string): {
  timestamp: string;
  signatures: string[];
} | null {
  let timestamp = '';
  const signatures: string[] = [];
  for (const part of header.split(',')) {
    const [rawKey, ...rest] = part.trim().split('=');
    const key = rawKey?.trim();
    const val = rest.join('=').trim();
    if (key === 't' && val) {
      timestamp = val;
    } else if (key === 'v1' && val) {
      signatures.push(val);
    }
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

export function signStripeWebhookPayload(
  rawBody: string,
  webhookSecret: string,
  timestamp = Math.floor(Date.now() / 1000)
): string {
  const signedPayload = `${timestamp}.${rawBody}`;
  const sig = crypto
    .createHmac('sha256', webhookSecret)
    .update(signedPayload, 'utf8')
    .digest('hex');
  return `t=${timestamp},v1=${sig}`;
}

function mapStripeEventStatus(
  eventType?: string,
  paymentStatus?: string
): PaymentStatus | undefined {
  switch (eventType) {
    case 'checkout.session.completed':
      // Async EU methods (SEPA Direct Debit, Sofort, bank transfer) fire completed with payment_status: 'unpaid'
      return paymentStatus === 'paid' || paymentStatus === undefined
        ? 'paid'
        : 'pending';
    case 'checkout.session.async_payment_succeeded':
    case 'payment_intent.succeeded':
      return 'paid';
    case 'checkout.session.async_payment_failed':
    case 'payment_intent.payment_failed':
      return 'failed';
    case 'checkout.session.expired':
      return 'expired';
    case 'charge.refunded':
      return 'refunded';
    default:
      return undefined;
  }
}

export const stripeProvider: PaymentProvider = {
  name: 'stripe',

  async createCheckout(
    input: CreateCheckoutInput
  ): Promise<CreateCheckoutResult> {
    const fetchFn = input.fetchImpl ?? globalThis.fetch;
    const body = new URLSearchParams();
    body.set('mode', 'payment');
    body.set('success_url', input.redirectUrl);
    body.set('cancel_url', input.cancelUrl ?? input.redirectUrl);
    body.set('line_items[0][price_data][currency]', input.currency.toLowerCase());
    body.set('line_items[0][price_data][unit_amount]', String(Math.round(input.amountCents)));
    body.set('line_items[0][price_data][product_data][name]', input.description);
    body.set('line_items[0][quantity]', '1');

    if (input.customerEmail) {
      body.set('customer_email', input.customerEmail);
    }
    if (input.metadata) {
      for (const [k, v] of Object.entries(input.metadata)) {
        body.set(`metadata[${k}]`, v);
        body.set(`payment_intent_data[metadata][${k}]`, v);
      }
    }

    const res = await fetchFn('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${input.apiKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
      signal: AbortSignal.timeout(15_000),
    });

    const data = (await res.json().catch(() => ({}))) as StripeSessionResponse;
    if (!res.ok) {
      throw new Error(
        data.error?.message || `Stripe API error (HTTP ${res.status})`
      );
    }

    const externalId = data.id?.trim();
    const checkoutUrl = data.url?.trim();
    if (!externalId || !checkoutUrl) {
      throw new Error('Stripe response missing session id or checkout URL');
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
    const secret = input.webhookSecret?.trim() ?? '';
    if (!secret) {
      return {
        verified: false,
        error: 'Stripe webhook signing secret not configured',
      };
    }

    const sigHeader = input.headers.get('stripe-signature') ?? '';
    const parsedSig = parseStripeSignatureHeader(sigHeader);
    if (!parsedSig) {
      return { verified: false, error: 'Missing or invalid Stripe-Signature header' };
    }

    const tsNum = Number(parsedSig.timestamp);
    const nowSec = Math.floor(Date.now() / 1000);
    if (
      !Number.isFinite(tsNum) ||
      Math.abs(nowSec - tsNum) > STRIPE_TOLERANCE_SECONDS
    ) {
      return { verified: false, error: 'Stripe webhook timestamp out of tolerance' };
    }

    const expected = crypto
      .createHmac('sha256', secret)
      .update(`${parsedSig.timestamp}.${input.rawBody}`, 'utf8')
      .digest('hex');

    const matches = parsedSig.signatures.some((candidate) =>
      safeHexEqual(expected, candidate)
    );
    if (!matches) {
      return { verified: false, error: 'Invalid Stripe webhook signature' };
    }

    let event: StripeWebhookEvent;
    try {
      event = JSON.parse(input.rawBody) as StripeWebhookEvent;
    } catch {
      return { verified: false, error: 'Invalid JSON in Stripe webhook body' };
    }

    const obj = event.data?.object;
    const status = mapStripeEventStatus(event.type, obj?.payment_status);
    const rawAmount = obj?.amount_total ?? obj?.amount;

    return {
      verified: true,
      externalId: obj?.id,
      status,
      amountCents: typeof rawAmount === 'number' ? rawAmount : undefined,
      currency: obj?.currency?.toUpperCase(),
      metadata:
        obj?.metadata && typeof obj.metadata === 'object'
          ? obj.metadata
          : undefined,
      raw: event,
    };
  },
};
