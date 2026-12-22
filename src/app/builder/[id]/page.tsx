import { notFound, redirect } from 'next/navigation';
import {
  ensurePersonalWorkspace,
  getFormById,
  getUserRoleForForm,
  listScriptRevisions,
  listSubmissionsByFormId,
} from '@/db/queries';
import { getCurrentUser } from '@/lib/auth';
import { stripSecretsForRole } from '@/lib/rbac';
import type { WorkspaceRole } from '@/lib/types';
import {
  FormBuilder,
  type BuilderTab,
} from '@/components/builder/FormBuilder';

export const dynamic = 'force-dynamic';

function resolveInitialTab(raw?: string): BuilderTab {
  if (raw === 'responses' || raw === 'emails' || raw === 'share' || raw === 'embed') {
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
    redirect('/dashboard');
  }

  let form = await getFormById(id);
  if (!form) {
    notFound();
  }

  const resolvedRole = await getUserRoleForForm(form, user);
  if (!resolvedRole) {
    notFound();
  }
  const userRole: WorkspaceRole = resolvedRole;
  form = stripSecretsForRole(form, userRole);

  if (!form.workspaceId) {
    const personalWs = await ensurePersonalWorkspace(user);
    form = { ...form, workspaceId: personalWs.id };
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
      userRole={userRole}
      workspaceId={form.workspaceId ?? null}
    />
  );
}
