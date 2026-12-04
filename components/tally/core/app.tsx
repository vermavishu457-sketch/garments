'use client';

/**
 * App-wide context for the Tally UI: the store, sync engine, selected company,
 * current date / period, dialogs and the screen stack (navigation).
 *
 * Screens use:
 *   const app = useTally();           // store, company, date, period, dialogs, save()
 *   const books = useBooks();         // derived Books for the current company (memoised)
 *   const nav = useNav();             // push / pop / replace screens
 *   useButtons([...]);                // right-side button bar for this screen
 *   useKeys(handler)                  // keyboard (see ./keys)
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { getBooks, type Books } from '@/lib/tally/engine/books';
import { fyEnd, todayISO } from '@/lib/tally/format';
import { financialYearStart } from '@/lib/tally/defaults';
import type { SyncEngine } from '@/lib/tally/store/sync';
import type { TallyStore } from '@/lib/tally/store/store';
import type { ISODate, Kind, TallyRecord } from '@/lib/tally/types';
import type { ButtonDef, ScreenEntry } from './screens';

/* ------------------------------------------------------------------ dialogs */

export type DialogRender = (close: (result?: unknown) => void) => ReactNode;
export interface DialogEntry {
  id: number;
  render: DialogRender;
  resolve: (result: unknown) => void;
}

export interface Message {
  id: number;
  text: string;
  tone: 'info' | 'error' | 'success';
}

/* ---------------------------------------------------------------- context */

export interface TallyApp {
  store: TallyStore;
  sync: SyncEngine;
  /** 'cloud' when Supabase is configured and the user may sync; 'local' = this browser only. */
  mode: 'cloud' | 'local';
  brand: string;
  user: { name: string; email: string };

  companyId: string | null;
  company: TallyRecord<'company'> | null;
  selectCompany(id: string | null): void;

  /** Current date (F2). */
  date: ISODate;
  setDate(date: ISODate): void;
  /** Current period (Alt+F2). */
  period: { from: ISODate; to: ISODate };
  setPeriod(from: ISODate, to: ISODate): void;

  /** Show a modal dialog; resolves with whatever `close(result)` was called with. */
  openDialog<T = unknown>(render: DialogRender): Promise<T | undefined>;
  /** Tally-style Yes/No box. */
  confirm(question: string, opts?: { title?: string; defaultYes?: boolean }): Promise<boolean>;
  /** Small message line (auto-hides). */
  notify(text: string, tone?: Message['tone']): void;

  /** Save all local changes to the cloud (no-op message in local mode). */
  save(): Promise<void>;
}

const AppContext = createContext<TallyApp | null>(null);

export function useTally(): TallyApp {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useTally() outside <TallyProvider>');
  return ctx;
}

/** Re-render on any store change; returns the store version. */
export function useStoreVersion(): number {
  const { store } = useTally();
  return useSyncExternalStore(store.subscribe, store.getVersion, store.getVersion);
}

/** Books of the current company (throws if no company is selected — screens marked needsCompany only). */
export function useBooks(): Books {
  const app = useTally();
  useStoreVersion();
  if (!app.companyId) throw new Error('No company selected');
  return getBooks(app.store, app.companyId);
}

/** Books or null when no company is open. */
export function useMaybeBooks(): Books | null {
  const app = useTally();
  useStoreVersion();
  if (!app.companyId || !app.store.get(app.companyId)) return null;
  return getBooks(app.store, app.companyId);
}

/** Live list of one kind in the current company (stable array until that slice changes). */
export function useList<K extends Kind>(kind: K): TallyRecord<K>[] {
  const app = useTally();
  useStoreVersion();
  return app.companyId ? app.store.list(app.companyId, kind) : [];
}

/* -------------------------------------------------------------------- nav */

export interface Nav {
  stack: ScreenEntry[];
  push(screen: string, params?: Record<string, unknown>): void;
  replace(screen: string, params?: Record<string, unknown>): void;
  /** Close the top screen. */
  pop(): void;
  /** Pop until a screen with this id is on top (or the stack root). */
  popTo(screen: string): void;
  /** Back to Gateway of Tally. */
  home(): void;
}

