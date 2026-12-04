'use client';

/**
 * Wiring of Security Control and TallyVault into the app:
 *   securityGate      core/app company gate: an encrypted company asks for its TallyVault password,
 *                     a secured one for a user name and password, before it opens
 *   SecurityRuntime   mounted once by the Shell: screen gate (Access Denied), refused writes,
 *                     print / export / e-mail keys, log-out on Shut, idle auto log-out, the Edit Log
 *                     user, and the password prompt for the last company at start
 *   changeUser        Alt+K → Change User
 *   securityMenuItems the SECURITY block of the K: Company menu
 */
import { useEffect, useLayoutEffect, useRef } from 'react';
import { setEditLogUser } from '@/lib/tally/store/edit-log';
import {
  deniedAction,
  deniedScreen,
  isSecured,
  login,
  restrictions,
  sessions,
  setAccessDeniedHandler,
} from '@/lib/tally/security/guard';
import { reportGroupOf, type Action } from '@/lib/tally/security/permissions';
import type { TallyStore } from '@/lib/tally/store/store';
import { setScreenGate, useNav, useTally, type CompanyGate, type Nav, type TallyApp } from '../../core/app';
import { PRIORITY, useKeys } from '../../core/keys';
import type { MenuItem } from '../../ui/MenuPanel';
import { companyLabel, roleOf, unlockCompany } from './ops';
import { askLogin, askVault, showAccessDenied, useSessionsVersion } from './ui';

/** The company the screen gate checks (kept in step by the gate and by SecurityRuntime). */
let activeCompanyId: string | null = null;

export const securityGate: CompanyGate = {
  blocks(store, id) {
    return store.vault.isLocked(id) || (isSecured(store, id) && !sessions.get(id));
  },
  async open(id, ui) {
    const store = ui.store;
    if (store.vault.isLocked(id)) {
      const ok = await askVault(ui, companyLabel(store, id), async (password) => {
        const before = store.vault.undecryptable;
        if (!(await unlockCompany(store, id, password))) return false;
        const lost = store.vault.undecryptable - before;
        if (lost)
          ui.notify(`${lost} record(s) of this company could not be decrypted and were left out.`, 'error');
        return true;
      });
      if (!ok) return false;
    }
    if (isSecured(store, id) && !sessions.get(id)) {
      const name = store.get<'company'>(id)?.data.name ?? '';
      const ok = await askLogin(ui, name, async (user, password) =>
        Boolean(await login(store, id, user, password)),
      );
      if (!ok) return false;
    }
    return true;
  },
  opened(id) {
    activeCompanyId = id;
  },
};

/** Alt+K → Change User: log in again as another user of the open company. */
export async function changeUser(app: TallyApp, nav: Nav): Promise<void> {
  const id = app.companyId;
  if (!id || !isSecured(app.store, id)) {
    app.notify('Security Control is off for this company (Alt+K → Alter → Control User Access).', 'error');
    return;
  }
  const ok = await askLogin(
    app,
    app.company?.data.name ?? '',
    async (user, password) => Boolean(await login(app.store, id, user, password)),
    { title: 'Change User' },
  );
  if (!ok) return;
  nav.home();
  app.notify(`Current user: ${sessions.get(id)?.userName ?? ''}.`, 'success');
}

/** The SECURITY block of K: Company (TallyPrime: Users and Passwords, User Roles, Change User, TallyVault). */
export function securityMenuItems({ app, nav }: { app: TallyApp; nav: Nav }): MenuItem[] {
  const none = !app.companyId;
  return [
    { type: 'header', label: 'SECURITY' },
    { label: 'Users and Passwords', hotkey: 'u', action: () => nav.push('security.users'), disabled: none },
    { label: 'User Roles', hotkey: 'l', action: () => nav.push('security.roles'), disabled: none },
    { label: 'Change User', hotkey: 'n', action: () => void changeUser(app, nav), disabled: none },
    { label: 'TallyVault', hotkey: 'v', action: () => nav.push('security.vault'), disabled: none },
  ];
}

/** Print (Ctrl+P) / export, e-mail, WhatsApp (Ctrl+E, Ctrl+M, Ctrl+Alt+W) of the screen on top. */
export function outputAction(
  screen: string,
  params: Record<string, unknown>,
  access: 'print' | 'export',
): Action | null {
  if (screen === 'voucher.entry') {
    const typeId = typeof params.voucherTypeId === 'string' ? params.voucherTypeId : '*';
    return { access: 'print', facility: `vch:${typeId}` };
  }
  const group = reportGroupOf(screen);
  return group ? { access, facility: `rpt:${group}` } : null;
}

const OUTPUT_KEYS: Record<string, 'print' | 'export'> = {
  'Ctrl+P': 'print',
  'Ctrl+E': 'export',
  'Ctrl+M': 'export',
  'Ctrl+Alt+W': 'export',
};

