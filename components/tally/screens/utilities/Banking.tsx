'use client';

/**
 * Banking (Gateway → Banking): Bank Reconciliation, Cheque Register,
 * Post-Dated Summary, Deposit Slip, and the "Select Bank" picker they share.
 */
import './utilities.css';
import { useMemo, useRef, useState } from 'react';
import {
  formatAmount,
  formatDate,
  formatDrCr,
  formatPeriod,
  parseDateInput,
  round2,
} from '@/lib/tally/format';
import type { ISODate, TallyRecord } from '@/lib/tally/types';
import { useBooks, useButtons, useNav, useTally, useTitle } from '../../core/app';
import { useReportExport, type ExportTable } from '../../core/export';
import { useKeys } from '../../core/keys';
import { DialogFrame } from '../../ui/Dialog';
import { TForm, YesNoInput } from '../../ui/Form';
import { filterOptions, ListPopup, type ListOption } from '../../ui/ListPopup';
import { MenuPanel, type MenuItem } from '../../ui/MenuPanel';
import { applyBankDates, bankLedgers, bankLines, brsSummary, isUnreconciled, type BankLine } from './io';
import { FootRow, VirtualTable, type VColumn } from './VirtualTable';

const amt = (n: number) => (n ? formatAmount(n) : '');

/* ================================================================= menu */

export function BankingMenu() {
  const nav = useNav();
  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
  ]);
  const items = useMemo<MenuItem[]>(
    () => [
      { type: 'header', label: 'RECONCILIATION' },
      { label: 'Bank Reconciliation', hotkey: 'r', action: () => nav.push('utility.brs') },
      {
        label: 'Import Bank Statement',
        hotkey: 'i',
        action: () => nav.push('data.import', { type: 'bank' }),
      },
      { type: 'header', label: 'BANKING ACTIVITIES' },
      { label: 'Cheque Register', hotkey: 'c', action: () => nav.push('utility.cheque-register') },
      { label: 'Post-Dated Summary', hotkey: 'p', action: () => nav.push('utility.post-dated') },
      { label: 'Deposit Slip', hotkey: 'd', action: () => nav.push('utility.deposit-slip') },
    ],
    [nav],
  );
  return (
    <div className="t-center-menu">
      <MenuPanel title="Banking" items={items} testId="t-banking-menu" />
    </div>
  );
}

/* ========================================================== bank picker */

/** "Name of Bank" prompt with the "List of Bank Accounts" side list (typing filters). */
export function BankSelect({
  onPick,
  allowAll = false,
}: {
  onPick: (ledgerId: string) => void;
  allowAll?: boolean;
}) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState<string | null>(null);

  const options = useMemo<ListOption[]>(() => {
    const list: ListOption[] = bankLedgers(books).map((l) => ({
      id: l.id,
      label: l.data.name,
      sub: formatDrCr(books.ledgerBalance(l.id, app.period.to)),
    }));
    return allowAll && list.length ? [{ id: '__all__', label: 'All Banks', special: true }, ...list] : list;
  }, [books, allowAll, app.period.to]);
  const filtered = useMemo(() => filterOptions(options, query), [options, query]);
  const current = filtered.find((o) => o.id === highlight) ?? filtered[0] ?? null;

  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'Alt+F2', label: 'Period' },
    { key: 'F3', label: 'Company' },
  ]);

  useKeys((k) => {
    const idx = current ? filtered.indexOf(current) : -1;
    switch (k.combo) {
      case 'Up':
        if (idx > 0) setHighlight(filtered[idx - 1]!.id);
        return true;
      case 'Down':
        if (idx < filtered.length - 1) setHighlight(filtered[idx + 1]!.id);
        return true;
      case 'PageDown':
        setHighlight(filtered[Math.min(filtered.length - 1, idx + 15)]?.id ?? null);
        return true;
      case 'PageUp':
        setHighlight(filtered[Math.max(0, idx - 15)]?.id ?? null);
        return true;
      case 'Enter':
        if (current) onPick(current.id);
        return true;
      case 'Alt+C':
        nav.push('ledger.create');
        return true;
      case 'Backspace':
        setQuery((q) => q.slice(0, -1));
        return true;
    }
    // Space is not a "char" in the key dispatcher: type it into the name ("cotton pop").
    if (k.combo === 'Space' && !k.inInput && query) {
      setQuery((q) => `${q} `);
      setHighlight(null);
      return true;
    }
    if (k.char && !k.inInput) {
      setQuery((q) => q + k.char);
      setHighlight(null);
      return true;
    }
    return false;
  });

  return (
    <div className="t-pick" data-testid="t-bank-pick">
      <div className="t-pick-prompt">
        <span className="t-label">Name of Bank</span>
        <span className="t-colon">:</span>
        <span className="t-pick-query">{query}</span>
        <span className="t-caret" />
      </div>
      {options.length === 0 ? (
        <p className="t-ut-note">
          No bank accounts yet. Create a ledger under &quot;Bank Accounts&quot; (Alt+C).
        </p>
      ) : null}
      <ListPopup
        title="List of Bank Accounts"
        options={filtered}
        highlightId={current?.id ?? null}
        onPick={onPick}
        onHover={setHighlight}
        onCreate={() => nav.push('ledger.create')}
      />
    </div>
  );
}

