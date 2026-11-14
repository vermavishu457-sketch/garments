import Link from 'next/link';
import { notFound } from 'next/navigation';
import { SizeChartForm } from '@/components/admin/catalog/SizeChartForm';
import { PageHeader, Panel } from '@/components/admin/ui';
import { getSizeChartForEdit } from '@/lib/admin/catalog/queries';
import { requirePermission } from '@/lib/auth/session';

export const metadata = { title: 'Edit size chart' };

export default async function EditSizeChartPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission('products');
  const { id } = await params;
  const found = await getSizeChartForEdit(id);
  if (!found) notFound();
  const { chart, usedBy } = found;
  return (
    <>
      <PageHeader title={chart.name} back={{ href: '/admin/size-charts', label: 'Size charts' }} />
      <div className="grid gap-6 xl:grid-cols-[1fr_20rem]">
        <SizeChartForm initial={chart} />
        <Panel
          title={`Used by ${usedBy.length} product${usedBy.length === 1 ? '' : 's'}`}
          description="Changes to this chart appear on all of them."
          className="self-start"
        >
          {usedBy.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No product uses this chart yet. Pick it in a product’s Specs tab.
            </p>
          ) : (
            <ul className="space-y-2 text-sm">
              {usedBy.map((product) => (
                <li key={product.id} className="flex items-center justify-between gap-3">
                  <Link href={`/admin/products/${product.id}`} className="min-w-0 truncate hover:underline">
                    {product.name_en}
                  </Link>
                  <span className="shrink-0 text-xs capitalize text-muted-foreground">{product.status}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}