const NavContext = createContext<Nav | null>(null);

export function useNav(): Nav {
  const ctx = useContext(NavContext);
  if (!ctx) throw new Error('useNav() outside <TallyProvider>');
  return ctx;
}

/** Identity of the screen a component renders in. */
export const ScreenInstanceContext = createContext<ScreenEntry | null>(null);

export function useScreen(): ScreenEntry {
  const s = useContext(ScreenInstanceContext);
  if (!s) throw new Error('useScreen() outside a screen');
  return s;
}

/* ---------------------------------------------------------- button bar etc */

type ButtonsListener = () => void;
class ScreenChrome {
  buttons = new Map<number, ButtonDef[]>();
  titles = new Map<number, string>();
  private listeners = new Set<ButtonsListener>();
  version = 0;
  subscribe = (l: ButtonsListener) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  getVersion = () => this.version;
  setButtons(id: number, buttons: ButtonDef[]) {
    this.buttons.set(id, buttons);
    this.emit();
  }
  setTitle(id: number, title: string) {
    if (this.titles.get(id) === title) return;
    this.titles.set(id, title);
    this.emit();
  }
  drop(id: number) {
    this.buttons.delete(id);
    this.titles.delete(id);
    this.unsaved.delete(id);
    this.emit();
  }
  /** Screens holding unsaved input (useLeaveGuard), so Ctrl+G / Ctrl+F3 / Ctrl+Q ask "Quit?" first. */
  private unsaved = new Map<number, Set<object>>();
  markUnsaved(id: number): () => void {
    const token = {};
    const set = this.unsaved.get(id) ?? new Set<object>();
    set.add(token);
    this.unsaved.set(id, set);
    return () => {
      set.delete(token);
      if (!set.size && this.unsaved.get(id) === set) this.unsaved.delete(id);
    };
  }
  hasUnsaved(id: number): boolean {
    return (this.unsaved.get(id)?.size ?? 0) > 0;
  }
  private emit() {
    this.version++;
    for (const l of this.listeners) l();
  }
}

export const screenChrome = new ScreenChrome();

export function useChromeVersion(): number {
  return useSyncExternalStore(screenChrome.subscribe, screenChrome.getVersion, screenChrome.getVersion);
}

/**
 * Declare the right-side button bar for the current screen. Pass a fresh array
 * each render; it is compared by content (key/label/disabled) to avoid churn.
 */
export function useButtons(buttons: ButtonDef[]): void {
  const screen = useScreen();
  const sig = buttons.map((b) => `${b.key}|${b.label}|${b.disabled ? 1 : 0}`).join(';');
  const ref = useRef(buttons);
  useLayoutEffect(() => {
    ref.current = buttons;
  });
  useLayoutEffect(() => {
    // Actions read the latest closure through the ref.
    screenChrome.setButtons(
      screen.instance,
      ref.current.map((b) => ({
        ...b,
        action: b.action ? () => ref.current.find((x) => x.key === b.key)?.action?.() : undefined,
      })),
    );
  }, [screen.instance, sig]);
}

/** Override the title strip text for the current screen. */
export function useTitle(title: string): void {
  const screen = useScreen();
  useLayoutEffect(() => {
    screenChrome.setTitle(screen.instance, title);
  }, [screen.instance, title]);
}

/**
 * Mark the surrounding screen as holding unsaved input while `dirty` is true, so
 * leaving it without Esc (Ctrl+G Switch To, Ctrl+F3 Shut, Ctrl+Q) asks "Quit?" first.
 * No-op outside a screen (dialogs). TForm calls it with its `dirty` prop.
 */
export function useLeaveGuard(dirty: boolean): void {
  const instance = useContext(ScreenInstanceContext)?.instance;
  useLayoutEffect(() => {
    if (instance === undefined || !dirty) return;
    return screenChrome.markUnsaved(instance);
  }, [instance, dirty]);
}

/** "Quit?" when any of these screens holds unsaved input; true = go ahead and discard them. */
export async function confirmDiscard(
  app: Pick<TallyApp, 'confirm'>,
  entries: readonly ScreenEntry[],
): Promise<boolean> {
  if (!entries.some((e) => screenChrome.hasUnsaved(e.instance))) return true;
  return app.confirm('Quit?', { defaultYes: true });
}

