import { notFound, redirect } from 'next/navigation';
import {
  claimUnownedFormsForUser,
  getFormById,
  listScriptRevisions,
  listSubmissionsByFormId,
} from '@/db/queries';
import { getCurrentUser } from '@/lib/auth';
import { isAuth0Configured } from '@/lib/auth0';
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
  const [{ id }, resolvedSearch, user] = await Promise.all([
    params,
    searchParams,
    getCurrentUser(),
  ]);

  if (!user) {
    if (isAuth0Configured()) {
      redirect(`/auth/login?returnTo=${encodeURIComponent(`/builder/${id}`)}`);
    }
    redirect('/dashboard');
  }

  let form = await getFormById(id);
  if (!form) {
    notFound();
  }

  if (!form.ownerId) {
    await claimUnownedFormsForUser(user.sub);
    form = { ...form, ownerId: user.sub };
  } else if (form.ownerId !== user.sub) {
    notFound();
  }

  const [submissions, revisions] = await Promise.all([
    listSubmissionsByFormId(id),
    listScriptRevisions(id),
  ]);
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
