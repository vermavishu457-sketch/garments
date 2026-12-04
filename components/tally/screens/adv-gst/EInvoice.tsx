'use client';

/**
 * e-Invoice register:
 *
 *   report.einvoice {view?, from?, to?}     view: 'pending' | 'generated' | 'cancelled' (default all)
 *
 * B2B / SEZ / export Sales, Credit Notes and Debit Notes of a GST-registered company.
 * Enter → record IRN, Ack No., Ack Date (and cancellation) on the voucher
 * (Voucher.eInvoice, printed on the invoice). Alt+E → validation list, then NIC
 * e-Invoice schema INV-01 v1.1 JSON of the marked (Space) or all pending documents.
 */
import { useMemo, useState } from 'react';
import {
  EINV_STATUS_LABELS,
  einvoiceApplicable,
  einvoiceDocs,
  einvoiceIssues,
  einvoiceJson,
  type EinvDoc,
  type EinvStatus,
} from '@/lib/tally/engine/gst-returns';
import { formatAmount, formatDate, formatPeriod, round2 } from '@/lib/tally/format';
import type { ISODate, Voucher } from '@/lib/tally/types';
import { useBooks, useButtons, useNav, useTally, type TallyApp } from '../../core/app';
import { useReportExport } from '../../core/export';
import type { ScreenProps } from '../../core/screens';
import { DialogFrame } from '../../ui/Dialog';
import { DateInput, TextInput, TForm, YesNoInput } from '../../ui/Form';
import {
  AMT,
  applyFilter,
  chooseView,
  CompanyCaption,
  confirmIssues,
  fa,
  filterText,
  GST_REPORT_VIEWS,
  isFilterActive,
  NO_FILTER,
  passes,
  reportButtons,
  saveJson,
  Spaced,
  Stat,
  tableExport,
  useReportKeys,
  useReportPeriod,
  useTableState,
  VTable,
  type ReportFilter,
  type VColumn,
  type VRow,
} from './shared';

interface Params {
  view?: EinvStatus;
  from?: string;
  to?: string;
}

const VIEWS: EinvStatus[] = ['pending', 'generated', 'cancelled'];

export function einvoiceTitle(p: Params): string {
  return p.view ? `e-Invoice — ${EINV_STATUS_LABELS[p.view]}` : 'e-Invoice';
}

const STATUS_CLASS: Record<EinvStatus, string> = {
  pending: 't-agst-status-pending',
  generated: 't-agst-status-generated',
  cancelled: 't-agst-status-cancelled',
};

const STATUS_SHORT: Record<EinvStatus, string> = {
  pending: 'Pending',
  generated: 'IRN Generated',
  cancelled: 'Cancelled',
};

