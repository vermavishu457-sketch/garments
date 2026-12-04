'use client';

/**
 * Display More Reports (Gateway > D) and its sub-menus (Account Books,
 * Statements of Accounts, Outstandings, Inventory Books, …) — SPEC §3.22.
 * Same menu box as the Gateway. Sub-menus open as report.more { path };
 * leaves open their report screens. Items whose screen does not exist (yet)
 * are shown greyed.
 */
import { useMemo } from 'react';
import { useButtons, useNav, useTally } from '../../core/app';
import { MenuPanel, type MenuItem } from '../../ui/MenuPanel';
import { resolveScreen } from './Exceptions';
import { MORE_MENUS } from './menuTree';
import './books.css';

export function moreTitle(path: string | undefined): string {
  return (MORE_MENUS[path ?? ''] ?? MORE_MENUS['']!).title;
}

export function MoreReports({ params }: { params: { path?: string } }) {
  const app = useTally();
  const nav = useNav();
  const menu = MORE_MENUS[params.path ?? ''] ?? MORE_MENUS['']!;
  const features = app.company?.data.features;

  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
  ]);

  const items = useMemo<MenuItem[]>(() => {
    const out: MenuItem[] = [];
    for (const n of menu.items) {
      if (n.type === 'header' || n.type === 'gap') {
        out.push(n);
        continue;
      }
      if (n.feature && features && !features[n.feature]) continue;
      if (n.path) {
        const path = n.path;
        out.push({
          label: n.label,
          hotkey: n.hotkey,
          hint: '›',
          action: () => nav.push('report.more', { path }),
        });
        continue;
      }
      if (n.screen === '__quit__') {
        out.push({ label: n.label, hotkey: n.hotkey, action: () => nav.pop() });
        continue;
      }
      const screen = n.screen ? resolveScreen(n.screen) : null;
      // Pickers lead to another screen: only enable them when that one exists too.
      const next = typeof n.params?.next === 'string' ? (n.params.next as string) : null;
      const ok = Boolean(screen) && (!next || Boolean(resolveScreen(next)));
      const params = n.params ?? {};
      out.push({
        label: n.label,
        hotkey: n.hotkey,
        disabled: !ok,
        action: () => {
          if (screen) nav.push(screen, params);
        },
      });
    }
    // Drop headers left without items (feature-gated sections).
    return out.filter((m, i) => {
      if (m.type !== 'header') return true;
      const nextItem = out.slice(i + 1).find((x) => x.type !== 'gap');
      return Boolean(nextItem && nextItem.type !== 'header');
    });
  }, [menu, features, nav]);

  return (
    <div className="t-rb-menu-wrap" data-testid="t-more-reports">
      <MenuPanel title={menu.title} items={items} testId={`t-more-${params.path || 'root'}`} />
    </div>
  );
}

/** report.account-books: the Account Books menu. */
export function AccountBooks() {
  return <MoreReports params={{ path: 'account-books' }} />;
}

/** report.exceptions: the Exception Reports menu. */
export function ExceptionReportsMenu() {
  return <MoreReports params={{ path: 'exception-reports' }} />;
}
