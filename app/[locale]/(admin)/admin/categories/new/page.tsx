import { CategoryForm } from '@/components/admin/catalog/CategoryForm';
import { SetupNotice } from '@/components/admin/catalog/SetupNotice';
import { PageHeader } from '@/components/admin/ui';
import { catalogDb, emptyCategory, getCategoryOptions } from '@/lib/admin/catalog/queries';
import { requirePermission } from '@/lib/auth/session';
import { getSiteSettings } from '@/lib/data/settings';
import { SITE_URL } from '@/lib/env';

export const metadata = { title: 'Add category' };

export default async function NewCategoryPage() {
  await requirePermission('products');
  const [categories, settings] = await Promise.all([getCategoryOptions(), getSiteSettings()]);
  return (
    <>
      <PageHeader title="Add category" back={{ href: '/admin/categories', label: 'Categories' }} />
      {catalogDb() ? null : <SetupNotice />}
      <CategoryForm
        initial={emptyCategory()}
        categories={categories}
        siteUrl={SITE_URL}
        brandName={settings.brand.name}
      />
    </>
  );
}
