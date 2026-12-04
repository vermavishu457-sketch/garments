/**
 * Opening stock split by godown / batch (StockItem.openingAllocations, written by
 * Split Company Data). Items without the split keep the single opening godown /
 * batch of the master, so every engine path that reads openings can go through
 * `openingAllocationsOf` and treat both the same way.
 */
import type { OpeningAllocation, StockItem } from '../types';

/** The item's opening allocations: the explicit split, else the master's single opening line. */
export function openingAllocationsOf(item: StockItem): OpeningAllocation[] {
  if (item.openingAllocations?.length) return item.openingAllocations;
  if (!item.openingQty && !item.openingValue) return [];
  return [
    {
      godownId: item.openingGodownId ?? null,
      batch: item.openingBatch,
      qty: item.openingQty || 0,
      rate: item.openingRate || 0,
      value: item.openingValue || 0,
      mfgDate: item.openingMfgDate,
      expiryDate: item.openingExpiryDate,
    },
  ];
}

/** True when the item's opening is split over several godowns / batches. */
export function hasOpeningSplit(item: StockItem): boolean {
  return Boolean(item.openingAllocations?.length);
}

/**
 * Keep the godown / batch split only while the opening totals still match it: an
 * altered opening quantity or value in the Stock Item form replaces the split.
 */
export function keepOpeningSplit(
  item: StockItem,
  qty: number,
  value: number,
): OpeningAllocation[] | undefined {
  const list = item.openingAllocations;
  if (!list?.length) return undefined;
  let q = 0;
  let v = 0;
  for (const a of list) {
    q += a.qty || 0;
    v += a.value || 0;
  }
  return Math.abs(q - qty) < 1e-6 && Math.abs(v - value) < 0.005 ? list : undefined;
}
