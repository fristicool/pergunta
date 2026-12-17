import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getPublicFormBySlug } from '@/db/queries';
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

  const form = getPublicFormBySlug(slug);
  if (!form) {
    notFound();
  }

  const initialDebug =
    isTruthyFlag(getParamValue(resolvedSearchParams, 'debug')) ||
    isTruthyFlag(getParamValue(resolvedSearchParams, 'preview'));

  const isEmbed = isTruthyFlag(getParamValue(resolvedSearchParams, 'embed'));

  return (
    <FormRunner
      form={form}
      initialDebug={initialDebug}
      isEmbed={isEmbed}
      urlParams={resolvedSearchParams}
    />
  );
}
