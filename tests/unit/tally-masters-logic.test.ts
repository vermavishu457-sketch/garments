import { describe, expect, it } from 'vitest';
import { defaultCompany, seedCompany } from '@/lib/tally/defaults';
import { getBooks } from '@/lib/tally/engine/books';
import { newId } from '@/lib/tally/ids';
import { memoryDb } from '@/lib/tally/store/idb';
import { TallyStore } from '@/lib/tally/store/store';
import type { Ledger, TallyRecord } from '@/lib/tally/types';
import {
  abbreviate,
  cleanLedger,
  defaultLedger,
  defaultSide,
  deleteBlocker,
  duplicateMessage,
  findDuplicate,
  groupTreeRows,
  gstinError,
  ledgerProfile,
  numberPreview,
  openingTotals,
  panError,
} from '@/components/tally/screens/masters/logic';

async function setup() {
  const store = new TallyStore();
  await store.open('test', { db: memoryDb() });
  const records = seedCompany(
    defaultCompany({ name: 'Masters Co', fyStart: '2026-04-01', state: 'Gujarat' }),
  );
  store.putMany(records);
  const companyId = records[0]!.id;
  const books = () => getBooks(store, companyId);
  const gid = (name: string) => books().groupByName(name)!.id;
  const ledger = (name: string, group: string, extra: Partial<Ledger> = {}) => {
    const rec: TallyRecord<'ledger'> = {
      id: newId(),
      companyId,
      kind: 'ledger',
      deleted: false,
      updatedAt: '',
      data: { ...defaultLedger(books(), gid(group)), name, ...extra },
    };
    store.put(rec);
    return rec.id;
  };
  return { store, companyId, books, gid, ledger };
}

describe('duplicate names', () => {
  it('matches names and aliases case-insensitively and ignores self', async () => {
    const { store, companyId, ledger } = await setup();
    const id = ledger('Ravi Traders', 'Sundry Debtors', { alias: 'RT' });
    const list = store.list(companyId, 'ledger');
    expect(findDuplicate('ledger', list, '  ravi traders ')?.id).toBe(id);
    expect(findDuplicate('ledger', list, 'rt')?.id).toBe(id);
    expect(findDuplicate('ledger', list, 'Ravi Traders', id)).toBeUndefined();
    expect(duplicateMessage('ledger', list, 'Someone Else')).toBeNull();
    expect(duplicateMessage('ledger', list, 'RT')).toMatch(/alias of Ledger "Ravi Traders"/);
    expect(duplicateMessage('group', store.list(companyId, 'group'), 'sundry debtors')).toMatch(
      /already exists/,
    );
  });

  it('checks currencies by symbol and formal name', async () => {
    const { store, companyId } = await setup();
    store.put({
      id: newId(),
      companyId,
      kind: 'currency',
      deleted: false,
      updatedAt: '',
      data: { symbol: '$', formalName: 'USD', decimals: 2 },
    });
    const list = store.list(companyId, 'currency');
    expect(findDuplicate('currency', list, 'usd')).toBeDefined();
    expect(findDuplicate('currency', list, '$')).toBeDefined();
    expect(findDuplicate('currency', list, '€')).toBeUndefined();
  });
});

