import { CollectionForm } from '@/components/admin/catalog/CollectionForm';
import { SetupNotice } from '@/components/admin/catalog/SetupNotice';
import { PageHeader } from '@/components/admin/ui';
import { catalogDb, emptyCollection } from '@/lib/admin/catalog/queries';
import { requirePermission } from '@/lib/auth/session';

export const metadata = { title: 'Add collection' };

export default async function NewCollectionPage() {
  await requirePermission('products');
  return (
    <>
      <PageHeader title="Add collection" back={{ href: '/admin/collections', label: 'Collections' }} />
      {catalogDb() ? null : <SetupNotice />}
      <CollectionForm initial={emptyCollection()} />
    </>
  );
}
