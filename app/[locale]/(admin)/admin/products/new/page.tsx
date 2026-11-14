import { ProductEditor } from '@/components/admin/catalog/ProductEditor';
import { SetupNotice } from '@/components/admin/catalog/SetupNotice';
import { PageHeader } from '@/components/admin/ui';
import {
  catalogDb,
  emptyProduct,
  getCategoryOptions,
  getSizeChartOptions,
} from '@/lib/admin/catalog/queries';
import { isAiTranslateConfigured } from '@/lib/ai/translate';
import { requirePermission } from '@/lib/auth/session';
import { getSiteSettings } from '@/lib/data/settings';
import { SITE_URL } from '@/lib/env';

export const metadata = { title: 'Add product' };

export default async function NewProductPage() {
  await requirePermission('products');
  const [categories, sizeCharts, settings] = await Promise.all([
    getCategoryOptions(),
    getSizeChartOptions(),
    getSiteSettings(),
  ]);
  return (
    <>
      <PageHeader
        title="Add product"
        description="Fill the tabs in any order and save. A product stays a draft until you set its status to Published."
        back={{ href: '/admin/products', label: 'Products' }}
      />
      {catalogDb() ? null : <SetupNotice />}
      <ProductEditor
        initial={emptyProduct()}
        categories={categories}
        sizeCharts={sizeCharts}
        siteUrl={SITE_URL}
        brandName={settings.brand.name}
        defaultVisibility={settings.catalog.b2b_price_visibility}
        aiConfigured={isAiTranslateConfigured()}
      />
    </>
  );
}
