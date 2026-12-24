import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { nextCookies } from 'better-auth/next-js';
import { genericOAuth } from 'better-auth/plugins/generic-oauth';
import { ensureInitialized, type AppDatabase } from '@/db';
import { account, session, user, verification } from '@/db/schema';
import { isAuth0Configured } from './auth0';
import {
  detectConfiguredEmailProvider,
  sendTransactionalEmail,
} from './email';

export interface AuthProvidersStatus {
  emailPassword: boolean;
  signUpDisabled: boolean;
  passwordResetEnabled: boolean;
  oidc: {
    enabled: boolean;
    name: string;
    providerId: string;
  };
  google: boolean;
  github: boolean;
  auth0: boolean;
}

function getOidcConfig() {
  const issuer = process.env.AUTH_OIDC_ISSUER?.trim().replace(/\/+$/, '') ?? '';
  const clientId = process.env.AUTH_OIDC_CLIENT_ID?.trim() ?? '';
  const clientSecret = process.env.AUTH_OIDC_CLIENT_SECRET?.trim() ?? '';
  const name = process.env.AUTH_OIDC_NAME?.trim() || 'SSO (OIDC)';
  const enabled = issuer.length > 0 && clientId.length > 0 && clientSecret.length > 0;
  return { enabled, issuer, clientId, clientSecret, name, providerId: 'oidc' };
}

function isBuildPhase(): boolean {
  return process.env.NEXT_PHASE === 'phase-production-build';
}

function getAuthSecret(): string {
  const explicit =
    process.env.PERGUNTA_AUTH_SECRET?.trim() ||
    process.env.AUTH0_SECRET?.trim() ||
    '';
  if (explicit.length >= 16 && !explicit.startsWith('replace-with-')) {
    return explicit;
  }
  if (process.env.NODE_ENV === 'production' && !isBuildPhase()) {
    throw new Error(
      'PERGUNTA_AUTH_SECRET (at least 16 random characters) must be configured in production.'
    );
  }
  // Local dev/test/build fallback — production deployments must set PERGUNTA_AUTH_SECRET
  return 'pergunta-local-dev-auth-secret-change-in-production-32b';
}

