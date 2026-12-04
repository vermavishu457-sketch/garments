/**
 * Screen registry types.
 *
 * A screen is a full-area view on the navigation stack (Gateway, a master form,
 * a voucher, a report …). Esc pops it. Screens are registered by id in feature
 * registries (screens/<area>/index.ts) that screens/registry.ts merges.
 *
 * Screen id convention (keep these stable — other areas link to them):
 *   gateway
 *   company.select | company.create | company.alter | company.info
 *   masters.create | masters.alter | masters.chart           (List of Masters menus)
 *   <kind>.create | <kind>.alter | <kind>.display | <kind>.list   kind ∈ group, ledger, voucherType,
 *       currency, costCategory, costCentre, stockGroup, stockCategory, unit, godown, stockItem
 *   voucher.entry          params { voucherTypeId?, base?, voucherId?, date? }
 *   voucher.other          (F10 list of other voucher types)
 *   report.daybook | report.balance-sheet | report.profit-loss | report.trial-balance |
 *   report.group-summary {groupId} | report.group-vouchers {groupId} | report.ledger-vouchers {ledgerId} |
 *   report.ledger-monthly {ledgerId} | report.stock-summary {stockGroupId?} | report.stock-item {stockItemId} |
 *   report.cash-bank | report.register {base} | report.outstandings {kind} | report.ratio |
 *   report.cash-flow | report.funds-flow | report.gstr1 | report.gstr3b | report.more (Display More Reports)
 *   utility.banking | utility.brs {ledgerId}
 *   data.* | help.shortcuts | features | configure
 */
import type { ComponentType } from 'react';

export interface ScreenEntry {
  screen: string;
  params: Record<string, unknown>;
  /** Unique per push; used to key per-screen chrome. */
  instance: number;
}

export interface ScreenProps<P = Record<string, unknown>> {
  params: P;
}

export interface ScreenDef<P = Record<string, unknown>> {
  /** Title strip text. A function receives the params. */
  title: string | ((params: P) => string);
  component: ComponentType<ScreenProps<P>>;
  /** Needs an open company (otherwise the user is sent to Select Company). */
  needsCompany?: boolean;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type ScreenRegistry = Record<string, ScreenDef<any>>;

/** A right-side button bar entry. `key` is the combo it represents, e.g. "F2", "Alt+F2", "Ctrl+A". */
export interface ButtonDef {
  key: string;
  label: string;
  /** Called on click AND on the key press (when the screen does not handle the key itself). */
  action?: () => void;
  disabled?: boolean;
  /**
   * Where the button is drawn (optional). 'bottom' puts it in a slot of the bottom bar,
   * like TallyPrime's report keys "Q: Quit", "Enter: Alter", "Space: Select", "R: Remove Line".
   * Default: the right button bar. Layout of the right bar is automatic (TallyPrime slots):
   * F2–F4 · F5–F10 · other keys · F12 pinned at the bottom; "Alt+F2"/"Ctrl+F3" … entries whose
   * base F-key is present appear in that button's "‹" fly-out instead of a slot of their own.
   */
  bar?: 'right' | 'bottom';
}

/** A "Go To" (Alt+G) / "Switch To" (Ctrl+G) entry. */
export interface GotoEntry {
  label: string;
  /** Section heading in the Go To list, e.g. "Accounting Reports". */
  group: string;
  screen: string;
  params?: Record<string, unknown>;
  /** Extra search words. */
  keywords?: string;
}
