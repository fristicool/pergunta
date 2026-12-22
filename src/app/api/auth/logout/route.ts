import { NextResponse } from 'next/server';
import { getAuth0Client, isAuth0Configured } from '@/lib/auth0';
import { getBetterAuth } from '@/lib/better-auth';

export const dynamic = 'force-dynamic';

const BETTER_AUTH_COOKIES: Array<{ name: string; secure: boolean }> = [
  { name: 'better-auth.session_token', secure: false },
  { name: '__Secure-better-auth.session_token', secure: true },
  { name: 'better-auth.session_data', secure: false },
  { name: '__Secure-better-auth.session_data', secure: true },
];

export async function POST(request: Request) {
  const origin = request.headers.get('origin')?.trim();
  if (origin) {
    let allowed = false;
    try {
      const originHost = new URL(origin).origin;
      const reqOrigin = new URL(request.url).origin;
      const configuredBase = process.env.APP_BASE_URL?.trim().replace(/\/+$/, '');
      if (
        originHost === reqOrigin ||
        (configuredBase && originHost === new URL(configuredBase).origin)
      ) {
        allowed = true;
      }
    } catch {
      allowed = false;
    }
    if (!allowed) {
      return NextResponse.json(
        { error: 'Cross-origin logout request blocked' },
        { status: 403 }
      );
    }
  }

  try {
    const auth = await getBetterAuth();
    await auth.api.signOut({ headers: request.headers });
  } catch {
    // Ignore missing or already-revoked Better Auth sessions so logout always succeeds
  }

  let hasAuth0Session = false;
  if (isAuth0Configured()) {
    try {
      const auth0 = getAuth0Client();
      const session = await auth0?.getSession();
      hasAuth0Session = Boolean(session?.user?.sub);
    } catch {
      hasAuth0Session = false;
    }
  }

  const response = NextResponse.json(
    {
      ok: true,
      redirectUrl: hasAuth0Session ? '/auth/logout' : '/dashboard',
    },
    { status: 200 }
  );

  for (const cookie of BETTER_AUTH_COOKIES) {
    response.cookies.set(cookie.name, '', {
      path: '/',
      maxAge: 0,
      httpOnly: true,
      sameSite: 'lax',
      ...(cookie.secure ? { secure: true } : {}),
    });
  }

  return response;
}