/** Last company opened (core/app keeps it in localStorage 'tally-prefs'). */
function lastCompanyId(): string | null {
  try {
    const prefs = JSON.parse(localStorage.getItem('tally-prefs') ?? '{}') as { companyId?: unknown };
    return typeof prefs.companyId === 'string' ? prefs.companyId : null;
  } catch {
    return null;
  }
}

let startupAsked = false;

function autoLogoutMinutes(store: TallyStore, companyId: string | null): number {
  if (!companyId) return 0;
  const r = restrictions(store, companyId);
  const minutes = r?.session ? roleOf(store, r.session.roleId)?.autoLogoutMinutes : 0;
  return minutes && minutes > 0 ? minutes : 0;
}

export function SecurityRuntime() {
  const app = useTally();
  const nav = useNav();
  const sessionsVersion = useSessionsVersion();
  const latest = useRef({ app, nav });
  useLayoutEffect(() => {
    latest.current = { app, nav };
    activeCompanyId = app.companyId;
  });

  // Screens the user may not open, and refused writes (store write guard): "Access Denied".
  useLayoutEffect(() => {
    setScreenGate((screen, params) => {
      const a = latest.current.app;
      const message = deniedScreen(a.store, activeCompanyId, screen, params);
      if (!message) return true;
      void showAccessDenied(a, message);
      return false;
    });
    setAccessDeniedHandler((message) => void showAccessDenied(latest.current.app, message));
    return () => {
      setScreenGate(null);
      setAccessDeniedHandler(null);
    };
  }, []);

  // At start the last company opens only after its password (TallyVault / Security Control).
  useEffect(() => {
    if (startupAsked) return;
    startupAsked = true;
    const a = latest.current.app;
    const last = lastCompanyId();
    if (last && last !== a.companyId && securityGate.blocks(a.store, last)) {
      a.selectCompany(last);
      latest.current.nav.home();
    }
  }, []);

  // Shut (Ctrl+F3) logs the user out of that company.
  const previous = useRef(app.companyId);
  useEffect(() => {
    const prev = previous.current;
    previous.current = app.companyId;
    if (prev && !app.companyId) sessions.end(prev);
  }, [app.companyId]);

  // Edit Log: changes in a secured company are made by its logged-in user.
  useEffect(() => {
    const session = sessions.get(app.companyId);
    setEditLogUser(session?.userName ?? (app.mode === 'cloud' ? app.user.name || app.user.email : 'Guest'));
  }, [app.companyId, app.mode, app.user, sessionsVersion]);

  // Idle auto log-out (user role: "Set Time for Auto Logout").
  const minutes = autoLogoutMinutes(app.store, app.companyId);
  const companyId = app.companyId;
  const userId = sessions.get(companyId)?.userId ?? null;
  useEffect(() => {
    if (!minutes || !companyId || !userId) return;
    let last = Date.now();
    const touch = () => {
      last = Date.now();
    };
    const opts = { passive: true, capture: true } as const;
    window.addEventListener('pointerdown', touch, opts);
    window.addEventListener('keyup', touch, opts);
    window.addEventListener('wheel', touch, opts);
    const limit = minutes * 60_000;
    const timer = setInterval(
      () => {
        if (Date.now() - last < limit) return;
        clearInterval(timer);
        const { app: a, nav: n } = latest.current;
        if (a.companyId !== companyId || sessions.get(companyId)?.userId !== userId) return;
        sessions.end(companyId);
        n.home();
        a.selectCompany(null);
        a.notify(`Logged out after ${minutes} minute(s) without activity.`, 'info');
        // Ask again at once (Esc leaves the company shut).
        setTimeout(() => latest.current.app.selectCompany(companyId), 0);
      },
      Math.max(250, Math.min(15_000, limit / 4)),
    );
    return () => {
      clearInterval(timer);
      window.removeEventListener('pointerdown', touch, opts);
      window.removeEventListener('keyup', touch, opts);
      window.removeEventListener('wheel', touch, opts);
    };
  }, [minutes, companyId, userId]);

  // Print / export / e-mail / WhatsApp of a report or voucher the user may not print or export.
  useKeys(
    (k) => {
      const access = OUTPUT_KEYS[k.combo];
      if (!access) return false;
      const { app: a, nav: n } = latest.current;
      const top = n.stack[n.stack.length - 1];
      if (!top || !a.companyId) return false;
      const action = outputAction(top.screen, top.params, access);
      const message = action ? deniedAction(a.store, a.companyId, action) : null;
      if (!message) return false;
      void showAccessDenied(a, message);
      return true;
    },
    { priority: PRIORITY.dialog },
  );

  return null;
}