/* ================================================= bank reconciliation */

const BRS_COLUMNS: VColumn[] = [
  { key: 'date', label: 'Date', width: 82 },
  { key: 'particulars', label: 'Particulars' },
  { key: 'vchType', label: 'Vch Type', width: 105 },
  { key: 'tt', label: 'Transaction Type', width: 120 },
  { key: 'instNo', label: 'Instrument No.', width: 110 },
  { key: 'instDate', label: 'Instrument Date', width: 105 },
  { key: 'bankDate', label: 'Bank Date', width: 100, className: 't-vt-bankdate' },
  { key: 'debit', label: 'Debit', width: 118, align: 'right' },
  { key: 'credit', label: 'Credit', width: 118, align: 'right' },
];

export function BankReconciliation({ params }: { params: { ledgerId?: string } }) {
  const nav = useNav();
  if (!params.ledgerId) return <BankSelect onPick={(id) => nav.replace('utility.brs', { ledgerId: id })} />;
  return <BrsView ledgerId={params.ledgerId} />;
}

function BrsView({ ledgerId }: { ledgerId: string }) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const ledger = books.ledgers.get(ledgerId);
  const asOn = app.period.to;
  const [cursor, setCursor] = useState(0);
  const [edits, setEdits] = useState<Map<string, ISODate | null>>(() => new Map());
  const [showReconciled, setShowReconciled] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useTitle('Bank Reconciliation');

  const all = useMemo(() => bankLines(books, ledgerId), [books, ledgerId]);
  // Rows are chosen on the SAVED bank dates so a row doesn't vanish while it is being edited.
  const rows = useMemo(
    () =>
      all.filter((l) =>
        showReconciled
          ? l.date <= asOn && (l.date >= app.period.from || isUnreconciled(l, asOn))
          : isUnreconciled(l, asOn),
      ),
    [all, asOn, app.period.from, showReconciled],
  );
  const bookBalance = useMemo(() => books.ledgerBalance(ledgerId, asOn), [books, ledgerId, asOn]);
  const summary = useMemo(() => brsSummary(all, bookBalance, asOn, edits), [all, bookBalance, asOn, edits]);
  const cur = rows.length ? Math.min(cursor, rows.length - 1) : -1;
  const bankDateOf = (l: BankLine) => (edits.has(l.key) ? edits.get(l.key)! : l.bankDate);

  /**
   * All edits including the bank date typed in the active row (not committed yet).
   * null → the typed date is invalid (message shown, focus kept in the field).
   */
  const withActive = (): Map<string, ISODate | null> | null => {
    const line = rows[cur];
    const el = inputRef.current;
    if (!line || !el) return edits;
    const text = el.value.trim();
    let value: ISODate | null = null;
    if (text) {
      value = parseDateInput(text, line.date);
      const error = !value
        ? 'Invalid date'
        : value < line.date
          ? `Bank Date cannot be earlier than the voucher date (${formatDate(line.date)}).`
          : null;
      if (error) {
        app.notify(error, 'error');
        el.focus();
        el.select();
        return null;
      }
    }
    if (value === bankDateOf(line)) return edits;
    const next = new Map(edits);
    if (value === line.bankDate) next.delete(line.key);
    else next.set(line.key, value);
    return next;
  };

  /** Commit the active row's bank date. false → invalid (stay on the row). */
  const commit = (): boolean => {
    const next = withActive();
    if (!next) return false;
    if (next !== edits) setEdits(next);
    return true;
  };

  const moveTo = (i: number) => {
    if (!commit()) return;
    setCursor(Math.max(0, Math.min(rows.length - 1, i)));
  };

  const save = () => {
    const latest = withActive();
    if (!latest) return;
    if (latest.size === 0) {
      app.notify('No bank dates were changed.');
      return;
    }
    app.store.putMany(applyBankDates(books, latest));
    app.notify(`Bank dates saved for ${latest.size} entr${latest.size === 1 ? 'y' : 'ies'}.`, 'success');
    setEdits(new Map());
  };

  const quit = async () => {
    const el = inputRef.current;
    const line = rows[cur];
    const typed = Boolean(el && line && el.value.trim() !== formatDate(bankDateOf(line)));
    if (edits.size > 0 || typed) {
      const yes = await app.confirm('Quit without saving the bank dates?', { defaultYes: false });
      if (!yes) return;
    }
    nav.pop();
  };

  const configure = async () => {
    const result = await app.openDialog<boolean>((close) => (
      <BrsConfig initial={showReconciled} onDone={(v) => close(v)} />
    ));
    if (result !== undefined) {
      setShowReconciled(result);
      setCursor(0);
    }
  };

  const setVoucherDate = () => {
    const line = rows[cur];
    if (!line || !inputRef.current) return;
    inputRef.current.value = formatDate(
      line.instrumentDate && line.instrumentDate > line.date ? line.instrumentDate : line.date,
    );
    moveTo(cur + 1);
  };

  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'Alt+F2', label: 'Period' },
    { key: 'F4', label: 'Bank', action: () => nav.replace('utility.brs', {}) },
    { key: '-', label: '' },
    { key: 'Alt+S', label: 'Set Bank Date', action: setVoucherDate },
    {
      key: 'Alt+O',
      label: 'Import Statement',
      action: () => nav.push('data.import', { type: 'bank', ledgerId }),
    },
    {
      key: 'Ctrl+Enter',
      label: 'Open Voucher',
      action: () => rows[cur] && nav.push('voucher.entry', { voucherId: rows[cur]!.voucherId }),
    },
    { key: '-', label: '' },
    { key: 'Ctrl+A', label: 'Accept', action: save },
    { key: 'F12', label: 'Configure', action: () => void configure() },
  ]);

  useKeys((k) => {
    switch (k.combo) {
      case 'Esc':
        void quit();
        return true;
      case 'Ctrl+A':
        save();
        return true;
      case 'F4':
        nav.replace('utility.brs', {});
        return true;
      case 'F12':
        void configure();
        return true;
      case 'Alt+S':
        setVoucherDate();
        return true;
      case 'Alt+O':
        nav.push('data.import', { type: 'bank', ledgerId });
        return true;
      case 'Ctrl+Enter':
        if (rows[cur]) nav.push('voucher.entry', { voucherId: rows[cur]!.voucherId });
        return true;
    }
    if (k.char && !k.inInput && inputRef.current) {
      // Typing anywhere on the screen edits the bank date of the current line.
      inputRef.current.focus();
      inputRef.current.value = k.char;
      return true;
    }
    return false;
  });

  useReportExport((): ExportTable => ({
    title: `Bank Reconciliation — ${ledger?.data.name ?? ''}`,
    subtitle: formatPeriod(app.period.from, asOn),
    columns: [
      'Date',
      'Particulars',
      'Vch Type',
      'Transaction Type',
      'Instrument No.',
      'Instrument Date',
      'Bank Date',
      'Debit',
      'Credit',
    ],
    rows: [
      ...rows.map((l) => [
        formatDate(l.date),
        l.particulars,
        l.vchType,
        l.transactionType,
        l.instrumentNo,
        formatDate(l.instrumentDate),
        formatDate(bankDateOf(l)),
        l.amount > 0 ? l.amount : null,
        l.amount < 0 ? -l.amount : null,
      ]),
      [
        '',
        'Balance as per Company Books',
        '',
        '',
        '',
        '',
        '',
        summary.books > 0 ? summary.books : null,
        summary.books < 0 ? -summary.books : null,
      ],
      [
        '',
        'Amounts not reflected in Bank',
        '',
        '',
        '',
        '',
        '',
        summary.notInBankDebit || null,
        summary.notInBankCredit || null,
      ],
      [
        '',
        'Balance as per Bank',
        '',
        '',
        '',
        '',
        '',
        summary.bank > 0 ? summary.bank : null,
        summary.bank < 0 ? -summary.bank : null,
      ],
    ],
  }));

  if (!ledger) {
    return (
      <div className="t-missing">
        <p>This bank ledger no longer exists.</p>
        <p className="t-muted">Press F4 to choose another bank, or Esc to go back.</p>
      </div>
    );
  }

  const drcr = (n: number, side: 'debit' | 'credit') =>
    side === 'debit' ? (n > 0 ? formatAmount(n) : '') : n < 0 ? formatAmount(-n) : '';
  const footer = (
    <>
      <FootRow
        columns={BRS_COLUMNS}
        className="is-bold"
        cells={{
          particulars: 'Balance as per Company Books :',
          debit: drcr(summary.books, 'debit'),
          credit: drcr(summary.books, 'credit'),
        }}
      />
      <FootRow
        columns={BRS_COLUMNS}
        cells={{
          particulars: 'Amounts not reflected in Bank :',
          debit: amt(summary.notInBankDebit),
          credit: amt(summary.notInBankCredit),
        }}
      />
      <FootRow
        columns={BRS_COLUMNS}
        className="is-total"
        cells={{
          particulars: 'Balance as per Bank :',
          debit: drcr(summary.bank, 'debit'),
          credit: drcr(summary.bank, 'credit'),
        }}
      />
    </>
  );

  return (
    <div className="t-vt-screen" style={{ height: '100%' }} data-testid="t-brs">
      <VirtualTable
        columns={BRS_COLUMNS}
        rows={rows}
        rowKey={(l) => l.key}
        cursor={cur}
        onCursor={moveTo}
        keysInInput
        emptyText={
          showReconciled
            ? 'No bank entries in this period.'
            : 'All entries are reconciled. (F12: show reconciled entries)'
        }
        header={
          <div className="t-ut-caption">
            <div className="t-ut-caption-left">
              Ledger: {ledger.data.name}
              {ledger.data.bank?.accountNo ? (
                <span className="t-muted"> · A/c {ledger.data.bank.accountNo}</span>
              ) : null}
            </div>
            <div className="t-ut-caption-right">
              <div>{app.company?.data.name}</div>
              <div>{formatPeriod(app.period.from, asOn)}</div>
            </div>
          </div>
        }
        rowClass={(l) => (edits.has(l.key) ? 'is-changed' : '')}
        onKey={(combo) => {
          if (combo === 'Enter') {
            moveTo(cur + 1);
            return true;
          }
          return false;
        }}
        cell={(l, col, _i, isActive) => {
          switch (col) {
            case 'date':
              return formatDate(l.date);
            case 'particulars':
              return l.particulars;
            case 'vchType':
              return l.vchType;
            case 'tt':
              return l.transactionType;
            case 'instNo':
              return l.instrumentNo;
            case 'instDate':
              return formatDate(l.instrumentDate);
            case 'bankDate':
              return isActive ? (
                <input
                  key={l.key}
                  ref={inputRef}
                  className="t-input t-date"
                  defaultValue={formatDate(bankDateOf(l))}
                  autoFocus
                  autoComplete="off"
                  aria-label={`Bank date for ${l.particulars} ${formatDate(l.date)}`}
                  data-testid="t-brs-bankdate"
                  onFocus={(e) => e.target.select()}
                />
              ) : (
                formatDate(bankDateOf(l))
              );
            case 'debit':
              return l.amount > 0 ? formatAmount(l.amount) : '';
            case 'credit':
              return l.amount < 0 ? formatAmount(-l.amount) : '';
          }
          return null;
        }}
        footer={footer}
        testId="t-brs-table"
      />
    </div>
  );
}

