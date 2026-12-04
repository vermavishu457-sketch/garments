/**
 * buildTallyXml — books → a Tally XML file in the SAME format as the file the
 * company was imported from:
 *   · same envelope (HEADER, REQUESTDESC/STATICVARIABLES, wrappers, whitespace),
 *     encoding and byte-order mark, same element order;
 *   · untouched masters/vouchers are written byte-for-byte from the original;
 *   · altered ones are patched field by field (unknown tags/attributes kept) and
 *     marked ACTION="Alter"; new ones are generated (ACTION="Create");
 *   · deleted originals become ACTION="Delete" (when `opts.store` is given).
 * Companies that were not imported get a TallyPrime "Import Data" envelope.
 */
import type { Books } from '../engine/books';
import type { Kind, TallyOrigin, TallyRecord, TallySource, VoucherBase } from '../types';
import { encodeTallyText, type TallyEncoding } from './encoding';
import { type T, type WriteCtx, patchFields, readNames, writeNames } from './fields';
import { MASTER_ORDER, MASTER_SPECS, genMaster, type MasterKind, type Names } from './masters';
import { defaultLayout, genVoucher, layoutOf, patchVoucher, readVoucher, voucherFromModel } from './vouchers';
import { attr, child, escapeText, gen, parseElement, serialize, setAttr, type XNode } from './xml';
import * as V from './values';

export interface BuildOptions {
  scope: 'masters' | 'vouchers' | 'all';
  encoding?: TallyEncoding;
  /** The store, so deleted originals can be written as ACTION="Delete". */
  store?: { getRow(id: string): { deleted: boolean; kind: Kind; data: unknown } | undefined };
  /** ACTION written on altered originals (default "Alter"; use "Create" for a fresh Tally company). */
  alterAction?: 'Alter' | 'Create';
  /** Only vouchers dated within this range (inclusive). */
  from?: string;
  to?: string;
}

interface OutItem {
  order: number;
  msg?: number;
  xml: string;
  voucher: boolean;
}

const MASTER_SCOPE_EXTRAS_ANY = new Set(['COMPANY']);

type AnyRec = TallyRecord;

function mapOf(books: Books, kind: MasterKind): Map<string, AnyRec> {
  switch (kind) {
    case 'group':
      return books.groups as Map<string, AnyRec>;
    case 'ledger':
      return books.ledgers as Map<string, AnyRec>;
    case 'voucherType':
      return books.voucherTypes as Map<string, AnyRec>;
    case 'unit':
      return books.units as Map<string, AnyRec>;
    case 'godown':
      return books.godowns as Map<string, AnyRec>;
    case 'stockGroup':
      return books.stockGroups as Map<string, AnyRec>;
    case 'stockCategory':
      return books.stockCategories as Map<string, AnyRec>;
    case 'stockItem':
      return books.stockItems as Map<string, AnyRec>;
    case 'costCategory':
      return books.costCategories as Map<string, AnyRec>;
    case 'costCentre':
      return books.costCentres as Map<string, AnyRec>;
    case 'currency':
      return (books.currencies ?? new Map()) as Map<string, AnyRec>;
  }
}

function tname(r: AnyRec | undefined): string {
  if (!r) return '';
  const d = r.data as { name?: string; symbol?: string; tally?: TallyOrigin };
  return d.tally?.name ?? d.name ?? d.symbol ?? '';
}

