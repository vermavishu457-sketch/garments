'use client';

import Image from 'next/image';
import { useEffect, useState } from 'react';
import { whenIdle } from '@/components/motion/use-desktop-motion';
import { Link } from '@/lib/i18n/navigation';
import { formatINR } from '@/lib/utils';
import { getRecentlyViewedAction, type RecentProduct } from '../actions';

const STORAGE_KEY = 'recently_viewed';
const MAX_ITEMS = 9;

/**
 * "Recently viewed" — a convenience, not primary content: the ids live in the
 * visitor's localStorage and the cards are fetched after the page is idle, so
 * the static product page stays identical (and cacheable) for everyone.
 * Renders nothing until there is something to show.
 */
export function RecentlyViewed({
  productId,
  locale,
  title,
  moqLabel,
}: {
  productId: string;
  locale: string;
  title: string;
  /** contains the literal token {count} */
  moqLabel: string;
}) {
  const [items, setItems] = useState<RecentProduct[]>([]);

  useEffect(() => {
    let alive = true;
    const cancel = whenIdle(() => {
      let previous: string[] = [];
      try {
        const stored: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '[]');
        if (Array.isArray(stored)) previous = stored.filter((v): v is string => typeof v === 'string');
        const others = previous.filter((id) => id !== productId).slice(0, MAX_ITEMS - 1);
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify([productId, ...others]));
        previous = others;
      } catch {
        return; // storage blocked / corrupt → simply no strip
      }
      if (previous.length === 0) return;
      getRecentlyViewedAction(previous, locale)
        .then((products) => {
          if (alive) setItems(products);
        })
        .catch(() => undefined);
    });
    return () => {
      alive = false;
      cancel();
    };
  }, [productId, locale]);

  if (items.length === 0) return null;
  return (
    <section aria-labelledby="recent-heading" className="container mt-section-sm">
      <h2 id="recent-heading" className="text-display-sm">
        {title}
      </h2>
      <ul className="snap-rail mt-6">
        {items.map((item) => (
          <li key={item.id} className="w-[42vw] sm:w-48 lg:w-52">
            <Link href={item.href} className="group block">
              <span className="relative block aspect-[4/5] overflow-hidden rounded-lg bg-paper-200">
                {item.image ? (
                  <Image
                    src={item.image}
                    alt=""
                    fill
                    sizes="(min-width: 1024px) 13rem, 42vw"
                    unoptimized={item.image.endsWith('.svg')}
                    className="object-cover transition-transform duration-500 ease-out lg:group-hover:scale-[1.04]"
                  />
                ) : null}
              </span>
              <span className="mt-2.5 block text-xs uppercase tracking-wider text-muted-foreground">
                {item.category}
              </span>
              <span className="mt-0.5 block text-sm font-semibold leading-snug group-hover:text-brand-strong">
                {item.name}
              </span>
              <span className="mt-1 block text-sm tabular-nums text-muted-foreground">
                {item.price !== null
                  ? formatINR(item.price)
                  : item.moq !== null
                    ? moqLabel.replace('{count}', String(item.moq))
                    : null}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
