/**
 * Selection-list filtering (SPEC §6.2) and the "last used voucher type" of Gateway >
 * Vouchers (SPEC §6.6) — regressions from the UI review.
 */
import { describe, expect, it } from 'vitest';
import { defaultCompany, seedCompany } from '@/lib/tally/defaults';
import { memoryDb } from '@/lib/tally/store/idb';
import { TallyStore } from '@/lib/tally/store/store';
import type { TallyRecord } from '@/lib/tally/types';
import { filterOptions, type ListOption } from '@/components/tally/ui/ListPopup';
import {
  lastVoucherTypeId,
  rememberVoucherType,
  voucherEntryParams,
} from '@/components/tally/screens/vouchers/lastType';

const OPTIONS: ListOption[] = [
  { id: '__none__', label: '♦ Primary', special: true },
  { id: 'cl', label: 'Current Liabilities' },
  { id: 'ie', label: 'Indirect Expenses' },
  { id: 'sd', label: 'Sundry Debtors' },
];

describe('filterOptions', () => {
  it('lists everything when nothing is typed', () => {
    expect(filterOptions(OPTIONS, '')).toBe(OPTIONS);
    expect(filterOptions(OPTIONS, '   ')).toBe(OPTIONS);
  });

  it('shows nothing when the typed text matches nothing (no ♦ special row to pick by mistake)', () => {
    expect(filterOptions(OPTIONS, 'qqqzz')).toEqual([]);
    const end: ListOption[] = [
      { id: '__none__', label: '♦ End of List', special: true },
      { id: 'r', label: 'Rent' },
    ];
    expect(filterOptions(end, 'cash')).toEqual([]);
  });

  it('keeps a special row when it matches the typed text', () => {
    expect(filterOptions(OPTIONS, 'prim').map((o) => o.id)).toEqual(['__none__']);
    const end: ListOption[] = [
      { id: '__none__', label: '♦ End of List', special: true },
      { id: 'e', label: 'Electricity' },
    ];
    expect(filterOptions(end, 'e').map((o) => o.id)).toEqual(['e', '__none__']);
  });

  it('orders prefix, then word-start, then contains matches', () => {
    const opts: ListOption[] = [
      { id: 'a', label: 'Bank Charges' },
      { id: 'b', label: 'Charges Payable' },
      { id: 'c', label: 'Discharges' },
    ];
    expect(filterOptions(opts, 'charg').map((o) => o.id)).toEqual(['b', 'a', 'c']);
  });
});

describe('last used voucher type (Gateway > Vouchers)', () => {
  async function setup() {
    const store = new TallyStore();
    await store.open('test', { db: memoryDb() });
    const records = seedCompany(
      defaultCompany({ name: 'Last Type Co', fyStart: '2026-04-01', state: 'Maharashtra' }),
    );
    store.putMany(records);
    const companyId = records[0]!.id;
    const types = store.list(companyId, 'voucherType');
    const byName = (name: string) => types.find((t) => t.data.name === name)!;
    return { store, companyId, byName };
  }

  it('defaults to Sales, then opens the type saved last', async () => {
    const { store, companyId, byName } = await setup();
    expect(voucherEntryParams(store, companyId)).toEqual({ base: 'Sales' });
    expect(voucherEntryParams(store, null)).toEqual({ base: 'Sales' });
    const payment = byName('Payment');
    rememberVoucherType(companyId, payment.id);
    expect(lastVoucherTypeId(companyId)).toBe(payment.id);
    expect(voucherEntryParams(store, companyId)).toEqual({ voucherTypeId: payment.id });
  });

  it('falls back to Sales when the remembered type is inactive, deleted or of another company', async () => {
    const { store, companyId, byName } = await setup();
    const journal = byName('Journal');
    rememberVoucherType(companyId, journal.id);
    const inactive: TallyRecord<'voucherType'> = { ...journal, data: { ...journal.data, isActive: false } };
    store.put(inactive);
    expect(voucherEntryParams(store, companyId)).toEqual({ base: 'Sales' });
    store.put({ ...journal, data: { ...journal.data, isActive: true } });
    expect(voucherEntryParams(store, companyId)).toEqual({ voucherTypeId: journal.id });
    store.remove(journal.id);
    expect(voucherEntryParams(store, companyId)).toEqual({ base: 'Sales' });
    rememberVoucherType('another-company', byName('Receipt').id);
    expect(voucherEntryParams(store, 'another-company')).toEqual({ base: 'Sales' });
  });
});
