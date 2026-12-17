import { notFound } from 'next/navigation';
import {
  getFormById,
  listScriptRevisions,
  listSubmissionsByFormId,
} from '@/db/queries';
import {
  FormBuilder,
  type BuilderTab,
} from '@/components/builder/FormBuilder';

export const dynamic = 'force-dynamic';

function resolveInitialTab(raw?: string): BuilderTab {
  if (raw === 'responses' || raw === 'share') {
    return raw;
  }
  return 'build';
}

export default async function BuilderPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const [{ id }, resolvedSearch] = await Promise.all([params, searchParams]);
  const form = getFormById(id);

  if (!form) {
    notFound();
  }

  const submissions = listSubmissionsByFormId(id);
  const revisions = listScriptRevisions(id);
  const initialTab = resolveInitialTab(resolvedSearch.tab);

  return (
    <FormBuilder
      initialForm={form}
      initialSubmissions={submissions}
      initialRevisions={revisions}
      initialTab={initialTab}
    />
  );
}
