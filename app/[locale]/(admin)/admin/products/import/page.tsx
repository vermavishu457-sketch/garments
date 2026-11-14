import { ImportWizard } from '@/components/admin/catalog/ImportWizard';
import { SetupNotice } from '@/components/admin/catalog/SetupNotice';
import { PageHeader } from '@/components/admin/ui';
import { catalogDb } from '@/lib/admin/catalog/queries';
import { requirePermission } from '@/lib/auth/session';

export const metadata = { title: 'Import products' };

export default async function ImportProductsPage() {
  await requirePermission('products');
  return (
    <>
      <PageHeader
        title="Import products from CSV"
        description="Create or update many products and variants at once. Products are matched by slug and variants by SKU. Categories must already exist."
        back={{ href: '/admin/products', label: 'Products' }}
      />
      {catalogDb() ? null : <SetupNotice />}
      <ImportWizard />
    </>
  );
}
