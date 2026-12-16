import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getFormBySlug } from '@/db/queries';
import { FormRunner } from '@/components/runner/FormRunner';

export const dynamic = 'force-dynamic';

interface LiveFormPageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ debug?: string; preview?: string }>;
}

export async function generateMetadata({
  params,
}: LiveFormPageProps): Promise<Metadata> {
  const { slug } = await params;
  const form = getFormBySlug(slug);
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
  const { debug, preview } = await searchParams;

  const form = getFormBySlug(slug);
  if (!form) {
    notFound();
  }

  const initialDebug =
    debug === '1' ||
    debug === 'true' ||
    preview === '1' ||
    preview === 'true';

  return <FormRunner form={form} initialDebug={initialDebug} />;
}
