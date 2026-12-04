'use client';

/**
 * TDS Nature of Payment / TCS Nature of Goods masters:
 *   tdsNature.create {name?} | tdsNature.alter {id} | tdsNature.display {id} | tdsNature.list
 *   tcsNature.create {name?} | tcsNature.alter {id} | tcsNature.display {id} | tcsNature.list
 *
 * Forms work like every master (Enter moves on, Ctrl+A accepts, Esc asks "Quit ?", Alt+D deletes
 * in alteration, PgUp/PgDn previous/next). The list filters as you type, Enter alters, Alt+C
 * creates, Alt+D deletes, Ctrl+E exports.
 */
import { useMemo, useState } from 'react';
import { formatAmount } from '@/lib/tally/format';
import type { TcsNature, TdsNature } from '@/lib/tally/types';
import { useBooks, useButtons, useList, useNav, useStoreVersion, useTally } from '../../core/app';
import { useReportExport } from '../../core/export';
import { useKeys } from '../../core/keys';
import type { ScreenProps } from '../../core/screens';
import { filterOptions, PickValue } from '../../ui/ListPopup';
import { NumberInput, TextInput, TForm, YesNoInput } from '../../ui/Form';
import { ReportTable, type Column, type Row } from '../../ui/Report';
import type { MasterForm, MasterFormProps, MasterHost, MasterMode } from '../masters/common';
import { ReportHead } from '../reports-books/common';
import {
  deleteStatMaster,
  fitColumns,
  STAT_KIND_INFO,
  StatShell,
  useNarrow,
  useStatMaster,
  type StatKind,
} from './common';

function dupName(list: { id: string; data: { name: string } }[], name: string, id?: string): string | null {
  const n = name.trim().toLowerCase();
  if (!n) return null;
  return list.some((r) => r.id !== id && r.data.name.trim().toLowerCase() === n)
    ? `"${name.trim()}" already exists`
    : null;
}

const pct = (v: number | null | undefined) => (v === null || v === undefined ? 0 : v);

/* ================================================================== forms */

