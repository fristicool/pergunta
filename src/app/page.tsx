import { listFormsWithCounts } from '@/db/queries';
import { DashboardClient } from '@/components/dashboard/DashboardClient';

export const dynamic = 'force-dynamic';

export default function DashboardPage() {
  const forms = listFormsWithCounts();
  return <DashboardClient initialForms={forms} />;
}
