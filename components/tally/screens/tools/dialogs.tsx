'use client';

/**
 * Small sub-screens of the "tools" area, all built on the shared primitives
 * (DialogFrame, GotoDialog, ListPopup inline, TForm fields, ReportTable):
 *
 *   openLanguage(app, 'display' | 'entry')        Ctrl+K / Ctrl+W
 *   openRelatedReports(app, entries)              Ctrl+O
 *   validateGstinDialog(app, gstin)               Alt+L  "Validate GSTIN" (offline)
 *   openVoucherNumberDetails(app, books, vtId)    Ctrl+Alt+U
 *   openManufacturingDetails(app, books, line)    Alt+V  (Stock Journal, Destination quantity)
 */
import { useMemo, useState } from 'react';
import type { Books } from '@/lib/tally/engine/books';
import { bomConsumption } from '@/lib/tally/engine/stock-adv';
import { formatAmount, formatQty } from '@/lib/tally/format';
import { validateGstin, type GstinInfo } from '@/lib/tally/gstin';
import type { ISODate } from '@/lib/tally/types';
import type { TallyApp } from '../../core/app';
import { PRIORITY, useKeys } from '../../core/keys';
import type { GotoEntry } from '../../core/screens';
import { DialogFrame } from '../../ui/Dialog';
import { GotoDialog } from '../../ui/Dialogs';
import { FieldRow, TextInput, TForm } from '../../ui/Form';
import { ListPopup, type ListOption } from '../../ui/ListPopup';
import { ReportTable } from '../../ui/Report';
import { LANGUAGES, languageEntries, voucherNumberDetails } from './logic';

/* --------------------------------------------------------------- language */

export async function openLanguage(app: TallyApp, mode: 'display' | 'entry'): Promise<void> {
  const title = mode === 'display' ? 'Display Language' : 'Data Entry Language';
  const entry = await app.openDialog<GotoEntry>((close) => (
    <GotoDialog
      title={title}
      listTitle="List of Languages"
      entries={languageEntries()}
      onDone={(e) => close(e)}
    />
  ));
  if (!entry) return;
  const code = entry.screen.replace('language:', '');
  const lang = LANGUAGES.find((l) => l.code === code);
  if (!lang || code === 'en') {
    app.notify(`${title}: English.`, 'info');
    return;
  }
  app.notify(
    `${lang.name} is not available in this version — the ${mode === 'display' ? 'display' : 'data entry'} language stays English.`,
    'error',
  );
}

/* -------------------------------------------------------- related reports */

export function openRelatedReports(app: TallyApp, entries: GotoEntry[]): Promise<GotoEntry | undefined> {
  return app.openDialog<GotoEntry>((close) => (
    <GotoDialog
      title="Related Reports"
      listTitle="List of Related Reports"
      entries={entries}
      onDone={(e) => close(e)}
    />
  ));
}

/* ----------------------------------------------------------------- GSTIN */

/** Alt+L: validate a GSTIN offline; resolves with the details when it is valid and accepted. */
export function validateGstinDialog(app: TallyApp, initial: string): Promise<GstinInfo | undefined> {
  return app.openDialog<GstinInfo>((close) => <GstinDialog initial={initial} onDone={(r) => close(r)} />);
}

