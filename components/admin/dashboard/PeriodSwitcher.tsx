import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PERIOD_LABELS, type Period, type PeriodKey } from '@/lib/admin/dashboard';
import { cn } from '@/lib/utils';

const PRESETS: PeriodKey[] = ['today', '7d', '30d', 'month'];

/**
 * Period filter for the dashboard. Plain links + a GET form, so the choice lives
 * in the URL (shareable, server-rendered) and needs no client JavaScript.
 * One row above everything it scopes; presets first, custom range last.
 */
export function PeriodSwitcher({ period, basePath = '/admin' }: { period: Period; basePath?: string }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <nav
        aria-label="Period"
        className="inline-flex max-w-full gap-1 overflow-x-auto rounded-lg bg-foreground/[0.06] p-1"
      >
        {PRESETS.map((key) => {
          const active = period.key === key;
          return (
            <Link
              key={key}
              href={`${basePath}?period=${key}`}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'inline-flex min-h-9 items-center whitespace-nowrap rounded-md px-3.5 text-sm font-semibold transition-colors',
                active
                  ? 'bg-card text-foreground shadow-soft'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {PERIOD_LABELS[key]}
            </Link>
          );
        })}
      </nav>

      <form method="get" action={basePath} className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="period" value="custom" />
        <label className="text-xs font-medium text-muted-foreground">
          From
          <Input
            type="date"
            name="from"
            required
            defaultValue={period.from}
            max={period.key === 'custom' ? undefined : period.to}
            className="mt-1 h-9 w-[9.5rem]"
          />
        </label>
        <label className="text-xs font-medium text-muted-foreground">
          To
          <Input type="date" name="to" required defaultValue={period.to} className="mt-1 h-9 w-[9.5rem]" />
        </label>
        <Button
          type="submit"
          size="sm"
          variant={period.key === 'custom' ? 'default' : 'secondary'}
          aria-label="Apply custom date range"
        >
          Apply
        </Button>
      </form>
    </div>
  );
}
