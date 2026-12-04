'use client';

/**
 * data.split            Split Company Data (Alt+Y → Split)
 * company.from-masters  Create Company from existing masters (Alt+K → Create → Alt+X, or the K menu)
 *
 * Split makes two NEW companies from one (the original stays as it is): the first keeps the
 * vouchers before "Split from", the second gets the vouchers from that date with the closing
 * balances carried forward as opening balances — ledger balances with their pending bills, the
 * Profit & Loss A/c, and each item's closing stock per godown and batch
 * (lib/tally/engine/consolidate.ts → splitCompany).
 */
import { useMemo, useState } from 'react';
import { financialYearStart } from '@/lib/tally/defaults';
import { lastVoucherDate } from '@/lib/tally/engine/books';
import {
  companyFromMasters,
  fyStartFor,
  isGroupCompany,
  memberCandidates,
  splitCompany,
  splitProblem,
  uniqueName,
} from '@/lib/tally/engine/consolidate';
import { addDays, formatDate, fyEnd, todayISO } from '@/lib/tally/format';
import type { ISODate } from '@/lib/tally/types';
import { useButtons, useNav, useStoreVersion, useTally } from '../../core/app';
import { DateInput, FieldRow, SelectInput, TextInput, TForm, YesNoInput } from '../../ui/Form';
import type { ListOption } from '../../ui/ListPopup';
import './company-tools.css';

const LW = '16em';

function companyOptions(list: ReturnType<typeof memberCandidates>): ListOption[] {
  return list.map((c) => ({ id: c.id, label: c.data.name, sub: formatDate(c.data.booksFrom) }));
}

/** A sensible "Split from": the start of the latest financial year with entries (after books beginning). */
function defaultSplitDate(
  booksFrom: ISODate,
  fyStart: ISODate,
  last: ISODate | undefined,
  today: ISODate,
): ISODate {
  for (const d of [last, today]) {
    if (!d) continue;
    const fy = fyStartFor(d, fyStart);
    if (fy > booksFrom) return fy;
    const month = `${d.slice(0, 7)}-01`;
    if (month > booksFrom) return month;
  }
  return addDays(booksFrom, 1);
}

/* ------------------------------------------------------------------ split */

export function SplitCompany() {
  const app = useTally();
  useStoreVersion();
  const candidates = memberCandidates(app.store);
  const [companyId, setCompanyId] = useState<string | null>(() =>
    app.companyId && !isGroupCompany(app.company) ? app.companyId : (candidates[0]?.id ?? null),
  );
  if (!candidates.length) {
    return (
      <div className="t-ct-form" data-testid="t-ct-split">
        <div className="t-ct-note">There is no company to split. Create or load a company first.</div>
      </div>
    );
  }
  return (
    <SplitForm
      key={companyId ?? ''}
      companyId={companyId ?? candidates[0]!.id}
      options={companyOptions(candidates)}
      onCompany={setCompanyId}
    />
  );
}

