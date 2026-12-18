import { Auth0Client } from '@auth0/nextjs-auth0/server';

const globalForAuth0 = globalThis as typeof globalThis & {
  __perguntaAuth0?: Auth0Client;
};

function normalizeAuth0Domain(raw?: string): string {
  if (!raw) return '';
  return raw
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '');
}

export function isAuth0Configured(): boolean {
  const domain = normalizeAuth0Domain(process.env.AUTH0_DOMAIN);
  const clientId = process.env.AUTH0_CLIENT_ID?.trim() ?? '';
  const clientSecret = process.env.AUTH0_CLIENT_SECRET?.trim() ?? '';
  const secret = process.env.AUTH0_SECRET?.trim() ?? '';

  return (
    domain.length > 0 &&
    clientId.length > 0 &&
    clientSecret.length > 0 &&
    secret.length >= 16
  );
}

export function getAuth0Client(): Auth0Client | null {
  if (!isAuth0Configured()) {
    return null;
  }

  if (!globalForAuth0.__perguntaAuth0) {
    const domain = normalizeAuth0Domain(process.env.AUTH0_DOMAIN);
    const appBaseUrl =
      process.env.APP_BASE_URL?.trim() || 'http://localhost:3000';

    globalForAuth0.__perguntaAuth0 = new Auth0Client({
      domain,
      clientId: process.env.AUTH0_CLIENT_ID!.trim(),
      clientSecret: process.env.AUTH0_CLIENT_SECRET!.trim(),
      secret: process.env.AUTH0_SECRET!.trim(),
      appBaseUrl,
      signInReturnToPath: '/dashboard',
      authorizationParameters: {
        scope: 'openid profile email',
      },
    });
  }

  return globalForAuth0.__perguntaAuth0;
}
