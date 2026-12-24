import { NextResponse } from 'next/server';
import { checkDatabaseHealth, type DbMode } from '@/db';
import { requireApiUser, type AuthUser } from '@/lib/auth';
import {
  getAuthProvidersStatus,
  type AuthProvidersStatus,
} from '@/lib/better-auth';
import { getMissingBillingEnvVars, isBillingConfigured } from '@/lib/billing';
import { isEncryptionConfigured } from '@/lib/crypto';
import {
  detectConfiguredEmailProvider,
  type ResolvedEmailProvider,
} from '@/lib/email';
import { isMultiTenantMode } from '@/lib/payments';
import { isR2Configured } from '@/lib/r2';

export interface PlatformAdminDiagnostics {
  db: {
    ok: boolean;
    mode: DbMode;
    latencyMs: number;
    error?: string;
  };
  multiTenant: boolean;
  billingConfigured: boolean;
  missingBillingEnvVars: string[];
  emailProvider: ResolvedEmailProvider;
  r2Configured: boolean;
  encryptionEnabled: boolean;
  trustCloudflareIp: boolean;
  operatorConfigured: boolean;
  adminEmailsCount: number;
  authProviders: AuthProvidersStatus;
  timestamp: string;
}

export async function getPlatformAdminDiagnostics(): Promise<PlatformAdminDiagnostics> {
  const db = await checkDatabaseHealth();
  return {
    db: {
      ok: db.ok,
      mode: db.mode,
      latencyMs: db.latencyMs,
      ...(db.error ? { error: db.error } : {}),
    },
    multiTenant: isMultiTenantMode(),
    billingConfigured: isBillingConfigured(),
    missingBillingEnvVars: getMissingBillingEnvVars(),
    emailProvider: detectConfiguredEmailProvider(),
    r2Configured: isR2Configured(),
    encryptionEnabled: isEncryptionConfigured(),
    trustCloudflareIp:
      process.env.TRUST_CLOUDFLARE_IP?.toLowerCase() === 'true',
    operatorConfigured: Boolean(process.env.OPERATOR_LEGAL_NAME?.trim()),
    adminEmailsCount: getAdminEmails().size,
    authProviders: getAuthProvidersStatus(),
    timestamp: new Date().toISOString(),
  };
}

export function getAdminEmails(): Set<string> {
  const raw = process.env.PERGUNTA_ADMIN_EMAILS ?? '';
  const emails = raw
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0 && entry.includes('@'));
  return new Set(emails);
}

export function isPlatformAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  return getAdminEmails().has(normalized);
}

export function isPlatformAdminUser(
  user?: { email?: string | null } | null
): boolean {
  return isPlatformAdminEmail(user?.email);
}

export async function requirePlatformAdmin(): Promise<
  { ok: true; user: AuthUser } | { ok: false; response: NextResponse }
> {
  const auth = await requireApiUser();
  if (!auth.ok) {
    return auth;
  }

  if (!isPlatformAdminUser(auth.user)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Forbidden: platform admin access required' },
        { status: 403 }
      ),
    };
  }

  return { ok: true, user: auth.user };
}