export function TdsNatureForm({ host, id, initialName }: MasterFormProps) {
  const list = useList('tdsNature');
  const ro = host.mode === 'display';
  const { data, set, dirty, save } = useStatMaster('tdsNature', id, (): TdsNature => ({
    name: initialName ?? '',
    section: '',
    rateIndividual: 0,
    rateOther: 0,
    rateNoPan: 20,
    thresholdSingle: 0,
    thresholdAnnual: 0,
  }));
  const accept = () => {
    if (ro) return false;
    const next: TdsNature = { ...data, name: data.name.trim(), section: data.section.trim().toUpperCase() };
    if (!next.code?.trim()) delete next.code;
    host.done(save(next));
  };
  return (
    <StatShell kind="tdsNature" host={host} id={id} dirty={dirty} testId="t-tds-nature-form">
      <TForm onAccept={accept} dirty={dirty} onQuit={host.quit} testId="t-tds-nature-tform">
        <div className="t-mform-top">
          <div className="t-mform-names">
            <TextInput
              label="Name"
              value={data.name}
              onChange={(v) => set('name', v)}
              required="Name cannot be empty"
              validate={(v) => dupName(list, v, id)}
              disabled={ro}
              testId="t-tds-nature-name"
            />
          </div>
        </div>
        <div className="t-mform-body">
          <div className="t-mform-col">
            <TextInput
              label="Section"
              value={data.section}
              onChange={(v) => set('section', v)}
              required="Section cannot be empty"
              maxLength={12}
              disabled={ro}
              testId="t-tds-nature-section"
            />
            <TextInput
              label="Payment code"
              value={data.code ?? ''}
              onChange={(v) => set('code', v.trim().toUpperCase())}
              maxLength={6}
              disabled={ro}
              testId="t-tds-nature-code"
            />
            <div className="t-form-section">
              <div className="t-form-section-title">Rate of TDS</div>
            </div>
            <NumberInput
              label="Individual / HUF (with PAN)"
              value={data.rateIndividual}
              onChange={(v) => set('rateIndividual', pct(v))}
              decimals={3}
              min={0}
              max={100}
              suffix="%"
              disabled={ro}
              testId="t-tds-nature-rate-ind"
            />
            <NumberInput
              label="Other deductee types (with PAN)"
              value={data.rateOther}
              onChange={(v) => set('rateOther', pct(v))}
              decimals={3}
              min={0}
              max={100}
              suffix="%"
              disabled={ro}
              testId="t-tds-nature-rate-other"
            />
            <NumberInput
              label="Company (if different)"
              value={data.rateCompany ?? null}
              onChange={(v) => set('rateCompany', v === null ? undefined : v)}
              decimals={3}
              min={0}
              max={100}
              suffix="%"
              disabled={ro}
              testId="t-tds-nature-rate-co"
            />
            <NumberInput
              label="Without PAN (s.206AA)"
              value={data.rateNoPan}
              onChange={(v) => set('rateNoPan', pct(v))}
              decimals={3}
              min={0}
              max={100}
              suffix="%"
              disabled={ro}
              testId="t-tds-nature-rate-nopan"
            />
            <div className="t-form-section">
              <div className="t-form-section-title">Threshold / Exemption Limit</div>
            </div>
            <NumberInput
              label={data.thresholdPerMonth ? 'Limit for a month' : 'Single transaction'}
              value={data.thresholdSingle}
              onChange={(v) => set('thresholdSingle', pct(v))}
              decimals={0}
              min={0}
              disabled={ro}
              testId="t-tds-nature-single"
            />
            <YesNoInput
              label="Limit is per month (rent)"
              value={Boolean(data.thresholdPerMonth)}
              onChange={(v) => set('thresholdPerMonth', v || undefined)}
              disabled={ro}
              indent={1}
              testId="t-tds-nature-permonth"
            />
            <NumberInput
              label="Annual aggregate"
              value={data.thresholdAnnual}
              onChange={(v) => set('thresholdAnnual', pct(v))}
              decimals={0}
              min={0}
              disabled={ro}
              testId="t-tds-nature-annual"
            />
            <YesNoInput
              label="Tax only the amount above the limit"
              value={Boolean(data.aggregateExcess)}
              onChange={(v) => set('aggregateExcess', v || undefined)}
              disabled={ro}
              indent={1}
              testId="t-tds-nature-excess"
            />
            <YesNoInput
              label="Payments to non-residents (Form 27Q)"
              value={Boolean(data.nonResident)}
              onChange={(v) => set('nonResident', v || undefined)}
              disabled={ro}
              testId="t-tds-nature-nr"
            />
            <YesNoInput
              label="Inactive"
              value={Boolean(data.inactive)}
              onChange={(v) => set('inactive', v || undefined)}
              disabled={ro}
              testId="t-tds-nature-inactive"
            />
            {data.note ? <p className="t-mform-hint">{data.note}</p> : null}
          </div>
        </div>
      </TForm>
    </StatShell>
  );
}

