'use client';

import { Search, ShoppingBag, User } from 'lucide-react';
import { useEffect, useState } from 'react';
import { whenIdle } from '@/components/motion/use-desktop-motion';
import { CART_EVENT, type CartCounts } from '@/lib/cart/events';
import { Link } from '@/lib/i18n/navigation';

type Me = { signedIn: boolean; isStaff: boolean; cart: CartCounts };

/**
 * Per-visitor header state (cart count, account link). Public pages are static,
 * so this small island fetches `/api/me` after idle instead of making the whole
 * page dynamic. Primary content never depends on it.
 */
export function HeaderActions({
  labels,
}: {
  labels: { search: string; cart: string; account: string; signIn: string };
}) {
  const [me, setMe] = useState<Me | null>(null);

  useEffect(() => {
    let alive = true;
    const cancel = whenIdle(() => {
      fetch('/api/me', { credentials: 'same-origin' })
        .then((res) => (res.ok ? (res.json() as Promise<Me>) : null))
        .then((data) => {
          if (alive && data) setMe(data);
        })
        .catch(() => undefined);
    }, 1500);
    const onCart = (event: Event) => {
      const detail = (event as CustomEvent<CartCounts>).detail;
      setMe((prev) => ({ signedIn: prev?.signedIn ?? false, isStaff: prev?.isStaff ?? false, cart: detail }));
    };
    window.addEventListener(CART_EVENT, onCart);
    return () => {
      alive = false;
      cancel();
      window.removeEventListener(CART_EVENT, onCart);
    };
  }, []);

  const count = (me?.cart.retail ?? 0) + (me?.cart.bulk ?? 0);
  const iconButton =
    'relative grid size-11 place-items-center rounded-md transition-colors hover:bg-foreground/5';

  return (
    <div className="flex items-center">
      <Link href="/products?search=1" className={iconButton} aria-label={labels.search}>
        <Search className="size-5" aria-hidden="true" />
      </Link>
      <Link
        href={me?.isStaff ? '/admin' : me?.signedIn ? '/account' : '/login'}
        className={`${iconButton} hidden sm:grid`}
        aria-label={me?.signedIn ? labels.account : labels.signIn}
      >
        <User className="size-5" aria-hidden="true" />
      </Link>
      <Link
        href="/cart"
        className={iconButton}
        aria-label={count > 0 ? `${labels.cart} (${count})` : labels.cart}
      >
        <ShoppingBag className="size-5" aria-hidden="true" />
        {count > 0 ? (
          <span className="absolute right-1 top-1 grid min-w-[1.125rem] place-items-center rounded-full bg-brand px-1 text-[0.625rem] font-bold leading-[1.125rem] text-brand-foreground">
            {count > 99 ? '99+' : count}
          </span>
        ) : null}
      </Link>
    </div>
  );
}
