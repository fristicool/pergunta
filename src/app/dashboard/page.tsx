import type { Metadata } from 'next';
import { ensureUserHasStarterForm, listFormsWithCounts } from '@/db/queries';
import { getCurrentUser } from '@/lib/auth';
import { isAuth0Configured } from '@/lib/auth0';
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
  searchParams: Promise<{ view?: string }>;
}

export default async function DashboardPage({
  searchParams,
}: DashboardPageProps) {
  const [{ view }, user] = await Promise.all([searchParams, getCurrentUser()]);

  if (!user) {
    return <AuthLanding auth0Configured={isAuth0Configured()} />;
  }

  await ensureUserHasStarterForm(user.sub);
  const forms = await listFormsWithCounts(user.sub);
  const initialView = view === 'templates' ? 'templates' : 'forms';

  return (
    <DashboardClient
      initialForms={forms}
      initialView={initialView}
      user={user}
    />
  );
}
