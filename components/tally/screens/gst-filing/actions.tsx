'use client';

/**
 * GST return actions shared by the filing screens and the GSTR-1 / GSTR-3B reports:
 *
 *   exportReturnJson(app, books, 'R1' | 'R3B', from, to)   "Not ready for filing" check, then
 *                     returns_<MMYYYY>_R1_<GSTIN>.json / returns_<MMYYYY>_R3B_<GSTIN>.json
 *   openFilingStatus(app, ret, from, to)                    mark the return Filed (ARN + date) or not
 *   openFix(app, nav, issue)                                Enter on a "Not ready" line
 *   openShippingBill(app, voucherId)                        port code / shipping bill no. / date of an export
 */
import { useState } from 'react';
import type { Books } from '@/lib/tally/engine/books';
import {
  arnProblem,
  filingOf,
  gstr1Filing,
  gstr3bFiling,
  RETURN_NAME,
  returnFileName,
  returnPeriod,
  withFiling,
  type FilingIssue,
  type ReturnCode,
} from '@/lib/tally/engine/gst-filing';
import { periodLabel } from '@/lib/tally/engine/gst-returns';
import { formatDate, formatPeriod } from '@/lib/tally/format';
import type { ISODate, Voucher } from '@/lib/tally/types';
import { useBooks, useTally, type Nav, type TallyApp } from '../../core/app';
import { DialogFrame } from '../../ui/Dialog';
import { DateInput, TextInput, TForm, YesNoInput } from '../../ui/Form';
import { confirmIssues, saveJson, type IssueGroup } from '../adv-gst/shared';

export const RETURN_CHOICES: { id: ReturnCode; label: string }[] = [
  { id: 'R1', label: 'GSTR-1' },
  { id: 'R3B', label: 'GSTR-3B' },
];

/** Enter on a "Not ready for filing" line: open what has to be corrected. */
export function openFix(app: TallyApp, nav: Nav, issue: FilingIssue): void {
  const { kind, id } = issue.fix;
  if (kind === 'shippingBill') void openShippingBill(app, id);
  else if (kind === 'voucher') nav.push('voucher.entry', { voucherId: id });
  else if (kind === 'company') nav.push('company.alter', { section: 'gst' });
  else nav.push(`${kind}.alter`, { id });
}

function groupsOf(issues: FilingIssue[]): IssueGroup[] {
  const map = new Map<string, IssueGroup>();
  for (const i of issues) {
    const key = i.voucherId ?? 'company';
    const title = i.voucherId
      ? `${i.voucherType} No. ${i.number} dt. ${formatDate(i.date)} — ${i.party}`
      : `Company: ${i.party}`;
    const g = map.get(key) ?? { title, issues: [] };
    g.issues.push(i.message);
    map.set(key, g);
  }
  return [...map.values()];
}

/**
 * Alt+J "Export JSON": the GST portal / offline tool file of the return for the period. Vouchers
 * that are not ready are listed first; GSTR-1 leaves them out, GSTR-3B keeps the report's figures.
 */
export async function exportReturnJson(
  app: TallyApp,
  books: Books,
  ret: ReturnCode,
  from: ISODate,
  to: ISODate,
): Promise<boolean> {
  const name = RETURN_NAME[ret];
  if (!books.data.features.gst) {
    app.notify('GST is not enabled for this company (F11: Features).', 'error');
    return false;
  }
  const fp = returnPeriod(from, to, ret);
  if (!fp) {
    app.notify(
      ret === 'R1'
        ? `GSTR-1 is filed for a month (or a quarter under QRMP): change the period with Alt+F2 (now ${formatPeriod(from, to)}).`
        : `GSTR-3B is filed for a month: change the period with Alt+F2 (now ${formatPeriod(from, to)}).`,
      'error',
    );
    return false;
  }
  const f = ret === 'R1' ? gstr1Filing(books, from, to) : gstr3bFiling(books, from, to);
  if (f.fatal) {
    const first = f.issues.find((i) => i.severity === 'error' && !i.voucherId);
    app.notify(`${first?.message ?? 'The company GSTIN is not valid'} — Alt+K → Alter company.`, 'error');
    return false;
  }
  const errors = f.issues.filter((i) => i.severity === 'error');
  if (errors.length) {
    const vouchers = new Set(errors.map((i) => i.voucherId)).size;
    const yes = await confirmIssues(
      app,
      `${name} — Not ready for filing`,
      groupsOf(errors),
      ret === 'R1' ? f.ready : 1,
      ret === 'R1'
        ? `Export ${name} without these ${vouchers} voucher(s) (${f.ready} ready) ?`
        : `Export ${name} with the figures of the report ?`,
    );
    if (!yes) return false;
  }
  const file = returnFileName(ret, fp, books.data.gstin);
  saveJson(f.json, file);
  app.notify(`${name} for ${periodLabel(fp)} exported to ${file}. Upload it on the GST portal.`, 'success');
  return true;
}