export function TcsNatureForm({ host, id, initialName }: MasterFormProps) {
  const list = useList('tcsNature');
  const ro = host.mode === 'display';
  const { data, set, dirty, save } = useStatMaster('tcsNature', id, (): TcsNature => ({
    name: initialName ?? '',
    section: '206C(1)',
    rate: 0,
    rateNoPan: 5,
    threshold: 0,
  }));
  const accept = () => {
    if (ro) return false;
    host.done(save({ ...data, name: data.name.trim(), section: data.section.trim().toUpperCase() }));
  };
  return (
    <StatShell kind="tcsNature" host={host} id={id} dirty={dirty} testId="t-tcs-nature-form">
      <TForm onAccept={accept} dirty={dirty} onQuit={host.quit} testId="t-tcs-nature-tform">
        <div className="t-mform-top">
          <div className="t-mform-names">
            <TextInput
              label="Name"
              value={data.name}
              onChange={(v) => set('name', v)}
              required="Name cannot be empty"
              validate={(v) => dupName(list, v, id)}
              disabled={ro}
              testId="t-tcs-nature-name"
            />
          </div>
        </div>
        <div className="t-mform-body">
          <div className="t-mform-col">
            <TextInput
              label="Section"
              value={data.section}
              onChange={(v) => set('section', v)}
              required="Section cannot be empty"
              maxLength={12}
              disabled={ro}
              testId="t-tcs-nature-section"
            />
            <TextInput
              label="Collection code"
              value={data.code ?? ''}
              onChange={(v) => set('code', v.trim().toUpperCase() || undefined)}
              maxLength={6}
              disabled={ro}
              testId="t-tcs-nature-code"
            />
            <NumberInput
              label="Rate of TCS (with PAN)"
              value={data.rate}
              onChange={(v) => set('rate', pct(v))}
              decimals={3}
              min={0}
              max={100}
              suffix="%"
              disabled={ro}
              testId="t-tcs-nature-rate"
            />
            <NumberInput
              label="Without PAN (s.206CC)"
              value={data.rateNoPan}
              onChange={(v) => set('rateNoPan', pct(v))}
              decimals={3}
              min={0}
              max={100}
              suffix="%"
              disabled={ro}
              testId="t-tcs-nature-nopan"
            />
            <NumberInput
              label="Threshold / exemption limit"
              value={data.threshold}
              onChange={(v) => set('threshold', pct(v))}
              decimals={0}
              min={0}
              disabled={ro}
              testId="t-tcs-nature-threshold"
            />
            <YesNoInput
              label="Year's total; tax only above the limit"
              value={Boolean(data.aggregateExcess)}
              onChange={(v) => set('aggregateExcess', v || undefined)}
              disabled={ro}
              indent={1}
              testId="t-tcs-nature-excess"
            />
            <YesNoInput
              label="Inactive"
              value={Boolean(data.inactive)}
              onChange={(v) => set('inactive', v || undefined)}
              disabled={ro}
              testId="t-tcs-nature-inactive"
            />
            {data.note ? <p className="t-mform-hint">{data.note}</p> : null}
          </div>
        </div>
      </TForm>
    </StatShell>
  );
}

/* ================================================================ screens */

function CreateScreen({ Form, params }: { Form: MasterForm; params: { name?: string } }) {
  const nav = useNav();
  const [round, setRound] = useState(0);
  const host = useMemo<MasterHost>(
    () => ({ mode: 'create', dialog: false, done: () => setRound((n) => n + 1), quit: () => nav.pop() }),
    [nav],
  );
  return <Form key={round} host={host} initialName={round === 0 ? params.name : undefined} />;
}

function RecordScreen({
  Form,
  kind,
  mode,
  id,
}: {
  Form: MasterForm;
  kind: StatKind;
  mode: Exclude<MasterMode, 'create'>;
  id: string;
}) {
  const app = useTally();
  const nav = useNav();
  useStoreVersion();
  const host = useMemo<MasterHost>(
    () => ({ mode, dialog: false, done: () => nav.pop(), quit: () => nav.pop() }),
    [mode, nav],
  );
  const record = app.store.get(id);
  if (!record || record.kind !== kind) {
    return (
      <div className="t-missing" data-testid="t-master-missing">
        <p>This {STAT_KIND_INFO[kind].label} no longer exists.</p>
        <p className="t-muted">Press Esc to go back.</p>
      </div>
    );
  }
  return <Form key={id} host={host} id={id} />;
}

export function makeStatScreens(kind: StatKind, Form: MasterForm) {
  function Create({ params }: ScreenProps<{ name?: string }>) {
    return <CreateScreen Form={Form} params={params ?? {}} />;
  }
  function Alter({ params }: ScreenProps<{ id: string }>) {
    return <RecordScreen Form={Form} kind={kind} mode="alter" id={params.id} />;
  }
  function Display({ params }: ScreenProps<{ id: string }>) {
    return <RecordScreen Form={Form} kind={kind} mode="display" id={params.id} />;
  }
  function List() {
    return <NatureList kind={kind} />;
  }
  return { create: Create, alter: Alter, display: Display, list: List };
}

/* ================================================================== list */

