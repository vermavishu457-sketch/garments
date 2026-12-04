'use client';

/**
 * e-Way Bill register:
 *
 *   report.eway-bill {view?, from?, to?}    view: 'pending' | 'generated' | 'not-applicable' (default all)
 *
 * Sales / Purchase / Credit & Debit Notes / Delivery & Receipt Notes / Rejections of the
 * period whose goods value (with tax) reaches the threshold (₹50,000, F12) need an
 * e-Way Bill. Enter → "e-Way Bill Details" (EWB No., dates, transporter, mode, vehicle,
 * distance) saved on the voucher (Voucher.eWayBill). Alt+E → validation list, then the
 * NIC bulk-generation JSON of the marked (Space) or all pending vouchers.
 */
import { useMemo, useState } from 'react';
import {
  EWAY_STATUS_LABELS,
  EWAY_THRESHOLD,
  ewayBillJson,
  ewayDocOf,
  ewayDocs,
  ewayIssues,
  ewayValidUpto,
  type EwayDoc,
  type EwayStatus,
} from '@/lib/tally/engine/gst-returns';
import { formatAmount, formatDate, formatPeriod, round2 } from '@/lib/tally/format';
import type { ISODate, Voucher } from '@/lib/tally/types';
import { useBooks, useButtons, useNav, useTally, type TallyApp } from '../../core/app';
import { useReportExport } from '../../core/export';
import type { ScreenProps } from '../../core/screens';
import { DialogFrame } from '../../ui/Dialog';
import { AmountInput, ChoiceInput, DateInput, NumberInput, TextInput, TForm } from '../../ui/Form';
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
  rupees,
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
  view?: EwayStatus;
  from?: string;
  to?: string;
}

const VIEWS: EwayStatus[] = ['pending', 'generated', 'not-applicable'];

export function ewayTitle(p: Params): string {
  return p.view ? `e-Way Bill — ${STATUS_SHORT[p.view] ?? EWAY_STATUS_LABELS[p.view]}` : 'e-Way Bill';
}

const STATUS_CLASS: Record<EwayStatus, string> = {
  pending: 't-agst-status-pending',
  generated: 't-agst-status-generated',
  'not-applicable': 't-agst-status-na',
};

const STATUS_SHORT: Record<EwayStatus, string> = {
  pending: 'Pending',
  generated: 'Generated',
  'not-applicable': 'Not Applicable',
};

