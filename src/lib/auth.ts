import { headers } from 'next/headers';
import { NextResponse } from 'next/server';
import {
  getFormById,
  getUserRoleForForm,
  verifyApiToken,
} from '@/db/queries';
import {
  canRolePerform,
  stripSecretsForRole,
  type FormPermission,
} from '@/lib/rbac';
import type { FormRecord, PublicAuthUser, WorkspaceRole } from '@/lib/types';
import { getAuth0Client, isAuth0Configured } from './auth0';
import { getBetterAuth } from './better-auth';

export type AuthUser = PublicAuthUser & { emailVerified?: boolean };

const globalForTestAuth = globalThis as typeof globalThis & {
  __perguntaTestAuthUser?: AuthUser | null;
};

function isTestRuntime(): boolean {
  return process.env.VITEST === 'true' || process.env.NODE_ENV === 'test';
}

/**
 * Test-only helper for Vitest suites to simulate authenticated, anonymous (`null`),
 * or reset (`undefined`) sessions without needing a live identity provider.
 */
export function setTestAuthSession(user: AuthUser | null | undefined): void {
  if (!isTestRuntime()) {
    throw new Error('setTestAuthSession is only available in test environments');
  }
  if (user === undefined) {
    delete globalForTestAuth.__perguntaTestAuthUser;
  } else {
    globalForTestAuth.__perguntaTestAuthUser = user;
  }
}

export async function getCurrentUser(): Promise<AuthUser | null> {
  if (
    isTestRuntime() &&
    Object.prototype.hasOwnProperty.call(
      globalForTestAuth,
      '__perguntaTestAuthUser'
    )
  ) {
    return globalForTestAuth.__perguntaTestAuthUser ?? null;
  }

  // 1. Primary: Bearer API token (for @pergunta/cli and CI) or Better Auth session
  try {
    const reqHeaders = await headers();
    const authHeader = reqHeaders.get('authorization') ?? '';
    if (authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim();
      if (token.startsWith('pg_live_')) {
        return await verifyApiToken(token);
      }
      return null;
    }

    const auth = await getBetterAuth();
    const session = await auth.api.getSession({ headers: reqHeaders });
    if (session?.user?.id) {
      return {
        sub: session.user.id,
        name: session.user.name || null,
        email: session.user.email || null,
        picture: session.user.image || null,
        emailVerified: Boolean(session.user.emailVerified),
      };
    }
  } catch {
    // No Next.js request context (e.g. unit test outside headers()) or unauthenticated
  }

  // 2. Optional legacy Auth0 v4 fallback when explicitly configured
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
      emailVerified: Boolean(rawUser.email_verified),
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
        { error: 'Authentication required', loginUrl: '/dashboard' },
        { status: 401 }
      ),
    };
  }
  return { ok: true, user };
}

export async function requireOwnedForm(
  formId: string,
  permission: FormPermission = 'edit_blocks'
): Promise<
  | { ok: true; user: AuthUser; form: FormRecord; role: WorkspaceRole }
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

  const role = await getUserRoleForForm(form, auth.user);
  if (!role) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Forbidden: you do not have access to this form' },
        { status: 403 }
      ),
    };
  }

  if (!canRolePerform(role, permission)) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: `Forbidden: "${role}" role does not have "${permission}" permission`,
        },
        { status: 403 }
      ),
    };
  }

  return {
    ok: true,
    user: auth.user,
    form: stripSecretsForRole(form, role),
    role,
  };
}