export function EInvoiceScreen({ params }: ScreenProps<Params>) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const period = useReportPeriod(params);
  const { from, to } = period;
  const docs = useMemo(() => einvoiceDocs(books, from, to), [books, from, to]);
  const applicable = einvoiceApplicable(books);
  const table = useTableState();
  const [filter, setFilter] = useState<ReportFilter>(NO_FILTER);
  const view = params.view && VIEWS.includes(params.view) ? params.view : null;

  const counts = useMemo(() => {
    const c: Record<EinvStatus, number> = { pending: 0, generated: 0, cancelled: 0 };
    for (const d of docs) c[d.status]++;
    return c;
  }, [docs]);

  const shown = useMemo(
    () =>
      docs.filter(
        (d) =>
          (!view || d.status === view) &&
          passes(filter, `${d.partyName} ${d.number} ${d.gstin} ${d.ackNo}`, d.invoiceValue),
      ),
    [docs, view, filter],
  );

  const columns: VColumn[] = [
    { key: 'date', label: 'Date', width: 72 },
    { key: 'party', label: 'Particulars' },
    { key: 'gstin', label: 'GSTIN/UIN', width: 128 },
    { key: 'type', label: 'Vch Type', width: 86 },
    { key: 'no', label: 'Vch No.', width: 50, align: 'right' },
    { key: 'doc', label: 'Doc / Supply', width: 84, align: 'center', rule: true },
    { key: 'taxable', label: 'Taxable Value', width: AMT, rule: true },
    { key: 'tax', label: 'Tax Amount', width: 92 },
    { key: 'value', label: 'Invoice Value', width: AMT },
    { key: 'status', label: 'Status', width: 96, align: 'left', rule: true },
    { key: 'ack', label: 'Ack No. & Date', width: 176, align: 'left' },
  ];

  const rows = useMemo<VRow[]>(
    () =>
      shown.map((d) => ({
        key: d.voucherId,
        cells: {
          date: formatDate(d.date),
          party: d.partyName,
          gstin: d.gstin,
          type: d.voucherType,
          no: d.number,
          doc: `${d.typ} · ${d.supTyp}`,
          taxable: fa(d.taxable),
          tax: fa(d.tax),
          value: fa(d.invoiceValue),
          status: (
            <span className={STATUS_CLASS[d.status]} title={d.irn || undefined}>
              {STATUS_SHORT[d.status]}
            </span>
          ),
          ack: d.ackNo ? `${d.ackNo}  ${formatDate(d.ackDate || null)}` : '',
        },
        raw: {
          date: formatDate(d.date),
          party: d.partyName,
          gstin: d.gstin,
          type: d.voucherType,
          no: d.number,
          doc: `${d.typ} ${d.supTyp}`,
          taxable: d.taxable,
          tax: d.tax,
          value: d.invoiceValue,
          status: STATUS_SHORT[d.status],
          ack: d.ackNo ? `${d.ackNo} ${formatDate(d.ackDate || null)}` : '',
        },
        onEnter: () => void openIrnDetails(app, d.voucherId),
      })),
    [shown, app],
  );

  const sum = (k: 'taxable' | 'tax' | 'invoiceValue') => round2(shown.reduce((s, d) => s + d[k], 0));
  const totalsRaw = { taxable: sum('taxable'), tax: sum('tax'), value: sum('invoiceValue') };
  const footer = {
    date: <Spaced>Total</Spaced>,
    taxable: fa(totalsRaw.taxable),
    tax: fa(totalsRaw.tax),
    value: fa(totalsRaw.value),
    status: `${shown.length} voucher(s)`,
  };

  const doExport = async () => {
    if (!applicable) {
      app.notify(
        'e-Invoicing needs a regular GST registration with a valid GSTIN/UIN (Alt+K → Alter company).',
        'error',
      );
      return;
    }
    const marked = table.marked;
    const base = marked.size ? docs.filter((d) => marked.has(d.voucherId)) : shown;
    const pending = base.filter((d) => d.status === 'pending');
    if (!pending.length) {
      app.notify(
        marked.size
          ? 'None of the selected documents is pending for an IRN.'
          : 'No documents are pending for e-Invoicing in this period.',
        'info',
      );
      return;
    }
    const checked = pending.map((d) => ({ d, issues: einvoiceIssues(books, d) }));
    const ready: EinvDoc[] = checked.filter((x) => !x.issues.length).map((x) => x.d);
    const groups = checked
      .filter((x) => x.issues.length)
      .map((x) => ({
        title: `${x.d.voucherType} No. ${x.d.number} dt. ${formatDate(x.d.date)} — ${x.d.partyName}`,
        issues: x.issues,
      }));
    if (groups.length) {
      const yes = await confirmIssues(
        app,
        'e-Invoice — Information Required',
        groups,
        ready.length,
        `Export the ${ready.length} ready document(s) to JSON ?`,
      );
      if (!yes) return;
    }
    if (!ready.length) return;
    saveJson(einvoiceJson(books, ready), `eInvoice_${books.data.gstin || 'GSTIN'}_${from}_${to}.json`);
    table.setMarked(new Set());
    app.notify(`Exported ${ready.length} e-Invoice(s) to JSON (INV-01 v1.1) for the IRP.`, 'success');
  };

  const openFilter = () => void applyFilter(app, filter, 'Invoice value').then((f) => f && setFilter(f));
  useReportKeys({
    F2: period.change,
    'Alt+F2': period.change,
    'Alt+E': () => void doExport(),
    'Ctrl+H': () =>
      chooseView(
        app,
        nav,
        'Change View',
        [
          { id: 'all', label: 'All Documents', screen: 'report.einvoice', params: {} },
          ...VIEWS.map((v) => ({
            id: v,
            label: EINV_STATUS_LABELS[v],
            screen: 'report.einvoice',
            params: { view: v },
          })),
          ...GST_REPORT_VIEWS.filter((v) => v.screen !== 'report.einvoice'),
        ],
        'replace',
      ),
    'Ctrl+J': () => nav.push('report.einvoice', { view: 'pending', from, to }),
    'Ctrl+L': () => app.notify('This view has no options to save.', 'info'),
    'Ctrl+F': openFilter,
    'Alt+F': isFilterActive(filter) ? openFilter : undefined,
  });
  useButtons(
    reportButtons({
      configure: false,
      filterActive: isFilterActive(filter),
      hiddenCount: table.hidden.flat().length,
      extra: [{ key: 'Alt+E', label: 'Export JSON' }],
    }),
  );
  const periodText = formatPeriod(from, to);
  const title = einvoiceTitle(params);
  useReportExport(() =>
    tableExport(
      title,
      periodText,
      columns,
      rows,
      { ...footer, date: 'Total' },
      { date: 'Total', ...totalsRaw },
    ),
  );

  return (
    <div className="t-agst-screen" data-testid="t-einv">
      {!applicable ? (
        <div className="t-agst-warn" data-testid="t-einv-na">
          e-Invoicing is not applicable: the company needs GST enabled with a regular registration and a valid
          GSTIN/UIN.
        </div>
      ) : null}
      <div className="t-agst-strip">
        <Stat label="Pending" value={counts.pending} testId="t-einv-pending" />
        <Stat label="IRN Generated" value={counts.generated} testId="t-einv-generated" />
        <Stat label="Cancelled" value={counts.cancelled} testId="t-einv-cancelled" />
        {table.marked.size ? <Stat label="Selected" value={table.marked.size} /> : null}
        <span className="t-agst-note">Enter: IRN Details · Space: Select · Alt+E: Export JSON</span>
      </div>
      {isFilterActive(filter) ? (
        <div className="t-agst-warn">Filter: {filterText(filter, 'Invoice value')}</div>
      ) : null}
      <div className="t-agst-body">
        <VTable
          columns={columns}
          rows={rows}
          totals={footer}
          leftCols={5}
          state={table}
          captionLeft={
            <span>
              GSTIN/UIN: <b>{books.data.gstin || 'Not specified'}</b>
            </span>
          }
          captionRight={
            <CompanyCaption sub={view ? EINV_STATUS_LABELS[view] : 'e-Invoice'} period={periodText} />
          }
          emptyText="No B2B documents in this period."
          testId="t-einv-table"
        />
      </div>
    </div>
  );
}

