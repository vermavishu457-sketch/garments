import { cn, truncate } from '@/lib/utils';

/**
 * Approximation of a Google result. Google rewrites titles and descriptions freely,
 * so the counters are guidance (about 60 / 160 characters fit), not hard limits.
 */
export function SnippetPreview({
  title,
  description,
  url,
  className,
}: {
  title: string;
  description: string;
  url: string;
  className?: string;
}) {
  let host = url;
  let crumbs: string[] = [];
  try {
    const parsed = new URL(url);
    host = parsed.host;
    crumbs = parsed.pathname.split('/').filter(Boolean);
  } catch {
    // relative or incomplete URL: show it as typed
  }
  const counter = (length: number, max: number) => (
    <span
      className={cn('tabular-nums', length > max ? 'font-semibold text-amber-700' : 'text-muted-foreground')}
    >
      {length}/{max}
    </span>
  );
  return (
    <div className={cn('space-y-2', className)}>
      <div
        className="rounded-lg border border-border bg-white p-4 font-sans"
        aria-label="Search result preview"
      >
        <p className="truncate text-xs text-[#4d5156]">
          {host}
          {crumbs.map((crumb) => ` › ${crumb}`).join('')}
        </p>
        <p className="mt-1 truncate text-lg leading-snug text-[#1a0dab]">
          {truncate(title || 'Page title', 65)}
        </p>
        <p className="mt-1 line-clamp-2 text-sm leading-snug text-[#4d5156]">
          {truncate(description || 'Add a description to control what appears here.', 165)}
        </p>
      </div>
      <p className="flex gap-4 text-xs text-muted-foreground">
        <span>Title {counter(title.length, 60)}</span>
        <span>Description {counter(description.length, 160)}</span>
      </p>
    </div>
  );
}
