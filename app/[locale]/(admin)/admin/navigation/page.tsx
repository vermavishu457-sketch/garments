import Link from 'next/link';
import { NavigationEditor } from '@/components/admin/content/NavigationEditor';
import { PageHeader } from '@/components/admin/ui';
import { Alert } from '@/components/ui/misc';
import { NAV_MENUS, builtInMenu, type NavMenu } from '@/lib/admin/content/nav-defaults';
import { param, type SearchParams } from '@/lib/admin/list';
import { requirePermission } from '@/lib/auth/session';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';
import { cn } from '@/lib/utils';
import type { Tables } from '@/types/database';

export const metadata = { title: 'Navigation' };

const MENU_LABELS: Record<NavMenu, string> = {
  header: 'Header',
  footer: 'Footer columns',
  mobile: 'Mobile menu',
  legal: 'Footer legal links',
};

export default async function NavigationPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requirePermission('content');
  const requested = param(await searchParams, 'menu');
  const menu: NavMenu = NAV_MENUS.find((m) => m === requested) ?? 'header';
  const configured = isAdminClientConfigured();

  let all: Tables<'navigation'>[] = [];
  if (configured) {
    const { data } = await createAdminClient().from('navigation').select('*').order('sort_order');
    all = data ?? [];
  }
  const defaults = await builtInMenu(menu);

  return (
    <>
      <PageHeader
        title="Navigation"
        description="Header, footer and mobile menus in English and Hindi. Each menu shows the built-in default until you customise it here; changes go live within seconds."
      />
      {!configured ? (
        <Alert tone="warning" title="Demo mode" className="mb-4">
          Connect Supabase to edit the menus. The site is showing the built-in defaults.
        </Alert>
      ) : null}
      <nav
        aria-label="Menus"
        className="mb-5 inline-flex max-w-full gap-1 overflow-x-auto rounded-lg bg-foreground/[0.06] p-1"
      >
        {NAV_MENUS.map((key) => {
          const customised = all.some((row) => row.menu === key);
          return (
            <Link
              key={key}
              href={key === 'header' ? '/admin/navigation' : `/admin/navigation?menu=${key}`}
              aria-current={key === menu ? 'page' : undefined}
              className={cn(
                'inline-flex min-h-10 items-center gap-2 whitespace-nowrap rounded-md px-4 py-2 text-sm font-semibold text-muted-foreground transition-colors',
                key === menu && 'bg-card text-foreground shadow-soft',
              )}
            >
              {MENU_LABELS[key]}
              <span
                className={cn('size-1.5 rounded-full', customised ? 'bg-brand' : 'bg-foreground/20')}
                title={customised ? 'Customised' : 'Using the default'}
              />
              <span className="sr-only">{customised ? '(customised)' : '(default)'}</span>
            </Link>
          );
        })}
      </nav>
      {/* key: a fresh editor per menu, so dialogs and optimistic state never leak between menus */}
      <NavigationEditor
        key={menu}
        menu={menu}
        rows={all.filter((row) => row.menu === menu)}
        defaults={defaults}
      />
    </>
  );
}
