'use client';

import { Calculator, Eye, Plus, Send, Trash2, TriangleAlert } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo, useState, useTransition } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { toast } from '@/components/ui/toaster';
import { priceFromTiersAction, saveQuotationAction, sendQuotationAction } from '@/lib/admin/quotes-actions';
import { computeTotals } from '@/lib/pricing/gst';
import { advanceAmount, quoteLineUnitTotal, type QuoteCharge, type QuoteLine } from '@/lib/pricing/tiers';
import type { QuotationInput } from '@/lib/quotes/service';
import { cn, formatINR, round2 } from '@/lib/utils';

/**
 * Quotation editor: price from tiers → adjust lines / charges / terms → save →
 * preview the PDF → send. Totals shown here are a live preview computed with the
 * same GST engine the server uses; the stored totals are computed on save.
 */
type Draft = {
  lines: QuoteLine[];
  charges: QuoteCharge[];
  shipping: string;
  advance: string;
  leadTime: string;
  paymentTerms: string;
  terms: string;
  validUntil: string;
};

export type QuotationEditorProps = {
  quoteId: string;
  initial: QuotationInput;
  /** a quotation has been saved before (enables PDF preview / send without saving again) */
  saved: boolean;
  locked: boolean;
  /** why the quotation cannot be edited (converted, accepted, rejected, expired) */
  lockedReason?: string;
  pdfUrl: string;
  sellerState: string | null;
  buyerState: string | null;
  buyerLabel: string;
  alreadySent: boolean;
};

const cell = 'h-9 px-2 text-sm';
const numeric = `${cell} text-right tabular-nums`;
const toNumber = (value: string | number): number => {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
};

function toDraft(input: QuotationInput): Draft {
  return {
    lines: input.lines,
    charges: input.charges,
    shipping: String(input.shipping_charge),
    advance: String(input.advance_percent),
    leadTime: input.lead_time_days === null ? '' : String(input.lead_time_days),
    paymentTerms: input.payment_terms,
    terms: input.terms,
    validUntil: input.quote_valid_until,
  };
}

function toInput(draft: Draft): QuotationInput {
  return {
    lines: draft.lines.map((line) => ({
      ...line,
      qty: Math.round(toNumber(line.qty)),
      unit_price: toNumber(line.unit_price),
      customization_charge: toNumber(line.customization_charge),
      gst_percent: toNumber(line.gst_percent),
    })),
    charges: draft.charges.map((charge) => ({
      ...charge,
      amount: toNumber(charge.amount),
      gst_percent: toNumber(charge.gst_percent),
    })),
    shipping_charge: toNumber(draft.shipping),
    advance_percent: toNumber(draft.advance),
    lead_time_days: draft.leadTime.trim() === '' ? null : Math.round(toNumber(draft.leadTime)),
    payment_terms: draft.paymentTerms,
    terms: draft.terms,
    quote_valid_until: draft.validUntil,
  };
}

