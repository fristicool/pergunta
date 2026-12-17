import Link from 'next/link';
import { ArrowRight, ExternalLink, KeyRound, ShieldCheck } from 'lucide-react';

interface AuthLandingProps {
  auth0Configured: boolean;
}

export function AuthLanding({ auth0Configured }: AuthLandingProps) {
  return (
    <div className="flex min-h-screen flex-col bg-white text-[#37352F]">
      <header className="flex h-14 items-center justify-between border-b border-[#EBEBEA] px-6">
        <div className="flex items-center gap-2">
          <span
            className="flex h-5 w-5 items-center justify-center rounded-[5px] bg-[#191919] text-white"
            aria-hidden="true"
          >
            <svg
              viewBox="0 0 16 16"
              fill="none"
              className="h-3 w-3"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M11 4.5C11 3.67 9.88 3 8.2 3C6.43 3 5.25 3.74 5.25 4.85C5.25 6.08 6.42 6.55 8.15 7.02C9.88 7.49 11 8.05 11 9.4C11 10.67 9.75 11.5 7.9 11.5C6.15 11.5 5 10.72 5 9.8" />
            </svg>
          </span>
          <span className="text-sm font-semibold tracking-[-0.01em] text-[#37352F]">
            ScriptForm
          </span>
        </div>

        <div className="flex items-center gap-3 text-[13px]">
          <Link
            href="/f/event-ticket-vat-checkout"
            className="inline-flex items-center gap-1 text-[#787774] transition-colors hover:text-[#37352F]"
          >
            <span>Live demo form</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </Link>
          {auth0Configured && (
            <a
              href="/auth/login"
              className="inline-flex h-8 items-center rounded-md bg-[#191919] px-3 text-[13px] font-medium text-white transition-colors hover:bg-[#2F2F2F]"
            >
              Sign in
            </a>
          )}
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-6 py-16">
        <div className="w-full max-w-[440px]">
          <div className="mb-8 text-center">
            <div className="mx-auto mb-4 inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#EBEBEA] bg-[#FBFBFB] text-[#37352F]">
              {auth0Configured ? (
                <ShieldCheck className="h-5 w-5" />
              ) : (
                <KeyRound className="h-5 w-5" />
              )}
            </div>
            <h1 className="text-[28px] font-bold tracking-[-0.03em] text-[#37352F]">
              {auth0Configured
                ? 'Sign in to ScriptForm'
                : 'Connect Auth0 to continue'}
            </h1>
            <p className="mt-2 text-[14px] leading-relaxed text-[#787774]">
              {auth0Configured
                ? 'Build Tally-style forms with schema-aware JavaScript hooks, persistent KV state, and sandboxed server actions.'
                : 'Add your Auth0 v4 credentials in .env.local to protect your workspace, forms, and submissions.'}
            </p>
          </div>

          {auth0Configured ? (
            <div className="space-y-3 rounded-lg border border-[#EBEBEA] bg-white p-6">
              <a
                href="/auth/login"
                className="flex h-10 w-full items-center justify-center gap-2 rounded-md bg-[#191919] px-4 text-[14px] font-medium text-white transition-colors hover:bg-[#2F2F2F]"
              >
                <span>Sign in with Auth0</span>
                <ArrowRight className="h-4 w-4" />
              </a>

              <a
                href="/auth/login?screen_hint=signup"
                className="flex h-10 w-full items-center justify-center rounded-md border border-[#DFDFDE] bg-white px-4 text-[14px] font-medium text-[#37352F] transition-colors hover:bg-[#F7F7F5]"
              >
                Create account
              </a>

              <p className="pt-2 text-center text-[12px] text-[#9B9A97]">
                Published forms at <code className="font-mono">/f/[slug]</code>{' '}
                remain publicly accessible to respondents.
              </p>
            </div>
          ) : (
            <div className="space-y-4 rounded-lg border border-[#EBEBEA] bg-[#FBFBFB] p-5 text-[13px]">
              <div className="font-medium text-[#37352F]">
                1. Copy <code className="font-mono text-[12px]">.env.example</code>{' '}
                to <code className="font-mono text-[12px]">.env.local</code>
              </div>

              <pre className="overflow-x-auto rounded-md border border-[#EBEBEA] bg-white p-3 font-mono text-[12px] leading-relaxed text-[#37352F]">
{`APP_BASE_URL=http://localhost:3000
AUTH0_DOMAIN=your-tenant.us.auth0.com
AUTH0_CLIENT_ID=your-client-id
AUTH0_CLIENT_SECRET=your-client-secret
AUTH0_SECRET=<openssl rand -hex 32>`}
              </pre>

              <div className="space-y-1 text-[12px] text-[#787774]">
                <div className="font-medium text-[#37352F]">
                  2. Set Auth0 Application URLs
                </div>
                <div>
                  Allowed Callback URL:{' '}
                  <code className="font-mono text-[#37352F]">
                    http://localhost:3000/auth/callback
                  </code>
                </div>
                <div>
                  Allowed Logout URL:{' '}
                  <code className="font-mono text-[#37352F]">
                    http://localhost:3000
                  </code>
                </div>
              </div>

              <div className="border-t border-[#EBEBEA] pt-3">
                <Link
                  href="/f/event-ticket-vat-checkout"
                  className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#0070D7] hover:underline"
                >
                  <span>Preview public demo form</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