function NatureList({ kind }: { kind: StatKind }) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const info = STAT_KIND_INFO[kind];
  const narrow = useNarrow();
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState<string | null>(null);

  const all = useMemo(() => {
    const recs = kind === 'tdsNature' ? [...books.tdsNatures.values()] : [...books.tcsNatures.values()];
    return recs
      .sort((a, b) => a.data.section.localeCompare(b.data.section) || a.data.name.localeCompare(b.data.name))
      .map((r) => {
        const d = r.data as TdsNature & TcsNature;
        const rates =
          kind === 'tdsNature'
            ? `${d.rateIndividual}% / ${d.rateOther}%${d.rateCompany !== undefined ? ` / Co ${d.rateCompany}%` : ''}`
            : `${d.rate}%`;
        const limit =
          kind === 'tdsNature'
            ? [
                d.thresholdSingle
                  ? `${formatAmount(d.thresholdSingle)}${d.thresholdPerMonth ? ' a month' : ' single'}`
                  : '',
                d.thresholdAnnual ? `${formatAmount(d.thresholdAnnual)} a year` : '',
              ]
                .filter(Boolean)
                .join(' · ')
            : d.threshold
              ? formatAmount(d.threshold)
              : '';
        return {
          id: r.id,
          label: r.data.name,
          section: r.data.section,
          rates,
          nopan: `${kind === 'tdsNature' ? d.rateNoPan : d.rateNoPan}%`,
          limit,
          inactive: Boolean(d.inactive),
        };
      });
  }, [books, kind]);
  const filtered = useMemo(() => {
    const ids = new Set(
      filterOptions(
        all.map((a) => ({ id: a.id, label: `${a.label} ${a.section}` })),
        query,
      ).map((o) => o.id),
    );
    return all.filter((a) => ids.has(a.id));
  }, [all, query]);
  const current = filtered.find((r) => r.id === cursor) ?? filtered[0] ?? null;

  const columns: Column[] = [
    { key: 'name', label: 'Name' },
    { key: 'section', label: 'Section', width: 90 },
    {
      key: 'rates',
      label: kind === 'tdsNature' ? 'Rate (Ind / Others)' : 'Rate',
      width: 170,
      align: 'right',
    },
    { key: 'nopan', label: 'No PAN', width: 80, align: 'right' },
    { key: 'limit', label: 'Threshold', width: 250, align: 'right' },
  ];
  const rows: Row[] = filtered.map((r) => ({
    key: r.id,
    italic: r.inactive,
    onEnter: () => nav.push(`${kind}.alter`, { id: r.id }),
    cells: {
      name: r.inactive ? `${r.label} (inactive)` : r.label,
      section: r.section,
      rates: r.rates,
      nopan: r.nopan,
      limit: r.limit,
    },
  }));

  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
    { key: 'Alt+C', label: 'Create Master' },
    { key: 'Alt+D', label: 'Delete', disabled: !current },
    { key: 'Ctrl+Q', label: 'Quit', bar: 'bottom' },
    { key: 'Enter', label: 'Alter', bar: 'bottom', disabled: !current },
    { key: 'Ctrl+Enter', label: 'Display', bar: 'bottom', disabled: !current },
  ]);
  useKeys((k) => {
    switch (k.combo) {
      case 'Alt+C':
        nav.push(`${kind}.create`, { name: query.trim() || undefined });
        return true;
      case 'Alt+D':
        if (current) void deleteStatMaster(app, kind, current.id);
        return true;
      case 'Ctrl+Enter':
        if (current) nav.push(`${kind}.display`, { id: current.id });
        return true;
      case 'Ctrl+Q':
        nav.pop();
        return true;
      case 'Backspace':
        if (!query) return false;
        setQuery((q) => q.slice(0, -1));
        return true;
      case 'Esc':
        if (!query) return false;
        setQuery('');
        return true;
    }
    if (k.char && !k.inInput && k.char !== ' ') {
      setQuery((q) => q + k.char);
      return true;
    }
    return false;
  });
  useReportExport(() => ({
    title: info.list,
    columns: ['Name', 'Section', 'Rate', 'No PAN', 'Threshold'],
    rows: filtered.map((r) => [r.label, r.section, r.rates, r.nopan, r.limit]),
  }));

  return (
    <div className="t-rb-screen" data-testid={`t-${kind}-list`}>
      <ReportTable
        columns={fitColumns(columns, narrow, ['name', 'section', 'rates'])}
        rows={rows}
        headerTop={
          <ReportHead
            title={info.list}
            sub={query ? <PickValue value={query} /> : `${filtered.length} master(s)`}
            right={app.company?.data.name}
          />
        }
        onCursorChange={(r) => setCursor(r?.key ?? null)}
        emptyText={`No ${info.plural}. Press Alt+C to create one, or switch the feature on in F11.`}
        testId={`t-${kind}-table`}
      />
    </div>
  );
}
