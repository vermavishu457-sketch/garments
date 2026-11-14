import { CountUp, Stagger } from '@/components/motion';
import { pick } from '@/lib/i18n/routing';
import { motionOff } from '../shared/parts';
import type { BlockProps } from '../types';
import type { StatsProps } from './schema';

/** Illustrative numbers shown ONLY while the site still has placeholder settings, clearly labelled. */
const SAMPLE: Record<string, number> = {
  years: 12,
  capacity: 50000,
  machines: 120,
  team: 150,
  states: 22,
  delivered: 1000000,
};

/** Large Indian figures read better compact: 10,00,000 → "10 lakh", 2,50,00,000 → "2.5 crore". */
function compact(value: number, locale: 'en' | 'hi'): { value: number; decimals: number; unit: string } {
  if (value >= 1e7)
    return {
      value: value / 1e7,
      decimals: Number.isInteger(value / 1e7) ? 0 : 1,
      unit: locale === 'hi' ? ' करोड़' : ' crore',
    };
  if (value >= 1e5)
    return {
      value: value / 1e5,
      decimals: Number.isInteger(value / 1e5) ? 0 : 1,
      unit: locale === 'hi' ? ' लाख' : ' lakh',
    };
  return { value, decimals: 0, unit: '' };
}

export function Stats({ block, props, ctx }: BlockProps<StatsProps>) {
  const { locale, settings } = ctx;
  const off = motionOff(block, ctx.isFirst);
  const usingSamples = props.source === 'settings' && settings.isPlaceholder;

  const items =
    props.source === 'custom'
      ? props.items
          .filter((i) => i.label)
          .map((i) => ({ key: i.label, value: i.value, suffix: i.suffix, label: i.label }))
      : settings.stats
          .map((s) => ({
            key: s.key,
            value: s.value ?? (usingSamples ? (SAMPLE[s.key] ?? null) : null),
            suffix: s.suffix,
            label: pick(locale, s.label_en, s.label_hi),
          }))
          .filter((s): s is typeof s & { value: number } => s.value !== null);

  // No real numbers yet → show nothing on the live site (never invent statistics).
  if (items.length === 0) {
    return ctx.preview ? (
      <div className="container py-8 text-sm text-muted-foreground">
        Stats block: add your real numbers in Admin → Settings → Factory stats.
      </div>
    ) : null;
  }

  return (
    <div className="container">
      {props.eyebrow ? <p className="eyebrow mb-3">{props.eyebrow}</p> : null}
      {props.title ? <h2 className="mb-10 max-w-2xl text-display-md">{props.title}</h2> : null}
      <Stagger
        as="dl"
        disabled={off}
        className="grid grid-cols-2 gap-x-6 gap-y-10 md:grid-cols-3 xl:grid-cols-6"
      >
        {items.map((item) => {
          const figure = compact(item.value, locale);
          return (
            <div key={item.key} className="flex flex-col-reverse border-l border-border pl-5">
              <dt className="mt-3 text-sm leading-snug text-muted-foreground">{item.label}</dt>
              <dd className="whitespace-nowrap font-display text-[clamp(1.9rem,3vw,3rem)] font-medium leading-none tracking-tight">
                <CountUp
                  value={figure.value}
                  decimals={figure.decimals}
                  suffix={`${figure.unit}${item.suffix}`}
                  locale={locale}
                  disabled={off || block.animation !== 'counter'}
                />
              </dd>
            </div>
          );
        })}
      </Stagger>
      {usingSamples ? (
        <p className="mt-8 inline-block rounded-md border border-dashed border-warning/60 px-3 py-1.5 text-xs text-muted-foreground">
          Sample figures for layout only — enter your real numbers in Admin → Settings → Factory stats.
        </p>
      ) : null}
    </div>
  );
}
