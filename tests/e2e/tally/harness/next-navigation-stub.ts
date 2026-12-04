/** `next/navigation` for the esbuild harness (no Next router). Quit → back to the harness page. */
const router = {
  push(href: string) {
    if (typeof window !== 'undefined') window.history.pushState(null, '', href);
  },
  replace(href: string) {
    if (typeof window !== 'undefined') window.history.replaceState(null, '', href);
  },
  back() {},
  forward() {},
  refresh() {},
  prefetch() {},
};
export function useRouter() {
  return router;
}
export function usePathname() {
  return '/admin/tally';
}
export function useSearchParams() {
  return new URLSearchParams();
}
export function redirect() {}
export function notFound() {}
