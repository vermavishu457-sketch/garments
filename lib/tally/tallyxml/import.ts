/**
 * parseTallyXml — Tally XML → records (new company, or merged into an existing one).
 */
import type { Books } from '../engine/books';
import { defaultCompany, financialYearStart, GROUP_SEEDS, seedCompany } from '../defaults';
import { newId } from '../ids';
import { formatDate, round2, todayISO } from '../format';
import type {
  Company,
  KindData,
  Kind,
  TallyOrigin,
  TallyRecord,
  TallySource,
  Voucher,
  VoucherBase,
} from '../types';
import type { TallyEncoding } from './encoding';
import type { ParseContext, TallyImportResult } from './index';
import {
  MASTER_ORDER,
  MASTER_SPECS,
  TAG_TO_KIND,
  VOUCHER_BASES,
  type MasterKind,
  type Resolve,
} from './masters';
import { type T } from './fields';
import { scanTallyDocument } from './scan';
import {
  type TInv,
  type TLedger,
  type TVoucher,
  readVoucher,
  voucherToModel,
  type VoucherResolve,
} from './vouchers';
import { attr, child, textOf, type XNode } from './xml';
import * as V from './values';

interface PendingMaster {
  kind: MasterKind;
  t: T;
  xml: string;
  order: number;
  msg: number;
  origin: TallyOrigin;
  id?: string;
  prev?: TallyRecord;
}

interface PendingVoucher {
  t: TVoucher;
  xml: string;
  order: number;
  msg: number;
  origin: TallyOrigin;
}

type AnyRec = TallyRecord;

const KIND_LABEL: Record<string, string> = {
  group: 'group',
  ledger: 'ledger',
  voucherType: 'voucher type',
  unit: 'unit',
  godown: 'godown',
  stockGroup: 'stock group',
  stockCategory: 'stock category',
  stockItem: 'stock item',
  costCategory: 'cost category',
  costCentre: 'cost centre',
  currency: 'currency',
};

function stripEls(t: TVoucher): void {
  const inv = (i: TInv) => {
    delete i.el;
    for (const b of i.batches) delete b.el;
    for (const a of i.accounting) delete a.el;
  };
  for (const l of t.ledgers as TLedger[]) {
    delete l.el;
    for (const b of l.bills) delete b.el;
    l.inventory.forEach(inv);
  }
  t.inventory.forEach(inv);
}

function originOf(el: XNode, xml: string, order: number): TallyOrigin {
  const o: TallyOrigin = { xml, order };
  const guid = V.clean(textOf(child(el, 'GUID')));
  const masterId = textOf(child(el, 'MASTERID')).trim();
  const alterId = textOf(child(el, 'ALTERID')).trim();
  const remoteId = attr(el, 'REMOTEID');
  if (guid) o.guid = guid;
  if (masterId) o.masterId = masterId;
  if (alterId) o.alterId = alterId;
  if (remoteId) o.remoteId = remoteId;
  return o;
}