export function QuotationEditor({
  quoteId,
  initial,
  saved,
  locked,
  lockedReason,
  pdfUrl,
  sellerState,
  buyerState,
  buyerLabel,
  alreadySent,
}: QuotationEditorProps) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft>(() => toDraft(initial));
  const [savedSnapshot, setSavedSnapshot] = useState(() =>
    saved ? JSON.stringify(toInput(toDraft(initial))) : '',
  );
  const [busy, setBusy] = useState<'price' | 'save' | 'send' | null>(null);
  const [, startTransition] = useTransition();

  const input = useMemo(() => toInput(draft), [draft]);
  const dirty = JSON.stringify(input) !== savedSnapshot;
  const unpriced = input.lines.filter((line) => line.needs_review || line.unit_price <= 0).length;

  const totals = useMemo(
    () =>
      computeTotals({
        lines: input.lines.map((line, index) => ({
          key: String(index),
          qty: line.qty,
          unitPrice: quoteLineUnitTotal(line),
          gstPercent: line.gst_percent,
        })),
        pricesIncludeGst: false,
        shipping: input.shipping_charge,
        charges: input.charges.map((c) => ({ label: c.label, amount: c.amount, gstPercent: c.gst_percent })),
        sellerState,
        buyerState,
      }),
    [input, sellerState, buyerState],
  );
  const pieces = input.lines.reduce((sum, line) => sum + line.qty, 0);

  const setLine = (index: number, patch: Partial<QuoteLine>, priced = false) =>
    setDraft((d) => ({
      ...d,
      lines: d.lines.map((line, i) =>
        // typing a price is an override of the engine and clears the "needs a price" flag
        i === index
          ? { ...line, ...patch, ...(priced ? { overridden: true, needs_review: false } : {}) }
          : line,
      ),
    }));
  const setCharge = (index: number, patch: Partial<QuoteCharge>) =>
    setDraft((d) => ({ ...d, charges: d.charges.map((c, i) => (i === index ? { ...c, ...patch } : c)) }));

  function run(kind: 'price' | 'save' | 'send', work: () => Promise<void>) {
    if (busy) return;
    setBusy(kind);
    startTransition(async () => {
      try {
        await work();
      } catch {
        toast.error('Something went wrong. Please try again.');
      } finally {
        setBusy(null);
      }
    });
  }

  async function save(): Promise<boolean> {
    const result = await saveQuotationAction(quoteId, input);
    if (!result.ok) {
      toast.error(result.error);
      return false;
    }
    setSavedSnapshot(JSON.stringify(input));
    if (result.message) toast.success(result.message);
    router.refresh();
    return true;
  }

  const priceFromTiers = () => {
    if (
      draft.lines.length > 0 &&
      !window.confirm('Replace the current lines and charges with prices from the tier tables?')
    )
      return;
    run('price', async () => {
      const result = await priceFromTiersAction(quoteId);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setDraft((d) => ({ ...d, lines: result.data.lines, charges: result.data.charges }));
      if (result.message) toast.success(result.message);
    });
  };

  const send = () => {
    if (
      !window.confirm(
        `${alreadySent ? 'Send the revised quotation' : 'Send this quotation'} of ${formatINR(totals.total)} to ${buyerLabel}?`,
      )
    )
      return;
    run('send', async () => {
      if (dirty && !(await save())) return;
      const result = await sendQuotationAction(quoteId);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(result.message ?? 'Quotation sent.');
      router.refresh();
    });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={priceFromTiers}
          loading={busy === 'price'}
          disabled={locked}
        >
          <Calculator aria-hidden="true" />
          Price from tiers
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={locked}
          onClick={() =>
            setDraft((d) => ({
              ...d,
              lines: [
                ...d.lines,
                {
                  product_id: null,
                  description: '',
                  hsn_code: null,
                  qty: 1,
                  unit_price: 0,
                  customization_charge: 0,
                  gst_percent: d.lines[0]?.gst_percent ?? 5,
                  overridden: true,
                },
              ],
            }))
          }
        >
          <Plus aria-hidden="true" />
          Add line
        </Button>
        {unpriced > 0 ? (
          <Badge variant="warning">
            <TriangleAlert className="size-3.5" aria-hidden="true" />
            {unpriced} line{unpriced === 1 ? '' : 's'} to price
          </Badge>
        ) : null}
      </div>

      <fieldset disabled={locked} className="space-y-5">
        {/* ---- lines ---- */}
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full min-w-[52rem] text-sm">
            <caption className="sr-only">Quotation lines</caption>
            <thead className="border-b border-border bg-foreground/[0.03] text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              <tr>
                <th scope="col" className="px-2 py-2">
                  Description
                </th>
                <th scope="col" className="w-24 px-2 py-2">
                  HSN
                </th>
                <th scope="col" className="w-24 px-2 py-2 text-right">
                  Qty
                </th>
                <th scope="col" className="w-28 px-2 py-2 text-right">
                  Price / pc
                </th>
                <th scope="col" className="w-28 px-2 py-2 text-right">
                  Custom / pc
                </th>
                <th scope="col" className="w-20 px-2 py-2 text-right">
                  GST %
                </th>
                <th scope="col" className="w-28 px-2 py-2 text-right">
                  Taxable
                </th>
                <th scope="col" className="w-10 px-2 py-2">
                  <span className="sr-only">Remove</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {draft.lines.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-3 py-8 text-center text-muted-foreground">
                    No lines yet. Press “Price from tiers” to price the buyer&apos;s request, or add lines by
                    hand.
                  </td>
                </tr>
              ) : null}
              {draft.lines.map((line, index) => {
                const flagged = Boolean(line.needs_review) || toNumber(line.unit_price) <= 0;
                const n = index + 1;
                return (
                  <tr
                    key={index}
                    className={cn('border-b border-border last:border-0', flagged && 'bg-amber-50')}
                  >
                    <td className="p-1.5">
                      <Input
                        className={cell}
                        value={line.description}
                        aria-label={`Line ${n} description`}
                        onChange={(e) => setLine(index, { description: e.target.value })}
                      />
                      {flagged ? (
                        <p className="mt-1 px-1 text-xs font-medium text-amber-900">
                          {line.needs_review
                            ? 'Needs a manual price: below MOQ, or no tier price for this quantity.'
                            : 'Enter a price.'}
                        </p>
                      ) : line.overridden ? (
                        <p className="mt-1 px-1 text-xs text-muted-foreground">Price set by hand</p>
                      ) : null}
                    </td>
                    <td className="p-1.5 align-top">
                      <Input
                        className={cell}
                        value={line.hsn_code ?? ''}
                        aria-label={`Line ${n} HSN code`}
                        onChange={(e) => setLine(index, { hsn_code: e.target.value || null })}
                      />
                    </td>
                    <td className="p-1.5 align-top">
                      <Input
                        className={numeric}
                        type="number"
                        min={1}
                        step={1}
                        value={line.qty}
                        aria-label={`Line ${n} quantity`}
                        onChange={(e) => setLine(index, { qty: toNumber(e.target.value) })}
                      />
                    </td>
                    <td className="p-1.5 align-top">
                      <Input
                        className={numeric}
                        type="number"
                        min={0}
                        step="0.01"
                        value={line.unit_price}
                        aria-label={`Line ${n} price per piece, excluding GST`}
                        onChange={(e) => setLine(index, { unit_price: toNumber(e.target.value) }, true)}
                      />
                    </td>
                    <td className="p-1.5 align-top">
                      <Input
                        className={numeric}
                        type="number"
                        min={0}
                        step="0.01"
                        value={line.customization_charge}
                        aria-label={`Line ${n} customization charge per piece`}
                        onChange={(e) => setLine(index, { customization_charge: toNumber(e.target.value) })}
                      />
                    </td>
                    <td className="p-1.5 align-top">
                      <Input
                        className={numeric}
                        type="number"
                        min={0}
                        max={28}
                        step="0.5"
                        value={line.gst_percent}
                        aria-label={`Line ${n} GST percent`}
                        onChange={(e) => setLine(index, { gst_percent: toNumber(e.target.value) })}
                      />
                    </td>
                    <td className="px-2 py-3 text-right align-top font-medium tabular-nums">
                      {formatINR(round2(toNumber(line.qty) * quoteLineUnitTotal(input.lines[index]!)), {
                        paise: true,
                      })}
                    </td>
                    <td className="p-1.5 align-top">
                      <button
                        type="button"
                        aria-label={`Remove line ${n}`}
                        onClick={() =>
                          setDraft((d) => ({ ...d, lines: d.lines.filter((_, i) => i !== index) }))
                        }
                        className="grid size-9 place-items-center rounded-md text-muted-foreground hover:bg-foreground/5 hover:text-destructive"
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* ---- extra charges ---- */}
        <div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Extra charges (screen setup, digitising, sampling …)
            </h3>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() =>
                setDraft((d) => ({
                  ...d,
                  charges: [...d.charges, { label: '', amount: 0, gst_percent: 18 }],
                }))
              }
            >
              <Plus aria-hidden="true" />
              Add charge
            </Button>
          </div>
          {draft.charges.length === 0 ? (
            <p className="text-sm text-muted-foreground">None.</p>
          ) : (
            <ul className="space-y-2">
              {draft.charges.map((charge, index) => (
                <li key={index} className="grid grid-cols-[1fr_7rem_5rem_2.25rem] items-center gap-2">
                  <Input
                    className={cell}
                    value={charge.label}
                    placeholder="Charge name"
                    aria-label={`Charge ${index + 1} name`}
                    onChange={(e) => setCharge(index, { label: e.target.value })}
                  />
                  <Input
                    className={numeric}
                    type="number"
                    min={0}
                    step="0.01"
                    value={charge.amount}
                    aria-label={`Charge ${index + 1} amount, excluding GST`}
                    onChange={(e) => setCharge(index, { amount: toNumber(e.target.value) })}
                  />
                  <Input
                    className={numeric}
                    type="number"
                    min={0}
                    max={28}
                    step="0.5"
                    value={charge.gst_percent}
                    aria-label={`Charge ${index + 1} GST percent`}
                    onChange={(e) => setCharge(index, { gst_percent: toNumber(e.target.value) })}
                  />
                  <button
                    type="button"
                    aria-label={`Remove charge ${index + 1}`}
                    onClick={() =>
                      setDraft((d) => ({ ...d, charges: d.charges.filter((_, i) => i !== index) }))
                    }
                    className="grid size-9 place-items-center rounded-md text-muted-foreground hover:bg-foreground/5 hover:text-destructive"
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* ---- terms + totals ---- */}
        <div className="grid gap-5 lg:grid-cols-[1fr_20rem]">
          <div className="grid content-start gap-3 sm:grid-cols-2">
            <LabelledInput
              label="Freight (₹, excl. GST)"
              type="number"
              min={0}
              step="0.01"
              value={draft.shipping}
              onChange={(v) => setDraft((d) => ({ ...d, shipping: v }))}
            />
            <LabelledInput
              label="Advance (%)"
              type="number"
              min={0}
              max={100}
              step="1"
              value={draft.advance}
              onChange={(v) => setDraft((d) => ({ ...d, advance: v }))}
            />
            <LabelledInput
              label="Lead time (days after advance)"
              type="number"
              min={0}
              step="1"
              value={draft.leadTime}
              onChange={(v) => setDraft((d) => ({ ...d, leadTime: v }))}
            />
            <LabelledInput
              label="Valid until"
              type="date"
              value={draft.validUntil}
              onChange={(v) => setDraft((d) => ({ ...d, validUntil: v }))}
            />
            <label className="space-y-1 sm:col-span-2">
              <span className="block text-xs font-semibold">Payment terms</span>
              <Textarea
                className="min-h-[60px]"
                value={draft.paymentTerms}
                onChange={(e) => setDraft((d) => ({ ...d, paymentTerms: e.target.value }))}
              />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className="block text-xs font-semibold">Terms &amp; conditions (printed on the PDF)</span>
              <Textarea
                className="min-h-[96px]"
                value={draft.terms}
                onChange={(e) => setDraft((d) => ({ ...d, terms: e.target.value }))}
              />
            </label>
          </div>

          <div className="h-fit rounded-lg border border-border bg-foreground/[0.03] p-4" aria-live="polite">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Totals preview
            </h3>
            <dl className="mt-3 grid grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 text-sm">
              <dt className="text-muted-foreground">Pieces</dt>
              <dd className="text-right tabular-nums">{pieces.toLocaleString('en-IN')}</dd>
              <dt className="text-muted-foreground">Goods + charges</dt>
              <dd className="text-right tabular-nums">{formatINR(totals.subtotal, { paise: true })}</dd>
              <dt className="text-muted-foreground">Freight</dt>
              <dd className="text-right tabular-nums">{formatINR(totals.shippingCharge, { paise: true })}</dd>
              {totals.isInterState ? (
                <>
                  <dt className="text-muted-foreground">IGST</dt>
                  <dd className="text-right tabular-nums">{formatINR(totals.igst, { paise: true })}</dd>
                </>
              ) : (
                <>
                  <dt className="text-muted-foreground">CGST</dt>
                  <dd className="text-right tabular-nums">{formatINR(totals.cgst, { paise: true })}</dd>
                  <dt className="text-muted-foreground">SGST</dt>
                  <dd className="text-right tabular-nums">{formatINR(totals.sgst, { paise: true })}</dd>
                </>
              )}
              <dt className="border-t border-border pt-2 font-semibold">Total incl. GST</dt>
              <dd className="border-t border-border pt-2 text-right font-semibold tabular-nums">
                {formatINR(totals.total, { paise: true })}
              </dd>
              <dt className="text-muted-foreground">Advance ({input.advance_percent}%)</dt>
              <dd className="text-right tabular-nums">
                {formatINR(advanceAmount(totals.total, input.advance_percent))}
              </dd>
            </dl>
            <p className="mt-3 text-xs text-muted-foreground">
              {buyerState
                ? `Place of supply: ${buyerState}${sellerState ? '' : ' — set your own state in Settings to split GST correctly'}.`
                : 'Buyer state unknown: GST is shown as CGST + SGST until the delivery address is known.'}{' '}
              Final totals are computed on save.
            </p>
          </div>
        </div>
      </fieldset>

      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
        <Button
          type="button"
          size="sm"
          onClick={() => run('save', async () => void (await save()))}
          loading={busy === 'save'}
          disabled={locked || !dirty}
        >
          {dirty ? 'Save quotation' : 'Saved'}
        </Button>
        {savedSnapshot && !dirty ? (
          <Button asChild variant="outline" size="sm">
            <a href={pdfUrl} target="_blank" rel="noopener">
              <Eye aria-hidden="true" />
              Preview PDF
            </a>
          </Button>
        ) : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled
            title="Save the quotation to preview the PDF"
          >
            <Eye aria-hidden="true" />
            Preview PDF
          </Button>
        )}
        <Button
          type="button"
          variant="brand"
          size="sm"
          onClick={send}
          loading={busy === 'send'}
          disabled={locked || input.lines.length === 0 || unpriced > 0}
        >
          <Send aria-hidden="true" />
          {alreadySent ? 'Send revised quotation' : 'Send to buyer'}
        </Button>
        {locked ? (
          <span className="text-xs text-muted-foreground">
            Locked: {lockedReason ?? 'this quotation can no longer be edited.'}
          </span>
        ) : dirty ? (
          <span className="text-xs text-muted-foreground">Unsaved changes</span>
        ) : null}
      </div>
    </div>
  );
}

function LabelledInput({
  label,
  value,
  onChange,
  ...props
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  return (
    <label className="space-y-1">
      <span className="block text-xs font-semibold">{label}</span>
      <Input className="h-10" value={value} onChange={(e) => onChange(e.target.value)} {...props} />
    </label>
  );
}
