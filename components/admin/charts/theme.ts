/**
 * Chart tokens. SVG presentation attributes cannot read CSS variables, so the
 * few colours the charts need are fixed here. The two series hues were checked
 * with the palette validator against the card surface (#fffdf8): colour-blind
 * separation, normal-vision separation and 3:1 contrast all pass.
 *
 * Colour follows the entity, never its rank: B2B is always blue, D2C always orange.
 */
export const CHART = {
  b2b: '#2a78d6',
  d2c: '#eb6834',
  /** single-series charts (ranked bars) */
  primary: '#2a78d6',
  surface: '#fffdf8',
  grid: '#e7e2d6',
  axis: '#c9c2b2',
  tick: '#5a606b',
} as const;

export const CHANNEL_LABELS = { b2b: 'B2B (bulk)', d2c: 'D2C (retail)' } as const;

// up to three significant digits, no trailing zeros: 1.35 · 12.5 · 482
const trim = (value: number): string => String(Number(value.toFixed(value >= 100 ? 0 : value >= 10 ? 1 : 2)));

/** ₹950 · ₹12.5K · ₹3.2L · ₹1.4Cr — Indian units for axis ticks and bar labels. */
export function compactINR(amount: number): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '-' : '';
  // 0.9995: a value that would round up to the next unit uses that unit (₹99,999 → ₹1L, not ₹100K)
  for (const [unit, suffix] of [
    [1e7, 'Cr'],
    [1e5, 'L'],
    [1e3, 'K'],
  ] as const) {
    if (abs >= unit * 0.9995) return `${sign}₹${trim(abs / unit)}${suffix}`;
  }
  return `${sign}₹${Math.round(abs)}`;
}
