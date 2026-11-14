import { createNavigation } from 'next-intl/navigation';
import { routing } from './routing';

/** Locale-aware Link / router: `<Link href="/products">` renders `/hi/products` on Hindi pages. */
export const { Link, redirect, usePathname, useRouter, getPathname } = createNavigation(routing);