describe('delete rules', () => {
  it('blocks predefined masters', async () => {
    const { store, companyId, books, gid } = await setup();
    expect(deleteBlocker(store, companyId, 'group', gid('Sundry Debtors'))).toMatch(/predefined/);
    const pl = books().profitLossLedger()!;
    expect(deleteBlocker(store, companyId, 'ledger', pl.id)).toMatch(/predefined/);
    const sales = [...books().voucherTypes.values()].find((v) => v.data.name === 'Sales')!;
    expect(deleteBlocker(store, companyId, 'voucherType', sales.id)).toMatch(/predefined/);
  });

  it('blocks groups with sub-groups or ledgers, ledgers and voucher types with vouchers', async () => {
    const { store, companyId, books, gid, ledger } = await setup();
    const groupId = newId();
    store.put({
      id: groupId,
      companyId,
      kind: 'group',
      deleted: false,
      updatedAt: '',
      data: {
        name: 'Admin Expenses',
        parentId: gid('Indirect Expenses'),
        nature: 'expenses',
        affectsGrossProfit: false,
        isSubLedger: false,
        nettBalances: false,
        usedForCalculation: false,
      },
    });
    expect(deleteBlocker(store, companyId, 'group', groupId)).toBeNull();
    const rent = ledger('Rent', 'Indirect Expenses', { groupId });
    expect(deleteBlocker(store, companyId, 'group', groupId)).toMatch(/1 ledger/);
    expect(deleteBlocker(store, companyId, 'group', gid('Indirect Expenses'))).toMatch(/predefined/);

    expect(deleteBlocker(store, companyId, 'ledger', rent)).toBeNull();
    const cash = books().ledgerByName('Cash')!.id;
    const payment = [...books().voucherTypes.values()].find((v) => v.data.name === 'Payment')!;
    const vtId = newId();
    store.put({
      id: vtId,
      companyId,
      kind: 'voucherType',
      deleted: false,
      updatedAt: '',
      data: { ...payment.data, name: 'Cash Payment', reserved: false },
    });
    expect(deleteBlocker(store, companyId, 'voucherType', vtId)).toBeNull();
    store.put({
      id: newId(),
      companyId,
      kind: 'voucher',
      deleted: false,
      updatedAt: '',
      data: {
        voucherTypeId: vtId,
        number: '1',
        date: '2026-04-05',
        mode: 'double-entry',
        ledgerEntries: [
          { id: newId(), ledgerId: rent, amount: 500 },
          { id: newId(), ledgerId: cash, amount: -500 },
        ],
        inventoryEntries: [],
      },
    });
    expect(deleteBlocker(store, companyId, 'ledger', rent)).toMatch(/1 voucher/);
    expect(deleteBlocker(store, companyId, 'voucherType', vtId)).toMatch(/1 voucher/);
  });
});

describe('ledger profile by group', () => {
  it('shows the right blocks like TallyPrime', async () => {
    const { books, gid } = await setup();
    const b = books();
    const debtor = ledgerProfile(b, gid('Sundry Debtors'));
    expect(debtor).toMatchObject({ party: true, revenue: false, mailing: true, duties: false });
    const bank = ledgerProfile(b, gid('Bank Accounts'));
    expect(bank).toMatchObject({ bank: true, party: false });
    const duties = ledgerProfile(b, gid('Duties & Taxes'));
    expect(duties).toMatchObject({ duties: true, mailing: false });
    const sales = ledgerProfile(b, gid('Sales Accounts'));
    expect(sales).toMatchObject({ salesPurchase: true, revenue: true, typeOfLedger: false, mailing: false });
    const exp = ledgerProfile(b, gid('Indirect Expenses'));
    expect(exp).toMatchObject({ revenue: true, typeOfLedger: true, mailing: true });
    expect(ledgerProfile(b, null, 'profit-loss').profitLoss).toBe(true);
    expect(defaultSide('assets')).toBe('Dr');
    expect(defaultSide('liabilities')).toBe('Cr');
    expect(defaultSide('expenses')).toBe('Dr');
    expect(defaultSide('income')).toBe('Cr');
  });

  it('defaults bill-wise for parties and inventory for sales ledgers', async () => {
    const { books, gid } = await setup();
    expect(defaultLedger(books(), gid('Sundry Creditors')).billWise).toBe(true);
    expect(defaultLedger(books(), gid('Sales Accounts')).inventoryAffected).toBe(true);
    expect(defaultLedger(books(), gid('Indirect Expenses')).billWise).toBe(false);
  });

  it('cleans fields that no longer apply after Under changes', async () => {
    const { books, gid } = await setup();
    const b = books();
    const features = b.data.features;
    const party: Ledger = {
      ...defaultLedger(b, gid('Sundry Debtors')),
      name: ' Acme ',
      openingBalance: 1000,
      creditPeriodDays: 30,
      gstin: '24ABCDE1234F1Z5',
      taxType: 'gst',
    };
    const asExpense = cleanLedger(
      { ...party, groupId: gid('Indirect Expenses') },
      ledgerProfile(b, gid('Indirect Expenses')),
      features,
    );
    expect(asExpense.name).toBe('Acme');
    expect(asExpense.openingBalance).toBe(0);
    expect(asExpense.billWise).toBe(false);
    expect(asExpense.creditPeriodDays).toBeUndefined();
    expect(asExpense.gstin).toBeUndefined();
    expect(asExpense.taxType).toBeUndefined();
    const kept = cleanLedger(party, ledgerProfile(b, gid('Sundry Debtors')), features);
    expect(kept.openingBalance).toBe(1000);
    expect(kept.billWise).toBe(true);
    expect(kept.mailingName).toBe('Acme');
    expect(kept.gstin).toBe('24ABCDE1234F1Z5');
    expect(kept.gstRegistrationType).toBe('regular');
  });

  it('stores the tax defaults the form shows (the GST engine reads them)', async () => {
    const { books, gid } = await setup();
    const b = books();
    const duty = cleanLedger(
      { ...defaultLedger(b, gid('Duties & Taxes')), name: 'Output IGST' },
      ledgerProfile(b, gid('Duties & Taxes')),
      b.data.features,
    );
    expect(duty).toMatchObject({ taxType: 'gst', gstDutyHead: 'IGST', taxRate: 0 });
    const others = cleanLedger(
      { ...defaultLedger(b, gid('Duties & Taxes')), name: 'Octroi', taxType: 'others', gstDutyHead: 'CGST' },
      ledgerProfile(b, gid('Duties & Taxes')),
      b.data.features,
    );
    expect(others.gstDutyHead).toBeUndefined();
    const sales = cleanLedger(
      { ...defaultLedger(b, gid('Sales Accounts')), name: 'Sales 5%', gstApplicable: true, gstRate: 5 },
      ledgerProfile(b, gid('Sales Accounts')),
      b.data.features,
    );
    expect(sales).toMatchObject({ taxability: 'taxable', gstRate: 5, inventoryAffected: true });
    const unreg = cleanLedger(
      { ...defaultLedger(b, gid('Sundry Debtors')), name: 'Walk-in' },
      ledgerProfile(b, gid('Sundry Debtors')),
      b.data.features,
    );
    expect(unreg.gstRegistrationType).toBe('unregistered');
  });
});

