'use client';

/**
 * Voucher printing: a print preview (modal) of
 *   · a GST Tax Invoice for Sales / Purchase / Credit Note / Debit Note, or
 *   · a voucher slip for everything else (Payment / Receipt in TallyPrime's
 *     "Account / Through / On Account of" style; Dr/Cr table for the rest).
 * "Print" (P, Ctrl+P or Enter) calls window.print(); the print CSS prints only
 * the document. Esc or ✕ closes.
 */
import { useRef, type ReactNode } from 'react';
import { GST_STATE_CODES } from '@/lib/tally/defaults';
import type { Books } from '@/lib/tally/engine/books';
import { hsnOf, isGstLedger, isIntraState, stateFromGstin, taxSummary } from '@/lib/tally/engine/gst';
import { amountInWords, formatAmount, formatDate, formatQty, round2 } from '@/lib/tally/format';
import type { LedgerEntry, TallyRecord, VoucherBase } from '@/lib/tally/types';
import { PRIORITY, useKeys } from '../../../core/keys';
import { BILL_TYPE_LABEL } from './BillAllocation';
import { TRANSACTION_TYPE_LABEL } from './BankAllocation';
import { defaultParty } from './PartyDetails';

type V = TallyRecord<'voucher'>;

const INVOICE_BASES: ReadonlySet<VoucherBase> = new Set<VoucherBase>([
  'Sales',
  'Purchase',
  'Credit Note',
  'Debit Note',
]);

export function isInvoiceBase(base: VoucherBase): boolean {
  return INVOICE_BASES.has(base);
}

/** GST state code ("27") of a state name. */
export function stateCodeOf(state: string | undefined | null): string {
  if (!state) return '';
  const s = state.trim().toLowerCase();
  for (const [code, name] of Object.entries(GST_STATE_CODES)) if (name.toLowerCase() === s) return code;
  return '';
}

