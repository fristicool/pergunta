import { NextResponse } from 'next/server';
import { checkDatabaseHealth } from '@/db';
import { getCurrentUser } from '@/lib/auth';
import { isAuth0Configured } from '@/lib/auth0';
import { getAuthProvidersStatus } from '@/lib/better-auth';
import { isBillingConfigured } from '@/lib/billing';
import { isEncryptionConfigured } from '@/lib/crypto';
import { detectConfiguredEmailProvider } from '@/lib/email';
import { isMultiTenantMode } from '@/lib/payments';
import { isR2Configured } from '@/lib/r2';

export const dynamic = 'force-dynamic';

export async function GET() {
  const db = await checkDatabaseHealth();
  if (!db.ok && db.error) {
    console.error('[pergunta/health] Database health check failed:', db.error);
  }

  // In production, return minimal status to unauthenticated callers
  if (process.env.NODE_ENV === 'production') {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json(
        {
          ok: db.ok,
          status: db.ok ? 'healthy' : 'unhealthy',
          timestamp: new Date().toISOString(),
        },
        { status: db.ok ? 200 : 503 }
      );
    }
  }
  const providers = getAuthProvidersStatus();
  const auth0Configured = isAuth0Configured();
  const authMode =
    !providers.emailPassword &&
    !providers.oidc.enabled &&
    !providers.google &&
    !providers.github &&
    auth0Configured
      ? 'auth0'
      : 'better-auth';

  return NextResponse.json(
    {
      ok: db.ok,
      db: db.mode,
      latencyMs: db.latencyMs,
      authMode,
      betterAuthEnabled: true,
      authProviders: providers,
      auth0Configured,
      multiTenant: isMultiTenantMode(),
      billingConfigured: isBillingConfigured(),
      emailConfigured: detectConfiguredEmailProvider() !== 'none',
      r2Configured: isR2Configured(),
      encryptionEnabled: isEncryptionConfigured(),
      timestamp: new Date().toISOString(),
    },
    { status: db.ok ? 200 : 503 }
  );
}
