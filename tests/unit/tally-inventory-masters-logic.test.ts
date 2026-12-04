import { beforeEach, describe, expect, it } from 'vitest';
import {
  compoundSymbol,
  defaultStockItem,
  deleteBlocker,
  descendantIds,
  duplicateMessage,
  filterTree,
  mainGodownId,
  openingValueOf,
  rateFromValue,
  sortedIds,
  stockGroupRows,
  stockItemRows,
  unitRows,
  godownRows,
  altUnitText,
} from '@/components/tally/screens/inventory-masters/logic';
import { defaultCompany, seedCompany } from '@/lib/tally/defaults';
import { getBooks } from '@/lib/tally/engine/books';
import { newId } from '@/lib/tally/ids';
import { memoryDb } from '@/lib/tally/store/idb';
import { TallyStore } from '@/lib/tally/store/store';
import type { KindData, Kind, StockItem, TallyRecord } from '@/lib/tally/types';

let store: TallyStore;
let companyId: string;

function put<K extends Kind>(kind: K, data: KindData[K], id = newId()): string {
  store.put({ id, companyId, kind, data, deleted: false, updatedAt: '' } as TallyRecord<K>);
  return id;
}

function item(name: string, extra: Partial<StockItem> = {}): string {
  return put('stockItem', { ...defaultStockItem({ gst: true, mainGodownId: null }), name, ...extra });
}

beforeEach(async () => {
  store = new TallyStore();
  await store.open('test', { db: memoryDb() });
  const records = seedCompany(
    defaultCompany({ name: 'Inv Test', fyStart: '2026-04-01', state: 'Maharashtra' }),
  );
  store.putMany(records);
  companyId = records[0]!.id;
});

