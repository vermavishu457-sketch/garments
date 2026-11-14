import { SetupNotice } from '@/components/admin/catalog/SetupNotice';
import { SizeChartForm } from '@/components/admin/catalog/SizeChartForm';
import { PageHeader } from '@/components/admin/ui';
import { catalogDb, emptySizeChart } from '@/lib/admin/catalog/queries';
import { requirePermission } from '@/lib/auth/session';

export const metadata = { title: 'Add size chart' };

export default async function NewSizeChartPage() {
  await requirePermission('products');
  return (
    <>
      <PageHeader title="Add size chart" back={{ href: '/admin/size-charts', label: 'Size charts' }} />
      {catalogDb() ? null : <SetupNotice />}
      <SizeChartForm initial={emptySizeChart()} />
    </>
  );
}
