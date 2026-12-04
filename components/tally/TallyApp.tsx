'use client';

/**
 * Root of /admin/tally.
 *
 * Boot: open the local IndexedDB copy (instant), render, then pull from the cloud
 * in the background — only rows newer than this device's last sync. A brand-new
 * device (empty local copy) shows a download progress screen until the full copy
 * has arrived. While open, deltas are pulled again on focus / reconnect and every
 * few minutes, so other admins' saved changes appear without a reload.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { pendingBills } from '@/lib/tally/engine/bills';
import { getBooks } from '@/lib/tally/engine/books';
import { gstr1, gstr3b } from '@/lib/tally/engine/gst-reports';
import { balanceSheet, profitAndLoss, trialBalance } from '@/lib/tally/engine/statements';
import { createLargeDataset, createSampleCompany } from '@/lib/tally/sample';
import { installEditLog, setEditLogUser } from '@/lib/tally/store/edit-log';
import { supabaseRemote } from '@/lib/tally/store/remote-supabase';
import { tallyStore, type TallyStore } from '@/lib/tally/store/store';
import { SyncEngine } from '@/lib/tally/store/sync';
import { TallyProvider, useNav, useTally, type Nav, type TallyApp as TallyAppApi } from './core/app';
import type { GotoEntry } from './core/screens';
import { SyncConflicts } from './screens/company/SyncConflicts';
import { GOTO_ENTRIES, SCREENS } from './screens/registry';
import { Shell } from './shell/Shell';

/**
 * Dev/test hook (never in production builds): `window.__tally`.
 *   store, sync                     the live store and sync engine
 *   sample.createSampleCompany()    records of the sample company (store.putMany them)
 *   sample.createLargeDataset(n)    sample masters + exactly n vouchers
 *   app / nav                       the current app context and navigation (once the UI is up)
 *   selectCompany(id)               open a company and go to the Gateway
 *   engine                          getBooks + statements / GST / bills (tests compare screens with it)
 *   screens / goto                  every registered screen id and every Go To entry (smoke tests)
 */
const DEV_ENGINE = { getBooks, trialBalance, balanceSheet, profitAndLoss, gstr1, gstr3b, pendingBills };

export interface TallyDevHook {
  store: TallyStore;
  sync: SyncEngine;
  sample: { createSampleCompany: typeof createSampleCompany; createLargeDataset: typeof createLargeDataset };
  engine?: typeof DEV_ENGINE;
  app?: TallyAppApi;
  nav?: Nav;
  selectCompany?: (id: string | null) => void;
  screens?: string[];
  goto?: GotoEntry[];
}

function devHook(): TallyDevHook | undefined {
  return (window as unknown as { __tally?: TallyDevHook }).__tally;
}

export interface TallyAppProps {
  /** IndexedDB namespace (lib/tally/access.ts → tallyUserKey): user id in cloud mode, `local:<id>` signed in without access, 'local' anonymous. */
  userKey: string;
  mode: 'cloud' | 'local';
  brand: string;
  user: { name: string; email: string };
}

const PULL_EVERY_MS = 3 * 60_000;

// Edit Log (audit trail): every local write of the books goes through its store hook.
installEditLog(tallyStore);

export function TallyApp({ userKey, mode, brand, user }: TallyAppProps) {
  const [opened, setOpened] = useState(false);
  const [firstLoad, setFirstLoad] = useState(false);
  const sync = useMemo(() => new SyncEngine(tallyStore, mode === 'cloud' ? supabaseRemote() : null), [mode]);
  // Edit Log user: the signed-in user in cloud mode, 'Guest' in local mode (Security Control's login overrides).
  useLayoutEffect(() => {
    setEditLogUser(mode === 'cloud' ? user.name || user.email : 'Guest');
  }, [mode, user.name, user.email]);
  const status = useSyncExternalStore(sync.subscribe, sync.getStatus, sync.getStatus);

  useEffect(() => {
    let cancelled = false;
    void tallyStore.open(userKey).then(async () => {
      if (cancelled) return;
      const empty = tallyStore.lastSeq === 0 && tallyStore.size() === 0;
      if (sync.enabled && empty) {
        setFirstLoad(true);
        try {
          await sync.pull();
        } catch {
          // offline / failed: work locally, retry later
        }
        setFirstLoad(false);
      }
      setOpened(true);
      if (process.env.NODE_ENV !== 'production') {
        // Test/dev hook: e2e tests seed books through this (window.__tally.store.putMany(...)).
        const hook: TallyDevHook = {
          store: tallyStore,
          sync,
          sample: { createSampleCompany, createLargeDataset },
          engine: DEV_ENGINE,
          screens: Object.keys(SCREENS),
          goto: GOTO_ENTRIES,
        };
        (window as unknown as { __tally?: TallyDevHook }).__tally = hook;
      }
      if (sync.enabled && !empty) void sync.pull().catch(() => undefined);
    });
    return () => {
      cancelled = true;
    };
  }, [userKey, sync]);

  // Keep up to date with other devices.
  useEffect(() => {
    if (!sync.enabled || !opened) return;
    const pull = () => void sync.pull().catch(() => undefined);
    const onVisible = () => document.visibilityState === 'visible' && pull();
    window.addEventListener('focus', pull);
    window.addEventListener('online', pull);
    document.addEventListener('visibilitychange', onVisible);
    const timer = setInterval(pull, PULL_EVERY_MS);
    return () => {
      window.removeEventListener('focus', pull);
      window.removeEventListener('online', pull);
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(timer);
    };
  }, [sync, opened]);

  // Warn before leaving with changes that are not in the cloud yet.
  useEffect(() => {
    if (mode !== 'cloud') return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (tallyStore.dirtyCount() > 0) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [mode]);

  if (!opened) {
    return (
      <div className="t-boot" data-testid="t-boot">
        <div className="t-boot-box">
          <div className="t-boot-title">{brand} · Accounts</div>
          <div className="t-boot-text">
            {firstLoad
              ? `Downloading your books to this computer… ${status.downloaded.toLocaleString('en-IN')} records`
              : 'Opening books…'}
          </div>
          <div className="t-boot-bar">
            <span />
          </div>
        </div>
      </div>
    );
  }

  return (
    <TallyProvider store={tallyStore} sync={sync} mode={mode} brand={brand} user={user}>
      <Shell />
      <SyncConflicts />
      {process.env.NODE_ENV !== 'production' ? <DevHookBridge /> : null}
    </TallyProvider>
  );
}

/** Exposes the app context and navigation on window.__tally (dev/test only). */
function DevHookBridge() {
  const app = useTally();
  const nav = useNav();
  const latest = useRef({ app, nav });
  useLayoutEffect(() => {
    latest.current = { app, nav };
    const hook = devHook();
    if (!hook) return;
    hook.app = app;
    hook.nav = nav;
    hook.selectCompany ??= (id) => {
      latest.current.app.selectCompany(id);
      latest.current.nav.home();
    };
  });
  return null;
}