/* -------------------------------------------------------- shipping bill --- */

function ShippingBillDialog({ voucherId, onDone }: { voucherId: string; onDone: (saved: boolean) => void }) {
  const app = useTally();
  const books = useBooks();
  const rec = app.store.get<'voucher'>(voucherId);
  const init = rec?.data.shippingBill ?? {};
  const [port, setPort] = useState(init.portCode ?? '');
  const [no, setNo] = useState(init.number ?? '');
  const [date, setDate] = useState<ISODate | null>(init.date ?? null);
  if (!rec) return null;
  const dirty =
    port !== (init.portCode ?? '') || no !== (init.number ?? '') || (date ?? '') !== (init.date ?? '');
  const accept = () => {
    const p = port.trim().toUpperCase();
    const n = no.trim();
    if (p && !/^[A-Z0-9]{6}$/.test(p)) {
      app.notify('Port code has 6 letters / digits (e.g. INNSA1).', 'error');
      return false;
    }
    if (n && !/^d{1,7}$/.test(n)) {
      app.notify('Shipping bill no. has up to 7 digits.', 'error');
      return false;
    }
    const sb: NonNullable<Voucher['shippingBill']> = {};
    if (p) sb.portCode = p;
    if (n) sb.number = n;
    if (date) sb.date = date;
    const latest = app.store.get<'voucher'>(voucherId) ?? rec;
    app.store.put({
      ...latest,
      data: {
        ...latest.data,
        shippingBill: Object.keys(sb).length ? sb : undefined,
        alteredAt: new Date().toISOString(),
      },
    });
    app.notify(`Shipping bill saved on ${books.voucherTypeName(rec)} No. ${rec.data.number}.`, 'success');
    onDone(true);
  };
  const LW = 170;
  return (
    <DialogFrame title="Shipping Bill Details" width={460} onClose={() => onDone(false)}>
      <div style={{ marginBottom: 'calc(var(--t-u) * 6)' }}>
        <b>{books.voucherTypeName(rec)}</b> No. <b>{rec.data.number}</b> dt.{' '}
        <b>{formatDate(rec.data.date)}</b> · {books.particularsOf(rec)}
      </div>
      <TForm onAccept={accept} onQuit={() => onDone(false)} dirty={dirty} testId="t-sb-form">
        <TextInput
          label="Port Code"
          labelWidth={LW}
          value={port}
          onChange={setPort}
          maxLength={6}
          uppercase
          testId="t-sb-port"
        />
        <TextInput
          label="Shipping Bill No."
          labelWidth={LW}
          value={no}
          onChange={setNo}
          maxLength={7}
          testId="t-sb-no"
        />
        <DateInput
          label="Shipping Bill Date"
          labelWidth={LW}
          value={date}
          onChange={setDate}
          reference={rec.data.date}
          required={false}
          testId="t-sb-date"
        />
      </TForm>
    </DialogFrame>
  );
}

/** Export invoice: port code, shipping bill no. and date (GSTR-1 Table 6A sbpcode / sbnum / sbdt). */
export function openShippingBill(app: TallyApp, voucherId: string): Promise<boolean> {
  return app
    .openDialog<boolean>((close) => (
      <ShippingBillDialog voucherId={voucherId} onDone={(saved) => close(saved)} />
    ))
    .then(Boolean);
}

