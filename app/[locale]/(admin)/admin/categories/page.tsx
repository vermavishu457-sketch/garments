import { Plus } from 'lucide-react';
import Link from 'next/link';
import { CategoryTree } from '@/components/admin/catalog/CategoryTree';
import { SetupNotice } from '@/components/admin/catalog/SetupNotice';
import { PageHeader } from '@/components/admin/ui';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/misc';
import { catalogDb, listCategories } from '@/lib/admin/catalog/queries';
import { requirePermission } from '@/lib/auth/session';

export const metadata = { title: 'Categories' };

export default async function CategoriesPage() {
  await requirePermission('products');
  const rows = await listCategories();
  return (
    <>
      <PageHeader
        title="Categories"
        description="The catalog menu. Drag the handle to reorder categories within a level; set the parent in the category form to nest one under another."
        actions={
          <Button asChild variant="brand" size="sm">
            <Link href="/admin/categories/new">
              <Plus aria-hidden="true" />
              Add category
            </Link>
          </Button>
        }
      />
      {catalogDb() ? null : <SetupNotice />}
      {rows.length === 0 ? (
        <EmptyState
          title="No categories yet"
          description="Create categories such as T-Shirts, Hoodies or Track Suits, then assign products to them."
          action={
            <Button asChild variant="brand" size="sm">
              <Link href="/admin/categories/new">
                <Plus aria-hidden="true" />
                Add category
              </Link>
            </Button>
          }
        />
      ) : (
        <CategoryTree rows={rows} />
      )}
    </>
  );
}
