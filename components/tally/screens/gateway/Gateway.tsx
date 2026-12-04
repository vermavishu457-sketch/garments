'use client';

/**
 * Gateway of Tally: left information panel (current period, current date, the
 * companies with their date of last entry) and the main menu box (§3.1).
 */
import { useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { lastVoucherDate, prewarmBooks } from '@/lib/tally/engine/books';
import { formatDateWithDay, formatPeriod } from '@/lib/tally/format';
import { useButtons, useNav, useTally } from '../../core/app';
import { useKeys } from '../../core/keys';
import { MenuPanel, type MenuItem } from '../../ui/MenuPanel';
import { loadSampleCompany } from '../company/loadSample';
import { groupGatewayItems } from '../company-tools/GroupCompany';
import { CurrentUserLine } from '../security/ui';
import { voucherEntryParams } from '../vouchers/lastType';

export function Gateway() {
  const app = useTally();
  const nav = useNav();
  const router = useRouter();

  // The Gateway itself needs no Books (cold start stays quick with big books); build
  // them while the user reads it, so the first report opens at once.
  useEffect(() => prewarmBooks(app.store, app.companyId), [app.store, app.companyId, app.store.version]);

  // TallyPrime's Gateway right bar holds only F2: Date and F3: Company.
  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
  ]);

  useKeys((k) => {
    if (k.combo === 'Esc' || k.combo === 'Ctrl+Q') {
      void app.confirm('Quit?').then((yes) => {
        if (!yes) return;
        if (app.store.dirtyCount() > 0 && app.mode === 'cloud') {
          void app.save().then(() => router.push('/admin'));
        } else router.push('/admin');
      });
      return true;
    }
    return false;
  });

  const items = useMemo<MenuItem[]>(() => {
    if (!app.companyId) {
      return [
        { type: 'header', label: 'COMPANY' },
        { label: 'Create Company', hotkey: 'c', action: () => nav.push('company.create') },
        { label: 'Select Company', hotkey: 's', action: () => nav.push('company.select') },
        { label: 'Restore Backup', hotkey: 'r', action: () => nav.push('data.restore') },
        { label: 'Load Sample Company', hotkey: 'l', action: () => void loadSampleCompany(app, nav) },
        { type: 'gap' },
        { type: 'gap' },
        { label: 'Quit', hotkey: 'q', action: () => router.push('/admin') },
      ];
    }
    // A Group Company has no vouchers: its Gateway offers the consolidated reports (company-tools).
    if (app.company?.data.groupOf)
      return groupGatewayItems(
        app,
        nav,
        () => void app.confirm('Quit?').then((y) => y && router.push('/admin')),
      );
    return [
      { type: 'header', label: 'MASTERS' },
      { label: 'Create', hotkey: 'c', action: () => nav.push('masters.create') },
      { label: 'Alter', hotkey: 'a', action: () => nav.push('masters.alter') },
      { label: 'Chart of Accounts', hotkey: 'h', action: () => nav.push('masters.chart') },
      { type: 'header', label: 'TRANSACTIONS' },
      // SPEC §6.6: the last used voucher type (default Sales).
      {
        label: 'Vouchers',
        hotkey: 'v',
        action: () => nav.push('voucher.entry', { ...voucherEntryParams(app.store, app.companyId) }),
      },
      { label: 'Day Book', hotkey: 'k', action: () => nav.push('report.daybook') },
      { type: 'header', label: 'UTILITIES' },
      { label: 'Banking', hotkey: 'n', action: () => nav.push('utility.banking') },
      { type: 'header', label: 'REPORTS' },
      { label: 'Balance Sheet', hotkey: 'b', action: () => nav.push('report.balance-sheet') },
      { label: 'Profit & Loss A/c', hotkey: 'p', action: () => nav.push('report.profit-loss') },
      { label: 'Stock Summary', hotkey: 's', action: () => nav.push('report.stock-summary') },
      { label: 'Ratio Analysis', hotkey: 'r', action: () => nav.push('report.ratio') },
      { type: 'gap' },
      { label: 'Display More Reports', hotkey: 'd', action: () => nav.push('report.more') },
      { label: 'Dashboard', hotkey: 'o', action: () => nav.push('report.dashboard') },
      { type: 'gap' },
      {
        label: 'Quit',
        hotkey: 'q',
        action: () => void app.confirm('Quit?').then((y) => y && router.push('/admin')),
      },
    ];
  }, [app, nav, router]);

  // The open company first, then the others.
  const companies = [...app.store.companies()].sort(
    (a, b) => Number(b.id === app.companyId) - Number(a.id === app.companyId),
  );
  const online = app.mode === 'cloud';

  return (
    <div className="t-gateway" data-testid="t-gateway">
      <section className="t-gw-info" aria-label="Company information">
        <div className="t-gw-row">
          <div className="t-gw-block">
            <div className="t-gw-label">Current Period</div>
            <div className="t-gw-value" data-testid="t-current-period">
              {app.companyId ? formatPeriod(app.period.from, app.period.to) : ''}
            </div>
          </div>
          <div className="t-gw-block t-gw-right">
            <div className="t-gw-label">Current Date</div>
            <div className="t-gw-value" data-testid="t-current-date">
              {formatDateWithDay(app.date)}
            </div>
          </div>
        </div>
        <div className="t-gw-companies">
          <div className="t-gw-head">
            <span>Name of Company</span>
            <span>Date of Last Entry</span>
          </div>
          <div className="t-gw-list">
            {companies.length === 0 ? (
              <div className="t-gw-empty">No company has been created yet.</div>
            ) : null}
            {companies.map((c) => {
              const isOpen = c.id === app.companyId;
              const last = lastVoucherDate(app.store, c.id);
              return (
                <div key={c.id} className={`t-gw-company ${isOpen ? 'is-open' : 'is-other'}`}>
                  <span>{c.data.name}</span>
                  <span className="t-gw-online">{online ? '(c)' : ''}</span>
                  <span>{last ? formatDateWithDay(last).split(', ')[1] : 'No Vouchers Entered'}</span>
                </div>
              );
            })}
            {/* security: the user logged in to a company with Security Control */}
            <CurrentUserLine />
          </div>
        </div>
        {online && companies.length ? (
          <div className="t-gw-foot">* (c) Connected for online access</div>
        ) : null}
      </section>
      <section className="t-gw-menu">
        <MenuPanel title="Gateway of Tally" items={items} testId="t-gateway-menu" />
      </section>
    </div>
  );
}
