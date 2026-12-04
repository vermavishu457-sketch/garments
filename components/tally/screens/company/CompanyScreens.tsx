'use client';

/**
 * Company screens (UI spec §3.2–3.4):
 *   company.select   Select Company (F3 / Alt+K → Select): "List of Companies" with type-to-filter,
 *                    Create Company (Alt+C) and Load Sample Company (Alt+S) action rows.
 *   company.create   Company Creation (Alt+K → Create). Accept → Company Features ('features',
 *                    utilities area) with params { created: true } → "Company created successfully."
 *   company.alter    Company Alteration (Alt+K → Alter); Alt+D deletes the company and all its data.
 * Shut (Ctrl+F3 / Alt+K → Shut) is handled by the Shell and the K: Company menu.
 */
import { useRef, useState } from 'react';
import {
  defaultCompany,
  financialYearStart,
  GST_STATE_CODES,
  INDIAN_STATES,
  seedCompany,
} from '@/lib/tally/defaults';
import { formatDate, formatPeriod, fyEnd, todayISO } from '@/lib/tally/format';
import type { Company, GstRegistrationType } from '@/lib/tally/types';
import { useButtons, useNav, useStoreVersion, useTally, type TallyApp } from '../../core/app';
import { PRIORITY, useKeys } from '../../core/keys';
import { DateInput, MultiLineInput, SelectInput, TextInput, TForm, YesNoInput } from '../../ui/Form';
import { filterOptions } from '../../ui/ListPopup';
import styles from './company.module.css';
import { loadSampleCompany } from './loadSample';
import {
  applySecurityDraft,
  CompanySecurityFields,
  initialSecurityDraft,
  securityDraftError,
} from '../security/CompanySecurity';
import { lockedCompanyRows } from '../security/ops';

const STATE_OPTIONS = INDIAN_STATES.map((s) => ({ id: s, label: s }));
const GST_TYPES: { id: GstRegistrationType; label: string }[] = [
  { id: 'regular', label: 'Regular' },
  { id: 'composition', label: 'Composition' },
  { id: 'unregistered', label: 'Unregistered/Consumer' },
];

const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

/** Where the books live (shown as Tally's "Company Data Path"). */
function dataPath(app: TallyApp): string {
  return app.mode === 'cloud' ? `Cloud · ${app.brand} (saved with Ctrl+S)` : 'This browser (local books)';
}

/** Last voucher date per (stable, cached) voucher list — the list array only changes when vouchers change. */
const lastDateCache = new WeakMap<object, string>();

/** Start of the last financial year that has entries (at least the first one). */
function lastFyStart(company: Company, vouchers: readonly { data: { date: string } }[]): string {
  let last = lastDateCache.get(vouchers);
  if (last === undefined) {
    last = '';
    for (const v of vouchers) if (v.data.date > last) last = v.data.date;
    lastDateCache.set(vouchers, last);
  }
  const fy = last ? financialYearStart(last) : company.fyStart;
  return fy < company.fyStart ? company.fyStart : fy;
}

/** Stable 5-digit company number (Tally shows one per company in Select Company). */
export function companyNumber(id: string): string {
  return String((parseInt(id.replace(/-/g, '').slice(0, 8), 16) % 90000) + 10000);
}

/* ------------------------------------------------------ creation / alteration */