function BrsConfig({ initial, onDone }: { initial: boolean; onDone: (v: boolean | undefined) => void }) {
  const [show, setShow] = useState(initial);
  return (
    <DialogFrame title="Configuration" width={420} onClose={() => onDone(undefined)}>
      <TForm onAccept={() => onDone(show)} onQuit={() => onDone(undefined)} confirmAccept={false}>
        <YesNoInput label="Show reconciled transactions" value={show} onChange={setShow} labelWidth={260} />
      </TForm>
    </DialogFrame>
  );
}

/* ====================================================== cheque register */

interface ChequeRow extends BankLine {
  bank: string;
}

const CHEQUE_COLUMNS: VColumn[] = [
  { key: 'date', label: 'Date', width: 82 },
  { key: 'particulars', label: 'Particulars' },
  { key: 'bank', label: 'Bank', width: 170 },
  { key: 'vch', label: 'Vch Type / No.', width: 140 },
  { key: 'instNo', label: 'Instrument No.', width: 110 },
  { key: 'instDate', label: 'Instrument Date', width: 105 },
  { key: 'bankDate', label: 'Bank Date', width: 90 },
  { key: 'issued', label: 'Issued', width: 115, align: 'right' },
  { key: 'received', label: 'Received', width: 115, align: 'right' },
];

