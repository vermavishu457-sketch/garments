import { PageHeader } from '@/components/admin/ui';
import {
  PincodeRules,
  ShippingCalculator,
  ShippingRulesSection,
  ShippingZones,
} from '@/components/admin/settings/ShippingSettings';
import { Alert } from '@/components/ui/misc';
import { param, type SearchParams } from '@/lib/admin/list';
import { loadAdminSettings } from '@/lib/admin/settings/load';
import { requirePermission } from '@/lib/auth/session';
import { createAdminClient } from '@/lib/supabase/admin';
import type { Tables } from '@/types/database';

export const metadata = { title: 'Shipping rules' };

const PIN_LIMIT = 200;

export default async function ShippingSettingsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requirePermission('settings');
  const pin = (param(await searchParams, 'pin') ?? '').replace(/\D/g, '').slice(0, 6);
  const { settings, savedKeys, configured } = await loadAdminSettings();

  let zones: Tables<'shipping_zones'>[] = [];
  let rules: Tables<'pincode_rules'>[] = [];
  let totalRules = 0;
  if (configured) {
    const supabase = createAdminClient();
    let ruleQuery = supabase
      .from('pincode_rules')
      .select('*', { count: 'exact' })
      .order('created_at', { ascending: false })
      .limit(PIN_LIMIT);
    if (pin) ruleQuery = ruleQuery.like('pincode', `${pin}%`);
    const [zoneResult, ruleResult] = await Promise.all([
      supabase.from('shipping_zones').select('*').order('sort_order').order('name'),
      ruleQuery,
    ]);
    zones = zoneResult.data ?? [];
    rules = ruleResult.data ?? [];
    totalRules = ruleResult.count ?? 0;
  }

  return (
    <>
      <PageHeader
        title="Shipping rules"
        description="How delivery charges, free shipping, COD and delivery estimates are worked out for orders placed on the website."
        back={{ href: '/admin/settings', label: 'Site settings' }}
      />
      {!configured ? (
        <Alert tone="warning" title="Demo mode" className="mb-5">
          Connect Supabase to save shipping rules. The values below are placeholders.
        </Alert>
      ) : null}
      <div className="space-y-6">
        <ShippingRulesSection initial={settings.shipping} saved={savedKeys.includes('shipping')} />
        <ShippingZones zones={zones} />
        <PincodeRules rules={rules} total={totalRules} query={pin} />
        <ShippingCalculator />
      </div>
    </>
  );
}
