import { getTranslations } from 'next-intl/server';
import { getCategories } from '@/lib/data/catalog';
import { Link } from '@/lib/i18n/navigation';
import { BlockMotion, SectionHeading, TextLink } from '../shared/parts';
import type { BlockProps } from '../types';
import type { PricingTableProps } from './schema';

export async function PricingTable({ block, props, ctx }: BlockProps<PricingTableProps>) {
  const t = await getTranslations('catalog');
  let columns: string[];
  let rows: Array<Array<{ text: string; href?: string }>>;

  if (props.source === 'custom') {
    columns = props.columns.map((c) => c.label).filter(Boolean);
    rows = props.rows
      .filter((r) => r.cells.trim())
      .map((r) => r.cells.split('|').map((cell) => ({ text: cell.trim() })));
  } else {
    const categories = await getCategories(ctx.locale);
    columns = [t('table.category'), t('table.moq'), t('table.leadTime')];
    rows = categories
      .filter((c) => c.moq)
      .map((c) => [
        { text: c.name, href: `/products/${c.slug}` },
        { text: t('table.pieces', { count: c.moq ?? 0 }) },
        { text: c.leadTimeDays ? t('table.days', { count: c.leadTimeDays }) : '—' },
      ]);
  }
  if (rows.length === 0) return null;

  return (
    <div className="container grid gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:gap-20">
      <div>
        <SectionHeading
          eyebrow={props.eyebrow}
          title={props.title}
          intro={props.intro}
          animate={!ctx.isFirst}
        />
        <TextLink link={props.cta} className="mt-6" />
      </div>
      <BlockMotion block={block} disabled={ctx.isFirst}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[26rem] border-collapse text-left">
            {columns.length > 0 ? (
              <thead>
                <tr className="border-b border-foreground/30">
                  {columns.map((column) => (
                    <th
                      key={column}
                      scope="col"
                      className="py-3 pr-4 text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                    >
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
            ) : null}
            <tbody>
              {rows.map((row, r) => (
                <tr key={r} className="border-b border-border">
                  {row.map((cell, c) =>
                    c === 0 ? (
                      <th key={c} scope="row" className="py-4 pr-4 font-display text-lg font-medium">
                        {cell.href ? (
                          <Link
                            href={cell.href}
                            className="underline decoration-transparent underline-offset-4 transition-colors hover:decoration-brand"
                          >
                            {cell.text}
                          </Link>
                        ) : (
                          cell.text
                        )}
                      </th>
                    ) : (
                      <td key={c} className="py-4 pr-4 tabular-nums text-muted-foreground">
                        {cell.text}
                      </td>
                    ),
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {props.note ? <p className="mt-4 text-sm text-muted-foreground">{props.note}</p> : null}
      </BlockMotion>
    </div>
  );
}