describe('inventory masters logic', () => {
  it('finds duplicate names and aliases case-insensitively', () => {
    put('stockGroup', { name: 'Shirts', alias: 'SHT', parentId: null, addQuantities: true });
    const books = getBooks(store, companyId);
    const groups = [...books.stockGroups.values()];
    expect(duplicateMessage('stockGroup', groups, '  shirts ')).toMatch(/already exists/);
    expect(duplicateMessage('stockGroup', groups, 'sht')).toMatch(/already exists/);
    expect(duplicateMessage('stockGroup', groups, 'Trousers', undefined, 'shirts')).toMatch(/already used/);
    expect(duplicateMessage('stockGroup', groups, 'Trousers', undefined, 'trousers')).toMatch(
      /same as the name/,
    );
    expect(duplicateMessage('stockGroup', groups, 'Trousers')).toBeNull();
    // Altering itself is not a duplicate.
    expect(duplicateMessage('stockGroup', groups, 'Shirts', groups[0]!.id)).toBeNull();
  });

  it('builds compound unit symbols and alternate unit text', () => {
    expect(compoundSymbol('Box', 12, 'Pcs')).toBe('Box of 12 Pcs');
    expect(compoundSymbol('Doz', 1.5, 'Pcs')).toBe('Doz of 1.5 Pcs');
    const pcs = put('unit', { type: 'simple', symbol: 'Pcs', decimals: 0 });
    const box = put('unit', { type: 'simple', symbol: 'Box', decimals: 0 });
    const books = getBooks(store, companyId);
    const data = {
      ...defaultStockItem({ gst: false, mainGodownId: null }),
      name: 'Tee',
      unitId: pcs,
      altUnitId: box,
      altConversion: 1,
      conversion: 12,
    };
    expect(altUnitText(books, data)).toBe('1 Box = 12 Pcs');
  });

  it('computes opening value from qty × rate and rate back from value', () => {
    expect(openingValueOf(320, 28)).toBe(8960);
    expect(openingValueOf(3, 33.333)).toBe(100);
    expect(openingValueOf(null, 5)).toBe(0);
    expect(rateFromValue(4, 100)).toBe(25);
    expect(rateFromValue(0, 100, 7)).toBe(7);
  });

  it('collects descendants for the Under list', () => {
    const a = put('godown', { name: 'A', parentId: null });
    const b = put('godown', { name: 'B', parentId: a });
    const c = put('godown', { name: 'C', parentId: b });
    put('godown', { name: 'D', parentId: null });
    const books = getBooks(store, companyId);
    expect([...descendantIds([...books.godowns.values()], a)].sort()).toEqual([b, c].sort());
  });

  it('refuses to delete masters that are in use and the reserved Main Location', () => {
    const pcs = put('unit', { type: 'simple', symbol: 'Pcs', decimals: 0 });
    const doz = put('unit', {
      type: 'compound',
      symbol: 'Doz of 12 Pcs',
      decimals: 0,
      firstUnitId: newId(),
      conversion: 12,
      secondUnitId: pcs,
    });
    const grp = put('stockGroup', { name: 'Shirts', parentId: null, addQuantities: true });
    const sub = put('stockGroup', { name: 'Formal', parentId: grp, addQuantities: true });
    const cat = put('stockCategory', { name: 'Cotton', parentId: null });
    const extra = put('godown', { name: 'Shop', parentId: null });
    const free = put('godown', { name: 'Empty', parentId: null });
    const used = item('Blue Shirt', {
      groupId: sub,
      categoryId: cat,
      unitId: pcs,
      openingQty: 5,
      openingRate: 10,
      openingValue: 50,
      openingGodownId: extra,
    });
    const unused = item('Spare');

    let books = getBooks(store, companyId);
    const main = mainGodownId(books)!;
    expect(books.godowns.get(main)?.data.name).toBe('Main Location');
    expect(deleteBlocker(books, 'godown', main)).toMatch(/reserved/);
    expect(deleteBlocker(books, 'godown', extra)).toMatch(/opening stock/);
    expect(deleteBlocker(books, 'godown', free)).toBeNull();
    expect(deleteBlocker(books, 'unit', pcs)).toMatch(/Blue Shirt/);
    expect(deleteBlocker(books, 'unit', doz)).toBeNull();
    expect(deleteBlocker(books, 'stockGroup', grp)).toMatch(/sub-groups/);
    expect(deleteBlocker(books, 'stockGroup', sub)).toMatch(/Stock Items exist/);
    expect(deleteBlocker(books, 'stockCategory', cat)).toMatch(/Stock Items use/);
    expect(deleteBlocker(books, 'stockItem', used)).toBeNull();

    // Use the item in a voucher → it can no longer be deleted.
    const sales = [...books.voucherTypes.values()].find((v) => v.data.name === 'Sales')!.id;
    put('voucher', {
      voucherTypeId: sales,
      number: '1',
      date: '2026-04-10',
      mode: 'item-invoice',
      ledgerEntries: [],
      inventoryEntries: [
        {
          id: newId(),
          stockItemId: used,
          godownId: free,
          qty: 1,
          rate: 10,
          amount: 10,
          inward: false,
          perUnitId: doz,
        },
      ],
    });
    books = getBooks(store, companyId);
    expect(deleteBlocker(books, 'stockItem', used)).toMatch(/used in vouchers/);
    expect(deleteBlocker(books, 'stockItem', unused)).toBeNull();
    expect(deleteBlocker(books, 'godown', free)).toMatch(/used in vouchers/);
    expect(deleteBlocker(books, 'unit', doz)).toMatch(/used in vouchers/);
  });

  it('lists stock items under their groups and filters keeping ancestors', () => {
    const grp = put('stockGroup', { name: 'Shirts', parentId: null, addQuantities: true });
    const sub = put('stockGroup', { name: 'Formal', parentId: grp, addQuantities: true });
    item('Zeta Loose Item');
    item('White Formal', { groupId: sub });
    item('Casual Check', { groupId: grp });
    const books = getBooks(store, companyId);
    const rows = stockItemRows(books);
    expect(rows.map((r) => `${r.level}:${r.label}`)).toEqual([
      '0:Zeta Loose Item',
      '0:Shirts',
      '1:Formal',
      '2:White Formal',
      '1:Casual Check',
    ]);
    const filtered = filterTree(rows, 'white');
    expect(filtered.map((r) => r.label)).toEqual(['Shirts', 'Formal', 'White Formal']);
    expect(filterTree(rows, '').length).toBe(rows.length);

    expect(stockGroupRows(books).map((r) => `${r.level}:${r.label}:${r.cells?.items}`)).toEqual([
      '0:Shirts:1',
      '1:Formal:1',
    ]);
    expect(godownRows(books).map((r) => r.label)).toEqual(['Main Location']);
  });

  it('sorts units by symbol and steps masters by name', () => {
    put('unit', { type: 'simple', symbol: 'Pcs', formalName: 'Pieces', decimals: 0 });
    put('unit', { type: 'simple', symbol: 'Kg', formalName: 'Kilograms', decimals: 3 });
    const books = getBooks(store, companyId);
    expect(unitRows(books).map((r) => r.label)).toEqual(['Kg', 'Pcs']);
    const ids = sortedIds(books, 'unit');
    expect(books.units.get(ids[0]!)?.data.symbol).toBe('Kg');
  });

  it('opening stock entered on an item reaches the stock valuation', () => {
    const pcs = put('unit', { type: 'simple', symbol: 'Pcs', decimals: 0 });
    item('Tee', { unitId: pcs, openingQty: 320, openingRate: 28, openingValue: openingValueOf(320, 28) });
    const books = getBooks(store, companyId);
    expect(books.openingStockMaster()).toBe(8960);
    const id = [...books.stockItems.values()][0]!.id;
    expect(books.stockBalance(id, '2026-04-01').qty).toBe(320);
  });
});
