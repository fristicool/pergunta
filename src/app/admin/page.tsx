import type { Metadata } from 'next';
import Link from 'next/link';
import { ShieldAlert } from 'lucide-react';
import {
  getPlatformAdminOverview,
  listAllWorkspacesForAdmin,
} from '@/db/queries';
import {
  getPlatformAdminDiagnostics,
  isPlatformAdminUser,
} from '@/lib/admin';
import { getCurrentUser } from '@/lib/auth';
import { getAuthProvidersStatus } from '@/lib/better-auth';
import { AdminPortalClient } from '@/components/admin/AdminPortalClient';
import { AuthLanding } from '@/components/auth/AuthLanding';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Admin Portal',
  robots: {
    index: false,
    follow: false,
  },
};

export default async function AdminPage() {
  const user = await getCurrentUser();

  if (!user) {
    const providers = getAuthProvidersStatus();
    return (
      <AuthLanding
        auth0Configured={providers.auth0}
        providers={providers}
        redirectTo="/admin"
        heading="Sign in to Admin Portal"
        subheading="Sign in with your authorized Pergunta administrator email."
        hideSignUp
      />
    );
  }

  if (!isPlatformAdminUser(user)) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#FAF9F7] px-6 text-center text-[#191919]">
        <div className="max-w-md space-y-4 rounded-xl border border-[#EBE9E4] bg-white p-8">
          <div className="mx-auto inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#F9CFC4] bg-[#FEF3F0] text-[#E04826]">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <h1 className="text-[22px] font-bold tracking-[-0.02em]">
            Access denied
          </h1>
          <p className="text-[14px] leading-relaxed text-[#6F6D66]">
            Signed in as{' '}
            <code className="rounded bg-[#FAF9F7] px-1.5 py-0.5 font-mono text-[12.5px] text-[#191919]">
              {user.email || user.sub}
            </code>
            , which is not listed in{' '}
            <code className="rounded bg-[#FAF9F7] px-1 py-0.5 font-mono text-[12px]">
              PERGUNTA_ADMIN_EMAILS
            </code>
            .
          </p>
          <div className="flex items-center justify-center gap-3 pt-2">
            <Link
              href="/dashboard"
              className="inline-flex h-9 items-center rounded-md bg-[#191919] px-4 text-[13px] font-medium text-white hover:bg-[#2F2F2F]"
            >
              Back to Dashboard
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const [overview, workspaces, diagnostics] = await Promise.all([
    getPlatformAdminOverview(),
    listAllWorkspacesForAdmin(),
    getPlatformAdminDiagnostics(),
  ]);

  return (
    <AdminPortalClient
      initialOverview={overview}
      initialWorkspaces={workspaces}
      initialDiagnostics={diagnostics}
      user={user}
    />
  );
}
