import { createNavigation } from 'next-intl/navigation';
import type { ComponentProps } from 'react';
import { routing } from './routing';

const navigation = createNavigation(routing);

export const { redirect, usePathname, useRouter, getPathname } = navigation;

const BaseLink = navigation.Link;

/**
 * Locale-aware Link: `<Link href="/products">` renders `/hi/products` on Hindi pages.
 *
 * Speculative prefetching is OFF by default on the public site:
 *  · a page holds 40+ links (header, mega menu, cards, footer); prefetching them costs phones
 *    data and battery and makes the server render pages nobody asked for;
 *  · with Next 16.4 we observed an intermittent runaway prefetch loop (thousands of requests
 *    for one route) on the default-locale home page while the desktop animation engine was
 *    active. Not prefetching removes that code path entirely.
 * Navigation is still a fast client-side transition to statically generated pages.
 * Re-test before passing `prefetch` explicitly on a link.
 */
export function Link({ prefetch = false, ...props }: ComponentProps<typeof BaseLink>) {
  return <BaseLink prefetch={prefetch} {...props} />;
}