function CompanyForm({ initial, id }: { initial: Company; id?: string }) {
  const app = useTally();
  const nav = useNav();
  const [c, setC] = useState<Company>(initial);
  const [dirty, setDirty] = useState(false);
  const [mailingTouched, setMailingTouched] = useState(Boolean(id) && initial.mailingName !== initial.name);
  // security: TallyVault + Control User Access (the "Security" block, SPEC §3.3).
  const [sec, setSec] = useState(() => initialSecurityDraft(app.store, id));

  const set = <K extends keyof Company>(key: K, value: Company[K]) => {
    setC((prev) => ({ ...prev, [key]: value }));
    setDirty(true);
  };
  const gstStateCode = Object.entries(GST_STATE_CODES).find(([, s]) => s === c.state)?.[0];

  useButtons([
    ...(id ? [{ key: 'Alt+D', label: 'Delete' }] : []),
    { key: 'Ctrl+A', label: 'Accept' },
    // company-tools: R: Group Company (TallyPrime's Alt+R) and X: company from existing masters.
    ...(id
      ? []
      : [
          { key: 'Alt+R', label: 'Group Company' },
          { key: 'Alt+X', label: 'From Masters' },
        ]),
  ]);

  const deleteCompany = async () => {
    if (!id) return;
    const yes = await app.confirm(`Delete company "${c.name}" and ALL its data?`, {
      title: 'Delete ?',
      defaultYes: false,
    });
    if (!yes) return;
    app.store.removeCompany(id);
    if (app.companyId === id) app.selectCompany(null);
    app.notify(
      app.mode === 'cloud'
        ? 'Company deleted. Press Save to remove it from the cloud too.'
        : 'Company deleted.',
      'success',
    );
    nav.home();
  };

  useKeys(
    (k) => {
      if (k.combo === 'Alt+D' && id) {
        void deleteCompany();
        return true;
      }
      if (!id && (k.combo === 'Alt+R' || k.combo === 'Alt+X')) {
        nav.replace(k.combo === 'Alt+R' ? 'company.group' : 'company.from-masters');
        return true;
      }
      return false;
    },
    { priority: PRIORITY.form + 1 },
  );

  const accept = () => {
    const name = c.name.trim();
    if (!name) {
      app.notify('Company Name cannot be empty', 'error');
      return false;
    }
    const clash = app.store
      .companies()
      .find((x) => x.data.name.trim().toLowerCase() === name.toLowerCase() && x.id !== id);
    if (clash) {
      app.notify(`A company named "${name}" already exists.`, 'error');
      return false;
    }
    const booksFrom = c.booksFrom || c.fyStart;
    if (booksFrom < c.fyStart || booksFrom > fyEnd(c.fyStart)) {
      app.notify('Books beginning from must fall within the first financial year.', 'error');
      return false;
    }
    if (id) {
      let first: string | null = null;
      for (const v of app.store.list(id, 'voucher')) if (!first || v.data.date < first) first = v.data.date;
      if (first && first < booksFrom) {
        app.notify(`Books cannot begin after the first voucher (${formatDate(first)}).`, 'error');
        return false;
      }
    }
    const secError = securityDraftError(app.store, sec, id);
    if (secError) {
      app.notify(secError, 'error');
      return false;
    }
    const data: Company = {
      ...c,
      name,
      mailingName: c.mailingName.trim() || name,
      address: c.address.replace(/\n+$/, ''),
      booksFrom,
      securityControl: sec.control || undefined,
    };
    if (id) {
      const prev = app.store.get<'company'>(id)!;
      app.store.put({ ...prev, data });
      applySecurityDraft(app, id, sec);
      app.notify('Company altered.', 'success');
      nav.pop();
    } else {
      const records = seedCompany(data);
      app.store.putMany(records);
      applySecurityDraft(app, records[0]!.id, sec);
      app.selectCompany(records[0]!.id);
      nav.replace('features', { created: true });
    }
  };

  return (
    <TForm
      onAccept={accept}
      dirty={dirty}
      className={`t-company-form ${styles.form}`}
      testId="t-company-form"
    >
      <div className={styles.pathRow}>
        <span className={styles.pathLabel}>Company Data Path</span>
        <span className="t-colon">:</span>
        <span className={styles.pathValue}>{dataPath(app)}</span>
      </div>
      <div className={styles.grid}>
        <div className={styles.main}>
          <TextInput
            label="Company Name"
            value={c.name}
            onChange={(v) => {
              set('name', v);
              if (!mailingTouched) set('mailingName', v);
            }}
            required="Company Name cannot be empty"
            maxLength={120}
            testId="t-company-name"
          />
          <div className={styles.gap} />
          <TextInput
            label="Mailing Name"
            value={c.mailingName}
            onChange={(v) => {
              set('mailingName', v);
              setMailingTouched(true);
            }}
            maxLength={120}
            testId="t-company-mailing"
          />
          <MultiLineInput
            label="Address"
            value={c.address}
            onChange={(v) => set('address', v)}
            maxLines={6}
            testId="t-company-address"
          />
          <div className={styles.gap} />
          <SelectInput
            label="State"
            title="List of States"
            options={STATE_OPTIONS}
            value={c.state || null}
            onChange={(v) => set('state', v ?? '')}
            emptyLabel="Not Applicable"
            allowFreeText
            testId="t-company-state"
          />
          <div className={styles.gap} />
          <TextInput
            label="Country"
            value={c.country}
            onChange={(v) => set('country', v)}
            testId="t-company-country"
          />
          <TextInput
            label="Pincode"
            value={c.pincode}
            onChange={(v) => set('pincode', v)}
            maxLength={10}
            validate={(v) =>
              v && c.country.trim().toLowerCase() === 'india' && !/^[1-9][0-9]{5}$/.test(v.trim())
                ? 'Pincode must be 6 digits'
                : null
            }
            testId="t-company-pincode"
          />
          <TextInput
            label="Telephone"
            value={c.phone}
            onChange={(v) => set('phone', v)}
            maxLength={40}
            testId="t-company-phone"
          />
          <TextInput
            label="Mobile"
            value={c.mobile}
            onChange={(v) => set('mobile', v)}
            maxLength={20}
            testId="t-company-mobile"
          />
          <TextInput label="Fax" value={c.fax ?? ''} onChange={(v) => set('fax', v)} maxLength={40} />
          <TextInput
            label="E-mail"
            value={c.email}
            onChange={(v) => set('email', v.trim())}
            maxLength={120}
            validate={(v) => (v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? 'Invalid e-mail address' : null)}
            testId="t-company-email"
          />
          <TextInput
            label="Website"
            value={c.website}
            onChange={(v) => set('website', v.trim())}
            maxLength={120}
          />
        </div>
        <div className={styles.right}>
          <DateInput
            label="Financial year beginning from"
            value={c.fyStart}
            onChange={(v) => {
              set('fyStart', v);
              if (!id || c.booksFrom < v || c.booksFrom > fyEnd(v)) set('booksFrom', v);
            }}
            testId="t-company-fy"
          />
          <DateInput
            label="Books beginning from"
            value={c.booksFrom}
            onChange={(v) => set('booksFrom', v)}
            reference={c.fyStart}
            min={c.fyStart}
            max={fyEnd(c.fyStart)}
            testId="t-company-books"
          />
          <div className={styles.sectionTitle}>Statutory Details</div>
          <YesNoInput
            label="Enable Goods and Services Tax (GST)"
            value={c.features.gst}
            onChange={(v) => set('features', { ...c.features, gst: v })}
            testId="t-company-gst"
          />
          {c.features.gst ? (
            <>
              <SelectInput
                label="Registration type"
                title="Registration Types"
                options={GST_TYPES}
                value={c.gstRegistrationType}
                onChange={(v) => set('gstRegistrationType', (v ?? 'regular') as GstRegistrationType)}
                indent={1}
                testId="t-company-gst-type"
              />
              {c.gstRegistrationType !== 'unregistered' ? (
                <TextInput
                  label="GSTIN/UIN"
                  value={c.gstin}
                  onChange={(v) => set('gstin', v.toUpperCase().trim())}
                  maxLength={15}
                  indent={1}
                  testId="t-company-gstin"
                  validate={(v) => {
                    if (!v) return null;
                    if (!GSTIN_RE.test(v)) return 'Invalid GSTIN/UIN (15 characters, e.g. 27AABCS1429B1Z5)';
                    if (gstStateCode && v.slice(0, 2) !== gstStateCode)
                      return `GSTIN/UIN must begin with ${gstStateCode} for ${c.state}`;
                    return null;
                  }}
                />
              ) : null}
            </>
          ) : null}
          <TextInput
            label="PAN/Income tax no."
            value={c.pan}
            onChange={(v) => set('pan', v.toUpperCase().trim())}
            maxLength={10}
            validate={(v) => (v && !PAN_RE.test(v) ? 'Invalid PAN (e.g. AABCS1429B)' : null)}
            testId="t-company-pan"
          />
          <CompanySecurityFields
            draft={sec}
            onChange={(s) => {
              setSec(s);
              setDirty(true);
            }}
            companyId={id}
          />
        </div>
        <div className={styles.currency}>
          <TextInput
            label="Base Currency symbol"
            value={c.currencySymbol}
            onChange={(v) => set('currencySymbol', v)}
            maxLength={4}
            required
          />
          <TextInput
            label="Formal name"
            value={c.currencyFormal}
            onChange={(v) => set('currencyFormal', v.toUpperCase())}
            maxLength={10}
            required
          />
        </div>
      </div>
    </TForm>
  );
}

