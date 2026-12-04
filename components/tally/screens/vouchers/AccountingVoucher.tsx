'use client';

/**
 * Accounting Voucher Creation / Alteration for Contra, Payment, Receipt, Journal,
 * Sales, Purchase, Credit Note, Debit Note, Memorandum and Reversing Journal.
 *
 * params (voucher.entry):
 *   voucherId     → alteration (Alt+D delete, Alt+X cancel, Alt+2 duplicate, Alt+A add, Alt+I insert)
 *   duplicateOf   → new voucher copied from that one
 *   insertBefore  → new voucher on that voucher's date, taking its number (automatic numbering renumbers)
 *   date          → voucher date of a new voucher (default: current date)
 *
 * The screen itself lives in ./accounting/Editor.tsx; the pure rules in ./accounting/logic.ts.
 */
import { useState } from 'react';
import type { Books } from '@/lib/tally/engine/books';
import { newId } from '@/lib/tally/ids';
import type { ISODate } from '@/lib/tally/types';
import { useBooks, useTally, type TallyApp } from '../../core/app';
import { rememberedMode, VoucherEditor, type EditorInit } from './accounting/Editor';
import {
  defaultItemLedger,
  defaultMode,
  draftFromVoucher,
  emptyItem,
  emptyLine,
  modesFor,
  withTrailingItem,
  withTrailingLine,
  type VoucherDraft,
} from './accounting/logic';
import type { VoucherParams } from './VoucherRouter';

function mainGodownId(books: Books): string | null {
  for (const g of books.godowns.values()) if (g.data.name === 'Main Location') return g.id;
  return books.godowns.keys().next().value ?? null;
}

function initEditor(
  app: TallyApp,
  books: Books,
  params: VoucherParams,
  voucherTypeId: string,
): EditorInit | string {
  const vt = books.voucherTypes.get(voucherTypeId);
  if (!vt) return 'Voucher type not found.';
  const base = vt.data.base;
  const godown = mainGodownId(books);
  const finish = (d: VoucherDraft): VoucherDraft => ({
    ...d,
    lines: withTrailingLine(d.lines),
    items: withTrailingItem(d.items, godown),
  });

  if (params.voucherId) {
    const existing = books.voucherById.get(params.voucherId);
    if (!existing) return 'This voucher no longer exists.';
    return {
      draft: finish(draftFromVoucher(books, existing.data, base)),
      existing,
      autoNumber: false,
      insertBefore: null,
      popAfterSave: true,
    };
  }

  const automatic = vt.data.numbering === 'automatic';
  if (params.duplicateOf) {
    const src = books.voucherById.get(params.duplicateOf);
    if (!src) return 'The voucher to duplicate no longer exists.';
    const d = draftFromVoucher(books, src.data, base);
    // The copy is a new transaction: no bank reconciliation / cheque no. and no e-Invoice / e-Way Bill of the original.
    const keptDetails = { ...d.details };
    delete keptDetails.eInvoice;
    delete keptDetails.eWayBill;
    const copy: VoucherDraft = {
      ...d,
      number: '',
      isCancelled: false,
      createdAt: undefined,
      createdBy: undefined,
      partyBills: undefined,
      partyBank: d.partyBank ? { transactionType: d.partyBank.transactionType } : undefined,
      details: Object.keys(keptDetails).length ? keptDetails : undefined,
      lines: d.lines.map((l) => ({
        ...l,
        key: newId(),
        billAllocations: undefined,
        bank: l.bank ? { transactionType: l.bank.transactionType } : undefined,
      })),
      items: d.items.map((i) => ({ ...i, key: newId() })),
    };
    return {
      draft: finish(copy),
      existing: null,
      autoNumber: automatic,
      insertBefore: null,
      popAfterSave: true,
    };
  }

  let date: ISODate = params.date ?? app.date;
  let insertBefore = null;
  if (params.insertBefore) {
    insertBefore = books.voucherById.get(params.insertBefore) ?? null;
    // Only a voucher of this same type can be inserted before (it takes that voucher's number).
    if (insertBefore?.data.voucherTypeId !== voucherTypeId) insertBefore = null;
    if (insertBefore) date = insertBefore.data.date;
  }
  if (date < books.booksFrom) date = books.booksFrom;
  const company = books.data;
  const modes = modesFor(base, company.features.inventory);
  const remembered = rememberedMode(voucherTypeId);
  const mode =
    remembered && modes.includes(remembered)
      ? remembered
      : defaultMode(base, {
          singleEntryMode: company.config.singleEntryMode,
          inventory: company.features.inventory,
        });
  const draft: VoucherDraft = {
    voucherTypeId,
    base,
    mode,
    number: insertBefore && automatic ? insertBefore.data.number : '',
    date,
    reference: '',
    referenceDate: null,
    partyId: null,
    itemLedgerId: mode === 'item-invoice' ? defaultItemLedger(books, base, vt.data.defaultLedgerId) : null,
    lines: [emptyLine()],
    items: [emptyItem(godown)],
    narration: '',
    isOptional: vt.data.isOptionalByDefault,
    isPostDated: false,
    isCancelled: false,
  };
  return {
    draft: finish(draft),
    existing: null,
    autoNumber: automatic && !insertBefore,
    insertBefore,
    popAfterSave: Boolean(insertBefore),
  };
}

export function AccountingVoucher({
  params,
  voucherTypeId,
}: {
  params: VoucherParams;
  voucherTypeId: string;
}) {
  const app = useTally();
  const books = useBooks();
  // The draft is built once per screen instance; saving opens a fresh instance.
  const [init] = useState(() => initEditor(app, books, params, voucherTypeId));
  if (typeof init === 'string') return <div className="t-missing">{init}</div>;
  return <VoucherEditor init={init} />;
}
