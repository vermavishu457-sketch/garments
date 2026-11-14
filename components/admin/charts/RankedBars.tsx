'use client';

import {
  Bar,
  BarChart,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from 'recharts';
import type { RankedItem } from '@/lib/admin/dashboard';
import { formatINR, formatNumber, truncate } from '@/lib/utils';
import { CHART, compactINR } from './theme';

type Format = 'inr' | 'count';

/**
 * Ranked horizontal bars, largest first, one hue (the bars are one measure, so
 * colour carries nothing extra). Every bar is labelled at its tip; the tooltip
 * adds the full name and the secondary figure (pieces / orders).
 */
export function RankedBars({
  items,
  format,
  secondaryUnit,
  summary,
}: {
  items: RankedItem[];
  format: Format;
  /** unit of `secondary`, e.g. "pcs" or "orders" */
  secondaryUnit?: string;
  summary: string;
}) {
  const short = (value: number) => (format === 'inr' ? compactINR(value) : formatNumber(value));
  const full = (value: number) => (format === 'inr' ? formatINR(value) : formatNumber(value));

  // a render function (not a component) so it can close over the formatters
  const renderTooltip = ({ active, payload }: TooltipContentProps) => {
    const item = payload?.[0]?.payload as RankedItem | undefined;
    if (!active || !item) return null;
    return (
      <div className="max-w-[16rem] rounded-lg border border-border bg-card px-3 py-2 text-xs shadow-lift">
        <p className="text-sm font-semibold tabular-nums">{full(item.value)}</p>
        <p className="mt-0.5 break-words text-muted-foreground">{item.label}</p>
        {item.secondary !== undefined && secondaryUnit ? (
          <p className="mt-0.5 text-muted-foreground">
            {formatNumber(item.secondary)} {secondaryUnit}
          </p>
        ) : null}
      </div>
    );
  };

  return (
    <figure>
      <figcaption className="sr-only">{summary}</figcaption>
      <div className="w-full" style={{ height: items.length * 34 + 8 }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={items}
            layout="vertical"
            margin={{ top: 0, right: 56, bottom: 0, left: 0 }}
            barCategoryGap={8}
          >
            <XAxis type="number" hide domain={[0, 'dataMax']} />
            <YAxis
              type="category"
              dataKey="label"
              width={128}
              tickLine={false}
              axisLine={{ stroke: CHART.axis }}
              tick={{ fill: CHART.tick, fontSize: 12 }}
              tickFormatter={(label: string) => truncate(label, 18)}
              interval={0}
            />
            <Tooltip
              content={renderTooltip}
              cursor={{ fill: 'rgb(20 22 26 / 0.05)' }}
              isAnimationActive={false}
            />
            <Bar
              dataKey="value"
              fill={CHART.primary}
              radius={[0, 4, 4, 0]}
              maxBarSize={18}
              isAnimationActive={false}
            >
              <LabelList
                dataKey="value"
                position="right"
                offset={8}
                fill="#14161a"
                fontSize={12}
                formatter={(value: unknown) => short(Number(value))}
              />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}
