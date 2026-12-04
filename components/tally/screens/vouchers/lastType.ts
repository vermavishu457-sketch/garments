/**
 * The last used voucher type (SPEC §6.6: Gateway > Vouchers opens "the last used voucher
 * type (default Sales or Payment)"). Remembered per company for the browser session each
 * time a new voucher is saved; Gateway > Vouchers and Go To > Create Voucher open it.
 */
import type { TallyStore } from '@/lib/tally/store/store';
import type { VoucherParams } from './VoucherRouter';

const KEY = 'tally-last-vtype';
const memory = new Map<string, string>();

function readSession(): Record<string, string> {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
}

export function rememberVoucherType(companyId: string, voucherTypeId: string): void {
  memory.set(companyId, voucherTypeId);
  try {
    const map = readSession();
    map[companyId] = voucherTypeId;
    sessionStorage.setItem(KEY, JSON.stringify(map));
  } catch {
    // storage unavailable: remembered for this page only
  }
}

export function lastVoucherTypeId(companyId: string): string | null {
  return memory.get(companyId) ?? readSession()[companyId] ?? null;
}

/** Params for a new voucher.entry from the Gateway / Go To: the last used type, else Sales. */
export function voucherEntryParams(store: TallyStore, companyId: string | null): VoucherParams {
  const id = companyId ? lastVoucherTypeId(companyId) : null;
  const vt = id ? store.get<'voucherType'>(id) : undefined;
  if (vt && vt.kind === 'voucherType' && vt.companyId === companyId && !vt.deleted && vt.data.isActive) {
    return { voucherTypeId: vt.id };
  }
  return { base: 'Sales' };
}
