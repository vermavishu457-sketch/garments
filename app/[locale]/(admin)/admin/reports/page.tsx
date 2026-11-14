import { Download } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { PageHeader, Panel, StatCard } from '@/components/admin/ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input, NativeSelect } from '@/components/ui/input';
import { Alert } from '@/components/ui/misc';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { param, type SearchParams } from '@/lib/admin/list';
import {
  REPORT_KEYS,
  REPORT_TITLES,
  getReport,
  lenientReportQuery,
  monthLabel,
  rangePresets,
  reportKeySchema,
  reportsAvailable,
  type Report,
  type ReportCell,
  type ReportColumn,
  type ReportKey,
  type ReportSection,
} from '@/lib/admin/reports';
import { requirePermission } from '@/lib/auth/session';
import { getSiteSettings } from '@/lib/data/settings';
import { cn, formatDate, formatINR, formatNumber } from '@/lib/utils';
import { PrintButton } from './PrintButton';

export const metadata = { title: 'Reports' };

const TAB_HINTS: Record<ReportKey, string> = {
  sales: 'Confirmed orders by day or month, split by channel.',
  gst: 'Month-wise taxable value and CGST / SGST / IGST by rate, from GST invoices – for your CA.',
  payments: 'Money received, awaiting verification, failed and refunded – by payment method.',
  balances: 'B2B orders with money still to collect, with ageing and overdue flags.',
  products: 'Pieces and revenue per product.',
};

/**
 * Print view ("Save as PDF"): the admin shell lives in a layout this page does not
 * own, so its sidebar / top bar are hidden here with print-only CSS; everything
 * else uses Tailwind's `print:` variants. Landscape A4 fits the widest table.
 */
const PRINT_CSS = `
@media print {
  @page { size: A4 landscape; margin: 12mm; }
  html, body { background: #fff !important; }
  aside.section-ink, header.sticky, [data-sonner-toaster] { display: none !important; }
  div:has(> aside.section-ink) { display: block !important; background: #fff !important; }
  div:has(> .report-print) { max-width: none !important; padding: 0 !important; }
  .report-print section { box-shadow: none !important; background: #fff !important; break-inside: auto; }
  .report-print .overflow-x-auto { overflow: visible !important; }
  .report-print table { font-size: 10px; }
  .report-print th, .report-print td { height: auto !important; padding: 3px 6px !important; }
  .report-print thead { display: table-header-group; }
  .report-print tr { break-inside: avoid; }
  .report-print a { color: inherit !important; text-decoration: none !important; }
}`;

const NUMERIC: ReadonlySet<ReportColumn['kind']> = new Set(['money', 'int', 'percent']);

function renderCell(column: ReportColumn, value: ReportCell | undefined, isTotal = false): ReactNode {
  if (value === null || value === undefined || value === '') {
    return NUMERIC.has(column.kind) || column.kind === 'flag' || isTotal ? '' : '—';
  }
  // labels in a totals row ("Total", "All 120 products") are shown as written
  if (isTotal && typeof value === 'string') return value;
  switch (column.kind) {
    case 'money':
      return formatINR(Number(value), { paise: true });
    case 'int':
      return formatNumber(Number(value));
    case 'percent':
      return `${value}%`;
    case 'date':
      return formatDate(String(value));
    case 'month':
      return monthLabel(String(value));
    case 'flag':
      return <Badge variant="danger">{value}</Badge>;
    default:
      return value;
  }
}

