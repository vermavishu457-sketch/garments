import { PageHeader } from '@/components/admin/ui';
import { requirePermission } from '@/lib/auth/session';

export const metadata = { title: 'Dashboard' };

/** Placeholder – replaced by the KPI dashboard. */
export default async function AdminDashboardPage() {
  await requirePermission('dashboard');
  return <PageHeader title="Dashboard" />;
}
