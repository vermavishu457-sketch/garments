import { Download, Plus, Upload } from 'lucide-react';
import Link from 'next/link';
import { ProductsTable } from '@/components/admin/catalog/ProductsTable';
import { SetupNotice } from '@/components/admin/catalog/SetupNotice';
import { FilterBar, PageHeader, Pagination } from '@/components/admin/ui';
import { ActionButton } from '@/components/forms/ActionForm';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/input';
import { Alert, EmptyState } from '@/components/ui/misc';
import { removeDemoData } from '@/lib/admin/catalog/product-actions';
import { catalogDb, getCategoryOptions, listProducts, productFilters } from '@/lib/admin/catalog/queries';
import { withParams, type SearchParams } from '@/lib/admin/list';
import { requirePermission } from '@/lib/auth/session';
import { getSiteSettings } from '@/lib/data/settings';

export const metadata = { title: 'Products' };

export default async function ProductsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requirePermission('products');
  const sp = await searchParams;
  const filters = productFilters(sp);
  const [{ rows, total, list, demoCount }, categories, settings] = await Promise.all([
    listProducts(sp),
    getCategoryOptions(),
    getSiteSettings(),
  ]);
  const hasFilters = Boolean(list.q) || Object.values(filters).some(Boolean);
  const categoryNames = Object.fromEntries(categories.map((c) => [c.id, c.name]));

  return (
    <>
      <PageHeader
        title="Products"
        description="Everything you sell: retail variants, bulk tier prices, images and SEO. Filters stay in the URL."
        actions={
          <>
            <Button asChild variant="outline" size="sm">
              {/* plain <a>: file download; exports the current filters */}
              <a
                href={`/api/admin/products/export${withParams(sp, { page: undefined, size: undefined })}`}
                download
              >
                <Download aria-hidden="true" />
                Export CSV
              </a>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/admin/products/import">
                <Upload aria-hidden="true" />
                Import CSV
              </Link>
            </Button>
            <Button asChild variant="brand" size="sm">
              <Link href="/admin/products/new">
                <Plus aria-hidden="true" />
                Add product
              </Link>
            </Button>
          </>
        }
      />
      {catalogDb() ? null : <SetupNotice />}

      {demoCount > 0 ? (
        <Alert
          tone="info"
          title={`${demoCount} demo product${demoCount === 1 ? '' : 's'} in the catalog`}
          className="mb-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p>
              Sample products, categories, size charts and FAQs are labelled “Demo”. Their names and prices
              are placeholders, not yours – remove them before going live.
            </p>
            <ActionButton
              action={removeDemoData}
              variant="outline"
              size="sm"
              confirm="Delete ALL demo data (sample products with their variants and tier prices, demo categories, size charts and FAQs)? Your own products are not touched. This cannot be undone."
            >
              Remove demo data
            </ActionButton>
          </div>
        </Alert>
      ) : null}

      <FilterBar q={list.q} placeholder="Product name or slug">
        <NativeSelect
          name="category"
          defaultValue={filters.category ?? ''}
          aria-label="Category"
          className="h-10 w-auto max-w-[13rem]"
        >
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {'— '.repeat(c.depth)}
              {c.name}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect
          name="status"
          defaultValue={filters.status ?? ''}
          aria-label="Status"
          className="h-10 w-auto"
        >
          <option value="">All statuses</option>
          <option value="published">Published</option>
          <option value="draft">Draft</option>
          <option value="archived">Archived</option>
        </NativeSelect>
        <NativeSelect
          name="channel"
          defaultValue={filters.channel ?? ''}
          aria-label="Sales channel"
          className="h-10 w-auto"
        >
          <option value="">Retail + B2B</option>
          <option value="retail">Retail enabled</option>
          <option value="b2b">B2B enabled</option>
        </NativeSelect>
        <NativeSelect
          name="demo"
          defaultValue={filters.demo ?? ''}
          aria-label="Demo data"
          className="h-10 w-auto"
        >
          <option value="">Real + demo</option>
          <option value="no">Real products only</option>
          <option value="yes">Demo only</option>
        </NativeSelect>
        <label className="flex h-10 items-center gap-2 px-1 text-sm">
          <input
            type="checkbox"
            name="featured"
            value="1"
            defaultChecked={filters.featured}
            className="size-4 accent-ink"
          />
          Featured
        </label>
        {hasFilters ? (
          <Button asChild variant="ghost" size="sm" className="h-10">
            <Link href="/admin/products">Reset</Link>
          </Button>
        ) : null}
      </FilterBar>

      {rows.length === 0 ? (
        <EmptyState
          title={hasFilters ? 'No products match these filters' : 'No products yet'}
          description={
            hasFilters
              ? 'Change or reset the filters.'
              : 'Add your first product, or import many at once from a CSV file.'
          }
          action={
            hasFilters ? undefined : (
              <Button asChild variant="brand" size="sm">
                <Link href="/admin/products/new">
                  <Plus aria-hidden="true" />
                  Add product
                </Link>
              </Button>
            )
          }
        />
      ) : (
        <ProductsTable
          rows={rows}
          categoryNames={categoryNames}
          lowStockThreshold={settings.commerce.low_stock_threshold}
        />
      )}
      <Pagination
        page={list.page}
        pageSize={list.pageSize}
        total={total}
        searchParams={sp}
        basePath="/admin/products"
      />
    </>
  );
}