/* --------------------------------------------------------------- provider */

const PREF_KEY = 'tally-prefs';

function readPrefs(): {
  companyId?: string;
  dates?: Record<string, { date: string; from: string; to: string }>;
} {
  try {
    return JSON.parse(localStorage.getItem(PREF_KEY) ?? '{}');
  } catch {
    return {};
  }
}
function writePrefs(prefs: ReturnType<typeof readPrefs>) {
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify(prefs));
  } catch {
    // storage unavailable — preferences just don't persist
  }
}

/* ------------------------------------------------- gates (security area) */

/** What a company gate may use to ask for a password. */
export type GateUi = Pick<TallyApp, 'store' | 'openDialog' | 'notify' | 'confirm'>;

/**
 * Optional gate on opening a company, installed by screens/security (Security Control login,
 * TallyVault password). Without one, companies open exactly as before.
 */
export interface CompanyGate {
  /** True when the company may not open without a password first (it is then not opened on start). */
  blocks(store: TallyStore, id: string): boolean;
  /** Ask for it (dialogs); resolves true when the company may open. */
  open(id: string, ui: GateUi): Promise<boolean>;
  /** Told at once whenever the open company changes. */
  opened?(id: string | null): void;
}
let companyGate: CompanyGate | null = null;
export function setCompanyGate(gate: CompanyGate | null): void {
  companyGate = gate;
}

/** Optional gate on opening a screen (Security Control): false refuses it (the gate tells the user). */
export type ScreenGate = (screen: string, params: Record<string, unknown> | undefined) => boolean;
let screenGate: ScreenGate | null = null;
export function setScreenGate(gate: ScreenGate | null): void {
  screenGate = gate;
}

/** Company to open on start (last used, else the first one; never one behind a password). */
function companyId0(store: TallyStore): string | null {
  const prefs = readPrefs();
  const free = (id: string) => !companyGate?.blocks(store, id);
  if (prefs.companyId && store.get(prefs.companyId) && free(prefs.companyId)) return prefs.companyId;
  return store.companies().find((c) => free(c.id))?.id ?? null;
}

/** Current date + period for a company: remembered per company, else today and the FY around it. */
function datesFor(
  store: TallyStore,
  companyId: string | null,
): { date: ISODate; from: ISODate; to: ISODate } {
  const today = todayISO();
  const saved = companyId ? readPrefs().dates?.[companyId] : undefined;
  if (saved) return saved;
  const company = companyId ? store.get<'company'>(companyId) : undefined;
  let from = financialYearStart(today);
  if (company && from < company.data.booksFrom) from = financialYearStart(company.data.booksFrom);
  return { date: today, from, to: fyEnd(from) };
}

let screenCounter = 1;
export function makeEntry(screen: string, params: Record<string, unknown> = {}): ScreenEntry {
  return { screen, params, instance: screenCounter++ };
}