export function importTallyXml(text: string, ctx: ParseContext): TallyImportResult {
  const warnings: string[] = [];
  const counts: Record<string, number> = {};
  const bump = (k: string, by = 1) => (counts[k] = (counts[k] ?? 0) + by);

  let src = text;
  let bom = ctx.bom ?? (ctx.encoding ? ctx.encoding !== 'utf-8' : false);
  if (src.charCodeAt(0) === 0xfeff) {
    src = src.slice(1);
    bom = true;
  }
  const declared = /^\s*<\?xml[^>]*encoding\s*=\s*["']([^"']+)/i.exec(src)?.[1]?.toLowerCase();
  const encoding: TallyEncoding =
    ctx.encoding ??
    (declared?.startsWith('utf-16') ? (declared.includes('be') ? 'utf-16be' : 'utf-16le') : 'utf-8');

  /* ---------------------------------------------------------------- scan -- */
  const masters: PendingMaster[] = [];
  const vouchers: PendingVoucher[] = [];
  const extras: { order: number; tag: string; xml: string; msg: number }[] = [];
  let cmpName = '';
  let cmpState = '';
  let cmpGstin = '';
  let minDate = '';
  let maxDate = '';

  const deletions: {
    tag: string;
    name: string;
    guid: string;
    remoteId: string;
    type: string;
    number: string;
    date: string;
  }[] = [];
  const env = scanTallyDocument(src, (el, info) => {
    const xml = el.raw;
    if (/^delete$/i.test(attr(el, 'ACTION') ?? '')) {
      // An alteration file: <LEDGER NAME="x" ACTION="Delete"/>, <VOUCHER REMOTEID="…" ACTION="Delete">.
      deletions.push({
        tag: el.name,
        name: (attr(el, 'NAME') ?? textOf(child(el, 'NAME'))).trim(),
        guid: V.clean(textOf(child(el, 'GUID'))),
        remoteId: attr(el, 'REMOTEID') ?? '',
        type: (attr(el, 'VCHTYPE') ?? V.clean(textOf(child(el, 'VOUCHERTYPENAME')))).trim(),
        number: (attr(el, 'TAGVALUE') ?? textOf(child(el, 'VOUCHERNUMBER'))).trim(),
        date: V.parseTallyDate(textOf(child(el, 'DATE')) || attr(el, 'DATE')),
      });
      bump('deleted');
      return;
    }
    const kind = TAG_TO_KIND[el.name];
    if (kind) {
      const t = MASTER_SPECS[kind].read(el);
      if (!String(t.name ?? '').trim()) {
        warnings.push(`A ${KIND_LABEL[kind]} without a name was skipped.`);
        return;
      }
      masters.push({ kind, t, xml, order: info.order, msg: info.msg, origin: originOf(el, xml, info.order) });
      bump(kind);
      return;
    }
    if (el.name === 'VOUCHER') {
      const t = readVoucher(el);
      stripEls(t);
      if (!t.date) {
        warnings.push(`Voucher ${t.number || '(no number)'} has no date and was skipped.`);
        return;
      }
      if (!cmpGstin) cmpGstin = V.clean(textOf(child(el, 'CMPGSTIN')));
      if (!cmpState) cmpState = V.clean(textOf(child(el, 'CMPGSTSTATE')));
      const d = String(t.date);
      if (!minDate || d < minDate) minDate = d;
      if (!maxDate || d > maxDate) maxDate = d;
      vouchers.push({ t, xml, order: info.order, msg: info.msg, origin: originOf(el, xml, info.order) });
      bump('voucher');
      return;
    }
    if (el.name === 'COMPANY') {
      const info2 = child(el, 'REMOTECMPINFO.LIST');
      if (info2) {
        cmpName ||= V.clean(textOf(child(info2, 'REMOTECMPNAME')));
        cmpState ||= V.clean(textOf(child(info2, 'REMOTECMPSTATE')));
      }
      cmpName ||= V.clean(attr(el, 'NAME'));
    }
    extras.push({ order: info.order, tag: el.name, xml, msg: info.msg });
    bump('preserved');
  });
  warnings.push(...env.warnings);
  if (env.objects === 0) warnings.push('No Tally masters or vouchers were found in this file.');

  /* ------------------------------------------------------------- company -- */
  const books = ctx.books;
  const fileBase = (ctx.fileName ?? '').replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '');
  const companyName = env.companyName || cmpName || fileBase || 'Imported Company';
  const stamp = newId().slice(0, 8);
  const now = new Date().toISOString();

  let companyId: string;
  let company: TallyRecord<'company'>;
  const existing = new Map<string, AnyRec>(); // id → record
  const out = new Map<string, AnyRec>(); // id → record to return
  let companyChanged = false;

  if (!books) {
    const fyStart = ctx.fyStart ?? (minDate ? financialYearStart(minDate) : financialYearStart(todayISO()));
    // Books begin early enough to hold every voucher of the file (else they would post only half).
    const firstFy = minDate ? financialYearStart(minDate) : fyStart;
    const data = defaultCompany({
      name: companyName,
      fyStart,
      booksFrom: firstFy < fyStart ? firstFy : fyStart,
      state: cmpState,
      gstin: cmpGstin,
      currentDate: maxDate || undefined,
    });
    if (cmpGstin) data.pan = cmpGstin.slice(2, 12);
    const seeds = seedCompany(data);
    companyId = seeds[0]!.id;
    company = seeds[0] as TallyRecord<'company'>;
    for (const r of seeds) {
      existing.set(r.id, r);
      out.set(r.id, r);
    }
    companyChanged = true;
  } else {
    companyId = books.companyId;
    company = books.company;
    const all: AnyRec[][] = [
      [...books.groups.values()],
      [...books.ledgers.values()],
      [...books.voucherTypes.values()],
      [...books.units.values()],
      [...books.godowns.values()],
      [...books.stockGroups.values()],
      [...books.stockCategories.values()],
      [...books.stockItems.values()],
      [...books.costCategories.values()],
      [...books.costCentres.values()],
      [...books.currencies.values()],
    ];
    for (const list of all) for (const r of list) existing.set(r.id, r);
  }

  const prevSource = company.data.tallySource;
  const baseOrder = prevSource?.nextOrder ?? 0;
  const seededId = (order: number) => V.seededUuid(`${companyId}|${stamp}|${baseOrder + order}`);

  /* ------------------------------------------------------- name indexes -- */
  const byName = new Map<string, Map<string, AnyRec>>();
  const byGuid = new Map<string, AnyRec>();
  const idx = (kind: string) => {
    let m = byName.get(kind);
    if (!m) byName.set(kind, (m = new Map()));
    return m;
  };
  const nameOf = (r: AnyRec): string => {
    const d = r.data as { name?: string; symbol?: string; tally?: TallyOrigin };
    return (r.kind === 'unit' || r.kind === 'currency' ? d.symbol : d.name) ?? '';
  };
  for (const r of existing.values()) {
    const d = r.data as { tally?: TallyOrigin };
    idx(r.kind).set(nameOf(r).toLowerCase(), r);
    if (d.tally?.name) idx(r.kind).set(d.tally.name.toLowerCase(), r);
    if (d.tally?.guid) byGuid.set(`${r.kind}|${d.tally.guid}`, r);
  }
  const seedGroupNames = new Set(GROUP_SEEDS.map((g) => g.name.toLowerCase()));

  /* ------------------------------------------- pass 1: ids for file masters -- */
  const pendingByKind = new Map<MasterKind, Map<string, PendingMaster>>();
  for (const pm of masters) {
    const name = String(pm.t.name).trim();
    const reserved = String(pm.t.reservedName ?? '').trim();
    let prev: AnyRec | undefined;
    if (pm.origin.guid) prev = byGuid.get(`${pm.kind}|${pm.origin.guid}`);
    if (!prev && reserved && (pm.kind !== 'group' || seedGroupNames.has(reserved.toLowerCase())))
      prev = idx(pm.kind).get(reserved.toLowerCase());
    if (!prev) prev = idx(pm.kind).get(name.toLowerCase());
    if (!prev && pm.kind === 'ledger' && /^profit\s*&\s*loss a\/c$/i.test(reserved || name)) {
      prev = [...existing.values()].find(
        (r) => r.kind === 'ledger' && (r.data as KindData['ledger']).special === 'profit-loss',
      );
    }
    let kindMap = pendingByKind.get(pm.kind);
    if (!kindMap) pendingByKind.set(pm.kind, (kindMap = new Map()));
    const dup = kindMap.get(name.toLowerCase());
    if (dup) {
      warnings.push(`The ${KIND_LABEL[pm.kind]} "${name}" appears more than once; the last one is used.`);
      pm.id = dup.id;
      pm.prev = dup.prev;
    } else {
      pm.id = prev?.id ?? seededId(pm.order);
      pm.prev = prev;
    }
    kindMap.set(name.toLowerCase(), pm);
    // Make the name resolvable now (records are filled in pass 2).
    const stub = (prev ?? {
      id: pm.id,
      companyId,
      kind: pm.kind,
      data: { name },
      deleted: false,
      updatedAt: now,
    }) as AnyRec;
    idx(pm.kind).set(name.toLowerCase(), stub);
    if (reserved) idx(pm.kind).set(reserved.toLowerCase(), stub);
  }

  /* ------------------------------------------------------------ resolver -- */
  let autoCreated = 0;
  const create = <K extends Kind>(kind: K, data: KindData[K], label: string): string => {
    const id = newId();
    const rec = { id, companyId, kind, data, deleted: false, updatedAt: now } as TallyRecord;
    out.set(id, rec);
    existing.set(id, rec);
    idx(kind).set(
      (kind === 'unit' ? (data as KindData['unit']).symbol : (data as { name: string }).name).toLowerCase(),
      rec,
    );
    autoCreated++;
    warnings.push(`${label} was used in the file but not defined; it was created.`);
    return id;
  };
  const find = (kind: string, name: string) => idx(kind).get(name.trim().toLowerCase())?.id ?? null;
  const groupId = (name: string) => find('group', name);
  const suspense = () => find('group', 'Suspense A/c') ?? find('group', 'Current Liabilities');

  const r: Resolve = {
    group: (name) =>
      name
        ? (groupId(name) ??
          create(
            'group',
            {
              name,
              parentId: suspense(),
              nature: 'liabilities',
              affectsGrossProfit: false,
              isSubLedger: false,
              nettBalances: false,
              usedForCalculation: false,
            },
            `Group "${name}"`,
          ))
        : null,
    ledger: (name) => (name ? (find('ledger', name) ?? vr.ledger(name)) : null),
    unit: (name) =>
      name
        ? (find('unit', name) ??
          create('unit', { type: 'simple', symbol: name, decimals: 0 }, `Unit "${name}"`))
        : null,
    godown: (name) =>
      name ? (find('godown', name) ?? create('godown', { name, parentId: null }, `Godown "${name}"`)) : null,
    stockGroup: (name) =>
      name
        ? (find('stockGroup', name) ??
          create('stockGroup', { name, parentId: null, addQuantities: true }, `Stock group "${name}"`))
        : null,
    stockCategory: (name) =>
      name
        ? (find('stockCategory', name) ??
          create('stockCategory', { name, parentId: null }, `Stock category "${name}"`))
        : null,
    costCategory: (name) =>
      name
        ? (find('costCategory', name) ??
          create(
            'costCategory',
            { name, allocateRevenue: true, allocateNonRevenue: false },
            `Cost category "${name}"`,
          ))
        : null,
    costCentre: (name) => (name ? (find('costCentre', name) ?? vr.costCentre(name, '')) : null),
    voucherTypeBase: (name) => baseOfType(name, new Set()),
    currency: (name) => (name ? find('currency', name) : null),
  };

  const baseOfType = (name: string, seen: Set<string>): VoucherBase | null => {
    const key = name.trim().toLowerCase();
    if (seen.has(key)) return null;
    seen.add(key);
    const pending = pendingByKind.get('voucherType')?.get(key);
    if (pending) {
      const reserved = String(pending.t.reservedName ?? '');
      if (VOUCHER_BASES.has(reserved)) return reserved as VoucherBase;
      const parent = String(pending.t.parent ?? '');
      if (VOUCHER_BASES.has(parent)) return parent as VoucherBase;
      if (parent && parent.toLowerCase() !== key) return baseOfType(parent, seen);
    }
    const rec = idx('voucherType').get(key);
    const base = (rec?.data as KindData['voucherType'] | undefined)?.base;
    if (base) return base;
    const exact = [...VOUCHER_BASES].find((b) => b.toLowerCase() === key);
    return (exact as VoucherBase) ?? null;
  };

  const vr: VoucherResolve = {
    currency: (symbol) => (symbol ? find('currency', symbol) : null),
    ledger: (name) =>
      find('ledger', name) ??
      create(
        'ledger',
        {
          name,
          groupId: suspense(),
          openingBalance: 0,
          billWise: false,
          inventoryAffected: false,
          costCentresApplicable: false,
        },
        `Ledger "${name}"`,
      ),
    stockItem: (name, unit) =>
      find('stockItem', name) ??
      create(
        'stockItem',
        {
          name,
          groupId: null,
          categoryId: null,
          unitId: unit ? r.unit(unit) : null,
          gstApplicable: false,
          costingMethod: 'avg',
          marketValuation: 'avg-price',
          openingQty: 0,
          openingRate: 0,
          openingValue: 0,
        },
        `Stock item "${name}"`,
      ),
    unit: (name) => r.unit(name),
    godown: (name) => r.godown(name),
    costCentre: (name, category) => {
      const hit = find('costCentre', name);
      if (hit) return hit;
      const categoryId = r.costCategory(category || 'Primary Cost Category') ?? '';
      return create('costCentre', { name, categoryId, parentId: null }, `Cost centre "${name}"`);
    },
    itemUnit: (itemId) => {
      const it = existing.get(itemId) ?? out.get(itemId);
      const unitId = (it?.data as KindData['stockItem'] | undefined)?.unitId;
      const u = unitId ? (existing.get(unitId) ?? out.get(unitId)) : undefined;
      return (u?.data as KindData['unit'] | undefined)?.symbol ?? '';
    },
  };

  /* ------------------------------------------------- pass 2: map masters -- */
  let created = 0;
  let altered = 0;
  let unchanged = 0;
  const multi = env.multi;
  const finishOrigin = (
    o: TallyOrigin,
    msg: number,
    data: { tally?: TallyOrigin },
    tallyName?: string,
    prevOrigin?: TallyOrigin,
  ): void => {
    if (prevOrigin?.order !== undefined) {
      // Re-import of an element we already have: keep its place in the file.
      o.order = prevOrigin.order;
      if (prevOrigin.msg !== undefined) o.msg = prevOrigin.msg;
    } else {
      o.order = baseOrder + (o.order ?? 0);
      if (msg >= 0 && multi.has(msg)) o.msg = baseOrder + msg;
    }
    if (tallyName) o.name = tallyName;
    o.hash = V.dataHash(data);
    data.tally = o;
  };
  const sortedMasters = [...masters].sort(
    (a, b) => MASTER_ORDER.indexOf(a.kind) - MASTER_ORDER.indexOf(b.kind) || a.order - b.order,
  );
  const seenIds = new Set<string>();
  for (const pm of sortedMasters) {
    if (seenIds.has(pm.id!) && pendingByKind.get(pm.kind)?.get(String(pm.t.name).trim().toLowerCase()) !== pm)
      continue;
    seenIds.add(pm.id!);
    const spec = MASTER_SPECS[pm.kind];
    const prevData = pm.prev?.data as never;
    const data = (spec.toModel as unknown as (t: T, r: Resolve, prev: unknown) => Record<string, unknown>)(
      pm.t,
      r,
      prevData,
    );
    const ourName = pm.kind === 'unit' || pm.kind === 'currency' ? data.symbol : data.name;
    const tallyName = String(pm.t.name) !== ourName ? String(pm.t.name) : undefined;
    const cleanData = JSON.parse(JSON.stringify(data)) as Record<string, unknown>;
    finishOrigin(
      pm.origin,
      pm.msg,
      cleanData as { tally?: TallyOrigin },
      tallyName,
      (pm.prev?.data as { tally?: TallyOrigin } | undefined)?.tally,
    );
    const rec = {
      id: pm.id!,
      companyId,
      kind: pm.kind,
      data: cleanData,
      deleted: false,
      updatedAt: now,
    } as unknown as AnyRec;
    if (pm.prev && books) {
      const before = pm.prev.data as { tally?: TallyOrigin };
      if (V.stableStringify(before) === V.stableStringify(cleanData)) {
        unchanged++;
        idx(pm.kind).set(String(ourName).toLowerCase(), rec);
        continue;
      }
      altered++;
    } else created++; // new company: predefined masters filled from the file count as created
    out.set(rec.id, rec);
    existing.set(rec.id, rec);
    idx(pm.kind).set(String(ourName).toLowerCase(), rec);
  }

  /* ------------------------------------------------ pass 3: map vouchers -- */
  const vtIdOf = (name: string): { id: string; base: VoucherBase } => {
    const hit = idx('voucherType').get(name.trim().toLowerCase());
    if (hit) {
      const rec = existing.get(hit.id) ?? out.get(hit.id) ?? hit;
      return { id: hit.id, base: (rec.data as KindData['voucherType']).base ?? 'Journal' };
    }
    const base = (baseOfType(name, new Set()) ?? 'Journal') as VoucherBase;
    const id = create(
      'voucherType',
      {
        name,
        base,
        abbreviation: name.slice(0, 8),
        isActive: true,
        numbering: 'automatic',
        startingNumber: 1,
        useEffectiveDates: false,
        allowZeroValued: false,
        isOptionalByDefault: false,
        commonNarration: true,
        printAfterSave: false,
      },
      `Voucher type "${name}"`,
    );
    return { id, base };
  };
  const vByGuid = new Map<string, TallyRecord<'voucher'>>();
  /**
   * Vouchers without a GUID / REMOTEID (hand-written files, or vouchers made here and exported
   * without one) are matched by a fingerprint: type + date + number + party + amount. Each
   * existing voucher matches at most one voucher of the file, so true duplicates stay.
   */
  const byPrint = new Map<string, TallyRecord<'voucher'>[]>();
  const printOf = (d: Voucher): string => {
    let dr = 0;
    for (const e of d.ledgerEntries ?? []) if (e.amount > 0) dr += e.amount;
    let inv = 0;
    for (const e of d.inventoryEntries ?? []) inv += Math.abs(e.amount || 0);
    return `${d.voucherTypeId}|${d.date}|${String(d.number ?? '')
      .trim()
      .toLowerCase()}|${d.partyLedgerId ?? ''}|${round2(dr)}|${round2(inv)}`;
  };
  const matched = new Set<string>();
  const hasTallyId = (v: TallyRecord<'voucher'>) => Boolean(v.data.tally?.guid || v.data.tally?.remoteId);
  if (books) {
    for (const v of books.vouchers) {
      const o = v.data.tally;
      if (o?.guid) vByGuid.set(o.guid, v);
      if (o?.remoteId) vByGuid.set(o.remoteId, v);
      const key = printOf(v.data);
      const list = byPrint.get(key);
      if (list) list.push(v);
      else byPrint.set(key, [v]);
    }
  }
  /** A voucher of the file with a GUID only matches existing vouchers that have none. */
  const byFingerprint = (d: Voucher, withId: boolean): TallyRecord<'voucher'> | undefined =>
    byPrint.get(printOf(d))?.find((v) => !matched.has(v.id) && !(withId && hasTallyId(v)));

  // Into an existing company: vouchers before its books beginning date would post only their
  // balance-sheet side (the P&L starts at booksFrom), so they are left out with a warning.
  let early = 0;
  for (const pv of vouchers) {
    if (books && String(pv.t.date) < books.booksFrom) {
      early++;
      continue;
    }
    const typeName = pv.t.vchType || 'Journal';
    const { id: vtId, base } = vtIdOf(typeName);
    const data = voucherToModel(pv.t, vtId, base, vr, undefined) as Voucher & Record<string, unknown>;
    const prev =
      (pv.origin.guid ? vByGuid.get(pv.origin.guid) : undefined) ??
      (pv.origin.remoteId ? vByGuid.get(pv.origin.remoteId) : undefined) ??
      byFingerprint(data, Boolean(pv.origin.guid || pv.origin.remoteId));
    if (prev) {
      matched.add(prev.id);
      // Keep line ids stable on re-import.
      data.ledgerEntries.forEach((e, i) => {
        const p = prev.data.ledgerEntries[i];
        if (p && p.ledgerId === e.ledgerId) e.id = p.id;
      });
      data.inventoryEntries.forEach((e, i) => {
        const p = prev.data.inventoryEntries[i];
        if (p && p.stockItemId === e.stockItemId) e.id = p.id;
      });
      if (prev.data.createdAt) data.createdAt = prev.data.createdAt;
    } else data.createdAt = now;
    const cleanData = JSON.parse(JSON.stringify(data)) as Voucher;
    finishOrigin(pv.origin, pv.msg, cleanData, undefined, prev?.data.tally);
    const id = prev?.id ?? seededId(pv.order);
    if (prev) {
      if (V.stableStringify(prev.data) === V.stableStringify(cleanData)) {
        unchanged++;
        continue;
      }
      altered++;
    } else created++;
    out.set(id, {
      id,
      companyId,
      kind: 'voucher',
      data: cleanData,
      deleted: false,
      updatedAt: now,
    } as AnyRec);
  }
  if (early && books) {
    warnings.push(
      `${early} voucher(s) dated before the books beginning date (${formatDate(books.booksFrom)}) were not imported.`,
    );
  }

  /* ------------------------------------------------- company tallySource -- */
  const importEntry = {
    stamp,
    from: baseOrder,
    count: env.objects,
    at: now,
    ...(ctx.fileName ? { fileName: ctx.fileName } : {}),
  };
  const newExtras = extras.map((x) => ({
    order: baseOrder + x.order,
    tag: x.tag,
    xml: x.xml,
    ...(x.msg >= 0 && multi.has(x.msg) ? { msg: baseOrder + x.msg } : {}),
  }));
  // Identical elements already kept from an earlier file (e.g. the company info) are not added twice.
  const known = new Set((prevSource?.extras ?? []).map((x) => x.xml));
  for (let i = newExtras.length - 1; i >= 0; i--) if (known.has(newExtras[i]!.xml)) newExtras.splice(i, 1);
  let source: TallySource;
  if (prevSource) {
    source = {
      ...prevSource,
      extras: [...(prevSource.extras ?? []), ...newExtras],
      imports: [...(prevSource.imports ?? []), importEntry],
      nextOrder: baseOrder + env.objects,
    };
  } else {
    source = {
      fileName: ctx.fileName,
      encoding,
      bom,
      newline: env.newline,
      head: env.head,
      tail: env.tail,
      wrapOpen: env.wrapOpen,
      wrapClose: env.wrapClose,
      sep: env.sep,
      innerBefore: env.innerBefore,
      innerBetween: env.innerBetween,
      innerAfter: env.innerAfter,
      indent: env.indent,
      reportName: env.reportName || undefined,
      companyName: env.companyName || cmpName || undefined,
      extras: newExtras,
      imports: [importEntry],
      nextOrder: baseOrder + env.objects,
    };
  }
  if (env.objects > 0 || !prevSource) {
    const cdata: Company = {
      ...company.data,
      tallySource: JSON.parse(JSON.stringify(source)) as TallySource,
    };
    if (!books) {
      const f = cdata.features;
      const has = (k: Kind) =>
        [...out.values()].some((x) => x.kind === k && !(x.data as { reserved?: boolean }).reserved);
      f.inventory = has('stockItem') || f.inventory;
      f.costCentres = has('costCentre');
      f.multiCurrency = has('currency');
      f.batches = vouchers.some((v) => v.t.inventory.some((i) => i.batches.some((b) => b.batch)));
    }
    company = { ...company, data: cdata, updatedAt: now };
    out.set(companyId, company);
    companyChanged = true;
  }
  void companyChanged;

  /* ---------------------------------------------------------- deletions -- */
  if (deletions.length) {
    if (!books)
      warnings.push(
        `${deletions.length} delete instruction(s) in the file were ignored (nothing to delete in a new company).`,
      );
    else {
      for (const d of deletions) {
        let target: AnyRec | undefined;
        if (d.tag === 'VOUCHER') {
          target = (d.guid && vByGuid.get(d.guid)) || (d.remoteId && vByGuid.get(d.remoteId)) || undefined;
          if (!target && d.type && d.number) {
            const vt = idx('voucherType').get(d.type.toLowerCase());
            target = books.vouchers.find(
              (v) =>
                v.data.voucherTypeId === vt?.id &&
                v.data.number === d.number &&
                (!d.date || v.data.date === d.date),
            );
          }
        } else {
          const kind = TAG_TO_KIND[d.tag];
          const hit = kind && d.name ? idx(kind).get(d.name.toLowerCase()) : undefined;
          target = hit ? existing.get(hit.id) : undefined;
          if (target && (target.data as { reserved?: boolean }).reserved) {
            warnings.push(`"${d.name}" is predefined and cannot be deleted.`);
            target = undefined;
          }
        }
        if (target) out.set(target.id, { ...target, deleted: true, updatedAt: now });
        else
          warnings.push(
            `Nothing matched the delete instruction for ${d.tag.toLowerCase()} "${d.name || d.number || d.guid}".`,
          );
      }
    }
  }

  counts.created = created;
  counts.altered = altered;
  counts.unchanged = unchanged;
  counts.autoCreated = autoCreated;

  // Company first, then masters in dependency order, then vouchers.
  const order: Kind[] = ['company', ...MASTER_ORDER, 'voucher'];
  const records = [...out.values()].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  return { companyName: books ? books.company.data.name : companyName, records, counts, warnings };
}

/** Kinds as used in counts (for UIs). */
export const COUNT_LABELS: Record<string, string> = {
  ...KIND_LABEL,
  voucher: 'voucher',
  preserved: 'other Tally object (kept as is)',
  created: 'created',
  altered: 'altered',
  unchanged: 'unchanged',
  autoCreated: 'created because they were missing',
};

export type { Books };
