/**
 * Validation for the redirects manager (pure, isomorphic).
 *
 * proxy.ts matches the request path WITHOUT its locale prefix against `from_path`
 * and re-adds the visitor's locale to internal targets, so both sides are stored
 * without `/hi` or `/en`.
 */

export type RedirectRule = { from: string; to: string };

const RESERVED = ['/admin', '/api', '/auth', '/account', '/login', '/_next'];

/** Normalise + validate a "from" path. Returns the clean path or an error message. */
export function cleanFromPath(input: string): { ok: true; path: string } | { ok: false; error: string } {
  let path = input.trim();
  if (!path.startsWith('/') || path.startsWith('//'))
    return { ok: false, error: 'Must start with a single /' };
  if (/[?#\s]/.test(path)) return { ok: false, error: 'Use the path only (no ?, # or spaces)' };
  if (path.length > 1) path = path.replace(/\/+$/, '');
  if (path === '/' || path === '') return { ok: false, error: 'The home page cannot be redirected' };
  if (/^\/(en|hi)(\/|$)/.test(path)) {
    return { ok: false, error: 'Leave out the language prefix (/hi): the rule applies to both languages' };
  }
  if (RESERVED.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))) {
    return { ok: false, error: 'This path is used by the system and cannot be redirected' };
  }
  if (path.length > 300) return { ok: false, error: 'Path is too long' };
  return { ok: true, path };
}

/** Normalise + validate a target: an internal path (no locale prefix) or an absolute http(s) URL. */
export function cleanToPath(input: string): { ok: true; path: string } | { ok: false; error: string } {
  const value = input.trim();
  if (/^https?:\/\//i.test(value)) {
    try {
      return { ok: true, path: new URL(value).toString() };
    } catch {
      return { ok: false, error: 'Enter a valid URL' };
    }
  }
  if (!value.startsWith('/') || value.startsWith('//')) {
    return { ok: false, error: 'Enter a path starting with / or a full https:// URL' };
  }
  if (/\s/.test(value)) return { ok: false, error: 'Paths cannot contain spaces' };
  if (/^\/(en|hi)(\/|$)/.test(value)) {
    return { ok: false, error: 'Leave out the language prefix (/hi): visitors keep their language' };
  }
  if (value.length > 500) return { ok: false, error: 'Target is too long' };
  return { ok: true, path: value.length > 1 ? value.replace(/\/+$/, '') : value };
}

/** Path part of an internal target, comparable with a `from` path. */
function targetPath(to: string): string | null {
  if (/^https?:\/\//i.test(to)) return null; // leaves the site: cannot loop through our rules
  const path = to.split(/[?#]/)[0]!.replace(/\/+$/, '');
  return path || '/';
}

/**
 * Would adding `candidate` create a loop (A → A, or A → B → … → A) given the other
 * active rules? Follows the chain from the candidate's target.
 */
export function createsLoop(candidate: RedirectRule, others: RedirectRule[]): boolean {
  const rules = new Map(
    others.filter((rule) => rule.from !== candidate.from).map((rule) => [rule.from, rule.to]),
  );
  rules.set(candidate.from, candidate.to);
  let current = targetPath(candidate.to);
  for (let hops = 0; current !== null && hops <= rules.size; hops++) {
    if (current === candidate.from) return true;
    const next = rules.get(current);
    if (next === undefined) return false;
    current = targetPath(next);
  }
  return false;
}
