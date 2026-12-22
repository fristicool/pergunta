import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { isAuth0Configured } from '@/lib/auth0';
import { getAuthProvidersStatus } from '@/lib/better-auth';

export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await getCurrentUser();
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
      authenticated: Boolean(user),
      authMode,
      auth0Configured,
      providers,
    },
    { status: 200 }
  );
}
