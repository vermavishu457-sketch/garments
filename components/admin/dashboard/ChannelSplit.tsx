import { CHANNEL_LABELS, CHART } from '@/components/admin/charts/theme';
import type { ChannelSplit as Split } from '@/lib/admin/dashboard';
import { formatINR } from '@/lib/utils';

const ORDER = ['b2b', 'd2c'] as const;

/**
 * B2B vs D2C: one whole split in two. A thin segmented bar next to its figures
 * (the list carries name, orders, amount and share; each row's swatch is the legend),
 * instead of a two-slice pie.
 */
export function ChannelSplit({ split }: { split: Split }) {
  const total = split.b2b.amount + split.d2c.amount;
  const share = (amount: number) => (total > 0 ? Math.round((amount / total) * 100) : 0);
  return (
    <div>
      <div
        className="flex h-2 gap-0.5 overflow-hidden rounded-full"
        role="img"
        aria-label={`B2B ${share(split.b2b.amount)}% of sales, D2C ${share(split.d2c.amount)}%`}
      >
        {ORDER.map((key) =>
          split[key].amount > 0 ? (
            <span
              key={key}
              style={{ background: CHART[key], width: `${(split[key].amount / total) * 100}%` }}
            />
          ) : null,
        )}
      </div>
      <dl className="mt-4 space-y-3">
        {ORDER.map((key) => (
          <div key={key} className="flex items-start gap-2.5">
            <span
              className="mt-1.5 size-2.5 shrink-0 rounded-sm"
              style={{ background: CHART[key] }}
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <dt className="text-sm font-medium">{CHANNEL_LABELS[key]}</dt>
              <dd className="text-xs text-muted-foreground">
                {split[key].orders} order{split[key].orders === 1 ? '' : 's'}
              </dd>
            </div>
            <dd className="text-right">
              <span className="block text-sm font-semibold tabular-nums">{formatINR(split[key].amount)}</span>
              <span className="block text-xs tabular-nums text-muted-foreground">
                {share(split[key].amount)}%
              </span>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