export function ChequeRegister({ params }: { params: { ledgerId?: string } }) {
  const nav = useNav();
  if (!params.ledgerId)
    return <BankSelect allowAll onPick={(id) => nav.replace('utility.cheque-register', { ledgerId: id })} />;
  return <ChequeRegisterView ledgerId={params.ledgerId} />;
}

function ChequeRegisterView({ ledgerId }: { ledgerId: string }) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const [cursor, setCursor] = useState(0);
  const { from, to } = app.period;
  const rows = useMemo<ChequeRow[]>(() => {
    const banks =
      ledgerId === '__all__'
        ? bankLedgers(books)
        : [books.ledgers.get(ledgerId)].filter((l): l is TallyRecord<'ledger'> => Boolean(l));
    const out: ChequeRow[] = [];
    for (const b of banks) {
      for (const l of bankLines(books, b.id)) {
        if (l.date < from || l.date > to) continue;
        if (l.transactionType !== 'Cheque' && !l.instrumentNo) continue;
        out.push({ ...l, bank: b.data.name });
      }
    }
    return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  }, [books, ledgerId, from, to]);
  const totals = useMemo(() => {
    let issued = 0;
    let received = 0;
    let cleared = 0;
    for (const r of rows) {
      if (r.amount < 0) issued -= r.amount;
      else received += r.amount;
      if (r.bankDate) cleared++;
    }
    return { issued: round2(issued), received: round2(received), cleared };
  }, [rows]);
  const cur = rows.length ? Math.min(cursor, rows.length - 1) : -1;
  const bankName = ledgerId === '__all__' ? 'All Banks' : (books.ledgers.get(ledgerId)?.data.name ?? '');

  useTitle('Cheque Register');
  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'Alt+F2', label: 'Period' },
    { key: 'F4', label: 'Bank', action: () => nav.replace('utility.cheque-register', {}) },
    { key: '-', label: '' },
    {
      key: 'Enter',
      label: 'Open Voucher',
      action: () => rows[cur] && nav.push('voucher.entry', { voucherId: rows[cur]!.voucherId }),
    },
  ]);
  useKeys((k) => {
    if (k.combo === 'F4') {
      nav.replace('utility.cheque-register', {});
      return true;
    }
    return false;
  });
  useReportExport(() => ({
    title: `Cheque Register — ${bankName}`,
    subtitle: formatPeriod(from, to),
    columns: [
      'Date',
      'Particulars',
      'Bank',
      'Vch Type',
      'Vch No.',
      'Instrument No.',
      'Instrument Date',
      'Bank Date',
      'Issued',
      'Received',
    ],
    rows: rows.map((r) => [
      formatDate(r.date),
      r.particulars,
      r.bank,
      r.vchType,
      r.vchNo,
      r.instrumentNo,
      formatDate(r.instrumentDate),
      formatDate(r.bankDate),
      r.amount < 0 ? -r.amount : null,
      r.amount > 0 ? r.amount : null,
    ]),
  }));

  return (
    <div style={{ height: '100%' }} data-testid="t-cheque-register">
      <VirtualTable
        columns={CHEQUE_COLUMNS}
        rows={rows}
        rowKey={(r) => r.key}
        cursor={cur}
        onCursor={setCursor}
        onEnter={(r) => nav.push('voucher.entry', { voucherId: r.voucherId })}
        emptyText="No cheques in this period."
        header={
          <div className="t-ut-caption">
            <div className="t-ut-caption-left">{bankName}</div>
            <div className="t-ut-caption-right">
              <div>{app.company?.data.name}</div>
              <div>{formatPeriod(from, to)}</div>
            </div>
          </div>
        }
        cell={(r, col) => {
          switch (col) {
            case 'date':
              return formatDate(r.date);
            case 'particulars':
              return r.particulars;
            case 'bank':
              return r.bank;
            case 'vch':
              return `${r.vchType} ${r.vchNo}`;
            case 'instNo':
              return r.instrumentNo;
            case 'instDate':
              return formatDate(r.instrumentDate);
            case 'bankDate':
              return r.bankDate ? formatDate(r.bankDate) : <span className="t-muted">Not cleared</span>;
            case 'issued':
              return r.amount < 0 ? formatAmount(-r.amount) : '';
            case 'received':
              return r.amount > 0 ? formatAmount(r.amount) : '';
          }
          return null;
        }}
        footer={
          <FootRow
            columns={CHEQUE_COLUMNS}
            className="is-total"
            cells={{
              particulars: `Total · ${rows.length} cheque(s), ${totals.cleared} cleared, ${rows.length - totals.cleared} not cleared`,
              issued: amt(totals.issued),
              received: amt(totals.received),
            }}
          />
        }
        testId="t-cheque-table"
      />
    </div>
  );
}

