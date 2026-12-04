/**
 * Bill of Materials in Stock Journal / Manufacturing Journal vouchers: entering the
 * produced quantity of an item that has a BoM fills the Source (Consumption) lines with
 * its components (qty × produced ÷ unit of manufacture, valued at average cost) and
 * values the produced line at the cost of those components.
 */
import type { Books } from '@/lib/tally/engine/books';
import { bomConsumption } from '@/lib/tally/engine/stock-adv';
import { round2, roundTo } from '@/lib/tally/format';
import { newId } from '@/lib/tally/ids';
import type { ISODate } from '@/lib/tally/types';
import { withTrailing, type Draft, type DraftLine } from '../vouchers/inventory/model';

/**
 * The draft with consumption lines regenerated from the BoMs of the produced items, or
 * null when no produced line has a BoM. Source lines of items that are not BoM components
 * are kept; component lines are replaced (keys reused, so rows don't remount).
 */
export function fillFromBom(
  books: Books,
  draft: Draft,
  date: ISODate,
  defaultGodownId: string | null,
): Draft | null {
  const produced = draft.dest.filter(
    (l) => l.itemId && books.stockItems.get(l.itemId)?.data.bom?.components.length,
  );
  if (!produced.length) return null;
  const components = new Set<string>();
  for (const l of produced)
    for (const c of books.stockItems.get(l.itemId!)!.data.bom!.components) components.add(c.stockItemId);

  const reuse = new Map<string, DraftLine[]>();
  const kept: DraftLine[] = [];
  for (const l of draft.source) {
    if (!l.itemId) continue;
    if (components.has(l.itemId)) {
      const list = reuse.get(l.itemId);
      if (list) list.push(l);
      else reuse.set(l.itemId, [l]);
    } else kept.push(l);
  }

  const generated: DraftLine[] = [];
  const dest = draft.dest.map((l) => {
    if (!l.itemId || !l.qty || l.qty <= 0) return l;
    const r = bomConsumption(books, l.itemId, l.qty, date, defaultGodownId);
    if (!r) return l;
    for (const c of r.lines) {
      const old = reuse.get(c.stockItemId)?.shift();
      generated.push({
        ...(old ?? { key: newId(), dueOn: null }),
        itemId: c.stockItemId,
        godownId: c.godownId ?? old?.godownId ?? defaultGodownId,
        qty: c.qty,
        rate: c.rate,
        perUnitId: books.stockItems.get(c.stockItemId)?.data.unitId ?? null,
        amount: c.amount,
      });
    }
    const rate = l.qty ? roundTo(r.total / l.qty, 2) : 0;
    return { ...l, rate, amount: round2(r.total) };
  });
  return { ...draft, source: withTrailing([...kept, ...generated]), dest };
}