export function GstinDialog({
  initial,
  onDone,
}: {
  initial: string;
  onDone: (info: GstinInfo | undefined) => void;
}) {
  const [text, setText] = useState(initial.toUpperCase());
  const info = useMemo(() => (text.trim() ? validateGstin(text) : null), [text]);
  const LW = '10em';
  return (
    <DialogFrame
      title="Validate GSTIN"
      width={500}
      className="t-tools-gstin"
      onClose={() => onDone(undefined)}
    >
      <TForm
        confirmAccept={false}
        onAccept={() => {
          if (!info?.valid) return false;
          onDone(info);
        }}
        onQuit={() => onDone(undefined)}
      >
        <TextInput
          label="GSTIN/UIN"
          value={text}
          onChange={(v) => setText(v.toUpperCase().replace(/\s+/g, ''))}
          maxLength={15}
          labelWidth={LW}
          validate={() => (info && !info.valid ? info.errors[0]! : !info ? 'Enter a GSTIN/UIN' : null)}
          testId="t-gstin-input"
        />
        <div className="t-tools-result" data-testid="t-gstin-result">
          <FieldRow label="Status" labelWidth={LW}>
            <b
              className={info ? (info.valid ? 't-tools-ok' : 't-tools-bad') : ''}
              data-testid="t-gstin-status"
            >
              {info ? (info.valid ? 'Valid' : 'Not valid') : ''}
            </b>
          </FieldRow>
          <FieldRow label="State" labelWidth={LW}>
            <b data-testid="t-gstin-state">{info?.state ? `${info.state} (${info.stateCode})` : ''}</b>
          </FieldRow>
          <FieldRow label="PAN" labelWidth={LW}>
            <b data-testid="t-gstin-pan">{info?.pan ?? ''}</b>
          </FieldRow>
          <FieldRow label="Type of holder" labelWidth={LW}>
            {info?.panHolder ?? ''}
          </FieldRow>
          <FieldRow label="Registration" labelWidth={LW}>
            {info?.kind ?? ''}
          </FieldRow>
          <FieldRow label="Check character" labelWidth={LW}>
            {info?.checkChar
              ? `${info.checkChar}${info.expectedCheckChar && info.expectedCheckChar !== info.checkChar ? ` (expected ${info.expectedCheckChar})` : ' (correct)'}`
              : ''}
          </FieldRow>
          {info && !info.valid ? (
            <ul className="t-tools-errors" data-testid="t-gstin-errors">
              {info.errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          ) : null}
          <p className="t-tools-note">
            Checked on this computer: length, state code, PAN and the check character. Nothing is fetched from
            the GST portal. Enter fills the State and PAN of the ledger.
          </p>
        </div>
      </TForm>
    </DialogFrame>
  );
}

/* ------------------------------------------------------ voucher no. details */

/**
 * Ctrl+Alt+U: numbering of a voucher type — last and next number, duplicates, and the list of
 * unused numbers. With manual numbering Enter on an unused number resolves with it.
 */
export function openVoucherNumberDetails(
  app: TallyApp,
  books: Books,
  voucherTypeId: string,
  canPick: boolean,
): Promise<string | undefined> {
  return app.openDialog<string>((close) => (
    <VoucherNumberDialog
      books={books}
      voucherTypeId={voucherTypeId}
      canPick={canPick}
      onDone={(r) => close(r)}
    />
  ));
}

const NUMBERING_LABEL = { automatic: 'Automatic', manual: 'Manual', none: 'None' } as const;

export function VoucherNumberDialog({
  books,
  voucherTypeId,
  canPick,
  onDone,
}: {
  books: Books;
  voucherTypeId: string;
  canPick: boolean;
  onDone: (number: string | undefined) => void;
}) {
  const details = useMemo(() => voucherNumberDetails(books, voucherTypeId), [books, voucherTypeId]);
  const vt = books.voucherTypes.get(voucherTypeId);
  const options = useMemo<ListOption[]>(
    () => details.unused.map((n) => ({ id: n, label: n })),
    [details.unused],
  );
  const [highlight, setHighlight] = useState<string | null>(options[0]?.id ?? null);
  const pick = (id: string | null) => {
    if (!id) return;
    if (!canPick) return;
    onDone(id);
  };
  const move = (delta: number) => {
    if (!options.length) return;
    const i = options.findIndex((o) => o.id === highlight);
    setHighlight(options[Math.max(0, Math.min(options.length - 1, (i < 0 ? 0 : i) + delta))]!.id);
  };
  useKeys(
    (k) => {
      switch (k.combo) {
        case 'Esc':
        case 'Ctrl+Q':
          onDone(undefined);
          return true;
        case 'Enter':
        case 'Ctrl+A':
          if (canPick && highlight) pick(highlight);
          else onDone(undefined);
          return true;
        case 'Up':
          move(-1);
          return true;
        case 'Down':
          move(1);
          return true;
        case 'PageUp':
          move(-15);
          return true;
        case 'PageDown':
          move(15);
          return true;
      }
      return true;
    },
    { modal: true, priority: PRIORITY.dialog },
  );
  const LW = '12em';
  return (
    <DialogFrame
      title="Voucher No. Details"
      width={500}
      className="t-tools-vchno"
      onClose={() => onDone(undefined)}
    >
      <div className="t-tools-result" data-testid="t-vchno-details">
        <FieldRow label="Voucher Type" labelWidth={LW}>
          <b>{vt?.data.name ?? ''}</b>
        </FieldRow>
        <FieldRow label="Method of numbering" labelWidth={LW}>
          {NUMBERING_LABEL[details.numbering]}
        </FieldRow>
        <FieldRow label="Vouchers entered" labelWidth={LW}>
          {details.count}
        </FieldRow>
        <FieldRow label="Last number used" labelWidth={LW}>
          <b data-testid="t-vchno-last">{details.lastLabel || '—'}</b>
        </FieldRow>
        <FieldRow label="Next number" labelWidth={LW}>
          <b data-testid="t-vchno-next">{details.next}</b>
        </FieldRow>
        <FieldRow label="Duplicate numbers" labelWidth={LW}>
          <span data-testid="t-vchno-dups">
            {details.duplicates.length
              ? details.duplicates.map((d) => `${d.number} (×${d.count})`).join(', ')
              : 'None'}
          </span>
        </FieldRow>
        <p className="t-tools-note">
          {canPick
            ? 'Enter uses the highlighted unused number for this voucher.'
            : details.numbering === 'automatic'
              ? 'Numbering is automatic: the number is given when the voucher is saved.'
              : 'Open this from the voucher number to use an unused number.'}
        </p>
      </div>
      <div className="t-tools-list" data-testid="t-vchno-unused">
        <ListPopup
          inline
          title={`List of Unused Numbers (${details.unused.length + details.moreUnused})`}
          options={options}
          highlightId={highlight}
          onPick={(id) => pick(id)}
          onHover={setHighlight}
          footer={details.moreUnused ? `${details.moreUnused} more not listed` : undefined}
        />
      </div>
    </DialogFrame>
  );
}

/* ---------------------------------------------------- manufacturing (Alt+V) */

export interface ManufacturingInput {
  itemId: string;
  qty: number;
  date: ISODate;
  godownId: string | null;
}

/** Alt+V: the Bill of Materials of the produced item scaled to the quantity; true = fill the consumption. */
export function openManufacturingDetails(
  app: TallyApp,
  books: Books,
  input: ManufacturingInput,
): Promise<boolean | undefined> {
  return app.openDialog<boolean>((close) => (
    <ManufacturingDialog books={books} input={input} onDone={(r) => close(r)} />
  ));
}

export function ManufacturingDialog({
  books,
  input,
  onDone,
}: {
  books: Books;
  input: ManufacturingInput;
  onDone: (apply: boolean | undefined) => void;
}) {
  const item = books.stockItems.get(input.itemId);
  const bom = item?.data.bom;
  const result = useMemo(
    () => bomConsumption(books, input.itemId, input.qty, input.date, input.godownId),
    [books, input],
  );
  const unit = books.unitSymbol(item?.data.unitId);
  useKeys(
    (k) => {
      switch (k.combo) {
        case 'Esc':
        case 'Ctrl+Q':
          onDone(undefined);
          return true;
        case 'Enter':
        case 'Ctrl+A':
          onDone(result ? true : undefined);
          return true;
      }
      return true;
    },
    { modal: true, priority: PRIORITY.dialog },
  );
  const LW = '12em';
  return (
    <DialogFrame
      title="Manufacturing Details"
      width={640}
      className="t-tools-mfg"
      onClose={() => onDone(undefined)}
    >
      <div className="t-tools-result" data-testid="t-mfg-details">
        <FieldRow label="Name of Item" labelWidth={LW}>
          <b>{item?.data.name ?? ''}</b>
        </FieldRow>
        <FieldRow label="Quantity to produce" labelWidth={LW}>
          <b>{formatQty(input.qty, unit, books.unitDecimals(item?.data.unitId))}</b>
        </FieldRow>
        <FieldRow label="Bill of Materials" labelWidth={LW}>
          {bom ? `${bom.name || 'Default'} (for ${formatQty(bom.unitQty || 1, unit)})` : 'Not defined'}
        </FieldRow>
      </div>
      {result ? (
        <ReportTable
          testId="t-mfg-components"
          columns={[
            { key: 'name', label: 'Name of Item' },
            { key: 'godown', label: 'Godown', width: 120 },
            { key: 'qty', label: 'Quantity', width: 90, align: 'right' },
            { key: 'rate', label: 'Rate', width: 80, align: 'right' },
            { key: 'amount', label: 'Amount', width: 100, align: 'right' },
          ]}
          rows={result.lines.map((l, i) => {
            const c = books.stockItems.get(l.stockItemId);
            return {
              key: `${l.stockItemId}-${i}`,
              cells: {
                name: c?.data.name ?? '',
                godown: l.godownId ? (books.godowns.get(l.godownId)?.data.name ?? '') : '',
                qty: formatQty(l.qty, books.unitSymbol(c?.data.unitId), books.unitDecimals(c?.data.unitId)),
                rate: formatAmount(l.rate),
                amount: formatAmount(l.amount),
              },
            };
          })}
          totals={{
            name: 'Total',
            amount: formatAmount(result.total),
          }}
          active={false}
        />
      ) : (
        <p className="t-tools-note" data-testid="t-mfg-none">
          {item?.data.name ?? 'This item'} has no Bill of Materials. Define one in the Stock Item (Set
          Components (BoM) = Yes) to fill the consumption from the quantity.
        </p>
      )}
      {result ? (
        <div className="t-tools-result" data-testid="t-mfg-rate">
          <FieldRow label="Cost per unit produced" labelWidth={LW}>
            <b>
              {formatAmount(input.qty ? result.total / input.qty : 0)} / {unit || 'unit'}
            </b>
          </FieldRow>
        </div>
      ) : null}
      <p className="t-tools-note">
        {result
          ? 'Enter fills the Source (Consumption) lines with these components. Esc goes back.'
          : 'Esc goes back.'}
      </p>
    </DialogFrame>
  );
}
