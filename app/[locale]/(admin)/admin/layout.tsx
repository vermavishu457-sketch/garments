import { ExternalLink, LogOut } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { AdminMobileNav } from '@/components/admin/AdminMobileNav';
import { AdminNav } from '@/components/admin/AdminNav';
import { NotificationBell } from '@/components/admin/NotificationBell';
import { Badge } from '@/components/ui/badge';
import { ADMIN_NAV } from '@/lib/admin/nav';
import { getAdminCounts } from '@/lib/admin/counts';
import { can } from '@/lib/auth/permissions';
import { requireStaff } from '@/lib/auth/session';
import { getSiteSettings } from '@/lib/data/settings';

export const metadata: Metadata = {
  title: { default: 'Admin', template: '%s · Admin' },
  robots: { index: false, follow: false },
};

// Admin pages are always rendered per request for the signed-in staff member.
export const dynamic = 'force-dynamic';

/**
 * Admin shell. `requireStaff()` verifies the session with Supabase Auth and reads
 * the role from `profiles` on the server (never from the client); every page
 * additionally calls `requirePermission(...)` and every action `staffAction(...)`.
 * Desktop-optimised, fully usable on a phone, no decorative animation.
 */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const user = await requireStaff();
  const [settings, counts] = await Promise.all([getSiteSettings(), getAdminCounts().catch(() => ({}))]);
  const groups = ADMIN_NAV.map((group) => ({
    ...group,
    items: group.items.filter((item) => can(user.profile, item.permission)),
  })).filter((group) => group.items.length > 0);

  return (
    <div className="min-h-dvh bg-paper-200/60 lg:grid lg:grid-cols-[15.5rem_1fr]">
      <aside className="section-ink sticky top-0 hidden h-dvh overflow-y-auto lg:block" data-lenis-prevent>
        <div className="px-6 pt-5">
          <Link href="/admin" className="font-display text-xl font-medium">
            {settings.brand.name}
          </Link>
          <p className="text-[0.6875rem] font-semibold uppercase tracking-[0.18em] text-paper/40">Admin</p>
        </div>
        <AdminNav groups={groups} counts={counts} />
      </aside>

      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-border bg-card/95 px-4 backdrop-blur lg:px-8">
          <div className="flex items-center gap-2">
            <AdminMobileNav groups={groups} counts={counts} brand={settings.brand.name} />
            <Link
              href="/"
              target="_blank"
              className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
            >
              View site
              <ExternalLink className="size-3.5" aria-hidden="true" />
            </Link>
          </div>
          <div className="flex items-center gap-3">
            <NotificationBell userId={user.id} />
            <div className="hidden text-right text-xs leading-tight sm:block">
              <p className="font-semibold">{user.profile.full_name || user.email}</p>
              <p className="text-muted-foreground">{user.email}</p>
            </div>
            <Badge variant={user.profile.role === 'admin' ? 'default' : 'neutral'} className="capitalize">
              {user.profile.role}
            </Badge>
            <form action="/auth/signout" method="post">
              <button
                type="submit"
                className="grid size-9 place-items-center rounded-md text-muted-foreground hover:bg-foreground/5 hover:text-foreground"
                aria-label="Sign out"
              >
                <LogOut className="size-4" aria-hidden="true" />
              </button>
            </form>
          </div>
        </header>
        <main id="main" className="mx-auto w-full max-w-[1500px] px-4 py-6 lg:px-8 lg:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}