export function EwayBillScreen({ params }: ScreenProps<Params>) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const period = useReportPeriod(params);
  const { from, to } = period;
  const threshold = books.data.ewayBillThreshold ?? EWAY_THRESHOLD;
  const docs = useMemo(() => ewayDocs(books, from, to, threshold), [books, from, to, threshold]);
  const table = useTableState();
  const [filter, setFilter] = useState<ReportFilter>(NO_FILTER);
  const view = params.view && VIEWS.includes(params.view) ? params.view : null;

  const counts = useMemo(() => {
    const c: Record<EwayStatus, number> = { pending: 0, generated: 0, 'not-applicable': 0 };
    for (const d of docs) c[d.status]++;
    return c;
  }, [docs]);

  const shown = useMemo(
    () =>
      docs.filter(
        (d) =>
          (!view || d.status === view) &&
          passes(
            filter,
            `${d.partyName} ${d.number} ${d.voucherType} ${d.ewb.number ?? ''}`,
            d.consignmentValue,
          ),
      ),
    [docs, view, filter],
  );

  const columns: VColumn[] = [
    { key: 'date', label: 'Date', width: 82 },
    { key: 'party', label: 'Particulars' },
    { key: 'type', label: 'Vch Type', width: 110 },
    { key: 'no', label: 'Vch No.', width: 64, align: 'right' },
    { key: 'doc', label: 'Doc Type', width: 64, align: 'center', rule: true },
    { key: 'value', label: 'Value (incl. tax)', width: AMT + 16, rule: true },
    { key: 'status', label: 'Status', width: 116, align: 'left', rule: true },
    { key: 'ewb', label: 'e-Way Bill No.', width: 120, align: 'left' },
    { key: 'valid', label: 'Valid Upto', width: 86, align: 'left' },
    { key: 'km', label: 'Distance (km)', width: 84 },
  ];

  const rows = useMemo<VRow[]>(
    () =>
      shown.map((d) => {
        const status = STATUS_SHORT[d.status];
        return {
          key: d.voucherId,
          cells: {
            date: formatDate(d.date),
            party: d.partyName,
            type: d.voucherType,
            no: d.number,
            doc: d.docType,
            value: fa(d.consignmentValue),
            status: (
              <span className={STATUS_CLASS[d.status]} title={d.reason || undefined}>
                {status}
              </span>
            ),
            ewb: d.ewb.number ?? '',
            valid: formatDate(d.ewb.validUpto),
            km: d.ewb.distance ? String(d.ewb.distance) : '',
          },
          raw: {
            date: formatDate(d.date),
            party: d.partyName,
            type: d.voucherType,
            no: d.number,
            doc: d.docType,
            value: d.consignmentValue,
            status: d.reason ? `${status} (${d.reason})` : status,
            ewb: d.ewb.number ?? '',
            valid: formatDate(d.ewb.validUpto),
            km: d.ewb.distance ?? null,
          },
          onEnter: () => void openEwayDetails(app, d.voucherId),
        };
      }),
    [shown, app],
  );

  const total = round2(shown.reduce((s, d) => s + d.consignmentValue, 0));
  const footer = { date: <Spaced>Total</Spaced>, value: fa(total), status: `${shown.length} voucher(s)` };

  const doExport = async () => {
    const marked = table.marked;
    const base = marked.size ? docs.filter((d) => marked.has(d.voucherId)) : shown;
    const pending = base.filter((d) => d.status === 'pending');
    if (!pending.length) {
      app.notify(
        marked.size
          ? 'None of the selected vouchers is pending for an e-Way Bill.'
          : 'No vouchers are pending for an e-Way Bill in this period.',
        'info',
      );
      return;
    }
    const checked = pending.map((d) => ({ d, issues: ewayIssues(books, d) }));
    const ready = checked.filter((x) => !x.issues.length).map((x) => x.d);
    const groups = checked
      .filter((x) => x.issues.length)
      .map((x) => ({
        title: `${x.d.voucherType} No. ${x.d.number} dt. ${formatDate(x.d.date)} — ${x.d.partyName}`,
        issues: x.issues,
      }));
    if (groups.length) {
      const yes = await confirmIssues(
        app,
        'e-Way Bill — Information Required',
        groups,
        ready.length,
        `Export the ${ready.length} ready voucher(s) to JSON ?`,
      );
      if (!yes) return;
    }
    if (!ready.length) return;
    const json = ewayBillJson(books, ready);
    const gstin = books.data.gstin || 'GSTIN';
    saveJson(json, `eWayBill_${gstin}_${from}_${to}.json`);
    table.setMarked(new Set());
    app.notify(
      `Exported ${ready.length} e-Way Bill(s) to JSON for bulk generation on the e-Way Bill portal.`,
      'success',
    );
  };

  const configureThreshold = () => {
    void app
      .openDialog<number>((close) => <ThresholdDialog value={threshold} onDone={(v) => close(v)} />)
      .then((v) => {
        if (v === undefined || !app.company) return;
        app.store.put({ ...app.company, data: { ...app.company.data, ewayBillThreshold: v } });
        app.notify(`e-Way Bill threshold set to ${rupees(v)}.`, 'success');
      });
  };

  const openFilter = () => void applyFilter(app, filter, 'Value').then((f) => f && setFilter(f));
  useReportKeys({
    F2: period.change,
    'Alt+F2': period.change,
    F12: configureThreshold,
    'Alt+E': () => void doExport(),
    'Ctrl+H': () =>
      chooseView(
        app,
        nav,
        'Change View',
        [
          { id: 'all', label: 'All Vouchers', screen: 'report.eway-bill', params: {} },
          ...VIEWS.map((v) => ({
            id: v,
            label: EWAY_STATUS_LABELS[v],
            screen: 'report.eway-bill',
            params: { view: v },
          })),
          ...GST_REPORT_VIEWS.filter((v) => v.screen !== 'report.eway-bill'),
        ],
        'replace',
      ),
    'Ctrl+J': () => nav.push('report.eway-bill', { view: 'pending', from, to }),
    'Ctrl+L': () => app.notify('This view has no options to save.', 'info'),
    'Ctrl+F': openFilter,
    'Alt+F': isFilterActive(filter) ? openFilter : undefined,
  });
  useButtons(
    reportButtons({
      filterActive: isFilterActive(filter),
      hiddenCount: table.hidden.flat().length,
      extra: [{ key: 'Alt+E', label: 'Export JSON' }],
    }),
  );
  const periodText = formatPeriod(from, to);
  const title = ewayTitle(params);
  useReportExport(() =>
    tableExport(
      title,
      periodText,
      columns,
      rows,
      { ...footer, date: 'Total' },
      { date: 'Total', value: total },
    ),
  );

  return (
    <div className="t-agst-screen" data-testid="t-eway">
      {!books.data.features.gst ? (
        <div className="t-agst-warn">GST is not enabled for this company (F11: Features).</div>
      ) : null}
      <div className="t-agst-strip">
        <Stat label="Pending" value={counts.pending} testId="t-eway-pending" />
        <Stat label="Generated" value={counts.generated} testId="t-eway-generated" />
        <Stat label="Not Applicable" value={counts['not-applicable']} testId="t-eway-na" />
        <Stat label="Threshold" value={rupees(threshold)} testId="t-eway-threshold" />
        {table.marked.size ? <Stat label="Selected" value={table.marked.size} /> : null}
        <span className="t-agst-note">
          Enter: e-Way Bill Details · Space: Select · Alt+E: Export JSON · F12: Threshold
        </span>
      </div>
      {isFilterActive(filter) ? (
        <div className="t-agst-warn">Filter: {filterText(filter, 'Value')}</div>
      ) : null}
      <div className="t-agst-body">
        <VTable
          columns={columns}
          rows={rows}
          totals={footer}
          leftCols={4}
          state={table}
          captionLeft={<b>{view ? EWAY_STATUS_LABELS[view] : 'All Vouchers'}</b>}
          captionRight={<CompanyCaption sub="e-Way Bill" period={periodText} />}
          emptyText="No vouchers in this period."
          testId="t-eway-table"
        />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------- dialogs --- */

function ThresholdDialog({ value, onDone }: { value: number; onDone: (v: number | undefined) => void }) {
  const [v, setV] = useState<number | null>(value);
  return (
    <DialogFrame title="Configuration" width={460} onClose={() => onDone(undefined)}>
      <TForm
        onAccept={() => onDone(v ?? EWAY_THRESHOLD)}
        onQuit={() => onDone(undefined)}
        dirty={v !== value}
        testId="t-eway-config"
      >
        <AmountInput
          label="Threshold limit for e-Way Bill"
          labelWidth={260}
          value={v}
          onChange={setV}
          testId="t-eway-threshold-input"
        />
      </TForm>
    </DialogFrame>
  );
}

type Ewb = NonNullable<Voucher['eWayBill']>;
type Mode = NonNullable<Ewb['mode']>;

const MODES: { value: Mode; label: string }[] = [
  { value: 'road', label: 'Road' },
  { value: 'rail', label: 'Rail' },
  { value: 'air', label: 'Air' },
  { value: 'ship', label: 'Ship' },
];

function EwayDetailsDialog({ voucherId, onDone }: { voucherId: string; onDone: (saved: boolean) => void }) {
  const app = useTally();
  const books = useBooks();
  const rec = app.store.get<'voucher'>(voucherId);
  const doc: EwayDoc | null = useMemo(() => {
    const v = books.voucherById.get(voucherId);
    return v ? ewayDocOf(books, v, books.data.ewayBillThreshold ?? EWAY_THRESHOLD) : null;
  }, [books, voucherId]);
  const init: Ewb = rec?.data.eWayBill ?? {};
  const [number, setNumber] = useState(init.number ?? '');
  const [date, setDate] = useState<ISODate | null>(init.date ?? rec?.data.date ?? null);
  const [validUpto, setValidUpto] = useState<ISODate | null>(init.validUpto ?? null);
  const [transporterId, setTransporterId] = useState(init.transporterId ?? '');
  const [transporterName, setTransporterName] = useState(
    init.transporterName ?? rec?.data.dispatch?.dispatchedThrough ?? '',
  );
  const [mode, setMode] = useState<Mode>(init.mode ?? 'road');
  const [vehicleNo, setVehicleNo] = useState(init.vehicleNo ?? rec?.data.dispatch?.vehicleNo ?? '');
  const [distance, setDistance] = useState<number | null>(init.distance ?? null);
  const dirty =
    number !== (init.number ?? '') ||
    (validUpto ?? '') !== (init.validUpto ?? '') ||
    transporterId !== (init.transporterId ?? '') ||
    mode !== (init.mode ?? 'road') ||
    vehicleNo !== (init.vehicleNo ?? rec?.data.dispatch?.vehicleNo ?? '') ||
    (distance ?? null) !== (init.distance ?? null);
  if (!rec) return null;

  const accept = () => {
    const n = number.replace(/\s/g, '');
    if (n && !/^\d{12}$/.test(n)) {
      app.notify('e-Way Bill No. must be 12 digits.', 'error');
      return false;
    }
    if (n && validUpto && date && validUpto < date) {
      app.notify('Valid Upto cannot be before the e-Way Bill date.', 'error');
      return false;
    }
    const next: Ewb = { ...init };
    const set = <K extends keyof Ewb>(k: K, v: Ewb[K] | '' | null | undefined) => {
      if (v === '' || v === null || v === undefined) delete next[k];
      else next[k] = v as Ewb[K];
    };
    set('number', n);
    set('date', n ? date : init.date);
    set('validUpto', validUpto ?? (n && date ? ewayValidUpto(date, distance) : undefined));
    set('transporterId', transporterId.trim().toUpperCase());
    set('transporterName', transporterName.trim());
    set('mode', mode);
    set('vehicleNo', vehicleNo.replace(/[\s-]/g, '').toUpperCase());
    set('distance', distance && distance > 0 ? Math.round(distance) : null);
    const latest = app.store.get<'voucher'>(voucherId) ?? rec;
    app.store.put({
      ...latest,
      data: {
        ...latest.data,
        eWayBill: Object.keys(next).length ? next : undefined,
        alteredAt: new Date().toISOString(),
      },
    });
    app.notify(
      n
        ? `e-Way Bill ${n} saved on ${books.voucherTypeName(rec)} No. ${rec.data.number}.`
        : 'e-Way Bill details saved.',
      'success',
    );
    onDone(true);
  };

  const LW = 230;
  return (
    <DialogFrame title="e-Way Bill Details" width={560} onClose={() => onDone(false)}>
      <div className="t-agst-dlg-head" style={{ marginBottom: 'calc(var(--t-u) * 6)' }}>
        <div>
          <b>{books.voucherTypeName(rec)}</b> No. <b>{rec.data.number}</b> dt.{' '}
          <b>{formatDate(rec.data.date)}</b>
        </div>
        <div>
          {doc?.partyName ?? books.particularsOf(rec)}
          {doc ? `  ·  Value ${formatAmount(doc.consignmentValue)}  ·  ${doc.docType}` : ''}
        </div>
      </div>
      <TForm onAccept={accept} onQuit={() => onDone(false)} dirty={dirty} testId="t-ewb-form">
        <TextInput
          label="e-Way Bill No."
          labelWidth={LW}
          value={number}
          onChange={setNumber}
          maxLength={14}
          testId="t-ewb-number"
        />
        <DateInput
          label="e-Way Bill Date"
          labelWidth={LW}
          value={date}
          onChange={setDate}
          required={false}
          reference={rec.data.date}
          testId="t-ewb-date"
        />
        <DateInput
          label="Valid Upto"
          labelWidth={LW}
          value={validUpto}
          onChange={setValidUpto}
          required={false}
          reference={date ?? rec.data.date}
          testId="t-ewb-valid"
        />
        <TextInput
          label="Transporter ID"
          labelWidth={LW}
          value={transporterId}
          onChange={setTransporterId}
          uppercase
          maxLength={15}
          testId="t-ewb-tid"
        />
        <TextInput
          label="Transporter Name"
          labelWidth={LW}
          value={transporterName}
          onChange={setTransporterName}
          testId="t-ewb-tname"
        />
        <ChoiceInput
          label="Mode"
          title="Mode of Transport"
          labelWidth={LW}
          choices={MODES}
          value={mode}
          onChange={setMode}
          testId="t-ewb-mode"
        />
        <TextInput
          label="Vehicle No."
          labelWidth={LW}
          value={vehicleNo}
          onChange={setVehicleNo}
          uppercase
          maxLength={15}
          testId="t-ewb-vehicle"
        />
        <NumberInput
          label="Approx. distance (km)"
          labelWidth={LW}
          value={distance}
          onChange={setDistance}
          decimals={0}
          min={0}
          max={4000}
          testId="t-ewb-distance"
        />
      </TForm>
    </DialogFrame>
  );
}

export function openEwayDetails(app: TallyApp, voucherId: string): Promise<boolean> {
  return app
    .openDialog<boolean>((close) => (
      <EwayDetailsDialog voucherId={voucherId} onDone={(saved) => close(saved)} />
    ))
    .then(Boolean);
}
