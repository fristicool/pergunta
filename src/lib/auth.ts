import { NextResponse } from 'next/server';
import { claimUnownedFormsForUser, getFormById } from '@/db/queries';
import type { FormRecord, PublicAuthUser } from '@/lib/types';
import { getAuth0Client, isAuth0Configured } from './auth0';

export type AuthUser = PublicAuthUser;

const globalForTestAuth = globalThis as typeof globalThis & {
  __scriptformTestAuthUser?: AuthUser | null;
};

function isTestRuntime(): boolean {
  return process.env.VITEST === 'true' || process.env.NODE_ENV === 'test';
}

/**
 * Test-only helper for Vitest suites to simulate authenticated, anonymous (`null`),
 * or reset (`undefined`) Auth0 sessions without needing a live Auth0 tenant.
 */
export function setTestAuthSession(user: AuthUser | null | undefined): void {
  if (!isTestRuntime()) {
    throw new Error('setTestAuthSession is only available in test environments');
  }
  if (user === undefined) {
    delete globalForTestAuth.__scriptformTestAuthUser;
  } else {
    globalForTestAuth.__scriptformTestAuthUser = user;
  }
}

export async function getCurrentUser(): Promise<AuthUser | null> {
  if (
    isTestRuntime() &&
    Object.prototype.hasOwnProperty.call(
      globalForTestAuth,
      '__scriptformTestAuthUser'
    )
  ) {
    return globalForTestAuth.__scriptformTestAuthUser ?? null;
  }

  if (!isAuth0Configured()) {
    return null;
  }

  const client = getAuth0Client();
  if (!client) {
    return null;
  }

  try {
    const session = await client.getSession();
    const rawUser = session?.user;
    if (!rawUser || typeof rawUser.sub !== 'string' || !rawUser.sub) {
      return null;
    }

    return {
      sub: rawUser.sub,
      name: typeof rawUser.name === 'string' ? rawUser.name : null,
      email: typeof rawUser.email === 'string' ? rawUser.email : null,
      picture: typeof rawUser.picture === 'string' ? rawUser.picture : null,
    };
  } catch {
    return null;
  }
}

export async function requireApiUser(): Promise<
  { ok: true; user: AuthUser } | { ok: false; response: NextResponse }
> {
  const user = await getCurrentUser();
  if (!user) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Authentication required', loginUrl: '/auth/login' },
        { status: 401 }
      ),
    };
  }
  return { ok: true, user };
}

export async function requireOwnedForm(formId: string): Promise<
  | { ok: true; user: AuthUser; form: FormRecord }
  | { ok: false; response: NextResponse }
> {
  const auth = await requireApiUser();
  if (!auth.ok) {
    return auth;
  }

  const form = await getFormById(formId);
  if (!form) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Form not found' }, { status: 404 }),
    };
  }

  if (!form.ownerId) {
    await claimUnownedFormsForUser(auth.user.sub);
    return {
      ok: true,
      user: auth.user,
      form: { ...form, ownerId: auth.user.sub },
    };
  }

  if (form.ownerId !== auth.user.sub) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Forbidden: you do not own this form' },
        { status: 403 }
      ),
    };
  }

  return { ok: true, user: auth.user, form };
}