function SectionTable({ section }: { section: ReportSection }) {
  if (section.rows.length === 0) {
    return <p className="px-5 py-10 text-center text-sm text-muted-foreground">{section.empty}</p>;
  }
  const align = (column: ReportColumn) => (NUMERIC.has(column.kind) ? 'text-right tabular-nums' : undefined);
  const totals = section.totals;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          {section.columns.map((column) => (
            <TableHead key={column.key} scope="col" className={align(column)}>
              {column.label}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {section.rows.map((row, rowIndex) => (
          <TableRow key={rowIndex}>
            {section.columns.map((column, columnIndex) => (
              <TableCell key={column.key} className={cn('whitespace-nowrap', align(column))}>
                {columnIndex === 0 && row.href ? (
                  <Link href={row.href} className="font-medium underline-offset-4 hover:underline">
                    {renderCell(column, row.cells[column.key])}
                  </Link>
                ) : (
                  renderCell(column, row.cells[column.key])
                )}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
      {totals ? (
        <tfoot>
          <tr className="border-t-2 border-foreground/25 font-semibold">
            {section.columns.map((column, columnIndex) => (
              <td key={column.key} className={cn('whitespace-nowrap px-3 py-3', align(column))}>
                {renderCell(column, totals[column.key] ?? (columnIndex === 0 ? 'Total' : null), true)}
              </td>
            ))}
          </tr>
        </tfoot>
      ) : null}
    </Table>
  );
}

function FilterLabel({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid gap-1 text-xs font-medium text-muted-foreground">
      {label}
      {children}
    </label>
  );
}

export default async function ReportsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requirePermission('reports');
  const sp = await searchParams;
  const tab = reportKeySchema.catch('sales').parse(param(sp, 'tab'));
  const query = lenientReportQuery({
    from: param(sp, 'from'),
    to: param(sp, 'to'),
    group: param(sp, 'group'),
    sort: param(sp, 'sort'),
    limit: param(sp, 'limit'),
  });

  const available = reportsAvailable();
  let report: Report | null = null;
  let failed = false;
  if (available) {
    try {
      report = await getReport(tab, query);
    } catch (error) {
      console.error('[reports] failed to build report', tab, error);
      failed = true;
    }
  }
  const settings = await getSiteSettings();

  const hasRange = tab !== 'balances';
  const from = report?.range?.from ?? query.from;
  const to = report?.range?.to ?? query.to;

  // Params that make sense for this tab – used by the CSV link so the file matches the screen.
  const scoped = new URLSearchParams();
  if (hasRange && from) scoped.set('from', from);
  if (hasRange && to) scoped.set('to', to);
  if (tab === 'sales') scoped.set('group', query.group);
  if (tab === 'products') {
    scoped.set('sort', query.sort);
    scoped.set('limit', String(query.limit));
  }
  const exportHref = `/api/admin/export/${tab}${scoped.size ? `?${scoped}` : ''}`;

  // Switching tabs keeps a date range the user picked.
  const tabHref = (key: ReportKey) => {
    const next = new URLSearchParams({ tab: key });
    if (query.from) next.set('from', query.from);
    if (query.to) next.set('to', query.to);
    return `/admin/reports?${next}`;
  };
  const presetHref = (preset: { from: string; to: string }) => {
    const next = new URLSearchParams(scoped);
    next.set('tab', tab);
    next.set('from', preset.from);
    next.set('to', preset.to);
    return `/admin/reports?${next}`;
  };

  return (
    <div className="report-print">
      <style dangerouslySetInnerHTML={{ __html: PRINT_CSS }} />

      <div className="print:hidden">
        <PageHeader
          title="Reports"
          description={
            <>
              Download any report as CSV, or use “Print / Save as PDF” and choose{' '}
              <strong className="font-semibold text-foreground">Save as PDF</strong> as the destination in
              your browser’s print dialog.
            </>
          }
          actions={
            report ? (
              <>
                <Button asChild variant="outline" size="sm">
                  <a href={exportHref} download>
                    <Download aria-hidden="true" />
                    Export CSV
                  </a>
                </Button>
                <PrintButton />
              </>
            ) : null
          }
        />

        <nav
          aria-label="Reports"
          className="mb-5 inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-lg bg-foreground/[0.06] p-1"
        >
          {REPORT_KEYS.map((key) => (
            <Link
              key={key}
              href={tabHref(key)}
              aria-current={key === tab ? 'page' : undefined}
              className={cn(
                'inline-flex min-h-10 items-center whitespace-nowrap rounded-md px-4 py-2 text-sm font-semibold transition-colors',
                key === tab
                  ? 'bg-card text-foreground shadow-soft'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {REPORT_TITLES[key]}
            </Link>
          ))}
        </nav>

        {hasRange ? (
          <form method="get" className="mb-2 flex flex-wrap items-end gap-3">
            <input type="hidden" name="tab" value={tab} />
            <FilterLabel label="From">
              <Input type="date" name="from" defaultValue={from} max={to} className="h-10 w-[10.5rem]" />
            </FilterLabel>
            <FilterLabel label="To">
              <Input type="date" name="to" defaultValue={to} min={from} className="h-10 w-[10.5rem]" />
            </FilterLabel>
            {tab === 'sales' ? (
              <FilterLabel label="Group by">
                <NativeSelect name="group" defaultValue={query.group} className="h-10 w-[8.5rem]">
                  <option value="day">Day</option>
                  <option value="month">Month</option>
                </NativeSelect>
              </FilterLabel>
            ) : null}
            {tab === 'products' ? (
              <>
                <FilterLabel label="Rank by">
                  <NativeSelect name="sort" defaultValue={query.sort} className="h-10 w-[8.5rem]">
                    <option value="revenue">Revenue</option>
                    <option value="qty">Pieces</option>
                  </NativeSelect>
                </FilterLabel>
                <FilterLabel label="Show">
                  <NativeSelect name="limit" defaultValue={String(query.limit)} className="h-10 w-[8.5rem]">
                    {[...new Set([25, 50, 100, 250, 500, query.limit])]
                      .sort((a, b) => a - b)
                      .map((size) => (
                        <option key={size} value={size}>
                          Top {size}
                        </option>
                      ))}
                  </NativeSelect>
                </FilterLabel>
              </>
            ) : null}
            <Button type="submit" variant="secondary" size="sm" className="h-10">
              Apply
            </Button>
          </form>
        ) : null}
        {hasRange ? (
          <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
            <span className="text-muted-foreground">Quick ranges (IST):</span>
            {rangePresets().map((preset) => (
              <Link
                key={preset.label}
                href={presetHref(preset)}
                className={cn(
                  'inline-flex min-h-8 items-center underline-offset-4 hover:underline',
                  preset.from === from && preset.to === to
                    ? 'font-semibold text-foreground'
                    : 'text-brand-strong',
                )}
              >
                {preset.label}
              </Link>
            ))}
          </div>
        ) : null}
      </div>

      {!available ? (
        <Alert tone="info" title="Reports need a database">
          This site is running in demo mode. Connect Supabase (see the README) to see sales, GST and payment
          reports here.
        </Alert>
      ) : failed || !report ? (
        <Alert tone="danger" role="alert" title="This report could not be loaded">
          Please reload the page. If it keeps happening, try a shorter date range.
        </Alert>
      ) : (
        <>
          {/* Heading for the printed / PDF copy only */}
          <div className="mb-4 hidden border-b border-foreground/30 pb-3 print:block">
            <p className="text-sm font-semibold">{settings.brand.legal_name || settings.brand.name}</p>
            {settings.legal.gstin ? <p className="text-xs">GSTIN: {settings.legal.gstin}</p> : null}
            <p className="mt-2 text-xl font-semibold">{report.title} report</p>
            <p className="text-xs">
              {report.period} · Generated {formatDate(new Date(), 'en', 'datetime')} IST
            </p>
          </div>

          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2 print:hidden">
            <div>
              <h2 className="font-sans text-lg font-semibold tracking-tight">{report.title}</h2>
              <p className="text-sm text-muted-foreground">{TAB_HINTS[tab]}</p>
            </div>
            <p className="text-sm font-medium tabular-nums">{report.period}</p>
          </div>

          {report.truncated ? (
            <Alert
              tone="warning"
              role="status"
              title="Row limit reached – figures are incomplete"
              className="mb-4"
            >
              This period has more records than one report can load. Choose a shorter date range to get
              complete figures.
            </Alert>
          ) : null}

          {report.summary.length > 0 ? (
            <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4 print:grid-cols-4">
              {report.summary.map((item) => (
                <StatCard key={item.label} label={item.label} value={item.value} hint={item.hint} />
              ))}
            </div>
          ) : null}

          <div className="space-y-5">
            {report.sections.map((section) => (
              <Panel
                key={section.title}
                title={section.title}
                description={section.description}
                padded={false}
              >
                <SectionTable section={section} />
              </Panel>
            ))}
          </div>

          {report.notes.length > 0 ? (
            <ul className="mt-5 max-w-4xl list-disc space-y-1 pl-5 text-xs leading-relaxed text-muted-foreground">
              {report.notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          ) : null}
        </>
      )}
    </div>
  );
}
