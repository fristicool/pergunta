import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getFormBySlug, getPublicFormBySlug } from '@/db/queries';
import {
  createKvAdapter,
  runBeforeLoadAsync,
} from '@/lib/engine/server-runner';
import type { FormRecord } from '@/lib/types';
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
  const form = getPublicFormBySlug(slug);
  if (!form) {
    return {
      title: 'Form Not Found — ScriptForm',
    };
  }
  return {
    title: `${form.title} — ScriptForm`,
    description: form.description || undefined,
  };
}

export default async function LiveFormPage({
  params,
  searchParams,
}: LiveFormPageProps) {
  const { slug } = await params;
  const resolvedSearchParams = await searchParams;

  const form = getFormBySlug(slug);
  if (!form) {
    notFound();
  }

  // Execute server-side onBeforeLoad hook BEFORE rendering (with real KV & server secrets)
  const beforeLoadResult = await runBeforeLoadAsync(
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
    },
    {
      kvStore: createKvAdapter(form.id, { dryRun: false }),
    }
  );

  // Strip server secrets & allowedDomains before serializing form props to client HTML
  const publicForm: FormRecord = {
    ...form,
    scriptConfig: { allowedDomains: [], secrets: {} },
  };

  const initialDebug =
    isTruthyFlag(getParamValue(resolvedSearchParams, 'debug')) ||
    isTruthyFlag(getParamValue(resolvedSearchParams, 'preview'));

  const isEmbed = isTruthyFlag(getParamValue(resolvedSearchParams, 'embed'));

  return (
    <FormRunner
      form={publicForm}
      ssrBootstrap={beforeLoadResult}
      initialDebug={initialDebug}
      isEmbed={isEmbed}
      urlParams={resolvedSearchParams}
    />
  );
}