export function TallyProvider({
  store,
  sync,
  mode,
  brand,
  user,
  children,
}: {
  store: TallyStore;
  sync: SyncEngine;
  mode: 'cloud' | 'local';
  brand: string;
  user: { name: string; email: string };
  children: ReactNode;
}) {
  useSyncExternalStore(store.subscribe, store.getVersion, store.getVersion);
  // The store is already open when the provider mounts, so the initial company can be derived once.
  const [companyId, setCompanyId] = useState<string | null>(() => companyId0(store));
  const [date, setDateState] = useState<ISODate>(() => datesFor(store, companyId0(store)).date);
  const [period, setPeriodState] = useState(() => {
    const d = datesFor(store, companyId0(store));
    return { from: d.from, to: d.to };
  });
  const [dialogs, setDialogs] = useState<DialogEntry[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [stack, setStack] = useState<ScreenEntry[]>(() => [makeEntry('gateway')]);
  const dialogId = useRef(1);
  const messageId = useRef(1);

  const company = companyId ? (store.get<'company'>(companyId) ?? null) : null;

  const persistDates = useCallback(
    (d: ISODate, p: { from: ISODate; to: ISODate }) => {
      if (!companyId) return;
      const prefs = readPrefs();
      prefs.dates = { ...prefs.dates, [companyId]: { date: d, from: p.from, to: p.to } };
      writePrefs(prefs);
    },
    [companyId],
  );

  const notify = useCallback((text: string, tone: Message['tone'] = 'info') => {
    const id = messageId.current++;
    setMessages((m) => [...m.slice(-2), { id, text, tone }]);
    setTimeout(() => setMessages((m) => m.filter((x) => x.id !== id)), tone === 'error' ? 6000 : 3500);
  }, []);

  // The field that had the cursor when each dialog opened: it gets it back when the dialog
  // closes (F2, Alt+F2, Alt+G, Ctrl+G …), unless the caller already moved the cursor.
  const focusBefore = useRef(new Map<number, Element | null>());

  const openDialog = useCallback(<T,>(render: DialogRender) => {
    return new Promise<T | undefined>((resolve) => {
      const id = dialogId.current++;
      focusBefore.current.set(id, typeof document !== 'undefined' ? document.activeElement : null);
      setDialogs((d) => [...d, { id, render, resolve: resolve as (r: unknown) => void }]);
    });
  }, []);

  const closeDialog = useCallback((id: number, result: unknown) => {
    const prev = focusBefore.current.get(id) ?? null;
    focusBefore.current.delete(id);
    setDialogs((d) => {
      const entry = d.find((x) => x.id === id);
      entry?.resolve(result);
      return d.filter((x) => x.id !== id);
    });
    if (prev instanceof HTMLElement && prev !== document.body) {
      requestAnimationFrame(() => {
        const now = document.activeElement;
        if (now && now !== document.body) return;
        if (!prev.isConnected || prev.getClientRects().length === 0) return;
        prev.focus();
        if (prev instanceof HTMLInputElement && document.activeElement === prev) prev.select();
      });
    }
  }, []);

  const confirmRef = useRef<TallyApp['confirm'] | null>(null);

  const openCompany = useCallback(
    (id: string | null) => {
      setCompanyId(id);
      companyGate?.opened?.(id);
      const prefs = readPrefs();
      prefs.companyId = id ?? undefined;
      writePrefs(prefs);
      if (id) {
        const d = datesFor(store, id);
        setDateState(d.date);
        setPeriodState({ from: d.from, to: d.to });
      }
    },
    [store],
  );

  const app = useMemo<TallyApp>(
    () => ({
      store,
      sync,
      mode,
      brand,
      user,
      companyId,
      company,
      selectCompany(id) {
        // Security Control / TallyVault: a protected company opens only after its password.
        if (id && companyGate?.blocks(store, id)) {
          const confirm: TallyApp['confirm'] = (q, o) => confirmRef.current!(q, o);
          void companyGate.open(id, { store, openDialog, notify, confirm }).then((ok) => {
            if (ok) openCompany(id);
          });
          return;
        }
        openCompany(id);
      },
      date,
      setDate(d) {
        setDateState(d);
        persistDates(d, period);
      },
      period,
      setPeriod(from, to) {
        const p = { from, to };
        setPeriodState(p);
        persistDates(date, p);
      },
      openDialog,
      confirm(question, opts) {
        return confirmRef.current!(question, opts);
      },
      notify,
      async save() {
        await store.flushed();
        if (!sync.enabled) {
          store.markAllClean();
          // Persist the cleared flags before saying "saved" (a reload right after must not bring them back).
          await store.flushed();
          notify('Saved on this computer. (Cloud sync is not configured.)', 'success');
          runAfterSave(store);
          return;
        }
        const pending = store.dirtyCount();
        try {
          const result = await sync.save();
          if (result.conflicts.length) {
            notify(
              `${result.conflicts.length} change(s) were made on another computer — review the conflicts.`,
              'error',
            );
          } else {
            notify(
              pending ? `Saved ${result.saved} change(s) to the cloud.` : 'Everything is already saved.',
              'success',
            );
          }
          runAfterSave(store);
        } catch (error) {
          notify(
            `Could not save to the cloud: ${error instanceof Error ? error.message : String(error)}. Your changes are kept on this computer.`,
            'error',
          );
        }
      },
    }),
    // store.version is read through useSyncExternalStore above, so `company` stays fresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      store,
      sync,
      mode,
      brand,
      user,
      companyId,
      company,
      date,
      period,
      openDialog,
      notify,
      persistDates,
      openCompany,
      store.version,
    ],
  );

  const nav = useMemo<Nav>(
    () => ({
      stack,
      push(screen, params) {
        if (screenGate && !screenGate(screen, params)) return; // Security Control: access denied
        setStack((s) => [...s, makeEntry(screen, params)]);
      },
      replace(screen, params) {
        if (screenGate && !screenGate(screen, params)) return;
        setStack((s) => [...s.slice(0, -1), makeEntry(screen, params)]);
      },
      pop() {
        setStack((s) => (s.length > 1 ? s.slice(0, -1) : s));
      },
      popTo(screen) {
        setStack((s) => {
          const idx = s.map((e) => e.screen).lastIndexOf(screen);
          return idx >= 0 ? s.slice(0, idx + 1) : s.slice(0, 1);
        });
      },
      home() {
        setStack((s) => s.slice(0, 1));
      },
    }),
    [stack],
  );

  const dialogsValue = useMemo(() => ({ dialogs, close: closeDialog }), [dialogs, closeDialog]);

  // Drop chrome (buttons/titles) of screens that left the stack.
  const prevStack = useRef(stack);
  useEffect(() => {
    const alive = new Set(stack.map((e) => e.instance));
    for (const e of prevStack.current) if (!alive.has(e.instance)) screenChrome.drop(e.instance);
    prevStack.current = stack;
  }, [stack]);

  return (
    <AppContext.Provider value={app}>
      <NavContext.Provider value={nav}>
        <ConfirmBridge confirmRef={confirmRef} openDialog={openDialog} />
        <DialogsContext.Provider value={dialogsValue}>
          <MessagesContext.Provider value={messages}>{children}</MessagesContext.Provider>
        </DialogsContext.Provider>
      </NavContext.Provider>
    </AppContext.Provider>
  );
}

