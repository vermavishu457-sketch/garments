import type { ReactNode } from 'react';
import type { ThumbKind } from '@/lib/pagebuilder/define';

/**
 * Generated wireframe thumbnails for the block picker (no image files to
 * maintain). One tiny SVG per `thumb` kind: `m` = media, `l` = text line,
 * `b` = button, `o` = outline box.
 */
const m = (x: number, y: number, w: number, h: number, key?: string) => (
  <rect key={key} x={x} y={y} width={w} height={h} rx={2} className="fill-foreground/20" />
);
const l = (x: number, y: number, w: number, key?: string, h = 3) => (
  <rect key={key} x={x} y={y} width={w} height={h} rx={1.5} className="fill-foreground/45" />
);
const b = (x: number, y: number, w = 20, key?: string) => (
  <rect key={key} x={x} y={y} width={w} height={7} rx={2} className="fill-brand" />
);
const o = (x: number, y: number, w: number, h: number, key?: string) => (
  <rect key={key} x={x} y={y} width={w} height={h} rx={2} className="fill-none stroke-foreground/30" />
);
const row = <T,>(count: number, draw: (i: number) => T): T[] =>
  Array.from({ length: count }, (_, i) => draw(i));

const THUMBS: Record<ThumbKind, ReactNode> = {
  hero: (
    <>
      {m(0, 0, 120, 72)}
      {l(12, 22, 62, undefined, 6)}
      {l(12, 33, 44)}
      {b(12, 44)}
      {o(36, 44, 20, 7)}
    </>
  ),
  text: (
    <>
      {l(26, 14, 44, undefined, 5)}
      {row(5, (i) => l(26, 27 + i * 7, i === 4 ? 40 : 68, `t${i}`))}
    </>
  ),
  'media-text': (
    <>
      {l(10, 16, 36, undefined, 5)}
      {row(3, (i) => l(10, 28 + i * 7, 42 - i * 4, `t${i}`))}
      {b(10, 52)}
      {m(64, 10, 46, 52)}
    </>
  ),
  grid: (
    <>
      {l(38, 8, 44, undefined, 4)}
      {row(3, (i) => (
        <g key={i}>
          {o(10 + i * 35, 20, 30, 42)}
          <circle cx={18 + i * 35} cy={29} r={4} className="fill-brand" />
          {l(14 + i * 35, 39, 20)}
          {l(14 + i * 35, 46, 22, undefined, 2)}
          {l(14 + i * 35, 51, 16, undefined, 2)}
        </g>
      ))}
    </>
  ),
  stats: (
    <>
      {row(4, (i) => (
        <g key={i}>
          {l(10 + i * 27, 26, 18, undefined, 9)}
          {l(10 + i * 27, 41, 20, undefined, 2)}
        </g>
      ))}
    </>
  ),
  products: (
    <>
      {l(10, 7, 34, undefined, 4)}
      {row(4, (i) => (
        <g key={i}>
          {m(10 + i * 26, 17, 22, 30)}
          {l(10 + i * 26, 51, 18, undefined, 2)}
          {l(10 + i * 26, 56, 10, undefined, 2)}
        </g>
      ))}
    </>
  ),
  carousel: (
    <>
      {l(10, 7, 34, undefined, 4)}
      {row(4, (i) => m(10 + i * 32, 17, 28, 38, `c${i}`))}
      {row(3, (i) => (
        <circle
          key={i}
          cx={54 + i * 6}
          cy={64}
          r={1.5}
          className={i === 0 ? 'fill-brand' : 'fill-foreground/30'}
        />
      ))}
    </>
  ),
  timeline: (
    <>
      <line x1={18} y1={10} x2={18} y2={62} className="stroke-foreground/30" />
      {row(3, (i) => (
        <g key={i}>
          <circle cx={18} cy={18 + i * 18} r={4} className="fill-brand" />
          {l(30, 14 + i * 18, 34)}
          {l(30, 20 + i * 18, 58, undefined, 2)}
        </g>
      ))}
    </>
  ),
  gallery: (
    <>
      {m(10, 10, 46, 52)}
      {m(60, 10, 24, 24)}
      {m(88, 10, 22, 24)}
      {m(60, 38, 50, 24)}
    </>
  ),
  video: (
    <>
      {m(14, 10, 92, 52)}
      <circle cx={60} cy={36} r={10} className="fill-background" />
      <path d="M57 30l9 6-9 6z" className="fill-brand" />
    </>
  ),
  marquee: (
    <>
      {l(42, 14, 36, undefined, 3)}
      {row(5, (i) => o(4 + i * 24, 30, 20, 14, `m${i}`))}
    </>
  ),
  quotes: (
    <>
      {row(2, (i) => (
        <g key={i}>
          {o(10 + i * 52, 14, 48, 44)}
          <path d={`M${16 + i * 52} 24h6v6h-6zM${25 + i * 52} 24h6v6h-6z`} className="fill-brand" />
          {l(16 + i * 52, 36, 36, undefined, 2)}
          {l(16 + i * 52, 41, 30, undefined, 2)}
          {l(16 + i * 52, 49, 18)}
        </g>
      ))}
    </>
  ),
  faq: (
    <>
      {row(4, (i) => (
        <g key={i}>
          {o(14, 10 + i * 14, 92, 10)}
          {l(19, 13.5 + i * 14, 46)}
          <path d={`M97 ${13.5 + i * 14}l3 3 3-3`} className="fill-none stroke-foreground/50" />
        </g>
      ))}
    </>
  ),
  cta: (
    <>
      <rect x={8} y={16} width={104} height={40} rx={4} className="fill-foreground/80" />
      <rect x={18} y={27} width={46} height={5} rx={2} className="fill-background" />
      <rect x={18} y={37} width={34} height={3} rx={1.5} className="fill-background/60" />
      {b(82, 32)}
    </>
  ),
  form: (
    <>
      {l(14, 8, 30, undefined, 4)}
      {o(14, 18, 44, 9)}
      {o(62, 18, 44, 9)}
      {o(14, 31, 92, 9)}
      {o(14, 44, 92, 12)}
      {b(14, 60, 28)}
    </>
  ),
  table: (
    <>
      <rect x={10} y={12} width={100} height={10} rx={2} className="fill-foreground/25" />
      {row(4, (i) => (
        <g key={i}>
          <line x1={10} y1={32 + i * 10} x2={110} y2={32 + i * 10} className="stroke-foreground/20" />
          {l(14, 25 + i * 10, 26, undefined, 2.5)}
          {l(52, 25 + i * 10, 16, undefined, 2.5)}
          {l(84, 25 + i * 10, 18, undefined, 2.5)}
        </g>
      ))}
    </>
  ),
  tabs: (
    <>
      {b(12, 10, 24)}
      {o(40, 10, 24, 7)}
      {o(68, 10, 24, 7)}
      {o(12, 22, 96, 40)}
      {row(3, (i) => l(18, 30 + i * 8, 70 - i * 12, `t${i}`))}
    </>
  ),
  list: (
    <>
      {row(3, (i) => (
        <g key={i}>
          {m(12, 10 + i * 18, 22, 14)}
          {l(40, 12 + i * 18, 46)}
          {l(40, 19 + i * 18, 62, undefined, 2)}
        </g>
      ))}
    </>
  ),
  map: (
    <>
      {m(8, 8, 104, 56)}
      <path d="M0 40l40-14 30 12 50-20" className="fill-none stroke-background" strokeWidth={2} />
      <path d="M60 22a8 8 0 018 8c0 6-8 14-8 14s-8-8-8-14a8 8 0 018-8z" className="fill-brand" />
    </>
  ),
  bar: (
    <>
      <rect x={0} y={28} width={120} height={16} className="fill-foreground/80" />
      <rect x={30} y={34.5} width={60} height={3} rx={1.5} className="fill-background" />
    </>
  ),
  code: (
    <>
      {o(12, 12, 96, 48)}
      <path
        d="M48 28l-8 8 8 8M72 28l8 8-8 8M64 26l-8 20"
        className="fill-none stroke-foreground/50"
        strokeWidth={2}
      />
    </>
  ),
  spacer: (
    <>
      <line x1={10} y1={36} x2={110} y2={36} strokeDasharray="4 3" className="stroke-foreground/40" />
      <path d="M60 14v14M56 18l4-4 4 4M60 58V44M56 54l4 4 4-4" className="fill-none stroke-foreground/40" />
    </>
  ),
};

export function BlockThumb({ kind, className }: { kind: ThumbKind; className?: string }) {
  return (
    <svg viewBox="0 0 120 72" role="presentation" aria-hidden="true" className={className}>
      <rect width={120} height={72} className="fill-background" />
      {THUMBS[kind] ?? THUMBS.text}
    </svg>
  );
}
