/**
 * Voucher / invoice PDFs: the content of the print preview
 * (vouchers/extras/PrintVoucher.tsx) mapped onto the PDF writer's documents —
 * tax invoice for Sales / Purchase / Credit Note / Debit Note (GSTIN, HSN
 * summary, amount in words, company bank details, signatory, IRN + QR), the
 * voucher slip for everything else.
 */
import type { Books } from '@/lib/tally/engine/books';
import { stateFromGstin } from '@/lib/tally/engine/gst';
import type { InvoicePrint, PrintDoc, VoucherLinePrint, VoucherPrint } from '@/lib/tally/export/pdf';
import { amountInWords, formatAmount, formatDate, formatQty, round2 } from '@/lib/tally/format';
import type { LedgerEntry, TallyRecord, VoucherBase } from '@/lib/tally/types';
import { TRANSACTION_TYPE_LABEL } from '../vouchers/extras/BankAllocation';
import { BILL_TYPE_LABEL } from '../vouchers/extras/BillAllocation';
import { buildInvoice, isInvoiceBase, stateCodeOf } from '../vouchers/extras/PrintVoucher';
import { shareFile, type ShareChannel } from '../utilities/files';

type V = TallyRecord<'voucher'>;

const amt = (n: number) => formatAmount(n);
const linesOf = (text: string | undefined | null) =>
  (text ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

function companyLines(books: Books): { name: string; gstin?: string; lines: string[] } {
  const c = books.data;
  const state = c.state || stateFromGstin(c.gstin) || '';
  const lines = [...linesOf(c.address)];
  if (c.pincode) lines.push([state, c.pincode].filter(Boolean).join(' - '));
  if (c.gstin) lines.push(`GSTIN/UIN : ${c.gstin}`);
  if (state) lines.push(`State Name : ${state}${stateCodeOf(state) ? `, Code : ${stateCodeOf(state)}` : ''}`);
  if (c.phone || c.mobile) lines.push(`Contact : ${[c.phone, c.mobile].filter(Boolean).join(', ')}`);
  if (c.email) lines.push(`E-Mail : ${c.email}`);
  return { name: c.mailingName || c.name, gstin: c.gstin || undefined, lines };
}

/** The company's bank account printed on invoices: the first bank ledger with an account number. */
export function companyBank(books: Books): InvoicePrint['bank'] {
  for (const l of books.ledgers.values()) {
    const b = l.data.bank;
    if (!b?.accountNo || !books.ledgerUnder(l.id, 'Bank Accounts')) continue;
    return {
      holder: b.accountHolder || undefined,
      name: b.bankName || l.data.name,
      accountNo: b.accountNo,
      branchIfsc: [b.branch, b.ifsc].filter(Boolean).join(' & ') || undefined,
    };
  }
  return undefined;
}

function invoiceDoc(books: Books, v: V, base: VoucherBase): InvoicePrint {
  const c = books.data;
  const d = v.data;
  const inv = buildInvoice(books, v, base);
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
  const ds = d.dispatch ?? {};
  const party = (heading: string, name?: string, address?: string, gstin?: string, state?: string) => ({
    heading,
    name,
    address,
    gstin,
    state,
    stateCode: stateCodeOf(state),
    placeOfSupply:
      heading.startsWith('Buyer') && inv.placeOfSupply && inv.placeOfSupply !== state
        ? inv.placeOfSupply
        : undefined,
  });
  const parties = sales
    ? [
        party(
          'Consignee (Ship to)',
          p.consigneeName || p.name,
          p.consigneeAddress ?? p.address,
          p.consigneeGstin ?? p.gstin,
          p.consigneeState || p.state,
        ),
        party('Buyer (Bill to)', p.name, p.address, p.gstin, p.state),
      ]
    : [
        party('Supplier (Bill from)', p.name, p.address, p.gstin, p.state),
        ...(p.consigneeName && p.consigneeName !== p.name
          ? [
              party(
                'Consignee (Ship to)',
                p.consigneeName,
                p.consigneeAddress,
                p.consigneeGstin,
                p.consigneeState,
              ),
            ]
          : []),
      ];
  const cells: [string, string, boolean?][] = [
    [noLabel, d.number],
    ['Dated', formatDate(d.date)],
    ['Delivery Note', ds.deliveryNoteNos ?? ''],
    ['Mode/Terms of Payment', ds.modeOfPayment ?? ''],
    [
      base === 'Credit Note' || base === 'Debit Note'
        ? 'Original Invoice No. & Date'
        : 'Reference No. & Date.',
      [d.reference, formatDate(d.referenceDate)].filter(Boolean).join(' dt. '),
    ],
    ['Other References', ds.otherReferences ?? ''],
    [sales ? "Buyer's Order No." : 'Order No.', ds.orderNos ?? ''],
    ['Dispatch Doc No.', ds.dispatchDocNo ?? ''],
    ['Dispatched through', ds.dispatchedThrough ?? ''],
    ['Destination', ds.destination ?? ''],
    ['Bill of Lading/LR-RR No.', ds.billOfLading ?? ''],
    ['Motor Vehicle No.', ds.vehicleNo || d.eWayBill?.vehicleNo || ''],
    ...(d.eWayBill?.number
      ? [
          [
            'e-Way Bill No.',
            `${d.eWayBill.number}${d.eWayBill.date ? ` dt. ${formatDate(d.eWayBill.date)}` : ''}`,
            true,
          ] as [string, string, boolean],
        ]
      : []),
    ['Terms of Delivery', ds.termsOfDelivery ?? '', true],
  ];
  const currency = c.currencyFormal || 'INR';
  const sum = (f: (r: (typeof inv.summary)[number]) => number) =>
    round2(inv.summary.reduce((s, r) => s + f(r), 0));
  const irn = d.eInvoice?.irn
    ? {
        irn: d.eInvoice.irn,
        ackNo: d.eInvoice.ackNo,
        ackDate: d.eInvoice.ackDate ? formatDate(d.eInvoice.ackDate) : undefined,
        cancelled: d.eInvoice.cancelled,
        qr: JSON.stringify({
          SellerGstin: c.gstin || undefined,
          BuyerGstin: p.gstin || undefined,
          DocNo: d.number,
          DocTyp: base === 'Credit Note' ? 'CRN' : base === 'Debit Note' ? 'DBN' : 'INV',
          DocDt: formatDate(d.date),
          TotInvVal: inv.total,
          ItemCnt: inv.items.length,
          Irn: d.eInvoice.irn,
          IrnDt: d.eInvoice.ackDate,
        }),
      }
    : undefined;
  const showDisc = inv.items.some((x) => x.disc);
  return {
    kind: 'invoice',
    title,
    copy: '(ORIGINAL FOR RECIPIENT)',
    company: companyLines(books),
    irn,
    parties,
    cells,
    showQty: d.inventoryEntries.length > 0,
    showDisc,
    items: [
      ...inv.items.map((x) => ({ ...x, amount: amt(x.amount) })),
      ...inv.extras.map((x) => ({ ...x, amount: amt(x.amount), extra: true })),
    ],
    subtotal: inv.extras.length ? amt(round2(inv.items.reduce((s, x) => s + x.amount, 0))) : undefined,
    qtyTotal: inv.qtyTotal || undefined,
    total: amt(inv.total),
    currencySymbol: c.currencySymbol || '₹',
    amountInWords: amountInWords(inv.total, currency),
    intra: inv.intra,
    taxRows: inv.summary.map((r) => ({
      hsn: r.hsn,
      taxable: amt(r.taxable),
      heads: inv.intra
        ? [
            [`${r.rate / 2}%`, amt(r.cgst)],
            [`${r.rate / 2}%`, amt(r.sgst)],
          ]
        : [[`${r.rate}%`, amt(r.igst)]],
      total: amt(round2(r.cgst + r.sgst + r.igst)),
    })),
    taxTotals: inv.summary.length
      ? {
          hsn: '',
          taxable: amt(sum((r) => r.taxable)),
          heads: inv.intra
            ? [
                ['', amt(sum((r) => r.cgst))],
                ['', amt(sum((r) => r.sgst))],
              ]
            : [['', amt(sum((r) => r.igst))]],
          total: amt(inv.taxTotal),
        }
      : undefined,
    taxInWords: inv.taxTotal ? amountInWords(inv.taxTotal, currency) : undefined,
    remarks: d.narration || undefined,
    pan: c.pan || undefined,
    bank: sales ? companyBank(books) : undefined,
    declaration:
      'We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.',
    signatoryFor: c.mailingName || c.name,
    footer: 'This is a Computer Generated Invoice',
  };
}

function details(books: Books, e: LedgerEntry): string[] {
  const out: string[] = [];
  for (const a of e.billAllocations ?? [])
    out.push(`${BILL_TYPE_LABEL[a.type]} ${a.name}   ${amt(Math.abs(a.amount))}`);
  for (const a of e.costAllocations ?? [])
    out.push(`${books.costCentres.get(a.costCentreId)?.data.name ?? ''}   ${amt(Math.abs(a.amount))}`);
  if (e.instrumentNo || e.transactionType)
    out.push(
      `${e.transactionType ? TRANSACTION_TYPE_LABEL[e.transactionType] : ''}${e.instrumentNo ? ` No. ${e.instrumentNo}` : ''}${e.instrumentDate ? ` dated ${formatDate(e.instrumentDate)}` : ''}`.trim(),
    );
  if (e.narration) out.push(e.narration);
  return out;
}

function voucherDoc(books: Books, v: V, base: VoucherBase): VoucherPrint {
  const c = books.data;
  const d = v.data;
  const name = (id: string) => books.ledgers.get(id)?.data.name ?? '';
  const totals = books.voucherTotals(v);
  const total = books.voucherAmount(v);
  const slip = base === 'Payment' || base === 'Receipt';
  const typeName = books.voucherTypeName(v) || base;
  const party = d.partyLedgerId ? name(d.partyLedgerId) : '';
  const accountSide = base === 'Payment' ? 1 : -1;
  const line = (e: LedgerEntry, withSide: boolean): VoucherLinePrint => ({
    side: withSide ? (e.amount >= 0 ? 'Dr' : 'Cr') : '',
    name: name(e.ledgerId),
    details: details(books, e),
    debit: e.amount > 0 ? amt(e.amount) : undefined,
    credit: e.amount < 0 ? amt(-e.amount) : undefined,
    amount: amt(Math.abs(e.amount)),
  });
  return {
    kind: 'voucher',
    title: /voucher$/i.test(typeName) ? typeName : `${typeName} Voucher`,
    company: companyLines(books),
    number: d.number,
    date: formatDate(d.date),
    party: slip ? undefined : party || undefined,
    slip,
    account: slip
      ? d.ledgerEntries.filter((e) => Math.sign(e.amount) === accountSide).map((e) => line(e, false))
      : [],
    through: slip
      ? d.ledgerEntries
          .filter((e) => Math.sign(e.amount) === -accountSide)
          .map((e) => ({ ...line(e, false), amount: undefined }))
      : [],
    lines: slip ? [] : d.ledgerEntries.map((e) => line(e, true)),
    stock: d.inventoryEntries.map((e) => {
      const item = books.stockItems.get(e.stockItemId);
      const unitId = e.perUnitId ?? item?.data.unitId ?? null;
      const unit = books.unitSymbol(unitId);
      return {
        name: item?.data.name ?? '',
        godown: e.godownId ? (books.godowns.get(e.godownId)?.data.name ?? '') : '',
        qty: formatQty(e.qty, unit, books.unitDecimals(unitId)),
        rate: e.rate ? amt(e.rate) : '',
        per: unit,
        amount: e.amount ? amt(e.amount) : '',
      };
    }),
    totalDebit: amt(totals.debit),
    totalCredit: amt(totals.credit),
    total: amt(
      slip
        ? total
        : d.ledgerEntries.length
          ? totals.debit
          : round2(d.inventoryEntries.reduce((s, e) => s + (e.amount || 0), 0)),
    ),
    currencySymbol: c.currencySymbol || '₹',
    narration: d.narration || undefined,
    amountInWords: total ? amountInWords(total, c.currencyFormal || 'INR') : undefined,
    receiverLabel: base === 'Payment' || (!slip && party) ? "Receiver's Signature :" : undefined,
  };
}

/** The printable document of a voucher (invoice layout for Sales / Purchase / Credit / Debit Notes). */
export function voucherPrintDoc(books: Books, voucher: V): PrintDoc {
  const base = books.baseOf(voucher);
  return isInvoiceBase(base) ? invoiceDoc(books, voucher, base) : voucherDoc(books, voucher, base);
}

/** PDF of one or many vouchers. */
export async function vouchersPdf(books: Books, vouchers: V[], title?: string): Promise<Uint8Array> {
  const { vouchersToPdf } = await import('@/lib/tally/export/pdf');
  return vouchersToPdf(
    vouchers.map((v) => voucherPrintDoc(books, v)),
    { author: books.data.mailingName || books.data.name, title },
  );
}

/** "Sales-S-12-2026-04-01.pdf". */
export function voucherPdfName(books: Books, v: V): string {
  const type = books.voucherTypeName(v) || books.baseOf(v);
  return `${type}-${v.data.number || 'voucher'}-${v.data.date}`
    .replace(/[\\/:*?"<>|\s]+/g, '-')
    .replace(/-+/g, '-')
    .concat('.pdf');
}

/** E-mail / WhatsApp a voucher's PDF (Web Share with the file; else download + mail draft / WhatsApp). */
export async function shareVoucherPdf(
  books: Books,
  v: V,
  channel: ShareChannel,
): Promise<'shared' | 'cancelled' | 'fallback'> {
  const data = await vouchersPdf(books, [v]);
  const type = books.voucherTypeName(v) || books.baseOf(v);
  const company = books.data.mailingName || books.data.name;
  return shareFile(
    {
      data: new Blob([data as BlobPart], { type: 'application/pdf' }),
      filename: voucherPdfName(books, v),
      mime: 'application/pdf',
    },
    {
      title: `${type} No. ${v.data.number} — ${company}`,
      body: `${type} No. ${v.data.number} dated ${formatDate(v.data.date)} for ${amt(books.voucherAmount(v))}.`,
    },
    channel,
  );
}
