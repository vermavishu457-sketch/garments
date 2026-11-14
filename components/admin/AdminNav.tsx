'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { AdminNavGroup } from '@/lib/admin/nav';
import { cn } from '@/lib/utils';
import { NAV_ICONS } from './nav-icons';

/** Sidebar navigation (already filtered by the user's permissions on the server). */
export function AdminNav({
  groups,
  counts,
  onNavigate,
}: {
  groups: AdminNavGroup[];
  counts: Record<string, number>;
  onNavigate?: () => void;
}) {
  const pathname = usePathname().replace(/^\/(en|hi)(?=\/)/, '');
  const allHrefs = groups.flatMap((g) => g.items.map((i) => i.href));
  const isActive = (href: string) => {
    if (href === '/admin') return pathname === '/admin';
    if (pathname !== href && !pathname.startsWith(`${href}/`)) return false;
    // a more specific sibling (e.g. /admin/customers/b2b) wins over its parent
    return !allHrefs.some(
      (other) =>
        other !== href &&
        other.startsWith(`${href}/`) &&
        (pathname === other || pathname.startsWith(`${other}/`)),
    );
  };
  return (
    <nav aria-label="Admin" className="space-y-5 px-3 py-4">
      {groups.map((group) => (
        <div key={group.title}>
          <p className="mb-1.5 px-3 text-[0.6875rem] font-semibold uppercase tracking-[0.14em] text-paper/40">
            {group.title}
          </p>
          <ul className="space-y-0.5">
            {group.items.map((item) => {
              const Icon = NAV_ICONS[item.icon] ?? NAV_ICONS.dashboard!;
              const active = isActive(item.href);
              const count = item.badge ? (counts[item.badge] ?? 0) : 0;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'flex min-h-9 items-center gap-2.5 rounded-md px-3 py-1.5 text-sm transition-colors',
                      active
                        ? 'bg-paper/10 font-semibold text-paper'
                        : 'text-paper/70 hover:bg-paper/5 hover:text-paper',
                    )}
                  >
                    <Icon className="size-4 shrink-0" aria-hidden="true" />
                    <span className="flex-1 truncate">{item.label}</span>
                    {count > 0 ? (
                      <span
                        className="rounded-full bg-brand px-1.5 text-[0.6875rem] font-bold leading-5 text-brand-foreground"
                        aria-label={`${count} pending`}
                      >
                        {count > 99 ? '99+' : count}
                      </span>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
