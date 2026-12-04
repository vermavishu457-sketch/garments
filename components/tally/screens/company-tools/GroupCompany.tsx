'use client';

/**
 * Group Company (company-tools):
 *   company.group { id? }   Group Company Creation / Alteration — Alt+K → Create → Alt+R (or the
 *                           K: Company menu). Name, financial year and the member companies
 *                           (List of Companies, "♦ End of List"). Accept → the group opens.
 * A group is a company record with `groupOf` (member ids) and the predefined masters, but no
 * vouchers: its Gateway (groupGatewayItems) offers the consolidated reports, and voucher
 * entry is refused (GroupVoucherRefused, wired in vouchers/VoucherRouter).
 */
import { useState } from 'react';
import { defaultCompany, financialYearStart, seedCompany } from '@/lib/tally/defaults';
import { isGroupCompany, memberCandidates } from '@/lib/tally/engine/consolidate';
import { fyEnd, todayISO } from '@/lib/tally/format';
import { newId } from '@/lib/tally/ids';
import type { Company } from '@/lib/tally/types';
import { useButtons, useNav, useStoreVersion, useTally, type Nav, type TallyApp } from '../../core/app';
import { useKeys } from '../../core/keys';
import type { ScreenProps } from '../../core/screens';
import { AlertBox } from '../../ui/Dialog';
import { DateInput, SelectInput, TextInput, TForm, useForm, withNone } from '../../ui/Form';
import type { ListOption } from '../../ui/ListPopup';
import type { MenuItem } from '../../ui/MenuPanel';
import './company-tools.css';

export interface GroupParams {
  id?: string;
}

interface MemberLine {
  key: string;
  companyId: string | null;
}

function withTrailing(lines: MemberLine[]): MemberLine[] {
  const out = lines.filter((l, i) => l.companyId || i === lines.length - 1);
  if (!out.length || out[out.length - 1]!.companyId) out.push({ key: newId(), companyId: null });
  return out;
}

export function GroupCompanyScreen({ params }: ScreenProps<GroupParams>) {
  const app = useTally();
  useStoreVersion();
  const existing = params.id ? app.store.get<'company'>(params.id) : undefined;
  if (params.id && (!existing || !isGroupCompany(existing)))
    return <div className="t-missing">Group company not found.</div>;
  return <GroupCompanyForm key={params.id ?? 'new'} id={params.id} initial={existing?.data} />;
}

function GroupCompanyForm({ id, initial }: { id?: string; initial?: Company }) {
  const app = useTally();
  const nav = useNav();
  const [name, setName] = useState(initial?.name ?? '');
  const [fyStart, setFyStart] = useState(initial?.fyStart ?? financialYearStart(todayISO()));
  const [lines, setLines] = useState<MemberLine[]>(() =>
    withTrailing((initial?.groupOf ?? []).map((companyId) => ({ key: newId(), companyId }))),
  );
  const [dirty, setDirty] = useState(false);

  // A few companies at most: cheap to list on every render (and always current).
  const options: ListOption[] = memberCandidates(app.store, id).map((c) => ({
    id: c.id,
    label: c.data.name,
    sub: c.data.state || undefined,
  }));

  const change = (fn: (l: MemberLine[]) => MemberLine[]) => {
    setLines((s) => withTrailing(fn(s)));
    setDirty(true);
  };

  useButtons([
    { key: 'F3', label: 'Company' },
    { key: '-', label: '' },
    { key: 'Ctrl+A', label: 'Accept' },
    { key: 'Ctrl+D', label: 'Remove Line' },
  ]);

  useKeys((k) => {
    if (k.combo !== 'Ctrl+D') return false;
    const row = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-ct-member]');
    const key = row?.dataset.ctMember;
    if (!key || !lines.find((l) => l.key === key)?.companyId) {
      app.notify('Move to a member company line to remove it (Ctrl+D).');
      return true;
    }
    change((s) => s.filter((l) => l.key !== key));
    return true;
  });

  const accept = () => {
    const clean = name.trim();
    if (!clean) {
      app.notify('Name cannot be empty', 'error');
      return false;
    }
    const clash = app.store
      .companies()
      .find((c) => c.data.name.trim().toLowerCase() === clean.toLowerCase() && c.id !== id);
    if (clash) {
      app.notify(`A company named "${clean}" already exists.`, 'error');
      return false;
    }
    const members = [...new Set(lines.map((l) => l.companyId).filter((x): x is string => Boolean(x)))];
    if (!members.length) {
      app.notify('Select at least one member company.', 'error');
      return false;
    }
    if (id) {
      const prev = app.store.get<'company'>(id)!;
      app.store.put({
        ...prev,
        data: { ...prev.data, name: clean, mailingName: clean, fyStart, groupOf: members },
      });
      app.notify('Group company altered.', 'success');
      nav.pop();
      return;
    }
    // A group keeps the predefined masters (so every screen that needs a chart of accounts works)
    // but never any vouchers; its state follows the first member's.
    const first = app.store.get<'company'>(members[0]!)?.data;
    const data: Company = {
      ...defaultCompany({ name: clean, fyStart, state: first?.state ?? '' }),
      mailingName: clean,
      groupOf: members,
    };
    const records = seedCompany(data);
    app.store.putMany(records);
    app.selectCompany(records[0]!.id);
    app.notify(`Group company "${clean}" created with ${members.length} member(s).`, 'success');
    nav.home();
  };

  return (
    <div className="t-ct-form" data-testid="t-ct-group-form">
      <TForm onAccept={accept} dirty={dirty}>
        <TextInput
          label="Name"
          value={name}
          onChange={(v) => {
            setName(v);
            setDirty(true);
          }}
          required="Name cannot be empty"
          maxLength={120}
          labelWidth="15em"
          testId="t-ct-group-name"
        />
        <DateInput
          label="Financial year beginning from"
          value={fyStart}
          onChange={(v) => {
            setFyStart(v);
            setDirty(true);
          }}
          max={fyEnd(fyStart)}
          labelWidth="15em"
          testId="t-ct-group-fy"
        />
        <div className="t-ct-heading">Member Companies</div>
        <div className="t-ct-lines" data-testid="t-ct-group-members">
          <div className="t-ct-line is-caption">
            <span>Name of Company</span>
            <span>State</span>
          </div>
          <MemberLines lines={lines} options={options} onChange={change} />
        </div>
        <div className="t-ct-note">
          The group&apos;s reports consolidate its members: ledgers and groups are merged by name, and
          balances between the members are shown as they are.
        </div>
      </TForm>
    </div>
  );
}