/* -------------------------------------------------------------- status --- */

function FilingStatusDialog({
  ret,
  from,
  to,
  onDone,
}: {
  ret: ReturnCode;
  from: ISODate;
  to: ISODate;
  onDone: (saved: boolean) => void;
}) {
  const app = useTally();
  const company = app.companyId ? app.store.get<'company'>(app.companyId) : undefined;
  const fp = returnPeriod(from, to, ret);
  const cur = company && fp ? filingOf(company.data, RETURN_NAME[ret], fp) : undefined;
  const [filed, setFiled] = useState(Boolean(cur));
  const [arn, setArn] = useState(cur?.arn ?? '');
  const [date, setDate] = useState<ISODate | null>(cur?.filedOn ?? null);
  if (!company || !fp) return null;
  const dirty = filed !== Boolean(cur) || arn !== (cur?.arn ?? '') || (date ?? '') !== (cur?.filedOn ?? '');
  const accept = () => {
    const latest = app.store.get<'company'>(company.id) ?? company;
    if (filed) {
      const p = arnProblem(arn);
      if (p) {
        app.notify(p, 'error');
        return false;
      }
      if (!date) {
        app.notify('Enter the date of filing.', 'error');
        return false;
      }
      const quarterly = ret === 'R1' && from.slice(0, 7) !== to.slice(0, 7);
      app.store.put({
        ...latest,
        data: withFiling(latest.data, RETURN_NAME[ret], fp, {
          arn: arn.trim().toUpperCase(),
          filedOn: date,
          ...(quarterly ? { from, to } : {}),
        }),
      });
      app.notify(`${RETURN_NAME[ret]} for ${periodLabel(fp)} marked as Filed.`, 'success');
    } else {
      app.store.put({ ...latest, data: withFiling(latest.data, RETURN_NAME[ret], fp, null) });
      app.notify(`${RETURN_NAME[ret]} for ${periodLabel(fp)} marked as Not Filed.`, 'success');
    }
    onDone(true);
  };
  const LW = 170;
  return (
    <DialogFrame title="Return Filing Status" width={460} onClose={() => onDone(false)}>
      <div style={{ marginBottom: 'calc(var(--t-u) * 6)' }}>
        <b>{RETURN_NAME[ret]}</b> for <b>{periodLabel(fp)}</b> ({fp}) · GSTIN/UIN{' '}
        <b>{company.data.gstin || 'Not specified'}</b>
      </div>
      <TForm onAccept={accept} onQuit={() => onDone(false)} dirty={dirty} testId="t-filing-form">
        <YesNoInput
          label="Filed on the GST portal"
          labelWidth={LW}
          value={filed}
          onChange={setFiled}
          testId="t-filing-filed"
        />
        <TextInput
          label="ARN"
          labelWidth={LW}
          value={arn}
          onChange={setArn}
          maxLength={15}
          uppercase
          skip={!filed}
          testId="t-filing-arn"
        />
        <DateInput
          label="Date of Filing"
          labelWidth={LW}
          value={date}
          onChange={setDate}
          reference={app.date}
          required={false}
          skip={!filed}
          testId="t-filing-date"
        />
      </TForm>
    </DialogFrame>
  );
}

/** F8 "Filing Status": mark the return of the period Filed (ARN + date of filing) or Not Filed. */
export function openFilingStatus(
  app: TallyApp,
  ret: ReturnCode,
  from: ISODate,
  to: ISODate,
): Promise<boolean> {
  if (!returnPeriod(from, to, ret)) {
    app.notify(
      `Select a return period (a month${ret === 'R1' ? ' or a quarter' : ''}) with Alt+F2.`,
      'error',
    );
    return Promise.resolve(false);
  }
  return app
    .openDialog<boolean>((close) => (
      <FilingStatusDialog ret={ret} from={from} to={to} onDone={(saved) => close(saved)} />
    ))
    .then(Boolean);
}