/* ================================================= post-dated summary */

interface PdcRow {
  key: string;
  voucherId: string;
  date: ISODate;
  particulars: string;
  vchType: string;
  vchNo: string;
  bank: string;
  instrumentNo: string;
  amount: number;
}

const PDC_COLUMNS: VColumn[] = [
  { key: 'date', label: 'Date', width: 82 },
  { key: 'particulars', label: 'Particulars' },
  { key: 'vchType', label: 'Vch Type', width: 110 },
  { key: 'vchNo', label: 'Vch No.', width: 80 },
  { key: 'bank', label: 'Bank / Cash', width: 170 },
  { key: 'instNo', label: 'Instrument No.', width: 110 },
  { key: 'debit', label: 'Debit', width: 115, align: 'right' },
  { key: 'credit', label: 'Credit', width: 115, align: 'right' },
];

export function PostDatedSummary() {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const [cursor, setCursor] = useState(0);
  const rows = useMemo<PdcRow[]>(() => {
    const banks = new Set(bankLedgers(books).map((l) => l.id));
    const out: PdcRow[] = [];
    for (const v of books.vouchers) {
      if (!v.data.isPostDated || v.data.isCancelled) continue;
      const bankEntries = v.data.ledgerEntries.filter(
        (e) => banks.has(e.ledgerId) || books.ledgerUnder(e.ledgerId, 'Cash-in-Hand'),
      );
      const entries = bankEntries.length ? bankEntries : v.data.ledgerEntries.slice(0, 1);
      for (const e of entries) {
        const opposite = v.data.ledgerEntries.find((x) => x.ledgerId !== e.ledgerId);
        out.push({
          key: `${v.id}:${e.id}`,
          voucherId: v.id,
          date: v.data.date,
          particulars:
            (opposite ? books.ledgers.get(opposite.ledgerId)?.data.name : undefined) ??
            books.particularsOf(v),
          vchType: books.voucherTypeName(v),
          vchNo: v.data.number,
          bank: books.ledgers.get(e.ledgerId)?.data.name ?? '',
          instrumentNo: e.instrumentNo ?? '',
          amount: e.amount,
        });
      }
    }
    return out;
  }, [books]);
  const totals = useMemo(() => {
    let dr = 0;
    let cr = 0;
    for (const r of rows) {
      if (r.amount > 0) dr += r.amount;
      else cr -= r.amount;
    }
    return { dr: round2(dr), cr: round2(cr) };
  }, [rows]);
  const cur = rows.length ? Math.min(cursor, rows.length - 1) : -1;

  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'Alt+F2', label: 'Period' },
    { key: '-', label: '' },
    {
      key: 'Enter',
      label: 'Open Voucher',
      action: () => rows[cur] && nav.push('voucher.entry', { voucherId: rows[cur]!.voucherId }),
    },
  ]);
  useReportExport(() => ({
    title: 'Post-Dated Summary',
    subtitle: `as on ${formatDate(app.date)}`,
    columns: [
      'Date',
      'Particulars',
      'Vch Type',
      'Vch No.',
      'Bank / Cash',
      'Instrument No.',
      'Debit',
      'Credit',
    ],
    rows: rows.map((r) => [
      formatDate(r.date),
      r.particulars,
      r.vchType,
      r.vchNo,
      r.bank,
      r.instrumentNo,
      r.amount > 0 ? r.amount : null,
      r.amount < 0 ? -r.amount : null,
    ]),
  }));

  return (
    <div style={{ height: '100%' }} data-testid="t-post-dated">
      <VirtualTable
        columns={PDC_COLUMNS}
        rows={rows}
        rowKey={(r) => r.key}
        cursor={cur}
        onCursor={setCursor}
        onEnter={(r) => nav.push('voucher.entry', { voucherId: r.voucherId })}
        emptyText="No post-dated vouchers. (Mark a voucher post-dated with Ctrl+T during entry.)"
        header={
          <div className="t-ut-caption">
            <div className="t-ut-caption-left">Post-Dated Vouchers</div>
            <div className="t-ut-caption-right">
              <div>{app.company?.data.name}</div>
              <div>as on {formatDate(app.date)}</div>
            </div>
          </div>
        }
        cell={(r, col) => {
          switch (col) {
            case 'date':
              return formatDate(r.date);
            case 'particulars':
              return r.particulars;
            case 'vchType':
              return r.vchType;
            case 'vchNo':
              return r.vchNo;
            case 'bank':
              return r.bank;
            case 'instNo':
              return r.instrumentNo;
            case 'debit':
              return r.amount > 0 ? formatAmount(r.amount) : '';
            case 'credit':
              return r.amount < 0 ? formatAmount(-r.amount) : '';
          }
          return null;
        }}
        footer={
          <FootRow
            columns={PDC_COLUMNS}
            className="is-total"
            cells={{ particulars: 'Total', debit: amt(totals.dr), credit: amt(totals.cr) }}
          />
        }
        testId="t-pdc-table"
      />
    </div>
  );
}

