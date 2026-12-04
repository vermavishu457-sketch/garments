'use client';

/**
 * The TallyPrime-style window (4.x–6.x chrome):
 *
 *  ┌ header ─ brand ─ MANAGE: K:Company Y:Data Z:Exchange ─ [G:Go To] ─ O E M P F1 ─ ❐ ✕ ┐
 *  ├ title strip ─ screen title ────── company name ──────── ✕ ┬ right button bar ──────┤
 *  │ work area (screen stack; only the top screen is visible)   │ F2: Date ‹             │
 *  │                                    [side slot: List of …]  │ F3: Company ‹          │
 *  ├ bottom bar ─ [screen keys …] [message] [S: Save] [sync] [date] ┤ F12: Configure     │
 *  └────────────────────────────────────────────────────────────┴────────────────────────┘
 */
import {
  Component as ReactComponent,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import { useRouter } from 'next/navigation';
import {
  confirmDiscard,
  MessagesContext,
  ScreenInstanceContext,
  screenChrome,
  useChromeVersion,
  useDialogs,
  useNav,
  useStoreVersion,
  useTally,
} from '../core/app';
import { KeyLayer, keyDispatcher, PRIORITY, ScreenActiveContext, useKeys } from '../core/keys';
import type { ButtonDef, GotoEntry, ScreenEntry } from '../core/screens';
import { TOP_MENUS, type TopMenuDef } from '../menus';
import { GOTO_ENTRIES, SCREENS } from '../screens/registry';
import { changeDate, changePeriod, GotoDialog } from '../ui/Dialogs';
import { MenuPanel } from '../ui/MenuPanel';
import { SIDE_SLOT_ID } from '../ui/ListPopup';
import { GlobalUtilityKeys } from '../screens/utilities/GlobalUtilityKeys';
import { ToolsLayer } from '../screens/tools/ToolsLayer';
import { SecurityRuntime } from '../screens/security/runtime';
import { voucherEntryParams } from '../screens/vouchers/lastType';
import { formatDate } from '@/lib/tally/format';
import '../ui/Dialog';

/** Right bar of screens that declare none (TallyPrime Gateway: F2 and F3 only). */
export const DEFAULT_BUTTONS: ButtonDef[] = [
  { key: 'F2', label: 'Date' },
  { key: 'F3', label: 'Company' },
];

/** Go To (§3.21): "Common Reports" first, plus the Create Voucher / Create Master / Alter Master actions. */
const GOTO_COMMON = [
  'Balance Sheet',
  'Profit & Loss A/c',
  'Cash/Bank Book(s)',
  'Day Book',
  'Ledger Vouchers',
  'Stock Summary',
  'Trial Balance',
  'Bills Receivable',
  'Bills Payable',
  'Statistics',
  'Godown Summary',
  'Sales Order Outstandings',
  'Chart of Accounts',
];
const GOTO_SHORTCUTS: GotoEntry[] = [
  { label: 'Create Voucher', group: 'Go To', screen: 'voucher.entry', params: {} },
  { label: 'Create Master', group: 'Go To', screen: 'masters.create' },
  { label: 'Alter Master', group: 'Go To', screen: 'masters.alter' },
];

/** Built-in "‹" alternates of F2 / F3 (handled by the shell's global keys). */
const BUILTIN_ALTERNATES: Record<string, ButtonDef[]> = {
  F2: [{ key: 'Alt+F2', label: 'Period' }],
  F3: [
    { key: 'Alt+F3', label: 'Select Company' },
    { key: 'Ctrl+F3', label: 'Shut Company' },
  ],
};

export function Shell() {
  const app = useTally();
  const nav = useNav();
  const router = useRouter();
  const [openMenu, setOpenMenu] = useState<TopMenuDef | null>(null);
  useStoreVersion();

  const top = nav.stack[nav.stack.length - 1]!;

  const openGoto = useCallback(
    async (title: 'Go To' | 'Switch To') => {
      // Create Voucher opens the last used voucher type (SPEC §6.6), like Gateway > Vouchers.
      const shortcuts = app.companyId
        ? GOTO_SHORTCUTS.map((s) =>
            s.screen === 'voucher.entry'
              ? { ...s, params: { ...voucherEntryParams(app.store, app.companyId) } }
              : s,
          )
        : undefined;
      const from = nav.stack[nav.stack.length - 1];
      const entry = await app.openDialog<(typeof GOTO_ENTRIES)[number]>((close) => (
        <GotoDialog
          title={title}
          entries={GOTO_ENTRIES}
          common={GOTO_COMMON}
          shortcuts={shortcuts}
          onDone={(e) => close(e)}
        />
      ));
      if (!entry) return;
      if (title === 'Switch To') {
        // Switch To closes the current screen: unsaved input asks "Quit?" first.
        if (from && !(await confirmDiscard(app, [from]))) return;
        nav.replace(entry.screen, entry.params);
      } else nav.push(entry.screen, entry.params);
    },
    [app, nav],
  );

  const quitApp = useCallback(() => {
    void app.confirm('Quit?').then((yes) => {
      if (!yes) return;
      if (app.store.dirtyCount() > 0 && app.mode === 'cloud')
        void app.save().then(() => router.push('/admin'));
      else router.push('/admin');
    });
  }, [app, router]);

  // Global shortcuts (lowest priority: screens handle these first if they want).
  useKeys(
    (k) => {
      const menu = TOP_MENUS.find((m) => m.combo === k.combo);
      if (menu) {
        if (menu.items === null) void openGoto('Go To');
        else setOpenMenu(menu);
        return true;
      }
      switch (k.combo) {
        case 'Ctrl+G':
          void openGoto('Switch To');
          return true;
        case 'Ctrl+S':
          void app.save();
          return true;
        case 'F2':
          void changeDate(app).then((d) => d && app.setDate(d));
          return true;
        case 'Alt+F2':
          void changePeriod(app).then((p) => p && app.setPeriod(p.from, p.to));
          return true;
        // F3 / Alt+F3 / F11 / F12 on their own screen do not stack another copy of it.
        case 'F3':
        case 'Alt+F3':
          if (top.screen !== 'company.select') nav.push('company.select');
          return true;
        case 'Ctrl+F3':
          if (app.companyId) {
            // Shutting the company drops every open screen: unsaved input asks "Quit?" first.
            const stack = nav.stack;
            void confirmDiscard(app, stack).then((ok) => {
              if (!ok) return;
              app.selectCompany(null);
              nav.home();
            });
          }
          return true;
        case 'F11':
          if (app.companyId && top.screen !== 'features') nav.push('features');
          return true;
        case 'F12':
          if (app.companyId && top.screen !== 'configure') nav.push('configure');
          return true;
        // Ctrl+Q exits the screen (SPEC §4.1), asking "Quit?" when it holds unsaved input; forms
        // (TForm) handle it themselves like Esc. Ctrl+M is "E-mail current" (GlobalUtilityKeys).
        case 'Ctrl+Q':
          if (nav.stack.length > 1) void confirmDiscard(app, [top]).then((ok) => ok && nav.pop());
          return true;
        case 'Esc':
          if (nav.stack.length > 1) {
            nav.pop();
            return true;
          }
          return false;
      }
      return false;
    },
    { priority: PRIORITY.global },
  );

  return (
    <div className="t-app" data-testid="tally-app">
      <TopBar
        openMenu={openMenu}
        onOpen={(m) => (m.items === null ? void openGoto('Go To') : setOpenMenu(m))}
        onCloseMenu={() => setOpenMenu(null)}
        onQuit={quitApp}
      />
      <div className="t-body">
        <TitleBar top={top} />
        <main className="t-main" data-testid="t-main">
          <ScreenStack stack={nav.stack} />
          <div id={SIDE_SLOT_ID} className="t-side-slot" />
        </main>
        <ButtonBar top={top} />
        <StatusLine top={top} />
        <GlobalUtilityKeys />
        <ToolsLayer />
        <SecurityRuntime />
      </div>
      <DialogLayer />
    </div>
  );
}

/* ----------------------------------------------------------------- icons */

function CrossIcon() {
  return (
    <svg viewBox="0 0 12 12" aria-hidden="true" focusable="false">
      <path
        d="M1.5 1.5l9 9M10.5 1.5l-9 9"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="square"
        fill="none"
      />
    </svg>
  );
}

function RestoreIcon() {
  return (
    <svg viewBox="0 0 12 12" aria-hidden="true" focusable="false">
      <path d="M3.5 3.5V1.5h7v7h-2M1.5 3.5h7v7h-7z" stroke="currentColor" strokeWidth="1.1" fill="none" />
    </svg>
  );
}

/* ---------------------------------------------------------------- header */

/** x of each top-menu slot in design px (TallyPrime at 1920 wide). */
const MANAGE_KEYS = new Set(['K', 'Y', 'Z']);

function slotStyle(m: TopMenuDef, index: number): CSSProperties {
  if (MANAGE_KEYS.has(m.key)) {
    return { left: `calc(var(--t-u) * ${155 + index * 192})`, width: `calc(var(--t-u) * 192)` };
  }
  if (m.items === null) return { left: 'calc(var(--t-u) * 794)', width: 'calc(var(--t-u) * 122)' };
  const rightIndex = TOP_MENUS.filter((x) => !MANAGE_KEYS.has(x.key) && x.items !== null).indexOf(m);
  const fromRight = 4 - rightIndex;
  return { right: `calc(var(--t-u) * ${53 + fromRight * 141})`, width: 'calc(var(--t-u) * 141)' };
}

function TopBar({
  openMenu,
  onOpen,
  onCloseMenu,
  onQuit,
}: {
  openMenu: TopMenuDef | null;
  onOpen: (m: TopMenuDef) => void;
  onCloseMenu: () => void;
  onQuit: () => void;
}) {
  const app = useTally();
  const rightItems = TOP_MENUS.filter((x) => !MANAGE_KEYS.has(x.key) && x.items !== null);
  return (
    <header className={`t-top ${app.mode === 'cloud' ? 'is-cloud' : ''}`}>
      <div
        className="t-brand"
        title={app.mode === 'cloud' ? 'Books are saved to the cloud' : 'Books are kept in this browser'}
      >
        <span className="t-brand-name">{app.brand}</span>
        <span className="t-brand-sub">{app.mode === 'cloud' ? 'CLOUD' : 'LOCAL'}</span>
      </div>
      <div className="t-top-group" aria-hidden="true">
        MANAGE
      </div>
      <nav className="t-topmenu" aria-label="Main menu">
        {TOP_MENUS.map((m) => {
          const manageIndex = MANAGE_KEYS.has(m.key)
            ? TOP_MENUS.filter((x) => MANAGE_KEYS.has(x.key)).indexOf(m)
            : 0;
          const isOpen = openMenu === m;
          const isRight = rightItems.indexOf(m) >= rightItems.length - 2;
          return (
            <div
              key={m.combo}
              className={`t-topmenu-slot ${isOpen ? 'is-open' : ''}`}
              style={slotStyle(m, manageIndex)}
            >
              <button
                type="button"
                className={`t-topmenu-item ${m.items === null ? 'is-goto' : ''}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => (isOpen ? onCloseMenu() : onOpen(m))}
                data-testid={`t-top-${m.key}`}
                title={m.combo}
                aria-haspopup={m.items === null ? 'dialog' : 'menu'}
                aria-expanded={m.items === null ? undefined : isOpen}
              >
                <span className={`t-topmenu-key ${m.key.length > 1 ? 'is-plain' : ''}`}>{m.key}</span>
                <span className="t-topmenu-colon">:</span>
                <span className="t-topmenu-label">{m.label}</span>
              </button>
              {isOpen ? (
                <TopMenuDropdown
                  menu={m}
                  alignRight={isRight}
                  onClose={onCloseMenu}
                  onSwitch={(next) => {
                    onCloseMenu();
                    onOpen(next);
                  }}
                />
              ) : null}
            </div>
          );
        })}
      </nav>
      <div className="t-winctl">
        <button
          type="button"
          className="is-full"
          onMouseDown={(e) => e.preventDefault()}
          onClick={toggleFullscreen}
          aria-label="Full screen"
          title="Full screen (F11 of the browser)"
        >
          <RestoreIcon />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={onQuit}
          aria-label="Quit"
          title="Quit"
          data-testid="t-quit"
        >
          <CrossIcon />
        </button>
      </div>
    </header>
  );
}

function toggleFullscreen() {
  if (typeof document === 'undefined') return;
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  else void document.documentElement.requestFullscreen?.().catch(() => undefined);
}

function TitleBar({ top }: { top: ScreenEntry }) {
  const app = useTally();
  useChromeVersion();
  const def = SCREENS[top.screen];
  const custom = screenChrome.titles.get(top.instance);
  const title =
    custom ?? (def ? (typeof def.title === 'function' ? def.title(top.params) : def.title) : top.screen);
  const showCompany = top.screen !== 'gateway' && top.screen !== 'company.select';
  return (
    <div className="t-titlebar">
      <span className="t-title" data-testid="t-title">
        {title}
      </span>
      <span className="t-title-company" data-testid="t-title-company">
        {showCompany ? (app.company?.data.name ?? '') : ''}
      </span>
      <button
        type="button"
        className="t-title-close"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => keyDispatcher.press('Esc')}
        aria-label="Close screen (Esc)"
        title="Close (Esc)"
      >
        <CrossIcon />
      </button>
    </div>
  );
}

/* ------------------------------------------------------------ screen stack */

/** Last field that had the cursor in each open screen (by instance). */
const screenFocus = new Map<number, HTMLElement>();

function ScreenStack({ stack }: { stack: ScreenEntry[] }) {
  return (
    <>
      {stack.map((entry, i) => (
        <ScreenFrame key={entry.instance} entry={entry} isTop={i === stack.length - 1} />
      ))}
    </>
  );
}

function ScreenFrame({ entry, isTop }: { entry: ScreenEntry; isTop: boolean }) {
  const instance = entry.instance;
  // Back on top (Esc from a screen opened over it): the cursor returns to the field it was in.
  useLayoutEffect(() => {
    if (!isTop) return;
    const el = screenFocus.get(instance);
    const now = document.activeElement;
    if (!el || (now && now !== document.body) || !el.isConnected || el.getClientRects().length === 0) return;
    el.focus();
    if (el instanceof HTMLInputElement && document.activeElement === el) el.select();
  }, [isTop, instance]);
  useEffect(() => () => void screenFocus.delete(instance), [instance]);
  return (
    <div
      className="t-screen"
      hidden={!isTop}
      data-screen={entry.screen}
      data-testid={isTop ? 't-screen' : undefined}
      onFocusCapture={(e) => {
        if (e.target instanceof HTMLElement) screenFocus.set(instance, e.target);
      }}
    >
      <ScreenInstanceContext.Provider value={entry}>
        <ScreenActiveContext.Provider value={isTop}>
          <ScreenErrorBoundary screen={entry.screen}>
            <ScreenRenderer entry={entry} />
          </ScreenErrorBoundary>
        </ScreenActiveContext.Provider>
      </ScreenInstanceContext.Provider>
    </div>
  );
}

function ScreenRenderer({ entry }: { entry: ScreenEntry }) {
  const app = useTally();
  const def = SCREENS[entry.screen];
  if (!def) return <MissingScreen id={entry.screen} />;
  if (def.needsCompany && !app.companyId) return <NoCompany />;
  const Component = def.component;
  return <Component params={entry.params} />;
}

/**
 * A screen that throws while rendering shows a short message instead of taking the whole
 * window down (every other open screen, the menus and the Save button keep working).
 * Esc pops it as usual (the Shell's global Esc).
 */
class ScreenErrorBoundary extends ReactComponent<
  { screen: string; children: ReactNode },
  { error: Error | null }
> {
  override state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  override componentDidCatch(error: Error) {
    console.error(`[tally] screen "${this.props.screen}" failed`, error);
  }

  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="t-missing" data-testid="t-screen-error" role="alert">
        <p>This screen could not be shown.</p>
        <p className="t-muted">{this.state.error.message || String(this.state.error)}</p>
        <p className="t-muted">Press Esc to go back. Your books are not affected.</p>
      </div>
    );
  }
}

function MissingScreen({ id }: { id: string }) {
  return (
    <div className="t-missing" data-testid="t-missing">
      <p>This screen ({id}) is not available yet.</p>
      <p className="t-muted">Press Esc to go back.</p>
    </div>
  );
}

function NoCompany() {
  const nav = useNav();
  useKeys((k) => {
    if (k.combo === 'Enter') {
      nav.replace('company.select');
      return true;
    }
    return false;
  });
  return (
    <div className="t-missing">
      <p>No company is open.</p>
      <p className="t-muted">Press F3 to select a company, or Alt+K → Create to create one.</p>
    </div>
  );
}

/* -------------------------------------------------------------- key labels */

/** "Ctrl+B" → B with a double underline, "Alt+C" → C single underline, "F2" → F2. */
export function KeyCaption({ combo, colon = true }: { combo: string; colon?: boolean }) {
  const m = /^(Ctrl|Alt)\+([A-Za-z0-9])$/.exec(combo);
  const text = m ? m[2]!.toUpperCase() : combo;
  const cls = m ? (m[1] === 'Ctrl' ? 't-key-ctrl' : 't-key-alt') : '';
  return (
    <span className="t-button-key">
      <span className={cls}>{text}</span>
      {colon ? ':' : null}
    </span>
  );
}

/* -------------------------------------------------------------- button bar */

type Slot =
  | { type: 'gap'; id: string }
  | {
      type: 'button';
      id: string;
      def: ButtonDef;
      alternates: ButtonDef[];
      placeholder?: boolean;
      pinned?: boolean;
    };

const F_SLOTS = ['F2', 'F3', 'F4', '-', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10'];
const ALT_F = /^(Alt|Ctrl|Shift|Ctrl\+Alt)\+(F\d{1,2})$/;

/** TallyPrime slot layout: F2–F4 · F5–F10 · other keys · F12 pinned at the bottom. */
export function layoutButtons(all: ButtonDef[]): Slot[] {
  const right = all.filter((b) => b.bar !== 'bottom');
  const keys = new Set(right.map((b) => b.key));
  const alternates = new Map<string, ButtonDef[]>();
  const rest: ButtonDef[] = [];
  for (const b of right) {
    const alt = ALT_F.exec(b.key);
    if (alt && keys.has(alt[2]!)) {
      alternates.set(alt[2]!, [...(alternates.get(alt[2]!) ?? []), b]);
    } else rest.push(b);
  }
  const altsOf = (b: ButtonDef) => {
    const own = alternates.get(b.key) ?? [];
    const builtin = (BUILTIN_ALTERNATES[b.key] ?? []).filter((x) => !keys.has(x.key));
    return [...own, ...builtin];
  };
  const pinned = rest.filter((b) => b.key === 'F12');
  const body = rest.filter((b) => b.key !== 'F12');
  const fixed = body.some((b) => /^F([4-9]|10)$/.test(b.key));
  const slots: Slot[] = [];
  let n = 0;
  const pushGap = () => {
    if (slots.length && slots[slots.length - 1]!.type !== 'gap') slots.push({ type: 'gap', id: `g${n++}` });
  };
  if (fixed) {
    for (const k of F_SLOTS) {
      if (k === '-') {
        pushGap();
        continue;
      }
      const def = body.find((b) => b.key === k);
      slots.push(
        def
          ? { type: 'button', id: `${k}`, def, alternates: altsOf(def) }
          : {
              type: 'button',
              id: `${k}`,
              def: { key: k, label: '', disabled: true },
              alternates: [],
              placeholder: true,
            },
      );
    }
    const others = body.filter((b) => !/^F([2-9]|10)$/.test(b.key));
    if (others.length && others[0]!.key !== '-') pushGap();
    for (const b of others) {
      if (b.key === '-') pushGap();
      else slots.push({ type: 'button', id: `${b.key}#${n++}`, def: b, alternates: altsOf(b) });
    }
  } else {
    for (const b of body) {
      if (b.key === '-') pushGap();
      else slots.push({ type: 'button', id: `${b.key}#${n++}`, def: b, alternates: altsOf(b) });
    }
  }
  while (slots.length && slots[slots.length - 1]!.type === 'gap') slots.pop();
  for (const b of pinned)
    slots.push({ type: 'button', id: `${b.key}#pin`, def: b, alternates: altsOf(b), pinned: true });
  return slots;
}

function runButton(b: ButtonDef) {
  if (b.action) b.action();
  else keyDispatcher.press(b.key);
}

function ButtonBar({ top }: { top: ScreenEntry }) {
  useChromeVersion();
  const buttons = screenChrome.buttons.get(top.instance) ?? DEFAULT_BUTTONS;
  const slots = useMemo(() => layoutButtons(buttons), [buttons]);
  const [flyout, setFlyout] = useState<{ x: number; y: number; items: ButtonDef[]; instance: number } | null>(
    null,
  );
  const openFlyout = (e: ReactMouseEvent, items: ButtonDef[]) => {
    e.stopPropagation();
    if (!items.length) return;
    const rect = (e.currentTarget as HTMLElement).closest('.t-button')!.getBoundingClientRect();
    setFlyout({ x: window.innerWidth - rect.left + 2, y: rect.top, items, instance: top.instance });
  };
  const visibleFlyout = flyout && flyout.instance === top.instance ? flyout : null;
  return (
    <aside className="t-buttons" aria-label="Function keys" data-testid="t-buttons">
      {slots.map((s) =>
        s.type === 'gap' ? (
          <div key={s.id} className="t-button-gap" />
        ) : (
          <button
            key={s.id}
            type="button"
            className={`t-button ${s.placeholder || !s.def.label ? 'is-placeholder is-off' : ''} ${s.pinned ? 'is-pinned' : ''}`}
            disabled={s.def.disabled || s.placeholder || !s.def.label}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runButton(s.def)}
            data-key={s.def.key}
            title={s.placeholder || !s.def.label ? undefined : `${s.def.key}: ${s.def.label}`}
          >
            <span className="t-button-main">
              <KeyCaption combo={s.def.key} colon={!s.placeholder && Boolean(s.def.label)} />
              {s.placeholder || !s.def.label ? null : (
                <>
                  {' '}
                  <span className="t-button-label">{s.def.label}</span>
                </>
              )}
            </span>
            <span
              className={`t-button-chev ${s.alternates.length ? 'is-on' : ''}`}
              aria-hidden="true"
              onClick={(e) => openFlyout(e, s.alternates)}
            >
              ‹
            </span>
          </button>
        ),
      )}
      {visibleFlyout ? <Flyout {...visibleFlyout} onClose={() => setFlyout(null)} /> : null}
    </aside>
  );
}

function Flyout({ x, y, items, onClose }: { x: number; y: number; items: ButtonDef[]; onClose: () => void }) {
  return (
    <KeyLayer>
      <FlyoutKeys onClose={onClose} />
      <div className="t-flyout-backdrop" onClick={onClose} />
      <div className="t-flyout" style={{ right: x, top: y }} role="menu">
        {items.map((b) => (
          <button
            key={b.key}
            type="button"
            className="t-button"
            role="menuitem"
            disabled={b.disabled}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              onClose();
              setTimeout(() => runButton(b), 0);
            }}
          >
            <span className="t-button-main">
              <KeyCaption combo={b.key} /> <span className="t-button-label">{b.label}</span>
            </span>
          </button>
        ))}
      </div>
    </KeyLayer>
  );
}

function FlyoutKeys({ onClose }: { onClose: () => void }) {
  useKeys(
    (k) => {
      if (k.combo === 'Esc') {
        onClose();
        return true;
      }
      return false;
    },
    { priority: PRIORITY.menu },
  );
  return null;
}

/* ---------------------------------------------------------------- dialogs */

function DialogLayer() {
  const { dialogs, close } = useDialogs();
  return (
    <>
      {dialogs.map((d) => (
        <KeyLayer key={d.id}>{d.render((result) => close(d.id, result))}</KeyLayer>
      ))}
    </>
  );
}

function TopMenuDropdown({
  menu,
  onClose,
  alignRight,
  onSwitch,
}: {
  menu: TopMenuDef;
  onClose: () => void;
  alignRight: boolean;
  /** Alt+<another menu> / Left / Right while open: move to that menu. */
  onSwitch?: (next: TopMenuDef) => void;
}) {
  const app = useTally();
  const nav = useNav();
  const items = useMemo(() => {
    const ctx = {
      app,
      nav,
      press: (combo: string) => setTimeout(() => keyDispatcher.press(combo), 0),
    };
    return (menu.items?.(ctx) ?? []).map((m) =>
      'action' in m ? { ...m, action: () => (onClose(), m.action()) } : m,
    );
  }, [menu, app, nav, onClose]);
  return (
    <KeyLayer>
      <MenuKeys onClose={onClose} menu={menu} onSwitch={onSwitch} />
      <div className="t-dropdown-backdrop" onClick={onClose} />
      <div className={`t-dropdown ${alignRight ? 'is-right' : ''}`} data-testid="t-dropdown">
        <MenuPanel title={menu.title} items={items} onClose={onClose} ownKeys />
      </div>
    </KeyLayer>
  );
}

/** Drop-down menus in the order Left / Right walks them (Go To opens a dialog instead). */
const DROPDOWN_MENUS = TOP_MENUS.filter((m) => m.items !== null);

function MenuKeys({
  onClose,
  menu,
  onSwitch,
}: {
  onClose: () => void;
  menu: TopMenuDef;
  onSwitch?: (next: TopMenuDef) => void;
}) {
  useKeys(
    (k) => {
      if (k.combo === 'Esc' || k.combo === menu.combo) {
        onClose();
        return true;
      }
      let next = TOP_MENUS.find((m) => m.combo === k.combo);
      if (!next && (k.combo === 'Left' || k.combo === 'Right')) {
        const n = DROPDOWN_MENUS.length;
        next = DROPDOWN_MENUS[(DROPDOWN_MENUS.indexOf(menu) + (k.combo === 'Right' ? 1 : n - 1)) % n];
      }
      // Ctrl+Left / Ctrl+Right: left-most / right-most drop-down.
      if (!next && k.combo === 'Ctrl+Left') next = DROPDOWN_MENUS[0];
      if (!next && k.combo === 'Ctrl+Right') next = DROPDOWN_MENUS[DROPDOWN_MENUS.length - 1];
      if (next === menu) return true;
      if (next && onSwitch) {
        onSwitch(next);
        return true;
      }
      // While open the drop-down owns the keyboard: nothing types into the field underneath.
      return Boolean(k.char) || ['Space', 'Backspace', 'Delete', 'Tab', 'Shift+Tab'].includes(k.combo);
    },
    { priority: PRIORITY.global },
  );
  return null;
}

/* ------------------------------------------------------------- bottom bar */

const BOTTOM_SLOTS = 10;
/** Slots 8–10 hold Save, the sync state and the current date. */
const SCREEN_SLOTS = 7;

function useOnline(): boolean {
  return useSyncExternalStore(
    (cb) => {
      window.addEventListener('online', cb);
      window.addEventListener('offline', cb);
      return () => {
        window.removeEventListener('online', cb);
        window.removeEventListener('offline', cb);
      };
    },
    () => navigator.onLine,
    () => true,
  );
}

function StatusLine({ top }: { top: ScreenEntry }) {
  const app = useTally();
  const messages = useContext(MessagesContext);
  const status = useSyncExternalStore(app.sync.subscribe, app.sync.getStatus, app.sync.getStatus);
  const online = useOnline();
  useStoreVersion();
  useChromeVersion();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  const screenButtons = (screenChrome.buttons.get(top.instance) ?? [])
    .filter((b) => b.bar === 'bottom')
    .slice(0, SCREEN_SLOTS);
  const last = messages[messages.length - 1];
  const dirty = app.store.dirtyCount();
  const busy = status.phase === 'pushing' || status.phase === 'pulling';

  let syncTone = 'is-ok';
  let syncText: string;
  if (!online) {
    syncTone = 'is-offline';
    syncText = 'Offline';
  } else if (app.mode === 'local') {
    syncTone = 'is-local';
    syncText = 'Local mode';
  } else if (status.phase === 'pulling') {
    syncTone = 'is-busy';
    syncText = `Downloading… ${status.downloaded}`;
  } else if (status.phase === 'pushing') {
    syncTone = 'is-busy';
    syncText = `Saving… ${status.uploaded}`;
  } else if (status.phase === 'error') {
    syncTone = 'is-error';
    syncText = 'Sync error';
  } else if (app.store.lastSyncAt) {
    syncText = `Synced ${syncAge(app.store.lastSyncAt, now)}`;
  } else {
    syncText = 'Not synced yet';
  }
  const syncTitle =
    app.mode === 'local'
      ? 'Local mode: the books are kept in this browser only.'
      : status.phase === 'error'
        ? `Sync error: ${status.error ?? ''}`
        : app.store.lastSyncAt
          ? `Last synced ${new Date(app.store.lastSyncAt).toLocaleString()}`
          : 'Not synced yet';

  const cells: ReactNode[] = [];
  screenButtons.forEach((b, i) =>
    cells.push(
      <button
        key={`b${i}`}
        type="button"
        className="t-slot"
        style={{ gridColumn: i + 1, gridRow: 1 }}
        disabled={b.disabled}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => runButton(b)}
        data-key={b.key}
      >
        <span className="t-slot-main">
          <KeyCaption combo={b.key} />
          &nbsp;<span className="t-slot-label">{b.label}</span>
        </span>
        <span className="t-slot-chev" aria-hidden="true">
          ^
        </span>
      </button>,
    ),
  );
  for (let col = screenButtons.length + 1; col <= SCREEN_SLOTS; col++) {
    cells.push(
      <span
        key={`e${col}`}
        className="t-slot is-blank"
        style={{ gridColumn: col, gridRow: 1 }}
        aria-hidden="true"
      />,
    );
  }
  return (
    <footer
      className="t-status"
      data-testid="t-status"
      style={{ gridTemplateColumns: `repeat(${BOTTOM_SLOTS}, minmax(0, 1fr))` }}
    >
      {cells}
      <div
        className={`t-slot t-slot-wide ${last ? '' : 'is-empty'}`}
        style={{
          gridColumn: `${screenButtons.length + 1} / ${SCREEN_SLOTS + 1}`,
          gridRow: 1,
          zIndex: 1,
          background: last ? undefined : 'transparent',
        }}
      >
        <span
          className={`t-slot-main t-status-msg ${last ? ` is-${last.tone}` : ''}`}
          role="status"
          aria-live="polite"
          data-testid="t-message"
          title={last?.text}
        >
          {last?.text ?? ''}
        </span>
      </div>
      <button
        type="button"
        className={`t-slot t-save ${dirty ? 'has-changes' : ''} ${busy ? 'is-busy' : ''}`}
        style={{ gridColumn: SCREEN_SLOTS + 1, gridRow: 1 }}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => void app.save()}
        title={
          app.mode === 'cloud'
            ? 'Save all changes to the cloud (Ctrl+S)'
            : 'Saved on this computer (cloud not configured)'
        }
        data-testid="t-save"
        disabled={busy}
      >
        <span className="t-slot-main">
          <KeyCaption combo="Ctrl+S" />
          &nbsp;
          <span className="t-slot-label">
            {busy ? (status.phase === 'pushing' ? 'Saving…' : 'Syncing…') : 'Save'}
          </span>
          {dirty ? (
            <span
              className="t-save-count"
              data-testid="t-save-count"
              title={`${dirty} change(s) not saved yet`}
            >
              {dirty}
            </span>
          ) : null}
        </span>
        <span className="t-slot-chev" aria-hidden="true">
          ^
        </span>
      </button>
      <div
        className="t-slot t-sync"
        style={{ gridColumn: SCREEN_SLOTS + 2, gridRow: 1 }}
        title={syncTitle}
        data-testid="t-sync"
      >
        <span className={`t-slot-main ${!online ? 't-status-offline' : ''}`}>
          <span className={`t-sync-dot ${syncTone}`} aria-hidden="true" />
          <span className="t-slot-label">{syncText}</span>
        </span>
      </div>
      <button
        type="button"
        className="t-slot t-status-date"
        style={{ gridColumn: SCREEN_SLOTS + 3, gridRow: 1 }}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => void changeDate(app).then((d) => d && app.setDate(d))}
        title="Current date (F2)"
        data-testid="t-status-date"
      >
        <span className="t-slot-main">
          <span className="t-slot-label">{formatDate(app.date)}</span>
        </span>
      </button>
    </footer>
  );
}

function syncAge(at: string | number, now: number): string {
  const t = typeof at === 'number' ? at : Date.parse(at);
  if (!Number.isFinite(t)) return '';
  const mins = Math.round((now - t) / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  return new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}