function SplitForm({
  companyId,
  options,
  onCompany,
}: {
  companyId: string;
  options: ListOption[];
  onCompany: (id: string) => void;
}) {
  const app = useTally();
  const nav = useNav();
  const company = app.store.get<'company'>(companyId)!;
  const vouchers = app.store.list(companyId, 'voucher');
  const [splitFrom, setSplitFrom] = useState<ISODate>(() =>
    defaultSplitDate(
      company.data.booksFrom,
      company.data.fyStart,
      lastVoucherDate(app.store, companyId),
      app.date || todayISO(),
    ),
  );
  const [firstName, setFirstName] = useState('');
  const [secondName, setSecondName] = useState('');
  const [dirty, setDirty] = useState(false);
  const end1 = addDays(splitFrom, -1);
  const counts = useMemo(() => {
    let before = 0;
    for (const v of vouchers) if (v.data.date < splitFrom) before++;
    return { before, after: vouchers.length - before };
  }, [vouchers, splitFrom]);
  const names = app.store.companies().map((c) => c.data.name);
  const firstDefault = uniqueName(
    `${company.data.name} (${formatDate(company.data.booksFrom)} to ${formatDate(end1)})`,
    names,
  );
  const secondDefault = uniqueName(`${company.data.name} (from ${formatDate(splitFrom)})`, [
    ...names,
    firstName || firstDefault,
  ]);
  const problem = splitProblem(app.store, companyId, splitFrom);

  useButtons([
    { key: 'F3', label: 'Company' },
    { key: '-', label: '' },
    { key: 'Ctrl+A', label: 'Split', disabled: Boolean(problem) },
  ]);

  const accept = () => {
    if (problem) {
      app.notify(problem, 'error');
      return false;
    }
    try {
      const res = splitCompany(app.store, companyId, {
        splitFrom,
        firstName: firstName.trim() || firstDefault,
        secondName: secondName.trim() || secondDefault,
      });
      app.store.putMany([...res.first, ...res.second]);
      const a = res.first[0]!.data as { name: string };
      const b = res.second[0]!.data as { name: string };
      app.notify(
        `Split into "${a.name}" (${res.firstVouchers} vouchers) and "${b.name}" (${res.secondVouchers} vouchers).`,
        'success',
      );
      nav.replace('company.select');
    } catch (e) {
      app.notify(e instanceof Error ? e.message : String(e), 'error');
      return false;
    }
  };

  return (
    <div className="t-ct-form" data-testid="t-ct-split">
      <TForm onAccept={accept} dirty={dirty} acceptQuestion="Split?">
        <SelectInput
          label="Name of Company"
          title="List of Companies"
          options={options}
          value={companyId}
          onChange={(id) => id && id !== companyId && onCompany(id)}
          required
          labelWidth={LW}
          testId="t-ct-split-company"
        />
        <FieldRow label="Books beginning from" labelWidth={LW}>
          <b>{formatDate(company.data.booksFrom)}</b>
        </FieldRow>
        <DateInput
          label="Split from"
          value={splitFrom}
          onChange={(v) => {
            setSplitFrom(v);
            setDirty(true);
          }}
          min={addDays(company.data.booksFrom, 1)}
          labelWidth={LW}
          testId="t-ct-split-date"
        />
        <div className="t-ct-heading">New Companies</div>
        <TextInput
          label="First company"
          value={firstName || firstDefault}
          onChange={(v) => {
            setFirstName(v);
            setDirty(true);
          }}
          maxLength={120}
          labelWidth={LW}
          testId="t-ct-split-first"
        />
        <FieldRow label="Period / Vouchers" labelWidth={LW}>
          <span data-testid="t-ct-split-first-info">
            {formatDate(company.data.booksFrom)} to {formatDate(end1)} · {counts.before} voucher(s)
          </span>
        </FieldRow>
        <TextInput
          label="Second company"
          value={secondName || secondDefault}
          onChange={(v) => {
            setSecondName(v);
            setDirty(true);
          }}
          maxLength={120}
          labelWidth={LW}
          testId="t-ct-split-second"
        />
        <FieldRow label="Period / Vouchers" labelWidth={LW}>
          <span data-testid="t-ct-split-second-info">
            from {formatDate(splitFrom)} · {counts.after} voucher(s)
          </span>
        </FieldRow>
        <div className="t-ct-note">
          {problem ??
            `The second company opens with the closing balances of ${formatDate(end1)}: ledgers with their pending bills, the Profit & Loss A/c and the stock of every item per godown and batch. "${company.data.name}" itself is not changed.`}
        </div>
      </TForm>
    </div>
  );
}

/* ------------------------------------------------- company from masters */