/* ========================================================= deposit slip */

const SLIP_COLUMNS: VColumn[] = [
  { key: 'sl', label: 'Sl.', width: 46, align: 'right' },
  { key: 'date', label: 'Date', width: 82 },
  { key: 'particulars', label: 'Drawn by (Party)' },
  { key: 'instNo', label: 'Cheque / DD No.', width: 130 },
  { key: 'instDate', label: 'Cheque Date', width: 100 },
  { key: 'amount', label: 'Amount', width: 130, align: 'right' },
];

export function DepositSlip({ params }: { params: { ledgerId?: string } }) {
  const nav = useNav();
  if (!params.ledgerId)
    return <BankSelect onPick={(id) => nav.replace('utility.deposit-slip', { ledgerId: id })} />;
  return <DepositSlipView ledgerId={params.ledgerId} />;
}

function DepositSlipView({ ledgerId }: { ledgerId: string }) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const ledger = books.ledgers.get(ledgerId);
  const [cursor, setCursor] = useState(0);
  const asOn = app.period.to;
  const rows = useMemo(
    () =>
      bankLines(books, ledgerId).filter(
        (l) =>
          l.amount > 0 &&
          !l.bankDate &&
          l.date <= asOn &&
          (l.transactionType === 'Cheque' || l.instrumentNo !== ''),
      ),
    [books, ledgerId, asOn],
  );
  const total = useMemo(() => round2(rows.reduce((s, r) => s + r.amount, 0)), [rows]);
  const cur = rows.length ? Math.min(cursor, rows.length - 1) : -1;

  useTitle('Deposit Slip');
  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'Alt+F2', label: 'Period' },
    { key: 'F4', label: 'Bank', action: () => nav.replace('utility.deposit-slip', {}) },
    { key: '-', label: '' },
    { key: 'Ctrl+P', label: 'Print' },
    {
      key: 'Enter',
      label: 'Open Voucher',
      action: () => rows[cur] && nav.push('voucher.entry', { voucherId: rows[cur]!.voucherId }),
    },
  ]);
  useKeys((k) => {
    if (k.combo === 'F4') {
      nav.replace('utility.deposit-slip', {});
      return true;
    }
    return false;
  });
  useReportExport(() => ({
    title: `Deposit Slip — ${ledger?.data.name ?? ''}${ledger?.data.bank?.accountNo ? ` (A/c ${ledger.data.bank.accountNo})` : ''}`,
    subtitle: `Date: ${formatDate(app.date)} · ${rows.length} instrument(s)`,
    columns: ['Sl.', 'Date', 'Drawn by (Party)', 'Cheque / DD No.', 'Cheque Date', 'Amount'],
    rows: [
      ...rows.map((r, i) => [
        i + 1,
        formatDate(r.date),
        r.particulars,
        r.instrumentNo,
        formatDate(r.instrumentDate),
        r.amount,
      ]),
      ['', '', 'Total', '', '', total],
    ],
  }));

  return (
    <div style={{ height: '100%' }} data-testid="t-deposit-slip">
      <VirtualTable
        columns={SLIP_COLUMNS}
        rows={rows}
        rowKey={(r) => r.key}
        cursor={cur}
        onCursor={setCursor}
        onEnter={(r) => nav.push('voucher.entry', { voucherId: r.voucherId })}
        emptyText="No cheques waiting to be deposited."
        header={
          <div className="t-ut-caption">
            <div className="t-ut-caption-left">
              Deposit Slip · {ledger?.data.name}
              {ledger?.data.bank?.accountNo ? (
                <div className="t-muted">
                  A/c No. {ledger.data.bank.accountNo}
                  {ledger.data.bank.ifsc ? ` · IFSC ${ledger.data.bank.ifsc}` : ''}
                </div>
              ) : null}
            </div>
            <div className="t-ut-caption-right">
              <div>{app.company?.data.name}</div>
              <div>Date: {formatDate(app.date)}</div>
            </div>
          </div>
        }
        cell={(r, col, i) => {
          switch (col) {
            case 'sl':
              return i + 1;
            case 'date':
              return formatDate(r.date);
            case 'particulars':
              return r.particulars;
            case 'instNo':
              return r.instrumentNo;
            case 'instDate':
              return formatDate(r.instrumentDate);
            case 'amount':
              return formatAmount(r.amount);
          }
          return null;
        }}
        footer={
          <FootRow
            columns={SLIP_COLUMNS}
            className="is-total"
            cells={{ particulars: `Total (${rows.length})`, amount: amt(total) }}
          />
        }
        testId="t-slip-table"
      />
    </div>
  );
}
