import { ExternalLink } from 'lucide-react';
import { notFound } from 'next/navigation';
import { CategoryForm } from '@/components/admin/catalog/CategoryForm';
import { PageHeader } from '@/components/admin/ui';
import { Button } from '@/components/ui/button';
import { getCategoryForEdit, getCategoryOptions } from '@/lib/admin/catalog/queries';
import { requirePermission } from '@/lib/auth/session';
import { getSiteSettings } from '@/lib/data/settings';
import { SITE_URL } from '@/lib/env';

export const metadata = { title: 'Edit category' };

export default async function EditCategoryPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission('products');
  const { id } = await params;
  const [category, categories, settings] = await Promise.all([
    getCategoryForEdit(id),
    getCategoryOptions(),
    getSiteSettings(),
  ]);
  if (!category) notFound();
  return (
    <>
      <PageHeader
        title={category.name_en}
        back={{ href: '/admin/categories', label: 'Categories' }}
        actions={
          category.is_active ? (
            <Button asChild variant="ghost" size="sm">
              <a href={`/products/${category.slug}`} target="_blank" rel="noreferrer">
                <ExternalLink aria-hidden="true" />
                View on site
              </a>
            </Button>
          ) : null
        }
      />
      {/* keyed by slug + FAQ ids so the form picks up server data (new FAQ ids) after a save */}
      <CategoryForm
        key={`${category.slug}:${category.faqs.map((faq) => faq.id).join(',')}`}
        initial={category}
        categories={categories}
        siteUrl={SITE_URL}
        brandName={settings.brand.name}
      />
    </>
  );
}
