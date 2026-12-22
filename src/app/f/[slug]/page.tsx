import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import {
  getFormBySlug,
  getFormWorkspaceEntitlements,
  getPublicFormBySlug,
  getUserRoleForForm,
  resolveRuntimeForm,
  toPublicForm,
} from '@/db/queries';
import { getCurrentUser } from '@/lib/auth';
import { canRolePerform } from '@/lib/rbac';
import { SHOWCASE_PUBLIC_SLUGS } from '@/lib/site';
import {
  createKvAdapter,
  runBeforeLoadAsync,
} from '@/lib/engine/server-runner';
import { FormRunner } from '@/components/runner/FormRunner';

export const dynamic = 'force-dynamic';

type RawSearchParams = Record<string, string | string[] | undefined>;

interface LiveFormPageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<RawSearchParams>;
}

function getParamValue(
  params: RawSearchParams,
  key: string
): string | undefined {
  const value = params[key];
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value[0];
  return undefined;
}

function isTruthyFlag(value: string | undefined): boolean {
  return value === '1' || value === 'true';
}

export async function generateMetadata({
  params,
}: LiveFormPageProps): Promise<Metadata> {
  const { slug } = await params;
  const form = await getPublicFormBySlug(slug);
  if (!form) {
    return {
      title: 'Form Not Found',
      robots: {
        index: false,
        follow: false,
      },
    };
  }
  const isPublicShowcase = SHOWCASE_PUBLIC_SLUGS.has(form.slug);
  return {
    title: form.title,
    description: form.description || undefined,
    ...(isPublicShowcase
      ? {
          alternates: { canonical: `/f/${form.slug}` },
          robots: { index: true, follow: true },
        }
      : {
          robots: { index: false, follow: false },
        }),
  };
}

export default async function LiveFormPage({
  params,
  searchParams,
}: LiveFormPageProps) {
  const [{ slug }, resolvedSearchParams, user] = await Promise.all([
    params,
    searchParams,
    getCurrentUser(),
  ]);

  const rawForm = await getFormBySlug(slug);
  if (!rawForm) {
    notFound();
  }

  const wantsStaging =
    isTruthyFlag(getParamValue(resolvedSearchParams, 'staging')) ||
    isTruthyFlag(getParamValue(resolvedSearchParams, 'preview'));
  const userRole = user ? await getUserRoleForForm(rawForm, user) : null;
  const canEdit = Boolean(userRole);
  const canInspectScripts = canRolePerform(userRole, 'edit_scripts');
  const useDraft = wantsStaging && canEdit;

  // Serve published snapshot in production when available (draft isolated for staging/preview)
  const form = resolveRuntimeForm(rawForm, { allowDraft: useDraft });

  // Execute server-side onBeforeLoad hook BEFORE rendering (with real KV & server secrets)
  const rawBeforeLoad = await runBeforeLoadAsync(
    form.serverScript,
    {
      formMeta: {
        id: form.id,
        slug: form.slug,
        title: form.title,
        description: form.description,
      },
      urlParams: resolvedSearchParams,
      scriptConfig: form.scriptConfig,
      user,
    },
    {
      kvStore: createKvAdapter(form.id, { dryRun: false }),
    }
  );

  // Strip debug telemetry from public SSR bootstrap unless caller can edit scripts
  const beforeLoadResult = canInspectScripts
    ? rawBeforeLoad
    : {
        ...rawBeforeLoad,
        logs: [],
        outboundRequests: [],
        kvChanges: [],
      };

  // Strip serverScript, emailConfig, secrets, fixtures, snapshot & owner IDs before SSR serialization
  const { entitlements } = await getFormWorkspaceEntitlements(rawForm);
  const sanitized = toPublicForm(form);
  const publicForm =
    entitlements.multiTenant && !entitlements.hideBranding
      ? {
          ...sanitized,
          theme: { ...sanitized.theme, hideBranding: false },
        }
      : sanitized;

  const initialDebug =
    canInspectScripts &&
    (isTruthyFlag(getParamValue(resolvedSearchParams, 'debug')) ||
      isTruthyFlag(getParamValue(resolvedSearchParams, 'preview')));

  const isEmbed = isTruthyFlag(getParamValue(resolvedSearchParams, 'embed'));
  const rawEmbedTheme = getParamValue(resolvedSearchParams, 'theme');
  const embedTheme =
    rawEmbedTheme === 'light' || rawEmbedTheme === 'dark'
      ? rawEmbedTheme
      : undefined;
  const embedId = getParamValue(resolvedSearchParams, 'embedId')?.trim() || undefined;
  const transparentBg = isTruthyFlag(
    getParamValue(resolvedSearchParams, 'transparent')
  );

  return (
    <FormRunner
      form={publicForm}
      ssrBootstrap={beforeLoadResult}
      initialDebug={initialDebug}
      isEmbed={isEmbed}
      embedTheme={embedTheme}
      embedId={embedId}
      transparentBg={transparentBg}
      canEdit={canEdit}
      isStaging={useDraft}
      urlParams={resolvedSearchParams}
    />
  );
}