export function buildNames(books: Books): Names {
  return {
    group: (id) => (id ? tname(books.groups.get(id)) : ''),
    ledger: (id) => (id ? tname(books.ledgers.get(id)) : ''),
    unit: (id) => (id ? (books.units.get(id)?.data.symbol ?? '') : ''),
    unitDecimals: (id) => books.unitDecimals(id),
    godown: (id) => (id ? tname(books.godowns.get(id)) : ''),
    stockGroup: (id) => (id ? tname(books.stockGroups.get(id)) : ''),
    stockCategory: (id) => (id ? tname(books.stockCategories.get(id)) : ''),
    stockItem: (id) => (id ? tname(books.stockItems.get(id)) : ''),
    costCategory: (id) => (id ? tname(books.costCategories.get(id)) : ''),
    costCentre: (id) => (id ? tname(books.costCentres.get(id)) : ''),
    voucherType: (id) => (id ? tname(books.voucherTypes.get(id)) : ''),
    groupNature: (id) => books.natureOf(id),
    costCentreCategory: (id) =>
      tname(books.costCategories.get(books.costCentres.get(id)?.data.categoryId ?? '')) ||
      'Primary Cost Category',
    itemUnitId: (id) => books.stockItems.get(id)?.data.unitId ?? null,
    currency: (id) => books.currencies.get(id)?.data.symbol ?? '',
  };
}

/** Original Tally name of an imported master (the NAME attribute, else NAME.LIST). */
function originalName(xml: string): string {
  const m = /^<[^\s>/]+[^>]*?\sNAME\s*=\s*"([^"]*)"/.exec(xml);
  if (m)
    return (
      V.clean(
        m[1]!
          .replace(/&amp;/g, '&')
          .replace(/&quot;/g, '"')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&apos;/g, "'"),
      ) || m[1]!
    );
  const el = parseElement(xml);
  return el ? readNames(el).name : '';
}

const DEFAULT_SOURCE = (companyName: string, reportName: string): TallySource => {
  const nl = '\r\n';
  return {
    encoding: 'utf-8',
    bom: false,
    newline: nl,
    head:
      `<ENVELOPE>${nl} <HEADER>${nl}  <TALLYREQUEST>Import Data</TALLYREQUEST>${nl} </HEADER>${nl} <BODY>${nl}  <IMPORTDATA>${nl}` +
      `   <REQUESTDESC>${nl}    <REPORTNAME>${escapeText(reportName)}</REPORTNAME>${nl}    <STATICVARIABLES>${nl}` +
      `     <SVCURRENTCOMPANY>${escapeText(companyName)}</SVCURRENTCOMPANY>${nl}    </STATICVARIABLES>${nl}   </REQUESTDESC>${nl}` +
      `   <REQUESTDATA>${nl}    `,
    tail: `${nl}   </REQUESTDATA>${nl}  </IMPORTDATA>${nl} </BODY>${nl}</ENVELOPE>${nl}`,
    wrapOpen: '<TALLYMESSAGE xmlns:UDF="TallyUDF">',
    wrapClose: '</TALLYMESSAGE>',
    sep: `${nl}    `,
    innerBefore: `${nl}     `,
    innerBetween: `${nl}     `,
    innerAfter: `${nl}    `,
    indent: ' ',
    reportName,
    companyName,
    nextOrder: 0,
  };
};

const VOUCHER_REPORT = /voucher|day\s*book|transaction/i;

