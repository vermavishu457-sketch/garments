import { notFound } from 'next/navigation';
import { ProductEditor } from '@/components/admin/catalog/ProductEditor';
import { PageHeader } from '@/components/admin/ui';
import { getCategoryOptions, getProductForEdit, getSizeChartOptions } from '@/lib/admin/catalog/queries';
import { isAiTranslateConfigured } from '@/lib/ai/translate';
import { requirePermission } from '@/lib/auth/session';
import { getSiteSettings } from '@/lib/data/settings';
import { SITE_URL } from '@/lib/env';

export const metadata = { title: 'Edit product' };

export default async function EditProductPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission('products');
  const { id } = await params;
  const [product, categories, sizeCharts, settings] = await Promise.all([
    getProductForEdit(id),
    getCategoryOptions(),
    getSizeChartOptions(),
    getSiteSettings(),
  ]);
  if (!product) notFound();
  return (
    <>
      <PageHeader title={product.name_en} back={{ href: '/admin/products', label: 'Products' }} />
      <ProductEditor
        initial={product}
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
