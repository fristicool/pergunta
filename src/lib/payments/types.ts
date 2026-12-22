import type { PaymentProviderName, PaymentStatus } from '@/lib/types';

export interface CreateCheckoutInput {
  apiKey: string;
  amountCents: number;
  currency: string;
  description: string;
  redirectUrl: string;
  cancelUrl?: string;
  webhookUrl: string;
  customerEmail?: string;
  metadata?: Record<string, string>;
  fetchImpl?: typeof fetch;
}

export interface CreateCheckoutResult {
  externalId: string;
  checkoutUrl: string;
  status: PaymentStatus;
  raw?: unknown;
}

export interface VerifyWebhookInput {
  apiKey: string;
  webhookSecret?: string;
  rawBody: string;
  headers: Headers;
  fetchImpl?: typeof fetch;
}

export interface VerifyWebhookResult {
  verified: boolean;
  externalId?: string;
  status?: PaymentStatus;
  amountCents?: number;
  currency?: string;
  metadata?: Record<string, string>;
  error?: string;
  raw?: unknown;
}

export interface PaymentProvider {
  readonly name: PaymentProviderName;
  createCheckout(input: CreateCheckoutInput): Promise<CreateCheckoutResult>;
  verifyWebhook(input: VerifyWebhookInput): Promise<VerifyWebhookResult>;
}