export function exportTallyXml(
  books: Books,
  opts: BuildOptions,
): { text: string; bytes: Uint8Array; filename: string; mime: string } {
  const company = books.company.data;
  const scope = opts.scope;
  const reportName = scope === 'vouchers' ? 'Vouchers' : 'All Masters';
  const src = company.tallySource ?? DEFAULT_SOURCE(company.name, reportName);
  const imported = Boolean(company.tallySource);
  const ctx: WriteCtx = { nl: src.newline || '\r\n', unit: src.indent || ' ' };
  const wrapped = Boolean(src.wrapOpen);
  const objIndent = (wrapped ? src.innerBefore : src.sep).replace(/^[\s\S]*[\r\n]/, '');
  const alterAction = opts.alterAction ?? 'Alter';
  const nm = buildNames(books);
  const wantMasters = scope !== 'vouchers';
  const wantVouchers = scope !== 'masters';

  /* ------------------------------------------------ renamed masters -- */
  // Records whose Tally name changed: elements that mention the old name must be patched.
  const renamedOld: string[] = [];
  const renamed = new Map<string, string>();
  ctx.renamed = renamed;
  const liveOrders = new Set<number>();
  for (const kind of MASTER_ORDER) {
    for (const r of mapOf(books, kind).values()) {
      const o = (r.data as { tally?: TallyOrigin }).tally;
      if (!o?.xml) continue;
      if (o.order !== undefined) liveOrders.add(o.order);
      const before = originalName(o.xml);
      if (before && before.toLowerCase() !== tname(r).toLowerCase()) {
        renamedOld.push(before);
        renamed.set(`${kind}|${before.trim().toLowerCase()}`, tname(r));
      }
    }
  }
  const renamedNeedles = renamedOld.map((x) => `>${escapeText(x)}<`);
  const mentionsRenamed = (xml: string) =>
    renamedNeedles.length > 0 && (renamedNeedles.length > 200 || renamedNeedles.some((n) => xml.includes(n)));

  const items: OutItem[] = [];
  const newMasters: string[] = [];
  const newVouchers: { date: string; xml: string }[] = [];
  const genXml = (node: Parameters<typeof gen>[0]) => gen(node, objIndent, ctx.unit, ctx.nl);

  /* ---------------------------------------------------------- masters -- */
  for (const kind of MASTER_ORDER) {
    const spec = MASTER_SPECS[kind];
    const recs = [...mapOf(books, kind).values()];
    if (!recs.length) continue;
    const fresh: AnyRec[] = [];
    for (const r of recs) {
      const d = r.data as { tally?: TallyOrigin; reserved?: boolean; special?: string };
      const o = d.tally;
      if (o?.order !== undefined) liveOrders.add(o.order);
      if (!wantMasters) continue;
      if (!o?.xml) {
        if (d.reserved) continue; // Tally has its own predefined masters.
        if (imported && d.special) continue;
        fresh.push(r);
        continue;
      }
      const hashNow = V.dataHash(r.data);
      if (hashNow === o.hash && !mentionsRenamed(o.xml)) {
        items.push({ order: o.order ?? 0, msg: o.msg, xml: o.xml, voucher: false });
        continue;
      }
      const el = parseElement(o.xml);
      if (!el) {
        items.push({ order: o.order ?? 0, msg: o.msg, xml: o.xml, voucher: false });
        continue;
      }
      const oldT = spec.read(el);
      const newT = (spec.fromModel as (d: unknown, n: Names) => T)(r.data, nm);
      const oldAliases = (oldT.aliases as string[]) ?? [];
      const newAlias = ((newT.aliases as string[]) ?? [])[0];
      if (String(newT.name) !== String(oldT.name) || (newAlias ?? '') !== (oldAliases[0] ?? '')) {
        writeNames(el, String(newT.name), newAlias, ctx);
      }
      patchFields(el, spec.fields, oldT, newT, ctx);
      spec.patchExtra?.(el, oldT, newT, ctx);
      if (hashNow !== o.hash) setAttr(el, 'ACTION', alterAction);
      items.push({ order: o.order ?? 0, msg: o.msg, xml: serialize(el), voucher: false });
    }
    // New masters: parents first.
    const depth = (r: AnyRec): number => {
      let n = 0;
      let cur = r;
      const seen = new Set<string>();
      const map = mapOf(books, kind);
      while (cur && !seen.has(cur.id)) {
        seen.add(cur.id);
        const pid = (cur.data as { parentId?: string | null }).parentId;
        const p = pid ? map.get(pid) : undefined;
        if (!p) break;
        n++;
        cur = p;
      }
      return n;
    };
    fresh.sort((a, b) => depth(a) - depth(b) || tname(a).localeCompare(tname(b)));
    for (const r of fresh) {
      const t = (spec.fromModel as (d: unknown, n: Names) => T)(r.data, nm);
      newMasters.push(genXml(genMaster(kind, t, 'Create')));
    }
  }

  /* --------------------------------------------------------- vouchers -- */
  for (const v of books.vouchers) {
    const o = v.data.tally;
    if (o?.order !== undefined) liveOrders.add(o.order);
    if (!wantVouchers) continue;
    if (opts.from && v.data.date < opts.from) continue;
    if (opts.to && v.data.date > opts.to) continue;
    const base = (books.voucherTypes.get(v.data.voucherTypeId)?.data.base ?? 'Journal') as VoucherBase;
    if (!o?.xml) {
      const layout = defaultLayout(v.data, base);
      const t = voucherFromModel(v.data, nm, layout, base);
      newVouchers.push({ date: v.data.date, xml: genXml(genVoucher(t, v.data, 'Create', '', layout)) });
      continue;
    }
    const hashNow = V.dataHash(v.data);
    if (hashNow === o.hash && !mentionsRenamed(o.xml)) {
      items.push({ order: o.order ?? 0, msg: o.msg, xml: o.xml, voucher: true });
      continue;
    }
    const el = parseElement(o.xml);
    if (!el) {
      items.push({ order: o.order ?? 0, msg: o.msg, xml: o.xml, voucher: true });
      continue;
    }
    const oldT = readVoucher(el);
    const layout = layoutOf(oldT, v.data, base);
    const newT = voucherFromModel(v.data, nm, layout, base);
    patchVoucher(el, oldT, newT, ctx);
    if (hashNow !== o.hash && (attr(el, 'REMOTEID') || oldT.guid)) setAttr(el, 'ACTION', alterAction);
    items.push({ order: o.order ?? 0, msg: o.msg, xml: serialize(el), voucher: true });
  }

  /* ----------------------------------------------------------- extras -- */
  // Company info (REMOTECMPINFO) always closes a Tally export; write it once, last.
  const trailing: OutItem[] = [];
  for (const x of src.extras ?? []) {
    liveOrders.add(x.order);
    if (MASTER_SCOPE_EXTRAS_ANY.has(x.tag)) {
      if (!trailing.some((t) => t.xml === x.xml))
        trailing.push({ order: x.order, xml: x.xml, voucher: false });
      continue;
    }
    if (scope === 'vouchers') continue;
    items.push({ order: x.order, msg: x.msg, xml: x.xml, voucher: false });
  }

  /* ---------------------------------------------------------- deletes -- */
  if (opts.store && company.tallySource?.imports) {
    for (const imp of company.tallySource.imports) {
      for (let order = imp.from; order < imp.from + imp.count; order++) {
        if (liveOrders.has(order)) continue;
        const row = opts.store.getRow(V.seededUuid(`${books.companyId}|${imp.stamp}|${order}`));
        if (!row || !row.deleted) continue;
        const o = (row.data as { tally?: TallyOrigin } | undefined)?.tally;
        if (!o?.xml) continue;
        const isVoucher = row.kind === 'voucher';
        if ((isVoucher && !wantVouchers) || (!isVoucher && !wantMasters)) continue;
        const del = deleteElement(o.xml, ctx);
        if (del) items.push({ order, msg: o.msg, xml: del, voucher: isVoucher });
      }
    }
  }

  /* ------------------------------------------------------------ order -- */
  items.sort((a, b) => a.order - b.order);
  const seq: OutItem[] = [];
  let firstVoucher = items.findIndex((x) => x.voucher);
  if (firstVoucher < 0) {
    // Masters-only: new masters go before trailing COMPANY info.
    firstVoucher = items.length;
    while (firstVoucher > 0 && /^<COMPANY[\s>]/i.test(items[firstVoucher - 1]!.xml)) firstVoucher--;
  }
  seq.push(...items.slice(0, firstVoucher));
  for (const xml of newMasters) seq.push({ order: -1, xml, voucher: false });
  let lastVoucher = -1;
  for (let i = items.length - 1; i >= firstVoucher; i--) {
    if (items[i]!.voucher) {
      lastVoucher = i;
      break;
    }
  }
  const restEnd = lastVoucher >= 0 ? lastVoucher + 1 : firstVoucher;
  seq.push(...items.slice(firstVoucher, restEnd));
  newVouchers.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  for (const nv of newVouchers) seq.push({ order: -1, xml: nv.xml, voucher: true });
  seq.push(...items.slice(restEnd));
  seq.push(...trailing);

  /* ------------------------------------------------------------ write -- */
  const units: string[] = [];
  for (let i = 0; i < seq.length; i++) {
    const it = seq[i]!;
    if (!wrapped) {
      units.push(it.xml);
      continue;
    }
    const group = [it.xml];
    while (it.msg !== undefined && i + 1 < seq.length && seq[i + 1]!.msg === it.msg)
      group.push(seq[++i]!.xml);
    units.push(
      src.wrapOpen + src.innerBefore + group.join(src.innerBetween) + src.innerAfter + src.wrapClose,
    );
  }
  let head = src.head;
  if (imported && src.reportName) {
    const isVoucherFile = VOUCHER_REPORT.test(src.reportName);
    if (scope === 'masters' && isVoucherFile) head = replaceReportName(head, 'All Masters');
    if (scope === 'vouchers' && !isVoucherFile) head = replaceReportName(head, 'Vouchers');
  }
  let text = units.length ? head + units.join(src.sep) + src.tail : head + src.tail;

  const encoding: TallyEncoding = opts.encoding ?? src.encoding ?? 'utf-8';
  const bom = encoding === src.encoding ? src.bom : encoding !== 'utf-8';
  if (encoding !== src.encoding) {
    text = text.replace(
      /(<\?xml[^>]*encoding\s*=\s*["'])([^"']+)/i,
      `$1${encoding === 'utf-8' ? 'UTF-8' : 'UTF-16'}`,
    );
  }
  const bytes = encodeTallyText(text, encoding, bom);

  return { text, bytes, filename: fileNameFor(company.name, src, scope, imported), mime: 'application/xml' };
}

function replaceReportName(head: string, name: string): string {
  return head.replace(/(<REPORTNAME>)([\s\S]*?)(<\/REPORTNAME>)/i, `$1${escapeText(name)}$3`);
}

function fileNameFor(
  company: string,
  src: TallySource,
  scope: BuildOptions['scope'],
  imported: boolean,
): string {
  const isVoucherFile = VOUCHER_REPORT.test(src.reportName ?? '');
  if (imported && src.fileName) {
    const compatible = scope === 'all' || (scope === 'vouchers') === isVoucherFile;
    if (compatible) return src.fileName.replace(/^.*[\\/]/, '');
  }
  const safe = company.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Tally';
  return `${safe} - ${scope === 'masters' ? 'Masters' : scope === 'vouchers' ? 'Vouchers' : 'Masters and Vouchers'}.xml`;
}

/** `<VOUCHER … ACTION="Delete">` with just the identifying fields. */
function deleteElement(xml: string, ctx: WriteCtx): string | null {
  const el = parseElement(xml);
  if (!el) return null;
  setAttr(el, 'ACTION', 'Delete');
  const keep = ['DATE', 'GUID', 'VOUCHERTYPENAME', 'VOUCHERNUMBER', 'NAME.LIST', 'LANGUAGENAME.LIST'];
  const kids = keep.map((k) => child(el, k)).filter((x): x is XNode => Boolean(x));
  if (!kids.length)
    return `${el.startTag}${el.closeTag || `</${el.rawName}>`}`.replace(/\/>(<\/[^>]+>)$/, '>$1');
  const first = el.items[0];
  const last = el.items[el.items.length - 1];
  const before = typeof first === 'string' && /^\s+$/.test(first) ? first : ctx.nl + ctx.unit;
  const after = typeof last === 'string' && /^\s+$/.test(last) ? last : ctx.nl;
  return `${el.startTag}${kids.map((k) => before + serialize(k)).join('')}${after}${el.closeTag}`;
}
