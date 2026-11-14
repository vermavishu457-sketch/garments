import { Paperclip } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { DialogForm } from '@/components/admin/orders/DialogForm';
import { InternalNotes } from '@/components/admin/orders/InternalNotes';
import { AddressFields, SelectField } from '@/components/admin/orders/fields';
import { QuotationEditor } from '@/components/admin/quotes/QuotationEditor';
import { DefinitionList, OrderStatusBadge, PageHeader, Panel, QuoteStatusBadge } from '@/components/admin/ui';
import { ActionButton, ActionForm, FieldError, SubmitButton } from '@/components/forms/ActionForm';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/input';
import { Alert } from '@/components/ui/misc';
import { customizationSummary, privateFileHref } from '@/lib/admin/orders';
import { addDays, getQuoteDetail, requestedPieces, type RequestItem } from '@/lib/admin/quotes';
import {
  assignQuoteAction,
  convertQuoteAction,
  moveQuoteAction,
  postStaffMessageAction,
} from '@/lib/admin/quotes-actions';
import { requirePermission } from '@/lib/auth/session';
import { getSiteSettings } from '@/lib/data/settings';
import { quotePdfUrl } from '@/lib/documents/urls';
import type { QuotationInput } from '@/lib/quotes/service';
import { cn, formatDate, formatINR, telLink, whatsappLink } from '@/lib/utils';
import { validateGstin } from '@/lib/validation/india';

export const metadata = { title: 'Quote' };

const fileSize = (bytes: number) =>
  bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;