const lines = (text: string | undefined | null) =>
  (text ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
const amt = (n: number) => formatAmount(n);

/* ------------------------------------------------------------- preview */

export function PrintPreview({ books, voucher, onClose }: { books: Books; voucher: V; onClose: () => void }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const base = books.baseOf(voucher);
  const doPrint = () => window.print();
  // export-tools: S / Save as PDF downloads the document as a PDF (direct, no print box).
  const savePdf = () => {
    void import('../../export-tools/voucherPdf').then(async ({ vouchersPdf, voucherPdfName }) => {
      const { saveBytes } = await import('../../export-tools/render');
      saveBytes(await vouchersPdf(books, [voucher]), voucherPdfName(books, voucher), 'application/pdf');
    });
  };
  // export-tools: Ctrl+M / Ctrl+Alt+W share the PDF (Web Share, else download + mail / WhatsApp).
  const sharePdf = (channel: 'email' | 'whatsapp') => {
    void import('../../export-tools/voucherPdf').then(({ shareVoucherPdf }) =>
      shareVoucherPdf(books, voucher, channel),
    );
  };

  useKeys(
    (k) => {
      const el = scrollRef.current;
      switch (k.combo) {
        case 'Esc':
        case 'Ctrl+Q':
          onClose();
          return true;
        case 'Ctrl+P':
        case 'Alt+P':
        case 'Enter':
        case 'p':
        case 'P':
          doPrint();
          return true;
        case 's':
        case 'S':
          savePdf();
          return true;
        case 'Ctrl+M':
          sharePdf('email');
          return true;
        case 'Ctrl+Alt+W':
          sharePdf('whatsapp');
          return true;
        case 'Up':
          el?.scrollBy({ top: -60 });
          return true;
        case 'Down':
          el?.scrollBy({ top: 60 });
          return true;
        case 'PageUp':
          el?.scrollBy({ top: -(el.clientHeight - 60) });
          return true;
        case 'PageDown':
          el?.scrollBy({ top: el.clientHeight - 60 });
          return true;
        case 'Home':
        case 'Ctrl+Home':
          el?.scrollTo({ top: 0 });
          return true;
        case 'End':
        case 'Ctrl+End':
          el?.scrollTo({ top: el.scrollHeight });
          return true;
      }
      return true; // the preview owns the keyboard
    },
    { modal: true, priority: PRIORITY.dialog },
  );

  return (
    <div
      className="t-print-layer"
      role="dialog"
      aria-modal="true"
      aria-label="Print Preview"
      data-testid="t-print-preview"
    >
      <div className="t-print-toolbar">
        <span className="t-print-title">
          Print Preview — {books.voucherTypeName(voucher)} No. {voucher.data.number}
        </span>
        <span className="t-print-actions">
          <button type="button" className="t-x-bar-btn" onClick={doPrint} data-testid="t-print-go">
            <span className="t-x-bar-key">P:</span> Print
          </button>
          <button type="button" className="t-x-bar-btn" onClick={savePdf} data-testid="t-print-save-pdf">
            <span className="t-x-bar-key">S:</span> Save as PDF
          </button>
          <button type="button" className="t-x-bar-btn" onClick={onClose}>
            <span className="t-x-bar-key">Esc:</span> Close
          </button>
          <button
            type="button"
            className="t-close-x"
            onClick={onClose}
            aria-label="Close (Esc)"
            title="Close (Esc)"
            data-testid="t-close-x"
          >
            ✕
          </button>
        </span>
      </div>
      <div className="t-print-scroll" ref={scrollRef}>
        <div className="t-print-doc" data-testid="t-print-doc">
          {isInvoiceBase(base) ? (
            <InvoiceDoc books={books} voucher={voucher} base={base} />
          ) : (
            <VoucherDoc books={books} voucher={voucher} base={base} />
          )}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------- invoice */

interface InvoiceLine {
  sl?: number;
  name: string;
  description?: string;
  hsn?: string;
  qty?: string;
  rate?: string;
  per?: string;
  disc?: string;
  amount: number;
  /** Tax / charge / round-off lines (printed right-aligned, bold italic). */
  extra?: boolean;
}

function partyEntryOf(books: Books, v: V, base: VoucherBase): LedgerEntry | undefined {
  const entries = v.data.ledgerEntries;
  if (v.data.partyLedgerId) {
    const e = entries.find((x) => x.ledgerId === v.data.partyLedgerId);
    if (e) return e;
  }
  const wantDr = base === 'Sales' || base === 'Debit Note';
  return entries
    .filter(
      (e) =>
        (wantDr ? e.amount > 0 : e.amount < 0) &&
        !books.isRevenueGroup(books.ledgers.get(e.ledgerId)?.data.groupId),
    )
    .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))[0];
}

/** Invoice lines, totals and tax summary (pure; exported for tests). */
export function buildInvoice(books: Books, v: V, base: VoucherBase) {
  const d = v.data;
  const partyEntry = partyEntryOf(books, v, base);
  const partySign = partyEntry
    ? Math.sign(partyEntry.amount) || 1
    : base === 'Sales' || base === 'Debit Note'
      ? 1
      : -1;
  const shown = (e: LedgerEntry) => round2(-e.amount * partySign);
  const others = d.ledgerEntries.filter((e) => e !== partyEntry && e.amount);
  const taxish = (e: LedgerEntry) => {
    const l = books.ledgers.get(e.ledgerId)?.data;
    return Boolean(
      isGstLedger(books, e.ledgerId) ||
      e.isAutoTax ||
      books.ledgerUnder(e.ledgerId, 'Duties & Taxes') ||
      l?.ledgerKind === 'round-off' ||
      l?.ledgerKind === 'discount',
    );
  };

  const items: InvoiceLine[] = [];
  const extras: InvoiceLine[] = [];
  let qtyTotal = 0;
  const units = new Set<string>();
  let maxDecimals = 0;

  if (d.inventoryEntries.length) {
    d.inventoryEntries.forEach((e, i) => {
      const item = books.stockItems.get(e.stockItemId);
      const unitId = e.perUnitId ?? item?.data.unitId ?? null;
      const unit = books.unitSymbol(unitId);
      const decimals = books.unitDecimals(unitId);
      maxDecimals = Math.max(maxDecimals, decimals);
      units.add(unit);
      qtyTotal += e.billedQty ?? e.qty;
      items.push({
        sl: i + 1,
        name: item?.data.name ?? '',
        description:
          [e.description, e.batch ? `Batch: ${e.batch}` : ''].filter(Boolean).join(' · ') || undefined,
        hsn: hsnOf(books, { stockItemId: e.stockItemId, ledgerId: e.ledgerId, amount: e.amount }),
        qty: formatQty(e.billedQty ?? e.qty, unit, decimals),
        rate: e.rate ? amt(e.rate) : '',
        per: unit,
        disc: e.discountPct ? `${e.discountPct} %` : '',
        amount: round2(e.amount),
      });
    });
    const itemLedgers = new Set(
      d.inventoryEntries.map((e) => e.ledgerId).filter((x): x is string => Boolean(x)),
    );
    for (const e of others) {
      const l = books.ledgers.get(e.ledgerId)?.data;
      const isItemLedger = itemLedgers.size
        ? itemLedgers.has(e.ledgerId)
        : Boolean(l?.inventoryAffected) ||
          books.ledgerUnder(e.ledgerId, 'Sales Accounts') ||
          books.ledgerUnder(e.ledgerId, 'Purchase Accounts');
      if (isItemLedger && !taxish(e)) continue;
      extras.push(extraLine(books, e, shown(e)));
    }
  } else {
    let sl = 0;
    for (const e of others) {
      if (taxish(e)) {
        extras.push(extraLine(books, e, shown(e)));
        continue;
      }
      const l = books.ledgers.get(e.ledgerId)?.data;
      items.push({
        sl: ++sl,
        name: l?.name ?? '',
        description: e.narration,
        hsn: l?.hsn ?? '',
        amount: shown(e),
      });
    }
  }

  const sum = round2([...items, ...extras].reduce((s, x) => s + x.amount, 0));
  const total = partyEntry ? round2(Math.abs(partyEntry.amount)) : sum;
  const party = defaultParty(books, d);
  const placeOfSupply = party.placeOfSupply || party.state || '';
  const summary = books.data.features.gst
    ? taxSummary(books, d.inventoryEntries, d.ledgerEntries, placeOfSupply)
    : [];
  const taxTotal = round2(summary.reduce((s, r) => s + r.cgst + r.sgst + r.igst, 0));
  return {
    partyEntry,
    party,
    placeOfSupply,
    intra: isIntraState(books, placeOfSupply),
    items,
    extras,
    total,
    qtyTotal: units.size === 1 && qtyTotal ? formatQty(qtyTotal, [...units][0], maxDecimals) : '',
    summary: taxTotal ? summary : [],
    taxTotal,
  };
}

function extraLine(books: Books, e: LedgerEntry, amount: number): InvoiceLine {
  const l = books.ledgers.get(e.ledgerId)?.data;
  const rate = e.rate ?? (l?.taxRate || undefined);
  return { name: l?.name ?? '', rate: rate ? `${rate} %` : '', amount, extra: true };
}

function InvoiceDoc({ books, voucher, base }: { books: Books; voucher: V; base: VoucherBase }) {
  const c = books.data;
  const d = voucher.data;
  const inv = buildInvoice(books, voucher, base);
  const p = inv.party;
  const sales = base === 'Sales' || base === 'Credit Note';
  const title =
    base === 'Sales'
      ? c.gstRegistrationType === 'composition'
        ? 'Bill of Supply'
        : 'Tax Invoice'
      : base === 'Purchase'
        ? 'Purchase Invoice'
        : base;
  const noLabel = base === 'Sales' ? 'Invoice No.' : base === 'Purchase' ? 'Voucher No.' : `${base} No.`;
  const companyState = c.state || stateFromGstin(c.gstin) || '';
  const ds = d.dispatch ?? {};
  const showDisc = inv.items.some((x) => x.disc);
  const showQty = d.inventoryEntries.length > 0;
  const currency = c.currencyFormal || 'INR';
  const symbol = c.currencySymbol || '₹';

  const partyBlock = (heading: string, name?: string, address?: string, gstin?: string, state?: string) => (
    <div className="t-pd-block">
      <div className="t-pd-cap">{heading}</div>
      <div className="t-pd-strong">{name}</div>
      {lines(address).map((l, i) => (
        <div key={i}>{l}</div>
      ))}
      {gstin ? <div>GSTIN/UIN : {gstin}</div> : null}
      {state ? (
        <div>
          State Name : {state}
          {stateCodeOf(state) ? `, Code : ${stateCodeOf(state)}` : ''}
        </div>
      ) : null}
      {heading.startsWith('Buyer') && inv.placeOfSupply && inv.placeOfSupply !== state ? (
        <div>Place of Supply : {inv.placeOfSupply}</div>
      ) : null}
    </div>
  );

  const cell = (label: string, value?: string, wide = false) => (
    <div className={`t-pd-cell ${wide ? 'is-wide' : ''}`}>
      <div className="t-pd-cap">{label}</div>
      <div className="t-pd-strong">{value || ''}</div>
    </div>
  );

  return (
    <div className="t-pd-invoice">
      <div className="t-pd-doc-title">
        <span>{title}</span>
        <span className="t-pd-copy">(ORIGINAL FOR RECIPIENT)</span>
      </div>
      {d.eInvoice?.irn ? (
        <div className="t-pd-irn">
          IRN : {d.eInvoice.irn}
          {d.eInvoice.ackNo ? `   Ack No. : ${d.eInvoice.ackNo}` : ''}
          {d.eInvoice.ackDate ? `   Ack Date : ${formatDate(d.eInvoice.ackDate)}` : ''}
          {d.eInvoice.cancelled ? '   (IRN Cancelled)' : ''}
        </div>
      ) : null}
      <div className="t-pd-box t-pd-head">
        <div className="t-pd-left">
          <div className="t-pd-block">
            <div className="t-pd-company">{c.mailingName || c.name}</div>
            {lines(c.address).map((l, i) => (
              <div key={i}>{l}</div>
            ))}
            {c.pincode ? <div>{[companyState, c.pincode].filter(Boolean).join(' - ')}</div> : null}
            {c.gstin ? <div>GSTIN/UIN : {c.gstin}</div> : null}
            {companyState ? (
              <div>
                State Name : {companyState}
                {stateCodeOf(companyState) ? `, Code : ${stateCodeOf(companyState)}` : ''}
              </div>
            ) : null}
            {c.phone || c.mobile ? (
              <div>Contact : {[c.phone, c.mobile].filter(Boolean).join(', ')}</div>
            ) : null}
            {c.email ? <div>E-Mail : {c.email}</div> : null}
          </div>
          {sales ? (
            <>
              {partyBlock(
                'Consignee (Ship to)',
                p.consigneeName || p.name,
                p.consigneeAddress ?? p.address,
                p.consigneeGstin ?? p.gstin,
                p.consigneeState || p.state,
              )}
              {partyBlock('Buyer (Bill to)', p.name, p.address, p.gstin, p.state)}
            </>
          ) : (
            <>
              {partyBlock('Supplier (Bill from)', p.name, p.address, p.gstin, p.state)}
              {p.consigneeName && p.consigneeName !== p.name
                ? partyBlock(
                    'Consignee (Ship to)',
                    p.consigneeName,
                    p.consigneeAddress,
                    p.consigneeGstin,
                    p.consigneeState,
                  )
                : null}
            </>
          )}
        </div>
        <div className="t-pd-right">
          {cell(noLabel, d.number)}
          {cell('Dated', formatDate(d.date))}
          {cell('Delivery Note', ds.deliveryNoteNos)}
          {cell('Mode/Terms of Payment', ds.modeOfPayment)}
          {cell(
            base === 'Credit Note' || base === 'Debit Note'
              ? 'Original Invoice No. & Date'
              : 'Reference No. & Date.',
            [d.reference, formatDate(d.referenceDate)].filter(Boolean).join(' dt. '),
          )}
          {cell('Other References', ds.otherReferences)}
          {cell(sales ? "Buyer's Order No." : 'Order No.', ds.orderNos)}
          {cell('Dated', '')}
          {cell('Dispatch Doc No.', ds.dispatchDocNo)}
          {cell('Delivery Note Date', '')}
          {cell('Dispatched through', ds.dispatchedThrough)}
          {cell('Destination', ds.destination)}
          {cell('Bill of Lading/LR-RR No.', ds.billOfLading)}
          {cell('Motor Vehicle No.', ds.vehicleNo || d.eWayBill?.vehicleNo)}
          {d.eWayBill?.number
            ? cell(
                'e-Way Bill No.',
                `${d.eWayBill.number}${d.eWayBill.date ? ` dt. ${formatDate(d.eWayBill.date)}` : ''}`,
                true,
              )
            : null}
          {cell('Terms of Delivery', ds.termsOfDelivery, true)}
        </div>
      </div>

      <table className="t-pd-table t-pd-items">
        <thead>
          <tr>
            <th className="t-pd-sl">Sl No.</th>
            <th>{showQty ? 'Description of Goods' : 'Particulars'}</th>
            <th>HSN/SAC</th>
            {showQty ? <th className="t-num">Quantity</th> : null}
            <th className="t-num">Rate</th>
            {showQty ? <th>per</th> : null}
            {showDisc ? <th className="t-num">Disc. %</th> : null}
            <th className="t-num">Amount</th>
          </tr>
        </thead>
        <tbody>
          {inv.items.map((x, i) => (
            <tr key={`i${i}`}>
              <td className="t-pd-sl">{x.sl}</td>
              <td>
                <b>{x.name}</b>
                {x.description ? <div className="t-pd-desc">{x.description}</div> : null}
              </td>
              <td>{x.hsn}</td>
              {showQty ? (
                <td className="t-num">
                  <b>{x.qty}</b>
                </td>
              ) : null}
              <td className="t-num">{x.rate}</td>
              {showQty ? <td>{x.per}</td> : null}
              {showDisc ? <td className="t-num">{x.disc}</td> : null}
              <td className="t-num">
                <b>{amt(x.amount)}</b>
              </td>
            </tr>
          ))}
          {inv.extras.length ? (
            <tr className="t-pd-subtotal">
              <td />
              <td />
              <td />
              {showQty ? <td /> : null}
              <td />
              {showQty ? <td /> : null}
              {showDisc ? <td /> : null}
              <td className="t-num">{amt(round2(inv.items.reduce((s, x) => s + x.amount, 0)))}</td>
            </tr>
          ) : null}
          {inv.extras.map((x, i) => (
            <tr key={`x${i}`} className="t-pd-extra">
              <td />
              <td className="t-num">
                <b>
                  <i>{x.name}</i>
                </b>
              </td>
              <td />
              {showQty ? <td /> : null}
              <td className="t-num">{x.rate}</td>
              {showQty ? <td /> : null}
              {showDisc ? <td /> : null}
              <td className="t-num">
                <b>{amt(x.amount)}</b>
              </td>
            </tr>
          ))}
          <tr className="t-pd-filler">
            <td />
            <td />
            <td />
            {showQty ? <td /> : null}
            <td />
            {showQty ? <td /> : null}
            {showDisc ? <td /> : null}
            <td />
          </tr>
        </tbody>
        <tfoot>
          <tr>
            <td />
            <td className="t-num">Total</td>
            <td />
            {showQty ? (
              <td className="t-num">
                <b>{inv.qtyTotal}</b>
              </td>
            ) : null}
            <td />
            {showQty ? <td /> : null}
            {showDisc ? <td /> : null}
            <td className="t-num" data-testid="t-print-total">
              <b>
                {symbol} {amt(inv.total)}
              </b>
            </td>
          </tr>
        </tfoot>
      </table>

      <div className="t-pd-box t-pd-words">
        <div className="t-pd-row-between">
          <span>Amount Chargeable (in words)</span>
          <i>E. &amp; O.E</i>
        </div>
        <div className="t-pd-strong" data-testid="t-print-words">
          {amountInWords(inv.total, currency)}
        </div>
      </div>

      {inv.summary.length ? (
        <table className="t-pd-table t-pd-tax">
          <thead>
            <tr>
              <th rowSpan={2}>HSN/SAC</th>
              <th rowSpan={2} className="t-num">
                Taxable Value
              </th>
              {inv.intra ? (
                <>
                  <th colSpan={2}>Central Tax</th>
                  <th colSpan={2}>State/UT Tax</th>
                </>
              ) : (
                <th colSpan={2}>Integrated Tax</th>
              )}
              <th rowSpan={2} className="t-num">
                Total Tax Amount
              </th>
            </tr>
            <tr>
              <th className="t-num">Rate</th>
              <th className="t-num">Amount</th>
              {inv.intra ? (
                <>
                  <th className="t-num">Rate</th>
                  <th className="t-num">Amount</th>
                </>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {inv.summary.map((r, i) => (
              <tr key={i}>
                <td>{r.hsn}</td>
                <td className="t-num">{amt(r.taxable)}</td>
                {inv.intra ? (
                  <>
                    <td className="t-num">{r.rate / 2}%</td>
                    <td className="t-num">{amt(r.cgst)}</td>
                    <td className="t-num">{r.rate / 2}%</td>
                    <td className="t-num">{amt(r.sgst)}</td>
                  </>
                ) : (
                  <>
                    <td className="t-num">{r.rate}%</td>
                    <td className="t-num">{amt(r.igst)}</td>
                  </>
                )}
                <td className="t-num">{amt(round2(r.cgst + r.sgst + r.igst))}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td className="t-num">
                <b>Total</b>
              </td>
              <td className="t-num">
                <b>{amt(round2(inv.summary.reduce((s, r) => s + r.taxable, 0)))}</b>
              </td>
              {inv.intra ? (
                <>
                  <td />
                  <td className="t-num">
                    <b>{amt(round2(inv.summary.reduce((s, r) => s + r.cgst, 0)))}</b>
                  </td>
                  <td />
                  <td className="t-num">
                    <b>{amt(round2(inv.summary.reduce((s, r) => s + r.sgst, 0)))}</b>
                  </td>
                </>
              ) : (
                <>
                  <td />
                  <td className="t-num">
                    <b>{amt(round2(inv.summary.reduce((s, r) => s + r.igst, 0)))}</b>
                  </td>
                </>
              )}
              <td className="t-num">
                <b>{amt(inv.taxTotal)}</b>
              </td>
            </tr>
          </tfoot>
        </table>
      ) : null}

      <div className="t-pd-box t-pd-foot">
        {inv.taxTotal ? (
          <div>
            Tax Amount (in words) : <b>{amountInWords(inv.taxTotal, currency)}</b>
          </div>
        ) : null}
        {d.narration ? (
          <div className="t-pd-remarks">
            Remarks : <span>{d.narration}</span>
          </div>
        ) : null}
        {c.pan ? (
          <div>
            Company&apos;s PAN : <b>{c.pan}</b>
          </div>
        ) : null}
        <div className="t-pd-sign">
          <div className="t-pd-decl">
            <u>Declaration</u>
            <div>
              We declare that this invoice shows the actual price of the goods described and that all
              particulars are true and correct.
            </div>
          </div>
          <div className="t-pd-auth">
            <div className="t-pd-strong">for {c.mailingName || c.name}</div>
            <div className="t-pd-auth-line">Authorised Signatory</div>
          </div>
        </div>
      </div>
      <div className="t-pd-note">This is a Computer Generated Invoice</div>
    </div>
  );
}

/* ---------------------------------------------------------- voucher slip */

function allocationLines(books: Books, e: LedgerEntry): ReactNode[] {
  const out: ReactNode[] = [];
  for (const [i, a] of (e.billAllocations ?? []).entries()) {
    out.push(
      <div key={`b${i}`} className="t-pd-alloc">
        {BILL_TYPE_LABEL[a.type]} {a.name} <span className="t-pd-alloc-amt">{amt(Math.abs(a.amount))}</span>
      </div>,
    );
  }
  for (const [i, a] of (e.costAllocations ?? []).entries()) {
    out.push(
      <div key={`c${i}`} className="t-pd-alloc">
        {books.costCentres.get(a.costCentreId)?.data.name ?? ''}{' '}
        <span className="t-pd-alloc-amt">{amt(Math.abs(a.amount))}</span>
      </div>,
    );
  }
  if (e.instrumentNo || e.transactionType) {
    out.push(
      <div key="bank" className="t-pd-alloc">
        {e.transactionType ? TRANSACTION_TYPE_LABEL[e.transactionType] : ''}
        {e.instrumentNo ? ` No. ${e.instrumentNo}` : ''}
        {e.instrumentDate ? ` dated ${formatDate(e.instrumentDate)}` : ''}
      </div>,
    );
  }
  if (e.narration)
    out.push(
      <div key="n" className="t-pd-alloc">
        <i>{e.narration}</i>
      </div>,
    );
  return out;
}

function VoucherDoc({ books, voucher, base }: { books: Books; voucher: V; base: VoucherBase }) {
  const c = books.data;
  const d = voucher.data;
  const name = (id: string) => books.ledgers.get(id)?.data.name ?? '';
  const currency = c.currencyFormal || 'INR';
  const symbol = c.currencySymbol || '₹';
  const totals = books.voucherTotals(voucher);
  const total = books.voucherAmount(voucher);
  const slip = base === 'Payment' || base === 'Receipt';
  const typeName = books.voucherTypeName(voucher) || base;
  const party = d.partyLedgerId ? name(d.partyLedgerId) : '';

  const header = (
    <div className="t-pd-vhead">
      <div className="t-pd-company">{c.mailingName || c.name}</div>
      {lines(c.address).map((l, i) => (
        <div key={i}>{l}</div>
      ))}
      {c.gstin ? <div>GSTIN/UIN : {c.gstin}</div> : null}
      <div className="t-pd-vtitle">{/voucher$/i.test(typeName) ? typeName : `${typeName} Voucher`}</div>
      <div className="t-pd-row-between">
        <span>
          No. : <b>{d.number}</b>
        </span>
        <span>
          Dated : <b>{formatDate(d.date)}</b>
        </span>
      </div>
    </div>
  );

  if (slip) {
    // Payment: Account = debit lines, Through = credit lines. Receipt: the reverse.
    const accountSide = base === 'Payment' ? 1 : -1;
    const account = d.ledgerEntries.filter((e) => Math.sign(e.amount) === accountSide);
    const through = d.ledgerEntries.filter((e) => Math.sign(e.amount) === -accountSide);
    return (
      <div className="t-pd-voucher">
        {header}
        <table className="t-pd-table t-pd-slip">
          <thead>
            <tr>
              <th>Particulars</th>
              <th className="t-num t-pd-amtcol">Amount</th>
            </tr>
          </thead>
          <tbody>
            {account.map((e, i) => (
              <tr key={e.id}>
                <td>
                  {i === 0 ? <div className="t-pd-cap">Account :</div> : null}
                  <div className="t-pd-acc">
                    <b>{name(e.ledgerId)}</b>
                    {allocationLines(books, e)}
                  </div>
                </td>
                <td className="t-num t-pd-amtcol">
                  {i === 0 ? <div className="t-pd-cap">&nbsp;</div> : null}
                  <div className="t-pd-acc">
                    <b>{amt(Math.abs(e.amount))}</b>
                  </div>
                </td>
              </tr>
            ))}
            <tr>
              <td>
                <div className="t-pd-cap">Through :</div>
                {through.map((e) => (
                  <div key={e.id} className="t-pd-acc">
                    <b>{name(e.ledgerId)}</b>
                    {allocationLines(books, e)}
                  </div>
                ))}
                {d.narration ? (
                  <>
                    <div className="t-pd-cap">On Account of :</div>
                    <div className="t-pd-narr">{d.narration}</div>
                  </>
                ) : null}
                <div className="t-pd-cap">Amount (in words) :</div>
                <div className="t-pd-strong" data-testid="t-print-words">
                  {amountInWords(total, currency)}
                </div>
              </td>
              <td className="t-pd-amtcol" />
            </tr>
          </tbody>
          <tfoot>
            <tr>
              <td />
              <td className="t-num t-pd-amtcol" data-testid="t-print-total">
                <b>
                  {symbol} {amt(total)}
                </b>
              </td>
            </tr>
          </tfoot>
        </table>
        <div className="t-pd-sign t-pd-vsign">
          <div>{base === 'Payment' ? "Receiver's Signature :" : ''}</div>
          <div className="t-pd-auth-line">Authorised Signatory</div>
        </div>
      </div>
    );
  }

  const inventory = d.inventoryEntries;
  return (
    <div className="t-pd-voucher">
      {header}
      {party ? (
        <div className="t-pd-party-line">
          Party : <b>{party}</b>
        </div>
      ) : null}
      {d.ledgerEntries.length ? (
        <table className="t-pd-table t-pd-slip">
          <thead>
            <tr>
              <th>Particulars</th>
              <th className="t-num t-pd-amtcol">Debit</th>
              <th className="t-num t-pd-amtcol">Credit</th>
            </tr>
          </thead>
          <tbody>
            {d.ledgerEntries.map((e) => (
              <tr key={e.id}>
                <td>
                  <span className="t-pd-drcr">{e.amount >= 0 ? 'Dr' : 'Cr'}</span> <b>{name(e.ledgerId)}</b>
                  {allocationLines(books, e)}
                </td>
                <td className="t-num t-pd-amtcol">{e.amount > 0 ? <b>{amt(e.amount)}</b> : null}</td>
                <td className="t-num t-pd-amtcol">{e.amount < 0 ? <b>{amt(-e.amount)}</b> : null}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td />
              <td className="t-num t-pd-amtcol" data-testid="t-print-total">
                <b>
                  {symbol} {amt(totals.debit)}
                </b>
              </td>
              <td className="t-num t-pd-amtcol">
                <b>
                  {symbol} {amt(totals.credit)}
                </b>
              </td>
            </tr>
          </tfoot>
        </table>
      ) : null}
      {inventory.length ? (
        <table className="t-pd-table t-pd-stock">
          <thead>
            <tr>
              <th>Name of Item</th>
              {base === 'Stock Journal' || base === 'Manufacturing Journal' ? <th>Type</th> : null}
              <th>Godown</th>
              <th className="t-num">Quantity</th>
              <th className="t-num">Rate</th>
              <th>per</th>
              <th className="t-num">Amount</th>
            </tr>
          </thead>
          <tbody>
            {inventory.map((e) => {
              const item = books.stockItems.get(e.stockItemId);
              const unitId = e.perUnitId ?? item?.data.unitId ?? null;
              const unit = books.unitSymbol(unitId);
              return (
                <tr key={e.id}>
                  <td>
                    <b>{item?.data.name ?? ''}</b>
                    {e.description ? <div className="t-pd-desc">{e.description}</div> : null}
                  </td>
                  {base === 'Stock Journal' || base === 'Manufacturing Journal' ? (
                    <td>{e.inward ? 'Destination (Production)' : 'Source (Consumption)'}</td>
                  ) : null}
                  <td>{e.godownId ? (books.godowns.get(e.godownId)?.data.name ?? '') : ''}</td>
                  <td className="t-num">
                    <b>{formatQty(e.qty, unit, books.unitDecimals(unitId))}</b>
                  </td>
                  <td className="t-num">{e.rate ? amt(e.rate) : ''}</td>
                  <td>{unit}</td>
                  <td className="t-num">
                    <b>{e.amount ? amt(e.amount) : ''}</b>
                  </td>
                </tr>
              );
            })}
          </tbody>
          {!d.ledgerEntries.length ? (
            <tfoot>
              <tr>
                <td
                  colSpan={base === 'Stock Journal' || base === 'Manufacturing Journal' ? 6 : 5}
                  className="t-num"
                >
                  Total
                </td>
                <td className="t-num" data-testid="t-print-total">
                  <b>
                    {symbol} {amt(round2(inventory.reduce((s, e) => s + (e.amount || 0), 0)))}
                  </b>
                </td>
              </tr>
            </tfoot>
          ) : null}
        </table>
      ) : null}
      {d.narration ? (
        <div className="t-pd-narr-block">
          <span className="t-pd-cap">Narration :</span> {d.narration}
        </div>
      ) : null}
      {total ? (
        <div className="t-pd-narr-block">
          <span className="t-pd-cap">Amount (in words) :</span> <b>{amountInWords(total, currency)}</b>
        </div>
      ) : null}
      <div className="t-pd-sign t-pd-vsign">
        <div>{party ? "Receiver's Signature :" : ''}</div>
        <div className="t-pd-auth-line">Authorised Signatory</div>
      </div>
    </div>
  );
}