function MemberLines({
  lines,
  options,
  onChange,
}: {
  lines: MemberLine[];
  options: ListOption[];
  onChange: (fn: (l: MemberLine[]) => MemberLine[]) => void;
}) {
  const app = useTally();
  const form = useForm();
  const withEnd = withNone(options, '♦ End of List');
  return (
    <>
      {lines.map((l, i) => {
        const isLast = i === lines.length - 1;
        const taken = new Set(lines.filter((x) => x.key !== l.key).map((x) => x.companyId));
        const opts = (isLast ? withEnd : options).filter((o) => !taken.has(o.id));
        const state = l.companyId ? (app.store.get<'company'>(l.companyId)?.data.state ?? '') : '';
        return (
          <div className="t-ct-line" key={l.key} data-ct-member={l.key}>
            <SelectInput
              bare
              label="Name of Company"
              title="List of Companies"
              options={opts}
              value={l.companyId}
              emptyLabel={isLast ? '♦ End of List' : undefined}
              onChange={(cid) => {
                if (cid) onChange((s) => s.map((x) => (x.key === l.key ? { ...x, companyId: cid } : x)));
              }}
              afterPick={(cid) => {
                if (cid) return true;
                queueMicrotask(() => form?.accept(true));
                return false;
              }}
              testId={`t-ct-member-${i}`}
            />
            <span className="is-muted">{state}</span>
          </div>
        );
      })}
    </>
  );
}

/* --------------------------------------------------------- voucher refusal */

/** Shown instead of a voucher entry screen when a Group Company is open. */
export function GroupVoucherRefused() {
  const app = useTally();
  const nav = useNav();
  useButtons([{ key: 'F3', label: 'Company' }]);
  return (
    <div className="t-ct-refused" data-testid="t-ct-group-refused">
      <AlertBox
        message={`Vouchers cannot be entered in a Group Company (${app.company?.data.name ?? ''}). Select a member company (F3) to enter vouchers.`}
        onClose={() => nav.pop()}
      />
    </div>
  );
}

/* ------------------------------------------------------------ Gateway */

/** Gateway of Tally menu while a Group Company is open: consolidated reports only. */
export function groupGatewayItems(app: TallyApp, nav: Nav, quit: () => void): MenuItem[] {
  return [
    { type: 'header', label: 'GROUP COMPANY' },
    {
      label: 'Member Companies',
      hotkey: 'm',
      action: () => nav.push('company.group', { id: app.companyId }),
    },
    { type: 'header', label: 'REPORTS' },
    { label: 'Balance Sheet', hotkey: 'b', action: () => nav.push('group.balance-sheet') },
    { label: 'Profit & Loss A/c', hotkey: 'p', action: () => nav.push('group.profit-loss') },
    { label: 'Trial Balance', hotkey: 't', action: () => nav.push('group.trial-balance') },
    { label: 'Group Summary', hotkey: 'g', action: () => nav.push('group.group-summary') },
    { type: 'gap' },
    { label: 'Quit', hotkey: 'q', action: quit },
  ];
}
