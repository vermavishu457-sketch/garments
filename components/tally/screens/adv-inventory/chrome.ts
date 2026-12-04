/**
 * Right / bottom button bars of the adv-inventory reports: only the keys these
 * reports really handle (TallyPrime slot order: F2–F4, F5–F10, others, F12 at the bottom).
 */
import type { ButtonDef } from '../../core/screens';

export function advReportButtons(opts: {
  /** F2 changes the report period ('Period', with Alt+F2) or the as-on date ('Date'). */
  f2: 'Period' | 'Date';
  f4?: string;
  extra?: ButtonDef[];
  configure?: boolean;
  hiddenCount: number;
  /** Bottom-bar caption of Enter (e.g. "Alter", "Set Level"). */
  enter?: string;
}): ButtonDef[] {
  const out: ButtonDef[] = [{ key: 'F2', label: opts.f2 }];
  if (opts.f2 === 'Period') out.push({ key: 'Alt+F2', label: 'Period' });
  out.push({ key: 'F3', label: 'Company' });
  if (opts.f4) out.push({ key: 'F4', label: opts.f4 });
  if (opts.extra?.length) out.push({ key: '-', label: '' }, ...opts.extra);
  if (opts.configure) out.push({ key: 'F12', label: 'Configure' });
  out.push({ key: 'Ctrl+Q', label: 'Quit', bar: 'bottom' });
  if (opts.enter) out.push({ key: 'Enter', label: opts.enter, bar: 'bottom' });
  out.push(
    { key: 'Space', label: 'Select', bar: 'bottom' },
    { key: 'Ctrl+R', label: 'Remove Line', bar: 'bottom' },
    { key: 'Ctrl+U', label: 'Restore Line', bar: 'bottom', disabled: !opts.hiddenCount },
    { key: 'Alt+U', label: 'Restore All', bar: 'bottom', disabled: !opts.hiddenCount },
  );
  return out;
}
