import { notFound } from 'next/navigation';
import { getFormById } from '@/db/queries';
import { FormBuilder } from '@/components/builder/FormBuilder';

export const dynamic = 'force-dynamic';

export default async function BuilderPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const form = getFormById(id);

  if (!form) {
    notFound();
  }

  return <FormBuilder initialForm={form} />;
}
