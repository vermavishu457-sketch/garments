/**
 * Statutory payments and adjustments — one shared registry.
 *
 * TallyPrime fills a Payment voucher with the pending liability of a tax
 * (Ctrl+F Autofill → "Stat Payment": GST, TDS, TCS, PF, ESI, PT, Income Tax) and
 * a Journal with a statutory adjustment (Alt+J "Stat Adjustment": GST set-off,
 * TDS deduction / reversal …). Each tax area registers a provider here; the voucher
 * screens only talk to this registry, so areas never edit each other's code.
 *
 *   registerStatTax(provider)   called once from the area's index.ts (module load)
 *   statTaxes()                 providers in registration order (for the Tax Type list)
 *   statTax(id)                 one provider
 *
 * Providers return plain ledger lines (positive = Dr, negative = Cr, like the rest of
 * the engine); the voucher screen turns them into entries. Areas may extend these
 * interfaces additively (optional members only).
 */
import type { Books } from './books';

export interface StatOption {
  value: string;
  label: string;
}

/** One line the autofill puts on the voucher. */
export interface StatLine {
  ledgerId: string;
  /** Positive = Dr, negative = Cr (rupees, 2 dp). */
  amount: number;
  /** Shown next to the line / in the details sub-screen. */
  note?: string;
  /** Provider data saved on the voucher (e.g. section, period, challan link). */
  meta?: Record<string, unknown>;
}

export interface StatContext {
  books: Books;
  companyId: string;
  /** Voucher date (ISO). */
  date: string;
  /** Period the payment / adjustment is for (ISO), chosen in the dialog. */
  from: string;
  to: string;
  /** The sub-choice picked in the dialog (section, head, …), if the provider has any. */
  option?: string;
  /** The voucher being altered: its own lines do not count as already paid / adjusted. (gst-filing) */
  voucherId?: string;
}

export interface StatTaxProvider {
  /** 'GST' | 'TDS' | 'TCS' | 'PF' | 'ESI' | 'PT' | 'Income Tax' … */
  id: string;
  label: string;
  /** Sub-choices for the dialog (e.g. TDS sections); omit when there are none. */
  options?(books: Books, companyId: string): StatOption[];
  /** Caption of the options field in the dialog (default "Type of Payment"). (gst-filing) */
  optionsLabel?: string;
  /** false → the options are for payments only (not asked in Stat Adjustment). Default true. (gst-filing) */
  adjustmentOptions?: boolean;
  /** Pending liability lines for a Payment voucher (Stat Payment). */
  pendingPayment?(ctx: StatContext): StatLine[];
  /** Kinds of Stat Adjustment this tax offers in a Journal (Alt+J), e.g. 'Set off', 'Reversal'. */
  adjustments?(books: Books, companyId: string): StatOption[];
  /** Lines for one adjustment kind. */
  adjustmentLines?(ctx: StatContext & { adjustment: string }): StatLine[];
  /** Challan / reference fields the payment asks for (BSR code, CIN, TRRN …). */
  challanFields?: { key: string; label: string; type?: 'text' | 'date' }[];
}

const providers = new Map<string, StatTaxProvider>();

export function registerStatTax(provider: StatTaxProvider): void {
  providers.set(provider.id, provider);
}

export function statTaxes(): StatTaxProvider[] {
  return [...providers.values()];
}

export function statTax(id: string): StatTaxProvider | undefined {
  return providers.get(id);
}