export function CompanyCreate() {
  const [initial] = useState(() =>
    defaultCompany({ name: '', fyStart: financialYearStart(todayISO()), state: '' }),
  );
  return <CompanyForm initial={initial} />;
}

export function CompanyAlter() {
  const app = useTally();
  useStoreVersion();
  const company = app.company;
  if (!company) return <div className="t-missing">No company is open.</div>;
  return <CompanyForm key={company.id} initial={company.data} id={company.id} />;
}

/* ----------------------------------------------------------- Select Company */

type Entry =
  { type: 'action'; id: 'create' | 'sample'; label: string; key: string } | { type: 'company'; id: string };

const ACTIONS: Extract<Entry, { type: 'action' }>[] = [
  { type: 'action', id: 'create', label: 'Create Company', key: 'Alt+C' },
  { type: 'action', id: 'sample', label: 'Load Sample Company', key: 'Alt+S' },
];

/** F3: Select Company — "List of Companies" with type-to-filter. */
export function CompanySelect() {
  const app = useTally();
  const nav = useNav();
  useStoreVersion();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState<string | null>(null);

  const companies = app.store.companies();
  // Period column: books beginning → end of the last financial year that has entries.
  const rows = companies.map((c) => ({
    id: c.id,
    label: c.data.name,
    // A Group Company (company-tools) is marked "Group" in the Number column.
    number: c.data.groupOf ? 'Group' : companyNumber(c.id),
    period: formatPeriod(c.data.booksFrom, fyEnd(lastFyStart(c.data, app.store.list(c.id, 'voucher')))),
  }));
  // security: TallyVault companies still locked here show as encrypted until their password is given.
  rows.push(...lockedCompanyRows(app.store));

  const filtered = filterOptions(rows, query) as typeof rows;
  const entries: Entry[] = [...ACTIONS, ...filtered.map((r) => ({ type: 'company' as const, id: r.id }))];
  const fallback = query
    ? (filtered[0]?.id ?? 'create')
    : app.companyId && filtered.some((r) => r.id === app.companyId)
      ? app.companyId
      : (filtered[0]?.id ?? 'create');
  const current = cursor && entries.some((e) => e.id === cursor) ? cursor : fallback;
  const index = entries.findIndex((e) => e.id === current);

  const run = (entry: Entry | undefined) => {
    if (!entry) return;
    if (entry.type === 'company') {
      app.selectCompany(entry.id);
      nav.home();
    } else if (entry.id === 'create') nav.replace('company.create');
    else loadSampleCompany(app, nav);
  };

  useButtons([
    { key: 'Alt+C', label: 'Create Company' },
    { key: 'Alt+S', label: 'Load Sample' },
  ]);

  useKeys((k) => {
    const move = (to: number) =>
      setCursor(entries[Math.max(0, Math.min(entries.length - 1, to))]?.id ?? null);
    switch (k.combo) {
      case 'Up':
        move(index - 1);
        return true;
      case 'Down':
        move(index + 1);
        return true;
      case 'PageUp':
      case 'Ctrl+Home':
        move(0);
        return true;
      case 'PageDown':
      case 'Ctrl+End':
        move(entries.length - 1);
        return true;
      case 'Enter':
        run(entries[index]);
        return true;
      case 'Alt+C':
        run(ACTIONS[0]);
        return true;
      case 'Alt+S':
        run(ACTIONS[1]);
        return true;
      case 'Esc':
        if (query) {
          setQuery('');
          setCursor(null);
        } else nav.pop();
        return true;
      case 'F3':
        return true; // already here
    }
    if (k.char && !k.inInput) {
      // Typing anywhere goes to the search box.
      setQuery((q) => q + k.char);
      setCursor(null);
      inputRef.current?.focus();
      return true;
    }
    return false;
  });

  return (
    <div className={`t-select-center ${styles.select}`} data-testid="t-company-select">
      <div className={`t-pickbox ${styles.selectBox}`}>
        <div className="t-pickbox-head">Select Company</div>
        <input
          ref={inputRef}
          className="t-pickbox-input"
          value={query}
          autoFocus
          autoComplete="off"
          spellCheck={false}
          aria-label="Select Company"
          data-testid="t-company-select-input"
          onChange={(e) => {
            setQuery(e.target.value);
            setCursor(null);
          }}
        />
      </div>
      <div
        className={`t-list is-inline ${styles.selectList}`}
        role="listbox"
        aria-label="List of Companies"
        data-testid="t-list"
      >
        <div className="t-list-title">List of Companies</div>
        <div className={styles.selectCols}>
          <span>Data Path/Name</span>
          <span>Number</span>
          <span>Period</span>
        </div>
        <div className="t-list-actions">
          {ACTIONS.map((a) => (
            <div
              key={a.id}
              role="option"
              aria-selected={current === a.id}
              className={`t-list-action ${current === a.id ? 'is-active' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setCursor(a.id)}
              onClick={() => run(a)}
              data-testid={`t-company-action-${a.id}`}
              title={a.key}
            >
              {a.label}
            </div>
          ))}
        </div>
        <div className="t-list-items">
          <div className={`t-list-header ${styles.selectPath}`}>{dataPath(app)}</div>
          {filtered.map((r) => (
            <div
              key={r.id}
              role="option"
              aria-selected={current === r.id}
              className={`t-list-item ${styles.selectRow} ${current === r.id ? 'is-active' : ''} ${r.id === app.companyId ? ` ${styles.isOpen}` : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setCursor(r.id)}
              onClick={() => run({ type: 'company', id: r.id })}
              data-testid="t-company-row"
              data-company-id={r.id}
            >
              <span>{r.label}</span>
              <span>{r.number}</span>
              <span>{r.period}</span>
            </div>
          ))}
          {rows.length === 0 ? (
            <div className={styles.empty}>
              No companies yet — Create Company (Alt+C) or Load Sample Company (Alt+S).
            </div>
          ) : filtered.length === 0 ? (
            <div className={styles.empty}>No matching company</div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
