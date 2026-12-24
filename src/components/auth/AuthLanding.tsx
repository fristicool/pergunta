'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { ArrowRight, ExternalLink, Loader2, ShieldCheck } from 'lucide-react';
import { BrandMark } from '@/components/marketing/BrandMark';

export interface AuthProvidersView {
  emailPassword: boolean;
  signUpDisabled?: boolean;
  passwordResetEnabled?: boolean;
  oidc: {
    enabled: boolean;
    name: string;
    providerId: string;
  };
  google: boolean;
  github: boolean;
  auth0: boolean;
}

interface AuthLandingProps {
  auth0Configured?: boolean;
  providers?: AuthProvidersView;
  inviteToken?: string;
  redirectTo?: string;
  heading?: string;
  subheading?: string;
  hideSignUp?: boolean;
}

const DEFAULT_PROVIDERS: AuthProvidersView = {
  emailPassword: true,
  signUpDisabled: false,
  passwordResetEnabled: false,
  oidc: { enabled: false, name: 'SSO (OIDC)', providerId: 'oidc' },
  google: false,
  github: false,
  auth0: false,
};

export function AuthLanding({
  auth0Configured = false,
  providers,
  inviteToken,
  redirectTo,
  heading,
  subheading,
  hideSignUp = false,
}: AuthLandingProps) {
  const activeProviders: AuthProvidersView = providers ?? {
    ...DEFAULT_PROVIDERS,
    auth0: auth0Configured,
  };

  const postAuthRedirect = inviteToken?.trim()
    ? `/dashboard?invite=${encodeURIComponent(inviteToken.trim())}`
    : redirectTo?.trim() || '/dashboard';

  const [mode, setMode] = useState<'signin' | 'signup' | 'forgot' | 'reset'>(
    'signin'
  );
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [resetToken, setResetToken] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ssoLoading, setSsoLoading] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const token = params.get('token')?.trim();
    if (token) {
      setResetToken(token);
      setMode('reset');
    }
  }, []);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);

    try {
      if (mode === 'forgot') {
        const res = await fetch('/api/auth/request-password-reset', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: email.trim(),
            redirectTo: '/dashboard',
          }),
        });
        const data = (await res.json().catch(() => null)) as {
          message?: string;
          error?: string;
        } | null;
        if (!res.ok) {
          throw new Error(
            data?.message || data?.error || 'Could not request password reset.'
          );
        }
        setNotice(
          data?.message ||
            'If an account exists for that email, a reset link has been sent.'
        );
        return;
      }

      if (mode === 'reset') {
        const res = await fetch('/api/auth/reset-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            newPassword: password,
            token: resetToken ?? '',
          }),
        });
        const data = (await res.json().catch(() => null)) as {
          message?: string;
          error?: string;
        } | null;
        if (!res.ok) {
          throw new Error(
            data?.message || data?.error || 'Invalid or expired reset link.'
          );
        }
        setPassword('');
        setResetToken(null);
        setMode('signin');
        setNotice('Password updated. You can sign in now.');
        return;
      }

      const endpoint =
        mode === 'signin'
          ? '/api/auth/sign-in/email'
          : '/api/auth/sign-up/email';
      const body =
        mode === 'signin'
          ? { email: email.trim(), password }
          : { name: name.trim() || email.trim().split('@')[0], email: email.trim(), password };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      const data = (await res.json().catch(() => null)) as {
        message?: string;
        error?: string;
      } | null;

      if (!res.ok) {
        throw new Error(
          data?.message ||
            data?.error ||
            (mode === 'signin'
              ? 'Invalid email or password.'
              : 'Could not create account.')
        );
      }

      window.location.href = postAuthRedirect;
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Authentication failed. Try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleOAuth = async (
    kind: 'oidc' | 'google' | 'github',
    endpoint: string,
    payload: Record<string, unknown>
  ) => {
    setError(null);
    setSsoLoading(kind);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => null)) as {
        url?: string;
        message?: string;
      } | null;
      if (!res.ok || !data?.url) {
        throw new Error(data?.message || 'Could not start SSO sign-in.');
      }
      window.location.href = data.url;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'SSO sign-in failed.');
      setSsoLoading(null);
    }
  };

  const hasExternalSso =
    activeProviders.oidc.enabled ||
    activeProviders.google ||
    activeProviders.github ||
    activeProviders.auth0;

  return (
    <div className="flex min-h-screen flex-col bg-white text-[#37352F]">
      <header className="flex h-14 items-center justify-between border-b border-[#EBE9E4] px-6">
        <Link
          href="/"
          className="flex items-center gap-2 transition-opacity hover:opacity-80"
        >
          <BrandMark />
          <span className="text-sm font-semibold tracking-[-0.01em] text-[#191919]">
            Pergunta
          </span>
        </Link>

        <div className="flex items-center gap-4 text-[13px]">
          <Link
            href="/"
            className="text-[#787774] transition-colors hover:text-[#191919]"
          >
            Home
          </Link>
          <Link
            href="/docs"
            className="text-[#787774] transition-colors hover:text-[#191919]"
          >
            Docs
          </Link>
          <Link
            href="/pricing"
            className="hidden text-[#787774] transition-colors hover:text-[#191919] sm:inline"
          >
            Pricing
          </Link>
          <Link
            href="/f/event-ticket-vat-checkout"
            className="hidden items-center gap-1 text-[#787774] transition-colors hover:text-[#191919] sm:inline-flex"
          >
            <span>Live demo</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </Link>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-6 py-16">
        <div className="w-full max-w-[420px]">
          <div className="mb-7 text-center">
            <div className="mx-auto mb-4 inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#EBE9E4] bg-[#FAF9F7] text-[#191919]">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <h1 className="text-[26px] font-bold tracking-[-0.03em] text-[#191919]">
              {heading && mode === 'signin'
                ? heading
                : mode === 'signin'
                  ? 'Sign in to Pergunta'
                  : 'Create your workspace'}
            </h1>
            <p className="mt-2 text-[14px] leading-relaxed text-[#787774]">
              {subheading && mode === 'signin'
                ? subheading
                : 'Self-hosted accounts stored directly in your PostgreSQL database. No third-party auth vendor required.'}
            </p>
          </div>

          <div className="rounded-xl border border-[#EBE9E4] bg-white p-6">
            {!activeProviders.emailPassword &&
              !activeProviders.oidc.enabled &&
              !activeProviders.google &&
              !activeProviders.github &&
              !activeProviders.auth0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-[13px] text-amber-900">
                  <p className="font-semibold">No authentication provider enabled</p>
                  <p className="mt-1 text-amber-800">
                    Password login is disabled (<code className="font-mono">AUTH_DISABLE_PASSWORD=true</code>)
                    and no SSO provider is configured. Set <code className="font-mono">AUTH_OIDC_*</code>,
                    Google/GitHub OAuth keys, or re-enable password sign-in.
                  </p>
                </div>
              )}
            {activeProviders.emailPassword && (
              <>
                {!activeProviders.signUpDisabled &&
                  !hideSignUp &&
                  (mode === 'signin' || mode === 'signup') && (
                    <div className="mb-5 grid grid-cols-2 rounded-md border border-[#EBE9E4] bg-[#FAF9F7] p-0.5 text-[13px] font-medium">
                      <button
                        type="button"
                        onClick={() => {
                          setMode('signin');
                          setError(null);
                          setNotice(null);
                        }}
                        className={`rounded-[5px] py-1.5 transition-colors ${
                          mode === 'signin'
                            ? 'bg-white text-[#191919] shadow-2xs'
                            : 'text-[#787774] hover:text-[#37352F]'
                        }`}
                      >
                        Sign in
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMode('signup');
                          setError(null);
                          setNotice(null);
                        }}
                        className={`rounded-[5px] py-1.5 transition-colors ${
                          mode === 'signup'
                            ? 'bg-white text-[#191919] shadow-2xs'
                            : 'text-[#787774] hover:text-[#37352F]'
                        }`}
                      >
                        Create account
                      </button>
                    </div>
                  )}

                <form onSubmit={handleSubmit} className="space-y-3.5">
                  {mode === 'signup' && (
                    <div>
                      <label
                        htmlFor="auth-name"
                        className="mb-1 block text-[12.5px] font-medium text-[#37352F]"
                      >
                        Name
                      </label>
                      <input
                        id="auth-name"
                        type="text"
                        autoComplete="name"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Ada Lovelace"
                        className="h-9 w-full rounded-md border border-[#DCDAD3] bg-white px-3 text-[13.5px] text-[#191919] placeholder:text-[#9B9A97] focus:border-[#E04826] focus:outline-none"
                      />
                    </div>
                  )}

                  {mode !== 'reset' && (
                    <div>
                      <label
                        htmlFor="auth-email"
                        className="mb-1 block text-[12.5px] font-medium text-[#37352F]"
                      >
                        Email
                      </label>
                      <input
                        id="auth-email"
                        type="email"
                        required
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@company.eu"
                        className="h-9 w-full rounded-md border border-[#DCDAD3] bg-white px-3 text-[13.5px] text-[#191919] placeholder:text-[#9B9A97] focus:border-[#E04826] focus:outline-none"
                      />
                    </div>
                  )}

                  {mode !== 'forgot' && (
                    <div>
                      <div className="mb-1 flex items-center justify-between">
                        <label
                          htmlFor="auth-password"
                          className="block text-[12.5px] font-medium text-[#37352F]"
                        >
                          {mode === 'reset' ? 'New password' : 'Password'}
                        </label>
                        {mode === 'signin' &&
                          activeProviders.passwordResetEnabled && (
                            <button
                              type="button"
                              onClick={() => {
                                setMode('forgot');
                                setError(null);
                                setNotice(null);
                              }}
                              className="text-[12px] text-[#787774] hover:text-[#191919] hover:underline"
                            >
                              Forgot password?
                            </button>
                          )}
                      </div>
                      <input
                        id="auth-password"
                        type="password"
                        required
                        minLength={8}
                        autoComplete={
                          mode === 'signin'
                            ? 'current-password'
                            : 'new-password'
                        }
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Minimum 8 characters"
                        className="h-9 w-full rounded-md border border-[#DCDAD3] bg-white px-3 text-[13.5px] text-[#191919] placeholder:text-[#9B9A97] focus:border-[#E04826] focus:outline-none"
                      />
                    </div>
                  )}

                  {notice && (
                    <div
                      role="status"
                      className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-[12.5px] text-emerald-800"
                    >
                      {notice}
                    </div>
                  )}

                  {error && (
                    <div
                      role="alert"
                      className="rounded-md border border-[#F9CFC4] bg-[#FEF3F0] px-3 py-2 text-[12.5px] text-[#B83214]"
                    >
                      {error}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-md bg-[#191919] px-4 text-[14px] font-medium text-white transition-colors hover:bg-[#2F2F2F] disabled:opacity-60"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>
                          {mode === 'signin'
                            ? 'Signing in…'
                            : mode === 'signup'
                              ? 'Creating…'
                              : mode === 'forgot'
                                ? 'Sending…'
                                : 'Updating…'}
                        </span>
                      </>
                    ) : (
                      <>
                        <span>
                          {mode === 'signin'
                            ? 'Sign in'
                            : mode === 'signup'
                              ? 'Create account'
                              : mode === 'forgot'
                                ? 'Send reset link'
                                : 'Update password'}
                        </span>
                        <ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </button>

                  {(mode === 'forgot' || mode === 'reset') && (
                    <button
                      type="button"
                      onClick={() => {
                        setMode('signin');
                        setError(null);
                        setNotice(null);
                      }}
                      className="block w-full pt-1 text-center text-[12.5px] text-[#787774] hover:text-[#191919]"
                    >
                      Back to sign in
                    </button>
                  )}
                </form>
              </>
            )}

            {hasExternalSso && (
              <div
                className={`space-y-2.5 ${
                  activeProviders.emailPassword
                    ? 'mt-5 border-t border-[#EBE9E4] pt-5'
                    : ''
                }`}
              >
                {activeProviders.oidc.enabled && (
                  <button
                    type="button"
                    disabled={ssoLoading !== null}
                    onClick={() =>
                      void handleOAuth('oidc', '/api/auth/sign-in/oauth2', {
                        providerId: activeProviders.oidc.providerId,
                        callbackURL: postAuthRedirect,
                      })
                    }
                    className="flex h-9 w-full items-center justify-center rounded-md border border-[#DCDAD3] bg-white px-4 text-[13.5px] font-medium text-[#191919] hover:bg-[#FAF9F7] disabled:opacity-60"
                  >
                    {ssoLoading === 'oidc'
                      ? 'Redirecting…'
                      : `Continue with ${activeProviders.oidc.name}`}
                  </button>
                )}

                {activeProviders.google && (
                  <button
                    type="button"
                    disabled={ssoLoading !== null}
                    onClick={() =>
                      void handleOAuth('google', '/api/auth/sign-in/social', {
                        provider: 'google',
                        callbackURL: postAuthRedirect,
                      })
                    }
                    className="flex h-9 w-full items-center justify-center rounded-md border border-[#DCDAD3] bg-white px-4 text-[13.5px] font-medium text-[#191919] hover:bg-[#FAF9F7] disabled:opacity-60"
                  >
                    {ssoLoading === 'google'
                      ? 'Redirecting…'
                      : 'Continue with Google'}
                  </button>
                )}

                {activeProviders.github && (
                  <button
                    type="button"
                    disabled={ssoLoading !== null}
                    onClick={() =>
                      void handleOAuth('github', '/api/auth/sign-in/social', {
                        provider: 'github',
                        callbackURL: postAuthRedirect,
                      })
                    }
                    className="flex h-9 w-full items-center justify-center rounded-md border border-[#DCDAD3] bg-white px-4 text-[13.5px] font-medium text-[#191919] hover:bg-[#FAF9F7] disabled:opacity-60"
                  >
                    {ssoLoading === 'github'
                      ? 'Redirecting…'
                      : 'Continue with GitHub'}
                  </button>
                )}

                {activeProviders.auth0 && (
                  <a
                    href="/auth/login?returnTo=/dashboard"
                    className="flex h-9 w-full items-center justify-center rounded-md border border-[#DCDAD3] bg-white px-4 text-[13.5px] font-medium text-[#191919] hover:bg-[#FAF9F7]"
                  >
                    Continue with Auth0
                  </a>
                )}
              </div>
            )}

            <p className="mt-5 text-center text-[12px] text-[#9B9A97]">
              Published forms at <code className="font-mono">/f/[slug]</code>{' '}
              remain publicly accessible to respondents.
            </p>
          </div>

          <div className="mt-4 text-center">
            <Link
              href="/f/event-ticket-vat-checkout"
              className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#E04826] hover:text-[#C53B1B] hover:underline"
            >
              <span>Preview public demo form</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
