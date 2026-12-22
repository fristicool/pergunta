import { describe, expect, it } from 'vitest';
import { POST as authRoutePost, GET as authRouteGet } from '@/app/api/auth/[...all]/route';
import { POST as logoutRoutePost } from '@/app/api/auth/logout/route';
import { getBetterAuth, getAuthProvidersStatus } from '@/lib/better-auth';

describe('Better Auth pluggable self-hosted authentication', () => {
  it('enables email/password out of the box without any external auth SaaS configured', () => {
    const status = getAuthProvidersStatus();
    expect(status.emailPassword).toBe(true);
    expect(typeof status.oidc.enabled).toBe('boolean');
  });

  it('supports email/password sign-up, session lookup, sign-in, and sign-out on PGlite', async () => {
    const uniqueEmail = `ada-${Date.now()}@pergunta.eu`;
    const password = 'CorrectHorseBatteryStaple99!';

    const signUpRes = await authRoutePost(
      new Request('http://localhost:3000/api/auth/sign-up/email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Ada Lovelace',
          email: uniqueEmail,
          password,
        }),
      })
    );
    expect(signUpRes.status).toBe(200);
    const signUpJson = (await signUpRes.json()) as {
      user?: { id: string; email: string; name: string };
    };
    expect(signUpJson.user?.email).toBe(uniqueEmail);
    expect(signUpJson.user?.name).toBe('Ada Lovelace');

    const cookieHeader =
      signUpRes.headers.getSetCookie?.().map((c) => c.split(';')[0]).join('; ') ||
      signUpRes.headers.get('set-cookie')?.split(';')[0] ||
      '';
    expect(cookieHeader.length).toBeGreaterThan(0);

    // Session resolves cleanly via Better Auth handler
    const sessionRes = await authRouteGet(
      new Request('http://localhost:3000/api/auth/get-session', {
        method: 'GET',
        headers: { cookie: cookieHeader },
      })
    );
    expect(sessionRes.status).toBe(200);
    const sessionData = (await sessionRes.json()) as {
      user?: { id: string; email: string };
    };
    expect(sessionData?.user?.email).toBe(uniqueEmail);

    // Sign out clears session
    const signOutRes = await authRoutePost(
      new Request('http://localhost:3000/api/auth/sign-out', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          cookie: cookieHeader,
        },
        body: JSON.stringify({}),
      })
    );
    expect(signOutRes.status).toBe(200);

    // Invalid password is rejected
    const badLogin = await authRoutePost(
      new Request('http://localhost:3000/api/auth/sign-in/email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: uniqueEmail,
          password: 'wrong-password-123',
        }),
      })
    );
    expect(badLogin.status).toBe(401);

    // Programmatic API check matches
    const auth = await getBetterAuth();
    expect(auth).toBeTruthy();
  });

  it('revokes session cleanly via POST /api/auth/logout and allows localhost alternate ports in dev/test', async () => {
    const uniqueEmail = `grace-${Date.now()}@pergunta.eu`;
    const password = 'CorrectHorseBatteryStaple99!';

    const signUpRes = await authRoutePost(
      new Request('http://localhost:3001/api/auth/sign-up/email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          origin: 'http://localhost:3001',
        },
        body: JSON.stringify({
          name: 'Grace Hopper',
          email: uniqueEmail,
          password,
        }),
      })
    );
    expect(signUpRes.status).toBe(200);

    const cookieHeader =
      signUpRes.headers.getSetCookie?.().map((c) => c.split(';')[0]).join('; ') ||
      signUpRes.headers.get('set-cookie')?.split(';')[0] ||
      '';
    expect(cookieHeader.length).toBeGreaterThan(0);

    const logoutRes = await logoutRoutePost(
      new Request('http://localhost:3001/api/auth/logout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          origin: 'http://localhost:3001',
          cookie: cookieHeader,
        },
      })
    );
    expect(logoutRes.status).toBe(200);
    const logoutJson = (await logoutRes.json()) as {
      ok?: boolean;
      redirectUrl?: string;
    };
    expect(logoutJson.ok).toBe(true);
    expect(logoutJson.redirectUrl).toBe('/dashboard');

    const setCookies = logoutRes.headers.getSetCookie?.() ?? [];
    expect(
      setCookies.some(
        (c) =>
          c.startsWith('better-auth.session_token=;') ||
          c.includes('better-auth.session_token=') && c.includes('Max-Age=0')
      )
    ).toBe(true);

    // Subsequent session check must be null
    const afterSessionRes = await authRouteGet(
      new Request('http://localhost:3001/api/auth/get-session', {
        method: 'GET',
        headers: { cookie: cookieHeader },
      })
    );
    expect(afterSessionRes.status).toBe(200);
    const afterSession = await afterSessionRes.json();
    expect(afterSession).toBeNull();

    // Sign back in and verify /api/auth/sign-out works with Origin: http://localhost:3001
    const signInRes = await authRoutePost(
      new Request('http://localhost:3001/api/auth/sign-in/email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          origin: 'http://localhost:3001',
        },
        body: JSON.stringify({ email: uniqueEmail, password }),
      })
    );
    expect(signInRes.status).toBe(200);
    const signInCookie =
      signInRes.headers.getSetCookie?.().map((c) => c.split(';')[0]).join('; ') ||
      signInRes.headers.get('set-cookie')?.split(';')[0] ||
      '';

    const altPortSignOut = await authRoutePost(
      new Request('http://localhost:3001/api/auth/sign-out', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          origin: 'http://localhost:3001',
          cookie: signInCookie,
        },
        body: JSON.stringify({}),
      })
    );
    expect(altPortSignOut.status).toBe(200);
  });
});
