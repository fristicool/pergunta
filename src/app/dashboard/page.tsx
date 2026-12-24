import type { Metadata } from 'next';
import {
  acceptWorkspaceInviteByToken,
  ensurePersonalWorkspace,
  ensureUserHasStarterForm,
  listFormsWithCounts,
  listWorkspacesForUser,
} from '@/db/queries';
import { isPlatformAdminUser } from '@/lib/admin';
import { getCurrentUser } from '@/lib/auth';
import { getAuthProvidersStatus } from '@/lib/better-auth';
import { AuthLanding } from '@/components/auth/AuthLanding';
import { DashboardClient } from '@/components/dashboard/DashboardClient';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Dashboard',
  robots: {
    index: false,
    follow: false,
  },
};

interface DashboardPageProps {
  searchParams: Promise<{
    view?: string;
    workspace?: string;
    billing?: string;
    plan?: string;
    invite?: string;
  }>;
}

export default async function DashboardPage({
  searchParams,
}: DashboardPageProps) {
  const [{ view, workspace, billing, plan, invite }, user] = await Promise.all([
    searchParams,
    getCurrentUser(),
  ]);

  if (!user) {
    const providers = getAuthProvidersStatus();
    return (
      <AuthLanding
        auth0Configured={providers.auth0}
        providers={providers}
        inviteToken={invite}
      />
    );
  }

  if (invite && invite.trim().length >= 16) {
    await acceptWorkspaceInviteByToken(invite, user);
  }

  await ensureUserHasStarterForm(user.sub);
  await ensurePersonalWorkspace(user);
  const [forms, workspaces] = await Promise.all([
    listFormsWithCounts(user.sub, {
      email: user.email,
      emailVerified: user.emailVerified,
    }),
    listWorkspacesForUser(user),
  ]);
  const initialView =
    view === 'templates'
      ? 'templates'
      : view === 'payments'
        ? 'payments'
        : view === 'team'
          ? 'team'
          : view === 'billing'
            ? 'billing'
            : view === 'tokens'
              ? 'tokens'
              : 'forms';
  const billingNotice =
    billing === 'success' || billing === 'canceled' ? billing : null;
  const highlightedPlan =
    plan === 'free' || plan === 'pro' || plan === 'team' ? plan : null;

  return (
    <DashboardClient
      initialForms={forms}
      initialWorkspaces={workspaces}
      initialView={initialView}
      initialWorkspaceId={workspace}
      billingNotice={billingNotice}
      highlightedPlan={highlightedPlan}
      isPlatformAdmin={isPlatformAdminUser(user)}
      user={user}
    />
  );
}