describe('helpers', () => {
  it('validates GSTIN and PAN', () => {
    expect(gstinError('')).toBeNull();
    expect(gstinError('24ABCDE1234F1Z5')).toBeNull();
    expect(gstinError('24ABCDE1234')).toMatch(/15/);
    expect(panError('ABCDE1234F')).toBeNull();
    expect(panError('ABC')).toMatch(/PAN/);
  });

  it('abbreviates and previews voucher numbers', () => {
    expect(abbreviate('Sales')).toBe('Sales');
    expect(abbreviate('Sales Export Invoice')).toBe('Sale Exp Inv');
    expect(numberPreview({ prefix: 'INV/', suffix: '/26', startingNumber: 7, numberWidth: 4 })).toBe(
      'INV/0007/26',
    );
  });

  it('builds the group tree with primaries first and children indented', async () => {
    const { books } = await setup();
    const b = books();
    const rows = groupTreeRows(b);
    expect(rows).toHaveLength(28);
    const names = rows.map((r) => `${r.level}:${b.groups.get(r.id)!.data.name}`);
    const ca = names.indexOf('0:Current Assets');
    expect(ca).toBeGreaterThanOrEqual(0);
    expect(names.slice(ca + 1, ca + 7)).toEqual([
      '1:Bank Accounts',
      '1:Cash-in-Hand',
      '1:Deposits (Asset)',
      '1:Loans & Advances (Asset)',
      '1:Stock-in-Hand',
      '1:Sundry Debtors',
    ]);
  });

  it('totals opening balances with the form value overriding the stored one', async () => {
    const { books, ledger } = await setup();
    const capital = ledger('Capital', 'Capital Account', { openingBalance: -50000 });
    ledger('SBI', 'Bank Accounts', { openingBalance: 30000 });
    const t = openingTotals(books());
    expect(t).toEqual({ dr: 30000, cr: 50000, diff: -20000 });
    const t2 = openingTotals(books(), { ledgerId: capital, amount: -30000 });
    expect(t2.diff).toBe(0);
  });
});
