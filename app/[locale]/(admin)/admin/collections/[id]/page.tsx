import { notFound } from 'next/navigation';
import { CollectionForm } from '@/components/admin/catalog/CollectionForm';
import { PageHeader } from '@/components/admin/ui';
import { getCollectionForEdit } from '@/lib/admin/catalog/queries';
import { requirePermission } from '@/lib/auth/session';

export const metadata = { title: 'Edit collection' };

export default async function EditCollectionPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission('products');
  const { id } = await params;
  const collection = await getCollectionForEdit(id);
  if (!collection) notFound();
  return (
    <>
      <PageHeader title={collection.name_en} back={{ href: '/admin/collections', label: 'Collections' }} />
      <CollectionForm initial={collection} />
    </>
  );
}
