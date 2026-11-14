'use client';

import {
  Bar,
  BarChart,
  CartesianGrid,
  Rectangle,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type BarShapeProps,
  type TooltipContentProps,
} from 'recharts';
import type { SalesPoint } from '@/lib/admin/dashboard';
import { formatINR } from '@/lib/utils';
import { CHANNEL_LABELS, CHART, compactINR } from './theme';

const SERIES = ['b2b', 'd2c'] as const;

function SalesTooltip({ active, payload, label }: TooltipContentProps) {
  const point = payload?.[0]?.payload as SalesPoint | undefined;
  if (!active || !point) return null;
  return (
    <div className="rounded-lg border border-border bg-card px-3 py-2 text-xs shadow-lift">
      <p className="text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-sm font-semibold tabular-nums">{formatINR(point.b2b + point.d2c)}</p>
      <ul className="mt-1.5 space-y-1">
        {SERIES.map((key) => (
          <li key={key} className="flex items-center gap-2">
            <span className="h-0.5 w-3 rounded-full" style={{ background: CHART[key] }} aria-hidden="true" />
            <span className="font-semibold tabular-nums">{formatINR(point[key])}</span>
            <span className="text-muted-foreground">{CHANNEL_LABELS[key]}</span>
          </li>
        ))}
      </ul>
      <p className="mt-1.5 text-muted-foreground">
        {point.orders} order{point.orders === 1 ? '' : 's'}
      </p>
    </div>
  );
}

/** The rounded data-end belongs to whichever segment ends the stack: B2B gets it on days without D2C sales. */
function roundedWhenOnTop(props: BarShapeProps) {
  const point = props.payload as SalesPoint | undefined;
  return <Rectangle {...props} radius={point && point.d2c > 0 ? 0 : [4, 4, 0, 0]} />;
}

/** Sales per day (or month) as stacked columns, B2B + D2C. The series is computed on the server. */
export function SalesChart({ data, summary }: { data: SalesPoint[]; summary: string }) {
  return (
    <figure>
      <figcaption className="sr-only">{summary}</figcaption>
      <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {SERIES.map((key) => (
          <li key={key} className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm" style={{ background: CHART[key] }} aria-hidden="true" />
            {CHANNEL_LABELS[key]}
          </li>
        ))}
      </ul>
      {/* fixed height: the plot never shifts the layout while recharts measures the container */}
      <div className="h-64 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 0 }} barCategoryGap="28%">
            <CartesianGrid vertical={false} stroke={CHART.grid} />
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={{ stroke: CHART.axis }}
              tick={{ fill: CHART.tick, fontSize: 11 }}
              interval="preserveStartEnd"
              minTickGap={20}
            />
            <YAxis
              width={52}
              tickLine={false}
              axisLine={false}
              tick={{ fill: CHART.tick, fontSize: 11 }}
              tickFormatter={(value: number) => compactINR(value)}
              allowDecimals={false}
            />
            <Tooltip
              content={SalesTooltip}
              cursor={{ fill: 'rgb(20 22 26 / 0.05)' }}
              isAnimationActive={false}
            />
            {/* the surface-coloured stroke is the 2px gap between stacked segments */}
            <Bar
              dataKey="b2b"
              name={CHANNEL_LABELS.b2b}
              stackId="sales"
              fill={CHART.b2b}
              stroke={CHART.surface}
              strokeWidth={1}
              maxBarSize={24}
              isAnimationActive={false}
              shape={roundedWhenOnTop}
            />
            <Bar
              dataKey="d2c"
              name={CHANNEL_LABELS.d2c}
              stackId="sales"
              fill={CHART.d2c}
              stroke={CHART.surface}
              strokeWidth={1}
              radius={[4, 4, 0, 0]}
              maxBarSize={24}
              isAnimationActive={false}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}
