import { listFormsWithCounts } from '@/db/queries';
import { DashboardClient } from '@/components/dashboard/DashboardClient';

export const dynamic = 'force-dynamic';

interface DashboardPageProps {
  searchParams: Promise<{ view?: string }>;
}

export default async function DashboardPage({
  searchParams,
}: DashboardPageProps) {
  const { view } = await searchParams;
  const forms = listFormsWithCounts();
  const initialView = view === 'templates' ? 'templates' : 'forms';

  return <DashboardClient initialForms={forms} initialView={initialView} />;
}
