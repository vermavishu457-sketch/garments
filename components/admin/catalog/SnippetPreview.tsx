import { truncate } from '@/lib/utils';

/**
 * Approximation of a Google result. Google cuts by pixel width, not characters, so
 * ~60 / ~160 characters are guides: the preview truncates the same way to make
 * over-long text obvious while typing.
 */
export function SnippetPreview({
  title,
  description,
  url,
}: {
  title: string;
  description: string;
  url: string;
}) {
  let host = url;
  let path = '';
  try {
    const parsed = new URL(url);
    host = parsed.host;
    path = parsed.pathname.split('/').filter(Boolean).join(' › ');
  } catch {
    // relative or incomplete URL while typing: show it as-is
  }
  return (
    <div className="rounded-lg border border-border bg-white p-4 text-left font-[arial,sans-serif]">
      <p className="mb-2 text-[0.6875rem] font-semibold uppercase tracking-wide text-muted-foreground">
        Search result preview
      </p>
      <p className="truncate text-xs text-[#4d5156]">
        <span className="text-[#202124]">{host}</span>
        {path ? ` › ${path}` : ''}
      </p>
      <p className="mt-1 text-lg leading-snug text-[#1a0dab]">{truncate(title || 'Page title', 60)}</p>
      <p className="mt-1 text-sm leading-snug text-[#4d5156]">
        {truncate(
          description || 'Add a description: one or two sentences that say what this is and who it is for.',
          160,
        )}
      </p>
    </div>
  );
}
