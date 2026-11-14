'use client';

import type { ReactNode } from 'react';
import { Link, usePathname } from '@/lib/i18n/navigation';
import { cn } from '@/lib/utils';

export type AccountNavItem = { href: string; label: string; icon: ReactNode };

/**
 * Account navigation. `vertical` = desktop side nav, `horizontal` = phone rail that
 * scrolls sideways (CSS only). Client component only to mark the current page.
 */
export function AccountNav({
  items,
  label,
  orientation,
  className,
}: {
  items: AccountNavItem[];
  label: string;
  orientation: 'vertical' | 'horizontal';
  className?: string;
}) {
  const pathname = usePathname();
  const isActive = (href: string) =>
    href === '/account' ? pathname === '/account' : pathname === href || pathname.startsWith(`${href}/`);

  return (
    <nav aria-label={label} className={className}>
      <ul
        className={cn(
          orientation === 'vertical'
            ? 'space-y-0.5'
            : 'flex gap-1 overflow-x-auto px-[clamp(1.25rem,4vw,3rem)] py-2 [-webkit-overflow-scrolling:touch] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        )}
      >
        {items.map((item) => {
          const active = isActive(item.href);
          return (
            <li key={item.href} className={orientation === 'horizontal' ? 'shrink-0' : undefined}>
              <Link
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex min-h-11 items-center gap-2.5 rounded-md px-3 text-sm font-medium transition-colors [&_svg]:size-4 [&_svg]:shrink-0',
                  active
                    ? 'bg-ink text-paper'
                    : 'text-muted-foreground hover:bg-foreground/5 hover:text-foreground',
                  orientation === 'horizontal' && 'whitespace-nowrap',
                )}
              >
                {item.icon}
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