/* --------------------------------------------------------------- dialog --- */

type Einv = NonNullable<Voucher['eInvoice']>;

function IrnDialog({ voucherId, onDone }: { voucherId: string; onDone: (saved: boolean) => void }) {
  const app = useTally();
  const books = useBooks();
  const rec = app.store.get<'voucher'>(voucherId);
  const init: Einv = rec?.data.eInvoice ?? {};
  const [irn, setIrn] = useState(init.irn ?? '');
  const [ackNo, setAckNo] = useState(init.ackNo ?? '');
  const [ackDate, setAckDate] = useState<ISODate | null>(init.ackDate ?? null);
  const [cancelled, setCancelled] = useState(Boolean(init.cancelled));
  const dirty =
    irn !== (init.irn ?? '') ||
    ackNo !== (init.ackNo ?? '') ||
    (ackDate ?? '') !== (init.ackDate ?? '') ||
    cancelled !== Boolean(init.cancelled);
  if (!rec) return null;
  const value = books.voucherAmount(rec);

  const accept = () => {
    const i = irn.trim().toLowerCase();
    if (i && !/^[0-9a-f]{64}$/.test(i)) {
      app.notify('IRN must be the 64-character reference number from the IRP.', 'error');
      return false;
    }
    const a = ackNo.replace(/\s/g, '');
    if (a && !/^\d{1,20}$/.test(a)) {
      app.notify('Ack No. must be digits.', 'error');
      return false;
    }
    const next: Einv = { ...init };
    const set = <K extends keyof Einv>(k: K, v: Einv[K] | '' | null | undefined | false) => {
      if (v === '' || v === null || v === undefined || v === false) delete next[k];
      else next[k] = v as Einv[K];
    };
    set('irn', i);
    set('ackNo', a);
    set('ackDate', i ? (ackDate ?? rec.data.date) : ackDate);
    set('cancelled', Boolean(i) && cancelled);
    set('cancelDate', i && cancelled ? (init.cancelDate ?? app.date) : null);
    const latest = app.store.get<'voucher'>(voucherId) ?? rec;
    app.store.put({
      ...latest,
      data: {
        ...latest.data,
        eInvoice: Object.keys(next).length ? next : undefined,
        alteredAt: new Date().toISOString(),
      },
    });
    app.notify(
      i
        ? `IRN ${cancelled ? 'cancellation ' : ''}saved on ${books.voucherTypeName(rec)} No. ${rec.data.number}.`
        : 'e-Invoice details cleared.',
      'success',
    );
    onDone(true);
  };

  const LW = 160;
  return (
    <DialogFrame title="e-Invoice Details" width={720} onClose={() => onDone(false)}>
      <div style={{ marginBottom: 'calc(var(--t-u) * 6)' }}>
        <div>
          <b>{books.voucherTypeName(rec)}</b> No. <b>{rec.data.number}</b> dt.{' '}
          <b>{formatDate(rec.data.date)}</b>
        </div>
        <div>
          {books.particularsOf(rec)} · Value {formatAmount(value)}
        </div>
      </div>
      <TForm onAccept={accept} onQuit={() => onDone(false)} dirty={dirty} testId="t-irn-form">
        <TextInput
          label="IRN"
          labelWidth={LW}
          value={irn}
          onChange={setIrn}
          maxLength={64}
          testId="t-irn-irn"
        />
        <TextInput
          label="Ack No."
          labelWidth={LW}
          value={ackNo}
          onChange={setAckNo}
          maxLength={20}
          testId="t-irn-ackno"
        />
        <DateInput
          label="Ack Date"
          labelWidth={LW}
          value={ackDate}
          onChange={setAckDate}
          required={false}
          reference={rec.data.date}
          testId="t-irn-ackdate"
        />
        <YesNoInput
          label="IRN Cancelled"
          labelWidth={LW}
          value={cancelled}
          onChange={setCancelled}
          skip={!irn.trim()}
          testId="t-irn-cancelled"
        />
      </TForm>
    </DialogFrame>
  );
}

export function openIrnDetails(app: TallyApp, voucherId: string): Promise<boolean> {
  return app
    .openDialog<boolean>((close) => <IrnDialog voucherId={voucherId} onDone={(saved) => close(saved)} />)
    .then(Boolean);
}