function getBaseUrl(): string {
  const raw =
    process.env.APP_BASE_URL?.trim() ||
    process.env.BETTER_AUTH_URL?.trim() ||
    'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

export function getAuthProvidersStatus(): AuthProvidersStatus {
  const oidc = getOidcConfig();
  return {
    emailPassword: process.env.AUTH_DISABLE_PASSWORD?.toLowerCase() !== 'true',
    signUpDisabled: process.env.AUTH_DISABLE_SIGNUP?.toLowerCase() === 'true',
    passwordResetEnabled: detectConfiguredEmailProvider() !== 'none',
    oidc: {
      enabled: oidc.enabled,
      name: oidc.name,
      providerId: oidc.providerId,
    },
    google: Boolean(
      process.env.AUTH_GOOGLE_CLIENT_ID?.trim() &&
        process.env.AUTH_GOOGLE_CLIENT_SECRET?.trim()
    ),
    github: Boolean(
      process.env.AUTH_GITHUB_CLIENT_ID?.trim() &&
        process.env.AUTH_GITHUB_CLIENT_SECRET?.trim()
    ),
    auth0: isAuth0Configured(),
  };
}

function buildBetterAuth(db: AppDatabase) {
  const oidc = getOidcConfig();
  const baseURL = getBaseUrl();
  const secret = getAuthSecret();

  const googleId = process.env.AUTH_GOOGLE_CLIENT_ID?.trim();
  const googleSecret = process.env.AUTH_GOOGLE_CLIENT_SECRET?.trim();
  const githubId = process.env.AUTH_GITHUB_CLIENT_ID?.trim();
  const githubSecret = process.env.AUTH_GITHUB_CLIENT_SECRET?.trim();

  const socialProviders: {
    google?: { clientId: string; clientSecret: string };
    github?: { clientId: string; clientSecret: string };
  } = {};
  if (googleId && googleSecret) {
    socialProviders.google = { clientId: googleId, clientSecret: googleSecret };
  }
  if (githubId && githubSecret) {
    socialProviders.github = { clientId: githubId, clientSecret: githubSecret };
  }

  const plugins = [
    ...(oidc.enabled
      ? [
          genericOAuth({
            config: [
              {
                providerId: oidc.providerId,
                name: oidc.name,
                discoveryUrl: `${oidc.issuer}/.well-known/openid-configuration`,
                clientId: oidc.clientId,
                clientSecret: oidc.clientSecret,
                scopes: ['openid', 'profile', 'email'],
              },
            ],
          }),
        ]
      : []),
    nextCookies(),
  ];

  return betterAuth({
    baseURL,
    secret,
    trustedOrigins: async (request) => {
      const origins = [baseURL];
      if (process.env.NODE_ENV !== 'production') {
        origins.push(
          'http://localhost:3000',
          'http://127.0.0.1:3000',
          'http://localhost:*',
          'http://127.0.0.1:*'
        );
        const reqOrigin = request?.headers?.get('origin')?.trim();
        if (reqOrigin) {
          try {
            const parsed = new URL(reqOrigin);
            if (
              parsed.hostname === 'localhost' ||
              parsed.hostname === '127.0.0.1'
            ) {
              origins.push(parsed.origin);
            }
          } catch {
            // ignore malformed origin header
          }
        }
      }
      return origins;
    },
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema: {
        user,
        session,
        account,
        verification,
      },
    }),
    emailAndPassword: {
      enabled: process.env.AUTH_DISABLE_PASSWORD?.toLowerCase() !== 'true',
      disableSignUp: process.env.AUTH_DISABLE_SIGNUP?.toLowerCase() === 'true',
      minPasswordLength: 8,
      sendResetPassword: async ({ user: resetUser, url }) => {
        if (detectConfiguredEmailProvider() === 'none') {
          console.warn(
            '[pergunta/auth] Password reset requested, but no email provider is configured.'
          );
          return;
        }
        await sendTransactionalEmail(
          {
            to: resetUser.email,
            subject: 'Reset your Pergunta password',
            text: `Hi ${resetUser.name || resetUser.email},\n\nClick the link below to reset your Pergunta password (valid for 1 hour):\n${url}\n\nIf you did not request this, you can safely ignore this email.`,
          },
          { singleRecipient: true }
        );
      },
    },
    ...(Object.keys(socialProviders).length > 0 ? { socialProviders } : {}),
    plugins,
  });
}

type BetterAuthInstance = ReturnType<typeof buildBetterAuth>;

const globalForBetterAuth = globalThis as typeof globalThis & {
  __perguntaBetterAuth?: BetterAuthInstance;
  __perguntaBetterAuthDb?: AppDatabase;
  __perguntaBetterAuthKey?: string;
};

export async function getBetterAuth(): Promise<BetterAuthInstance> {
  const db = await ensureInitialized();
  const key = [
    getBaseUrl(),
    getAuthSecret().slice(0, 8),
    process.env.AUTH_OIDC_ISSUER ?? '',
    process.env.AUTH_GOOGLE_CLIENT_ID ?? '',
    process.env.AUTH_GITHUB_CLIENT_ID ?? '',
    process.env.AUTH_DISABLE_PASSWORD ?? '',
  ].join('|');

  if (
    !globalForBetterAuth.__perguntaBetterAuth ||
    globalForBetterAuth.__perguntaBetterAuthDb !== db ||
    globalForBetterAuth.__perguntaBetterAuthKey !== key
  ) {
    globalForBetterAuth.__perguntaBetterAuth = buildBetterAuth(db);
    globalForBetterAuth.__perguntaBetterAuthDb = db;
    globalForBetterAuth.__perguntaBetterAuthKey = key;
  }

  return globalForBetterAuth.__perguntaBetterAuth;
}
