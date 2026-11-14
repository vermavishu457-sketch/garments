import { CouponForm } from '@/components/admin/catalog/CouponForm';
import { SetupNotice } from '@/components/admin/catalog/SetupNotice';
import { PageHeader } from '@/components/admin/ui';
import { catalogDb } from '@/lib/admin/catalog/queries';
import { requirePermission } from '@/lib/auth/session';

export const metadata = { title: 'Add coupon' };

export default async function NewCouponPage() {
  await requirePermission('marketing');
  return (
    <>
      <PageHeader title="Add coupon" back={{ href: '/admin/coupons', label: 'Coupons' }} />
      {catalogDb() ? null : <SetupNotice />}
      <CouponForm coupon={null} />
    </>
  );
}
