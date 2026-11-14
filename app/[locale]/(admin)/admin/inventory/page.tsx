import Link from 'next/link';
import { InventoryTable } from '@/components/admin/catalog/InventoryTable';
import { SetupNotice } from '@/components/admin/catalog/SetupNotice';
import { FilterBar, PageHeader, Pagination } from '@/components/admin/ui';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/input';
import { Alert, EmptyState } from '@/components/ui/misc';
import { catalogDb, getCategoryOptions, listInventory } from '@/lib/admin/catalog/queries';
import { param, withParams, type SearchParams } from '@/lib/admin/list';
import { requirePermission } from '@/lib/auth/session';
import { getSiteSettings } from '@/lib/data/settings';

export const metadata = { title: 'Inventory' };

export default async function InventoryPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requirePermission('products');
  const sp = await searchParams;
  const settings = await getSiteSettings();
  const threshold = settings.commerce.low_stock_threshold;
  const [{ rows, total, list, productName }, categories] = await Promise.all([
    listInventory(sp, threshold),
    getCategoryOptions(),
  ]);
  const product = param(sp, 'product');
  const stock = param(sp, 'stock');
  const hasFilters = Boolean(list.q || product || param(sp, 'category') || stock || param(sp, 'inactive'));

  return (
    <>
      <PageHeader
        title="Inventory"
        description={`Quick-edit stock and retail prices per variant. Rows at or below ${threshold} pieces are highlighted as low stock (change the threshold in Site settings → Commerce).`}
      />
      {catalogDb() ? null : <SetupNotice />}

      {product ? (
        <Alert tone="info" className="mb-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p>
              Showing variants of <strong>{productName ?? 'one product'}</strong>.
            </p>
            <div className="flex gap-2">
              <Button asChild variant="outline" size="sm">
                <Link href={`/admin/products/${product}`}>Open product</Link>
              </Button>
              <Button asChild variant="ghost" size="sm">
                <Link href={`/admin/inventory${withParams(sp, { product: undefined, page: undefined })}`}>
                  Show all products
                </Link>
              </Button>
            </div>
          </div>
        </Alert>
      ) : null}

      <FilterBar q={list.q} placeholder="SKU, colour or product name">
        {product ? <input type="hidden" name="product" value={product} /> : null}
        <NativeSelect
          name="category"
          defaultValue={param(sp, 'category') ?? ''}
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
          name="stock"
          defaultValue={stock ?? ''}
          aria-label="Stock level"
          className="h-10 w-auto"
        >
          <option value="">Any stock level</option>
          <option value="low">Low stock (≤ {threshold})</option>
          <option value="out">Out of stock</option>
        </NativeSelect>
        <label className="flex h-10 items-center gap-2 px-1 text-sm">
          <input
            type="checkbox"
            name="inactive"
            value="1"
            defaultChecked={param(sp, 'inactive') === '1'}
            className="size-4 accent-ink"
          />
          Include inactive
        </label>
        {hasFilters ? (
          <Button asChild variant="ghost" size="sm" className="h-10">
            <Link href="/admin/inventory">Reset</Link>
          </Button>
        ) : null}
      </FilterBar>

      {rows.length === 0 ? (
        <EmptyState
          title={hasFilters ? 'No variants match these filters' : 'No variants yet'}
          description={
            hasFilters
              ? stock
                ? 'Nothing is running low. Made-to-order products are not counted.'
                : 'Change or reset the filters.'
              : 'Variants are created in the product editor (Variants tab).'
          }
        />
      ) : (
        // keyed by the query so unsaved edits never leak from one page / filter to another
        <InventoryTable key={withParams(sp, {})} rows={rows} lowStockThreshold={threshold} />
      )}
      <Pagination
        page={list.page}
        pageSize={list.pageSize}
        total={total}
        searchParams={sp}
        basePath="/admin/inventory"
      />
    </>
  );
}