export function CompanyFromMasters() {
  const app = useTally();
  const nav = useNav();
  useStoreVersion();
  const candidates = memberCandidates(app.store);
  const [sourceId, setSourceId] = useState<string | null>(() =>
    app.companyId && !isGroupCompany(app.company) ? app.companyId : (candidates[0]?.id ?? null),
  );
  const source = sourceId ? app.store.get<'company'>(sourceId) : undefined;
  const [name, setName] = useState('');
  const [fyStart, setFyStart] = useState<ISODate>(() => {
    const last = sourceId ? lastVoucherDate(app.store, sourceId) : undefined;
    const base = source
      ? fyStartFor(last ?? source.data.booksFrom, source.data.fyStart)
      : financialYearStart(todayISO());
    return source && last ? addDays(fyEnd(base), 1) : base;
  });
  const [booksFrom, setBooksFrom] = useState<ISODate | null>(null);
  const [openings, setOpenings] = useState(false);
  const [dirty, setDirty] = useState(false);
  const names = app.store.companies().map((c) => c.data.name);
  const nameDefault = source ? uniqueName(`${source.data.name} (${formatDate(fyStart)})`, names) : '';
  const books = booksFrom && booksFrom >= fyStart && booksFrom <= fyEnd(fyStart) ? booksFrom : fyStart;

  useButtons([
    { key: 'F3', label: 'Company' },
    { key: '-', label: '' },
    { key: 'Ctrl+A', label: 'Accept', disabled: !source },
  ]);

  const accept = () => {
    if (!source || !sourceId) {
      app.notify('Select the company to copy the masters from.', 'error');
      return false;
    }
    const clean = (name.trim() || nameDefault).trim();
    if (names.some((n) => n.trim().toLowerCase() === clean.toLowerCase())) {
      app.notify(`A company named "${clean}" already exists.`, 'error');
      return false;
    }
    const records = companyFromMasters(
      app.store,
      sourceId,
      { ...source.data, name: clean, mailingName: clean, fyStart, booksFrom: books },
      { openings },
    );
    app.store.putMany(records);
    app.selectCompany(records[0]!.id);
    app.notify(
      `Company "${clean}" created with ${records.length - 1} masters from "${source.data.name}".`,
      'success',
    );
    nav.home();
  };

  return (
    <div className="t-ct-form" data-testid="t-ct-from-masters">
      <TForm onAccept={accept} dirty={dirty}>
        <SelectInput
          label="Copy masters from"
          title="List of Companies"
          options={companyOptions(candidates)}
          value={sourceId}
          onChange={(id) => {
            setSourceId(id);
            setDirty(true);
          }}
          required
          labelWidth={LW}
          testId="t-ct-fm-source"
        />
        <TextInput
          label="Company Name"
          value={name || nameDefault}
          onChange={(v) => {
            setName(v);
            setDirty(true);
          }}
          maxLength={120}
          labelWidth={LW}
          testId="t-ct-fm-name"
        />
        <DateInput
          label="Financial year beginning from"
          value={fyStart}
          onChange={(v) => {
            setFyStart(v);
            setDirty(true);
          }}
          labelWidth={LW}
          testId="t-ct-fm-fy"
        />
        <DateInput
          label="Books beginning from"
          value={books}
          onChange={(v) => {
            setBooksFrom(v);
            setDirty(true);
          }}
          min={fyStart}
          max={fyEnd(fyStart)}
          reference={fyStart}
          labelWidth={LW}
          testId="t-ct-fm-books"
        />
        <YesNoInput
          label="Copy opening balances"
          value={openings}
          onChange={(v) => {
            setOpenings(v);
            setDirty(true);
          }}
          labelWidth={LW}
          testId="t-ct-fm-openings"
        />
        <div className="t-ct-note">
          Groups, ledgers, voucher types, stock items, godowns, units, cost centres and payroll masters are
          copied; vouchers are not.
          {openings
            ? ' Ledger and stock opening balances are kept.'
            : ' Every opening balance starts at zero.'}
        </div>
      </TForm>
    </div>
  );
}
