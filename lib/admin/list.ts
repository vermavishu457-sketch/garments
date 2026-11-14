/** Helpers for server-side paginated admin lists driven by URL search params. */

export type SearchParams = Record<string, string | string[] | undefined>;

export function param(searchParams: SearchParams, key: string): string | undefined {
  const value = searchParams[key];
  const first = Array.isArray(value) ? value[0] : value;
  return first && first.trim() !== '' ? first.trim() : undefined;
}

export type ListParams = { page: number; pageSize: number; q?: string; from: number; to: number };

export function listParams(searchParams: SearchParams, defaultPageSize = 25): ListParams {
  const page = Math.max(1, Number(param(searchParams, 'page') ?? 1) || 1);
  const pageSize = Math.min(
    100,
    Math.max(5, Number(param(searchParams, 'size') ?? defaultPageSize) || defaultPageSize),
  );
  const from = (page - 1) * pageSize;
  return { page, pageSize, q: param(searchParams, 'q'), from, to: from + pageSize - 1 };
}

/** Build a query string from the current params with some overridden (undefined/'' removes a key). */
export function withParams(
  searchParams: SearchParams,
  overrides: Record<string, string | number | undefined>,
): string {
  const next = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams)) {
    const first = Array.isArray(value) ? value[0] : value;
    if (first) next.set(key, first);
  }
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined || value === '') next.delete(key);
    else next.set(key, String(value));
  }
  const text = next.toString();
  return text ? `?${text}` : '';
}

/** Escape a user search term for a PostgREST `ilike` / `or` filter. */
export function ilikeTerm(q: string): string {
  return `%${q.replace(/[%_,()\\]/g, ' ').trim()}%`;
}

/** IST day boundaries as ISO strings for date filters (yyyy-mm-dd inputs). */
export function istRange(from?: string, to?: string): { gte?: string; lt?: string } {
  const out: { gte?: string; lt?: string } = {};
  if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) out.gte = new Date(`${from}T00:00:00+05:30`).toISOString();
  if (to && /^\d{4}-\d{2}-\d{2}$/.test(to))
    out.lt = new Date(new Date(`${to}T00:00:00+05:30`).getTime() + 86_400_000).toISOString();
  return out;
}