export const MessagesContext = createContext<Message[]>([]);

/* ---- dialogs are rendered by the Shell through this context ---- */
export const DialogsContext = createContext<{
  dialogs: DialogEntry[];
  close: (id: number, r: unknown) => void;
}>({
  dialogs: [],
  close: () => undefined,
});

export function useDialogs() {
  return useContext(DialogsContext);
}

/* ------------------------------------------------------------ after save */

type AfterSaveListener = (store: TallyStore) => void;
const afterSaveListeners = new Set<AfterSaveListener>();

/**
 * Run `listener` after every successful Save (Ctrl+S, local or cloud), e.g. the automatic
 * daily backup (export-tools). Returns the unsubscribe function.
 */
export function onAfterSave(listener: AfterSaveListener): () => void {
  afterSaveListeners.add(listener);
  return () => {
    afterSaveListeners.delete(listener);
  };
}

function runAfterSave(store: TallyStore): void {
  for (const l of afterSaveListeners) {
    try {
      l(store);
    } catch {
      // A failing listener never turns a successful Save into an error.
    }
  }
}

/* The Yes/No box implementation is injected by the Shell (ui/Confirm) to avoid a cycle. */
export type ConfirmImpl = (
  openDialog: TallyApp['openDialog'],
  question: string,
  opts?: { title?: string; defaultYes?: boolean },
) => Promise<boolean>;
let confirmImpl: ConfirmImpl | null = null;
export function setConfirmImpl(impl: ConfirmImpl) {
  confirmImpl = impl;
}
function ConfirmBridge({
  confirmRef,
  openDialog,
}: {
  confirmRef: { current: TallyApp['confirm'] | null };
  openDialog: TallyApp['openDialog'];
}) {
  confirmRef.current = (q, o) =>
    confirmImpl ? confirmImpl(openDialog, q, o) : Promise.resolve(window.confirm(q));
  return null;
}
