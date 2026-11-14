import { Download, FileText, MessageSquare } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { Section } from '@/components/account/ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/misc';
import { getSiteSettings } from '@/lib/data/settings';
import { Link } from '@/lib/i18n/navigation';
import type { Locale } from '@/lib/i18n/routing';
import { advanceAmount, quoteLineUnitTotal } from '@/lib/pricing/tiers';
import type { Quote, loadQuoteExtras } from '@/lib/quotes/access';
import {
  daysUntil,
  hasCustomization,
  parseQuoteCharges,
  parseQuoteItems,
  parseQuoteLines,
  type QuoteItem,
} from '@/lib/quotes/schema';
import { quotationTotals } from '@/lib/quotes/totals';
import { cn, formatDate, formatINR, round2 } from '@/lib/utils';
import type { AddressDefaults, SavedAddress } from './AddressFields';
import { AcceptQuoteDialog, QuoteMessageForm, RejectQuoteDialog, type QuoteRef } from './QuoteActions';
import { SampleCard } from './SampleCard';
import { SampleRequestDialog } from './SampleForms';
import { QUOTE_STATUS_VARIANT, effectiveQuoteStatus } from './status';

type Extras = Awaited<ReturnType<typeof loadQuoteExtras>>;

/** Size-colour quantities of one requested product as a small table. */
function Matrix({
  item,
  labels,
}: {
  item: QuoteItem;
  labels: { color: string; total: string; any: string; qty: string };
}) {
  const colors = [...new Set(item.matrix.map((cell) => cell.color))];
  const sizes = [...new Set(item.matrix.map((cell) => cell.size))];
  const qty = (color: string, size: string) =>
    item.matrix
      .filter((cell) => cell.color === color && cell.size === size)
      .reduce((sum, cell) => sum + cell.qty, 0);
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[18rem] border-collapse text-sm">
        <thead>
          <tr className="border-b border-border text-xs text-muted-foreground">
            <th scope="col" className="py-2 pr-3 text-left font-semibold">
              {labels.color}
            </th>
            {sizes.map((size) => (
              <th key={size} scope="col" className="px-2 py-2 text-right font-semibold">
                {size || labels.qty}
              </th>
            ))}
            <th scope="col" className="py-2 pl-3 text-right font-semibold">
              {labels.total}
            </th>
          </tr>
        </thead>
        <tbody>
          {colors.map((color) => (
            <tr key={color} className="border-b border-border last:border-0">
              <th scope="row" className="py-2 pr-3 text-left font-medium">
                {color || labels.any}
              </th>
              {sizes.map((size) => (
                <td key={size} className="px-2 py-2 text-right tabular-nums">
                  {qty(color, size) || '–'}
                </td>
              ))}
              <td className="py-2 pl-3 text-right font-semibold tabular-nums">
                {sizes.reduce((sum, size) => sum + qty(color, size), 0)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * The buyer's view of one quote: status, the seller's quotation (prices, GST,
 * shipping, lead time, terms, validity), accept / negotiate / reject, samples and
 * the original request. Used by /account/quotes/[id] (owner) and /quote/[token]
 * (guest link) — the caller has already authorised the viewer.
 */
export async function QuoteDetail({
  quote,
  extras,
  locale,
  quoteRef,
  signedIn,
  loginHref,
  pdfHref,
  saved,
  addressDefaults,
}: {
  quote: Quote;
  extras: Extras;
  locale: Locale;
  quoteRef: QuoteRef;
  signedIn: boolean;
  /** where a guest signs in before accepting */
  loginHref: string;
  pdfHref: string | null;
  saved: SavedAddress[];
  addressDefaults: AddressDefaults;
}) {
  const [t, settings] = await Promise.all([getTranslations('b2b'), getSiteSettings()]);
  const status = effectiveQuoteStatus(quote);
  const items = parseQuoteItems(quote.items);
  const lines = parseQuoteLines(quote.lines);
  const charges = parseQuoteCharges(quote.charges).filter((c) => Number(c.amount) > 0);
  // The buyer sees prices only once the quotation has been sent (drafts stay internal).
  const quoted = Boolean(quote.quoted_at) && lines.length > 0;
  const totals = quoted
    ? quotationTotals(
        { lines, charges, shipping: Number(quote.shipping_charge ?? 0) },
        settings.brand.state,
        quote.state,
      )
    : null;
  const total = totals ? Number(quote.quoted_amount ?? totals.total) : 0;
  const advancePercent = Number(quote.advance_percent);
  const advance = advanceAmount(total, advancePercent);
  const daysLeft = quote.quote_valid_until ? daysUntil(quote.quote_valid_until) : null;

  const canAccept = quoted && ['quoted', 'negotiating', 'accepted'].includes(status);
  const canReject = ['new', 'in_review', 'quoted', 'negotiating'].includes(status);
  const canMessage = ['new', 'in_review', 'quoted', 'negotiating', 'accepted'].includes(status);
  const canSample = quoted && ['quoted', 'negotiating', 'accepted'].includes(status) && items.length > 0;
  const customization = items.find((item) => hasCustomization(item.customization))?.customization;
  const { order } = extras;
  const payHref =
    order && order.status === 'pending_payment' && Number(order.advance_due) > Number(order.amount_paid)
      ? `/checkout/pay/${order.id}`
      : null;

  const sampleCharge = settings.commerce.sample_charge;
  const chargeNote =
    sampleCharge > 0
      ? `${t('sample.chargeNote', { amount: formatINR(sampleCharge) })} ${
          settings.commerce.sample_refundable_against_order
            ? t('sample.refundable')
            : t('sample.notRefundable')
        }`
      : t('sample.chargeOnRequest');

  return (
    <div className="space-y-6">
      {/* ---- status ---------------------------------------------------------------- */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground">
        <Badge variant={QUOTE_STATUS_VARIANT[status]}>{t(`status.${status}`)}</Badge>
        <span>{t('quote.requestedOn', { date: formatDate(quote.created_at, locale) })}</span>
        {quote.quoted_at ? (
          <span>{t('quote.quotedOn', { date: formatDate(quote.quoted_at, locale) })}</span>
        ) : null}
      </div>

      {status === 'new' || status === 'in_review' ? (
        <Alert tone="info" title={t('quote.banner.reviewTitle')}>
          {t('quote.banner.reviewText', { days: settings.commerce.quote_validity_days })}
        </Alert>
      ) : null}
      {status === 'expired' ? (
        <Alert tone="warning" title={t('quote.banner.expiredTitle')}>
          {t('quote.banner.expiredText')}
        </Alert>
      ) : null}
      {status === 'rejected' ? <Alert tone="neutral">{t('quote.banner.rejected')}</Alert> : null}
      {status === 'accepted' ? <Alert tone="info">{t('quote.banner.accepted')}</Alert> : null}
      {status === 'converted' && order ? (
        <Alert tone="success" title={t('quote.banner.convertedTitle', { number: order.order_number })}>
          <p>{payHref ? t('quote.banner.convertedPay') : t('quote.banner.convertedText')}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {payHref && signedIn ? (
              <Button asChild variant="brand" size="sm">
                <Link href={payHref}>{t('quote.payAdvance')}</Link>
              </Button>
            ) : null}
            <Button asChild variant="outline" size="sm">
              <Link href={signedIn ? `/account/orders/${order.id}` : loginHref}>{t('quote.viewOrder')}</Link>
            </Button>
          </div>
        </Alert>
      ) : null}

      {/* ---- quotation ------------------------------------------------------------- */}
      {quoted && totals ? (
        <Section
          id="quotation"
          title={t('quote.quotation')}
          description={
            quote.quote_valid_until && (status === 'quoted' || status === 'negotiating') && daysLeft !== null
              ? `${t('quote.validUntil', { date: formatDate(quote.quote_valid_until, locale, 'long') })} · ${
                  daysLeft > 0 ? t('quote.daysLeft', { count: daysLeft }) : t('quote.expiresToday')
                }`
              : quote.quote_valid_until
                ? t('quote.validUntil', { date: formatDate(quote.quote_valid_until, locale, 'long') })
                : undefined
          }
          action={
            pdfHref ? (
              <Button asChild variant="outline" size="sm">
                <a href={pdfHref} target="_blank" rel="noopener noreferrer">
                  <Download aria-hidden="true" />
                  {t('quote.downloadPdf')}
                </a>
              </Button>
            ) : null
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full min-w-[36rem] border-collapse text-sm">
              <thead>
                <tr className="border-b border-foreground/30 text-xs uppercase tracking-wide text-muted-foreground">
                  <th scope="col" className="py-2.5 pr-3 text-left font-semibold">
                    {t('quote.col.item')}
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-right font-semibold">
                    {t('quote.col.qty')}
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-right font-semibold">
                    {t('quote.col.price')}
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-right font-semibold">
                    {t('quote.col.customization')}
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-right font-semibold">
                    {t('quote.col.gst')}
                  </th>
                  <th scope="col" className="py-2.5 pl-3 text-right font-semibold">
                    {t('quote.col.amount')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {lines.map((line, i) => (
                  <tr key={i} className="border-b border-border align-top">
                    <th scope="row" className="py-3 pr-3 text-left font-medium">
                      {line.description}
                      {line.hsn_code ? (
                        <span className="block text-xs font-normal text-muted-foreground">
                          HSN {line.hsn_code}
                        </span>
                      ) : null}
                    </th>
                    <td className="px-3 py-3 text-right tabular-nums">{line.qty}</td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {formatINR(Number(line.unit_price), { paise: true })}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {Number(line.customization_charge) > 0
                        ? formatINR(Number(line.customization_charge), { paise: true })
                        : '–'}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">{Number(line.gst_percent)}%</td>
                    <td className="py-3 pl-3 text-right font-medium tabular-nums">
                      {formatINR(totals.lines[i]?.taxable ?? round2(line.qty * quoteLineUnitTotal(line)), {
                        paise: true,
                      })}
                    </td>
                  </tr>
                ))}
                {charges.map((charge, i) => (
                  <tr key={`charge-${i}`} className="border-b border-border align-top">
                    <th scope="row" className="py-3 pr-3 text-left font-medium">
                      {charge.label}
                    </th>
                    <td className="px-3 py-3 text-right tabular-nums">1</td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {formatINR(Number(charge.amount), { paise: true })}
                    </td>
                    <td className="px-3 py-3 text-right">–</td>
                    <td className="px-3 py-3 text-right tabular-nums">{Number(charge.gst_percent)}%</td>
                    <td className="py-3 pl-3 text-right font-medium tabular-nums">
                      {formatINR(Number(charge.amount), { paise: true })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-5 grid gap-6 lg:grid-cols-2">
            <dl className="space-y-2 text-sm lg:order-2">
              {(
                [
                  [t('quote.subtotal'), totals.subtotal],
                  ...(totals.shippingCharge > 0
                    ? ([[t('quote.shipping'), totals.shippingCharge]] as const)
                    : []),
                  ...(totals.isInterState
                    ? ([[t('quote.igst'), totals.igst]] as const)
                    : ([
                        [t('quote.cgst'), totals.cgst],
                        [t('quote.sgst'), totals.sgst],
                      ] as const)),
                ] as ReadonlyArray<readonly [string, number]>
              ).map(([label, value]) => (
                <div key={label} className="flex justify-between gap-4">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="tabular-nums">{formatINR(value, { paise: true })}</dd>
                </div>
              ))}
              <div className="flex justify-between gap-4 border-t border-foreground/30 pt-3 text-base font-semibold">
                <dt>{t('quote.total')}</dt>
                <dd className="tabular-nums">{formatINR(total, { paise: true })}</dd>
              </div>
              <p className="text-xs text-muted-foreground">{t('quote.gstNote')}</p>
            </dl>

            <dl className="space-y-3 text-sm lg:order-1">
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {t('quote.advance')}
                </dt>
                <dd className="mt-1">
                  {advancePercent > 0
                    ? t('quote.advanceText', {
                        percent: advancePercent,
                        amount: formatINR(advance),
                        balance: formatINR(round2(total - advance)),
                      })
                    : t('quote.noAdvance')}
                </dd>
              </div>
              {quote.lead_time_days ? (
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {t('quote.leadTime')}
                  </dt>
                  <dd className="mt-1">{t('quote.leadTimeText', { days: quote.lead_time_days })}</dd>
                </div>
              ) : null}
              {quote.payment_terms ? (
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {t('quote.paymentTerms')}
                  </dt>
                  <dd className="mt-1 whitespace-pre-line">{quote.payment_terms}</dd>
                </div>
              ) : null}
              {quote.terms ? (
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {t('quote.terms')}
                  </dt>
                  <dd className="mt-1 whitespace-pre-line text-muted-foreground">{quote.terms}</dd>
                </div>
              ) : null}
            </dl>
          </div>

          {canAccept || canReject || canSample ? (
            <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-border pt-5">
              {canAccept ? (
                signedIn ? (
                  <AcceptQuoteDialog
                    quoteRef={quoteRef}
                    locale={locale}
                    summary={
                      advancePercent > 0
                        ? t('accept.summary', { total: formatINR(total), advance: formatINR(advance) })
                        : t('accept.summaryNoAdvance', { total: formatINR(total) })
                    }
                    defaults={addressDefaults}
                    saved={saved}
                    businessName={quote.business_name ?? ''}
                    gstNumber={quote.gst_number ?? ''}
                  />
                ) : (
                  <Button asChild variant="brand" size="lg">
                    <Link href={loginHref}>{t('accept.signIn')}</Link>
                  </Button>
                )
              ) : null}
              {canMessage ? (
                <Button asChild variant="outline">
                  <a href="#messages">
                    <MessageSquare aria-hidden="true" />
                    {t('quote.negotiate')}
                  </a>
                </Button>
              ) : null}
              {canSample ? (
                <SampleRequestDialog
                  quoteRef={quoteRef}
                  locale={locale}
                  items={items.map((item, index) => ({ index, name: item.product_name }))}
                  chargeNote={chargeNote}
                  defaults={addressDefaults}
                  saved={saved}
                />
              ) : null}
              {canReject ? <RejectQuoteDialog quoteRef={quoteRef} locale={locale} /> : null}
            </div>
          ) : null}
          {canAccept && !signedIn ? (
            <p className="mt-3 text-xs text-muted-foreground">{t('accept.signInNote')}</p>
          ) : null}
        </Section>
      ) : null}

      {/* ---- samples --------------------------------------------------------------- */}
      {extras.samples.length > 0 ? (
        <Section id="samples" title={t('sample.title')}>
          <div className="space-y-4">
            {extras.samples.map((sample) => (
              <SampleCard key={sample.id} sample={sample} locale={locale} token={quoteRef.token} />
            ))}
          </div>
        </Section>
      ) : null}

      {/* ---- messages -------------------------------------------------------------- */}
      <Section id="messages" title={t('thread.title')} description={t('thread.intro')}>
        {extras.messages.length > 0 ? (
          <ol className="mb-6 space-y-3">
            {extras.messages.map((message) => {
              const mine = message.sender_role === 'buyer';
              const system = message.sender_role === 'system';
              return (
                <li
                  key={message.id}
                  className={cn(
                    'max-w-[85%] rounded-lg px-4 py-3 text-sm',
                    system
                      ? 'mx-auto max-w-full bg-transparent px-0 py-1 text-center text-xs text-muted-foreground'
                      : mine
                        ? 'ml-auto bg-brand-soft text-ink'
                        : 'bg-secondary',
                  )}
                >
                  {system ? null : (
                    <p className="mb-1 text-xs font-semibold">
                      {mine ? t('thread.you') : t('thread.team', { brand: settings.brand.name })}
                      <span className="ml-2 font-normal opacity-70">
                        {formatDate(message.created_at, locale, 'datetime')}
                      </span>
                    </p>
                  )}
                  <p className="whitespace-pre-line break-words leading-relaxed">{message.body}</p>
                  {message.attachments.length > 0 ? (
                    <ul className="mt-2 space-y-1">
                      {message.attachments.map((file) => (
                        <li key={file.path}>
                          {file.url ? (
                            <a
                              href={file.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 font-medium underline underline-offset-2"
                            >
                              <FileText className="size-3.5" aria-hidden="true" />
                              {file.name}
                            </a>
                          ) : (
                            file.name
                          )}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="mb-6 text-sm text-muted-foreground">{t('thread.empty')}</p>
        )}
        {canMessage ? (
          <QuoteMessageForm quoteRef={quoteRef} locale={locale} />
        ) : (
          <p className="text-sm text-muted-foreground">{t('thread.closed')}</p>
        )}
      </Section>

      {/* ---- the buyer's request ---------------------------------------------------- */}
      <Section
        id="request"
        title={t('quote.request')}
        action={
          !quoted && canReject ? <RejectQuoteDialog quoteRef={quoteRef} locale={locale} withdraw /> : null
        }
      >
        <dl className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2">
          {(
            [
              [
                t('quote.field.contact'),
                [quote.contact_name, quote.contact_phone, quote.contact_email].filter(Boolean).join(' · '),
              ],
              [
                t('quote.field.business'),
                [
                  quote.business_name,
                  quote.business_type ? t(`rfq.businessTypes.${quote.business_type}`) : '',
                ]
                  .filter(Boolean)
                  .join(' · '),
              ],
              [t('quote.field.gst'), quote.gst_number ?? ''],
              [t('quote.field.location'), [quote.city, quote.state].filter(Boolean).join(', ')],
              [
                t('quote.field.requiredBy'),
                quote.required_by_date ? formatDate(quote.required_by_date, locale, 'long') : '',
              ],
              [
                t('quote.field.targetPrice'),
                quote.target_price
                  ? t('quote.perPiece', { price: formatINR(Number(quote.target_price)) })
                  : '',
              ],
            ] as Array<[string, string]>
          )
            .filter(([, value]) => value)
            .map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {label}
                </dt>
                <dd className="mt-0.5 break-words">{value}</dd>
              </div>
            ))}
        </dl>

        <div className="mt-6 space-y-6">
          {items.map((item, index) => (
            <div key={index}>
              <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-sans text-sm font-semibold tracking-normal">{item.product_name}</h3>
                <span className="text-sm tabular-nums text-muted-foreground">
                  {t('rfq.matrix.pieces', { count: item.matrix.reduce((sum, cell) => sum + cell.qty, 0) })}
                </span>
              </div>
              <Matrix
                item={item}
                labels={{
                  color: t('rfq.matrix.color'),
                  total: t('rfq.matrix.total'),
                  any: t('rfq.matrix.anyColor'),
                  qty: t('quote.col.qty'),
                }}
              />
            </div>
          ))}
        </div>

        {customization ? (
          <div className="mt-6 text-sm">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {t('rfq.steps.customization')}
            </h3>
            <ul className="mt-2 flex flex-wrap gap-2">
              {customization.logo !== 'none' ? (
                <li>
                  <Badge variant="outline">{t(`rfq.customization.logo_${customization.logo}`)}</Badge>
                </li>
              ) : null}
              {customization.woven_label ? (
                <li>
                  <Badge variant="outline">{t('rfq.customization.wovenLabel')}</Badge>
                </li>
              ) : null}
              {customization.hang_tag ? (
                <li>
                  <Badge variant="outline">{t('rfq.customization.hangTag')}</Badge>
                </li>
              ) : null}
              {customization.custom_packaging ? (
                <li>
                  <Badge variant="outline">{t('rfq.customization.packaging')}</Badge>
                </li>
              ) : null}
            </ul>
            {customization.notes ? (
              <p className="mt-2 whitespace-pre-line text-muted-foreground">{customization.notes}</p>
            ) : null}
          </div>
        ) : null}

        {extras.files.length > 0 ? (
          <div className="mt-6 text-sm">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {t('quote.files')}
            </h3>
            <ul className="mt-2 space-y-1.5">
              {extras.files.map((file) => (
                <li key={file.path}>
                  {file.url ? (
                    <a
                      href={file.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-11 items-center gap-2 font-medium underline decoration-foreground/30 underline-offset-4 hover:decoration-brand sm:min-h-0"
                    >
                      <FileText className="size-4" aria-hidden="true" />
                      {file.name}
                    </a>
                  ) : (
                    file.name
                  )}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {quote.customer_notes ? (
          <div className="mt-6 text-sm">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {t('quote.notes')}
            </h3>
            <p className="mt-2 whitespace-pre-line">{quote.customer_notes}</p>
          </div>
        ) : null}
      </Section>
    </div>
  );
}