/** Size × colour grid exactly as the buyer filled it in. */
function Matrix({ item }: { item: RequestItem }) {
  const colors = [...new Set(item.matrix.map((m) => m.color))];
  const sizes = [...new Set(item.matrix.map((m) => m.size))];
  if (item.matrix.length === 0)
    return <p className="text-sm text-muted-foreground">Quantity: {item.total_qty}</p>;
  const qty = (color: string, size: string) =>
    item.matrix.filter((m) => m.color === color && m.size === size).reduce((s, m) => s + m.qty, 0);
  return (
    <div className="overflow-x-auto">
      <table className="text-sm">
        <caption className="sr-only">Quantities by colour and size for {item.product_name}</caption>
        <thead>
          <tr className="text-xs text-muted-foreground">
            <th scope="col" className="py-1 pr-4 text-left font-medium">
              Colour
            </th>
            {sizes.map((size) => (
              <th key={size} scope="col" className="min-w-[3rem] px-2 py-1 text-right font-medium">
                {size || '—'}
              </th>
            ))}
            <th scope="col" className="px-2 py-1 text-right font-semibold text-foreground">
              Total
            </th>
          </tr>
        </thead>
        <tbody>
          {colors.map((color) => (
            <tr key={color} className="border-t border-border">
              <th scope="row" className="py-1.5 pr-4 text-left font-medium">
                {color || '—'}
              </th>
              {sizes.map((size) => (
                <td key={size} className="px-2 py-1.5 text-right tabular-nums">
                  {qty(color, size) || <span className="text-muted-foreground">·</span>}
                </td>
              ))}
              <td className="px-2 py-1.5 text-right font-semibold tabular-nums">
                {sizes.reduce((s, size) => s + qty(color, size), 0)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function QuoteDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission('quotes');
  const { id } = await params;
  const [detail, settings] = await Promise.all([getQuoteDetail(id), getSiteSettings()]);
  if (!detail) notFound();
  const {
    quote,
    items,
    files,
    lines,
    charges,
    buyer,
    buyerAddress,
    messages,
    samples,
    order,
    staff,
    notes,
    expired,
    today,
  } = detail;

  const hasQuotation = lines.length > 0 && quote.quoted_amount !== null;
  const converted = quote.status === 'converted' || Boolean(order);
  const gst = quote.gst_number ? validateGstin(quote.gst_number) : null;
  const advance = hasQuotation ? Number(quote.advance_percent) : settings.commerce.advance_percent;
  // Defaults for a quotation that has not been saved yet come from Site settings → Commerce.
  const initial: QuotationInput = {
    lines,
    charges,
    shipping_charge: Number(quote.shipping_charge ?? 0),
    advance_percent: advance,
    lead_time_days: quote.lead_time_days ?? detail.suggestedLeadTime,
    payment_terms: quote.payment_terms ?? `${advance}% advance with the order, balance before dispatch.`,
    terms: quote.terms ?? settings.commerce.bulk_terms,
    quote_valid_until: quote.quote_valid_until ?? addDays(today, settings.commerce.quote_validity_days),
  };
  // Same windows as lib/quotes/service.ts: edit / send while the deal is open, convert once it has been sent.
  const editable = !converted && ['new', 'in_review', 'quoted', 'negotiating'].includes(quote.status);
  const lockedReason = converted
    ? 'this quote has been converted to an order.'
    : quote.status === 'accepted'
      ? 'the buyer accepted this quotation. Convert it to an order, or reopen it to revise.'
      : 'reopen the quote (top of the page) to revise and resend it.';
  const canConvert =
    !converted && !expired && hasQuotation && ['quoted', 'negotiating', 'accepted'].includes(quote.status);
  const canReject = !converted && quote.status !== 'rejected';
  const pieces = requestedPieces(items);

  return (
    <>
      <PageHeader
        back={{ href: '/admin/quotes', label: 'Quotes' }}
        title={
          <span className="flex flex-wrap items-center gap-2.5">
            {quote.quote_number}
            <QuoteStatusBadge status={quote.status} />
            {expired && quote.status !== 'expired' ? <Badge variant="neutral">Validity passed</Badge> : null}
            {quote.is_demo ? <Badge variant="warning">Demo data</Badge> : null}
          </span>
        }
        description={`Received ${formatDate(quote.created_at, 'en', 'datetime')} · ${pieces.toLocaleString('en-IN')} pieces requested${quote.source ? ` · via ${quote.source}` : ''}`}
        actions={
          <>
            {quote.status === 'new' ? (
              <ActionButton
                action={moveQuoteAction.bind(null, quote.id, 'in_review')}
                variant="outline"
                size="sm"
              >
                Mark in review
              </ActionButton>
            ) : null}
            {quote.status === 'rejected' || quote.status === 'expired' || quote.status === 'accepted' ? (
              <ActionButton
                action={moveQuoteAction.bind(null, quote.id, 'in_review')}
                variant="outline"
                size="sm"
              >
                Reopen
              </ActionButton>
            ) : null}
            {canConvert ? (
              <DialogForm
                trigger="Convert to order"
                triggerVariant="brand"
                title="Convert to an order on the buyer's behalf"
                description={`Creates the bulk order and proforma invoice for ${formatINR(Number(quote.quoted_amount))} with ${Number(quote.advance_percent)}% advance. The buyer gets the payment link. Use this when the buyer has confirmed by phone or WhatsApp.`}
                action={convertQuoteAction}
                confirm={`Create the order from ${quote.quote_number}? The quotation is locked after this.`}
                submitLabel="Create order"
                wide
              >
                <input type="hidden" name="quote_id" value={quote.id} />
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Delivery address
                </p>
                <AddressFields
                  defaults={
                    buyerAddress ?? {
                      name: quote.contact_name,
                      phone: quote.contact_phone,
                      city: quote.city,
                      state: quote.state,
                    }
                  }
                />
              </DialogForm>
            ) : null}
            {canReject ? (
              <ActionButton
                action={moveQuoteAction.bind(null, quote.id, 'rejected')}
                variant="ghost"
                size="sm"
                className="text-destructive hover:text-destructive"
                confirm={`Mark ${quote.quote_number} as rejected / lost?`}
              >
                Mark rejected
              </ActionButton>
            ) : null}
          </>
        }
      />

      {order ? (
        <Alert tone="success" title="Converted to an order" className="mb-5">
          <Link href={`/admin/orders/${order.id}`} className="font-semibold underline underline-offset-4">
            Open order {order.order_number}
          </Link>{' '}
          <OrderStatusBadge status={order.status} />
        </Alert>
      ) : null}
      {expired && !converted ? (
        <Alert tone="warning" title="This quotation is past its validity date" className="mb-5">
          {quote.status === 'expired' ? 'Press “Reopen”, then extend' : 'Extend'} “Valid until” in the
          quotation below and send it again. It cannot be converted to an order until then.
        </Alert>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(20rem,1fr)]">
        <div className="min-w-0 space-y-5">
          <Panel
            title="Buyer's request"
            description={[
              quote.required_by_date ? `Needed by ${formatDate(quote.required_by_date)}` : null,
              quote.target_price !== null
                ? `Target price ${formatINR(Number(quote.target_price), { paise: true })} / piece`
                : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          >
            {items.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No products were selected. See the buyer&apos;s note.
              </p>
            ) : (
              <ul className="space-y-5">
                {items.map((item, index) => {
                  const custom = customizationSummary(item.customization);
                  return (
                    <li key={index} className={cn(index > 0 && 'border-t border-border pt-5')}>
                      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                        <h3 className="font-sans text-sm font-semibold tracking-normal">
                          {item.product_name}
                        </h3>
                        <span className="text-sm tabular-nums text-muted-foreground">
                          {(item.total_qty || item.matrix.reduce((s, m) => s + m.qty, 0)).toLocaleString(
                            'en-IN',
                          )}{' '}
                          pcs
                        </span>
                      </div>
                      <Matrix item={item} />
                      {custom.length > 0 ? (
                        <p className="mt-2 text-sm">
                          <span className="font-medium">Customization:</span> {custom.join(' · ')}
                        </p>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
            {quote.customer_notes ? (
              <div className="mt-5 border-t border-border pt-4">
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Buyer&apos;s note
                </p>
                <p className="mt-1 whitespace-pre-wrap break-words text-sm">{quote.customer_notes}</p>
              </div>
            ) : null}
            {files.length > 0 ? (
              <div className="mt-5 border-t border-border pt-4">
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Uploaded files (logo / design / tech pack)
                </p>
                <ul className="mt-2 flex flex-wrap gap-2">
                  {files.map((file, index) => (
                    <li key={file.path}>
                      <a
                        href={privateFileHref('quote', quote.id, index)}
                        target="_blank"
                        rel="noopener"
                        className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-sm font-medium hover:border-foreground"
                      >
                        <Paperclip className="size-3.5" aria-hidden="true" />
                        {file.name}
                        <span className="text-xs text-muted-foreground">{fileSize(file.size)}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </Panel>

          <Panel
            title="Quotation"
            description={
              hasQuotation
                ? `${formatINR(Number(quote.quoted_amount))} incl. GST${quote.quoted_at ? ` · last sent ${formatDate(quote.quoted_at, 'en', 'datetime')}` : ' · not sent yet'}`
                : 'Not priced yet'
            }
          >
            <QuotationEditor
              quoteId={quote.id}
              initial={initial}
              saved={hasQuotation}
              locked={!editable}
              lockedReason={lockedReason}
              pdfUrl={quotePdfUrl(quote.id)}
              sellerState={settings.brand.state || null}
              buyerState={quote.state}
              buyerLabel={quote.business_name || quote.contact_name}
              alreadySent={Boolean(quote.quoted_at)}
            />
          </Panel>

          <Panel
            title="Conversation with the buyer"
            description="The buyer sees these messages on their quote page and is notified."
          >
            {messages.length === 0 ? (
              <p className="text-sm text-muted-foreground">No messages yet.</p>
            ) : (
              <ol className="space-y-3">
                {messages.map((message) => (
                  <li
                    key={message.id}
                    className={cn(
                      'max-w-[85%] rounded-lg border px-3.5 py-2.5 text-sm',
                      message.role === 'staff' && 'ml-auto border-transparent bg-ink text-paper',
                      message.role === 'buyer' && 'border-border bg-card',
                      message.role === 'system' &&
                        'mx-auto border-dashed border-border text-center text-xs text-muted-foreground',
                    )}
                  >
                    <p className="whitespace-pre-wrap break-words">{message.body}</p>
                    {message.attachments.length > 0 ? (
                      <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
                        {message.attachments.map((file, index) => (
                          <li key={file.path}>
                            <a
                              href={privateFileHref('message', message.id, index)}
                              target="_blank"
                              rel="noopener"
                              className="inline-flex items-center gap-1 text-xs font-semibold underline underline-offset-4"
                            >
                              <Paperclip className="size-3" aria-hidden="true" />
                              {file.name}
                            </a>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    {message.role !== 'system' ? (
                      <p
                        className={cn(
                          'mt-1 text-xs',
                          message.role === 'staff' ? 'text-paper/60' : 'text-muted-foreground',
                        )}
                      >
                        {message.sender} · {formatDate(message.created_at, 'en', 'datetime')}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ol>
            )}
            <ActionForm
              action={postStaffMessageAction}
              resetOnSuccess
              className="mt-5 space-y-2 border-t border-border pt-4"
            >
              <input type="hidden" name="quote_id" value={quote.id} />
              <Textarea
                name="body"
                aria-label="Message to the buyer"
                placeholder="Write to the buyer…"
                className="min-h-[84px]"
              />
              <FieldError name="body" />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="text-xs text-muted-foreground">
                  <span className="mb-1 block font-semibold text-foreground">Attachments</span>
                  <input
                    type="file"
                    name="files"
                    multiple
                    accept=".jpg,.jpeg,.png,.webp,.pdf,.svg,.ai,.zip"
                    className="block max-w-full text-xs file:mr-2 file:rounded-md file:border file:border-border file:bg-card file:px-2.5 file:py-1.5 file:text-xs file:font-semibold"
                  />
                  Up to 3 files, 10 MB in total.
                </label>
                <SubmitButton size="sm">Send message</SubmitButton>
              </div>
            </ActionForm>
          </Panel>
        </div>

        <div className="min-w-0 space-y-5">
          <Panel title="Buyer">
            <DefinitionList
              className="sm:grid-cols-1"
              items={[
                { label: 'Business', value: quote.business_name },
                {
                  label: 'Business type',
                  value: quote.business_type ? (
                    <span className="capitalize">{quote.business_type}</span>
                  ) : null,
                },
                { label: 'Contact', value: quote.contact_name },
                {
                  label: 'Phone',
                  value: (
                    <span className="flex flex-wrap gap-x-3">
                      <a href={telLink(quote.contact_phone)} className="underline-offset-4 hover:underline">
                        {quote.contact_phone}
                      </a>
                      <a
                        href={whatsappLink(
                          quote.contact_phone,
                          `Hello ${quote.contact_name}, regarding your quote request ${quote.quote_number}: `,
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-semibold text-[#0f7a41] underline-offset-4 hover:underline"
                      >
                        WhatsApp
                      </a>
                    </span>
                  ),
                },
                {
                  label: 'Email',
                  value: quote.contact_email ? (
                    <a
                      href={`mailto:${quote.contact_email}`}
                      className="break-all underline-offset-4 hover:underline"
                    >
                      {quote.contact_email}
                    </a>
                  ) : null,
                },
                {
                  label: 'GSTIN',
                  value: quote.gst_number ? (
                    <span>
                      <span className="font-mono text-xs">{quote.gst_number}</span>{' '}
                      {gst?.valid ? (
                        <Badge variant="success">Format OK{gst.stateName ? ` · ${gst.stateName}` : ''}</Badge>
                      ) : (
                        <Badge variant="danger">Invalid format</Badge>
                      )}
                    </span>
                  ) : (
                    'Not provided'
                  ),
                },
                { label: 'Location', value: [quote.city, quote.state].filter(Boolean).join(', ') },
                {
                  label: 'Account',
                  value: buyer ? (
                    <span>
                      <Link
                        href={`/admin/customers/${buyer.id}`}
                        className="underline-offset-4 hover:underline"
                      >
                        {buyer.name}
                      </Link>{' '}
                      <Badge
                        variant={buyer.b2b_status === 'approved' ? 'success' : 'neutral'}
                        className="capitalize"
                      >
                        B2B: {buyer.b2b_status}
                      </Badge>
                    </span>
                  ) : (
                    'Guest (no account)'
                  ),
                },
                { label: 'Language', value: quote.language === 'hi' ? 'Hindi' : 'English' },
              ].filter((row) => row.value)}
            />
            <p className="mt-3 text-xs text-muted-foreground">
              The GSTIN check covers format and checksum only. Verify the registration on the GST portal
              before invoicing.
            </p>
          </Panel>

          <Panel title="Assigned to">
            <ActionForm action={assignQuoteAction} className="flex items-end gap-2">
              <input type="hidden" name="quote_id" value={quote.id} />
              <SelectField
                name="assigned_to"
                label="Owner of this quote"
                className="flex-1"
                placeholder="Unassigned"
                defaultValue={quote.assigned_to ?? ''}
                options={staff.map((s) => ({ value: s.id, label: s.name }))}
              />
              <SubmitButton size="sm" variant="secondary" className="h-10">
                Save
              </SubmitButton>
            </ActionForm>
          </Panel>

          {samples.length > 0 ? (
            <Panel title="Samples">
              <ul className="space-y-2 text-sm">
                {samples.map((sample) => (
                  <li key={sample.id} className="flex items-center justify-between gap-2">
                    <Link href={`/admin/samples/${sample.id}`} className="underline-offset-4 hover:underline">
                      {sample.sample_number} · {sample.product_name}
                    </Link>
                    <Badge variant="neutral" className="capitalize">
                      {sample.status}
                    </Badge>
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}

          <InternalNotes entityType="quote" entityId={quote.id} notes={notes} />

          {!converted && hasQuotation ? (
            <Button asChild variant="link" size="sm">
              <a href={quotePdfUrl(quote.id)} target="_blank" rel="noopener">
                Open the last saved quotation PDF
              </a>
            </Button>
          ) : null}
        </div>
      </div>
    </>
  );
}
