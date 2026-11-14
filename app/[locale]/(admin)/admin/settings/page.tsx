import { PageHeader } from '@/components/admin/ui';
import { SiteSettingsForms } from '@/components/admin/settings/SiteSettingsForms';
import { Alert } from '@/components/ui/misc';
import { loadAdminSettings } from '@/lib/admin/settings/load';
import { requirePermission } from '@/lib/auth/session';

export const metadata = { title: 'Site settings' };

export default async function SiteSettingsPage() {
  await requirePermission('settings');
  const data = await loadAdminSettings();
  const samples = Object.values(data.placeholders).reduce((sum, fields) => sum + fields.length, 0);

  return (
    <>
      <PageHeader
        title="Site settings"
        description="Business details used across the site, invoices and e-mails. Each section saves on its own and the live site updates within seconds."
      />
      {!data.configured ? (
        <Alert tone="warning" title="Demo mode" className="mb-5">
          Connect Supabase to save settings. The values below are the built-in placeholders.
        </Alert>
      ) : data.settings.isPlaceholder || samples > 0 ? (
        <Alert tone="warning" title="Placeholder content is still live" className="mb-5">
          {data.settings.isPlaceholder
            ? 'The Brand section has never been saved, so the public site shows a “placeholder content” ribbon. '
            : ''}
          {samples > 0
            ? `${samples} value${samples === 1 ? '' : 's'} in Brand / Contact still hold sample text (marked “Placeholder: replace”). `
            : ''}
          Replace them with your real details before launch.
        </Alert>
      ) : null}
      <SiteSettingsForms data={data} />
    </>
  );
}
