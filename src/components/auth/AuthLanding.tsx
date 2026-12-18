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
              <path d="M5.5 12.5V3.5H9C10.52 3.5 11.5 4.4 11.5 5.85C11.5 7.3 10.52 8.2 9 8.2H5.5" />
            </svg>
          </span>
          <span className="text-sm font-semibold tracking-[-0.01em] text-[#37352F]">
            Pergunta
          </span>
        </div>

        <div className="flex items-center gap-4 text-[13px]">
          <Link
            href="/"
            className="text-[#787774] transition-colors hover:text-[#37352F]"
          >
            Home
          </Link>
          <Link
            href="/docs"
            className="text-[#787774] transition-colors hover:text-[#37352F]"
          >
            Docs
          </Link>
          <Link
            href="/f/event-ticket-vat-checkout"
            className="hidden items-center gap-1 text-[#787774] transition-colors hover:text-[#37352F] sm:inline-flex"
          >
            <span>Live demo</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </Link>
          {auth0Configured && (
            <a
              href="/auth/login?returnTo=/dashboard"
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
                ? 'Sign in to Pergunta'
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
                href="/auth/login?returnTo=/dashboard"
                className="flex h-10 w-full items-center justify-center gap-2 rounded-md bg-[#191919] px-4 text-[14px] font-medium text-white transition-colors hover:bg-[#2F2F2F]"
              >
                <span>Sign in with Auth0</span>
                <ArrowRight className="h-4 w-4" />
              </a>

              <a
                href="/auth/login?screen_hint=signup&returnTo=/dashboard"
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
