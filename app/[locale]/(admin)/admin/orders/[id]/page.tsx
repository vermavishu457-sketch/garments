import { ExternalLink, Paperclip, Printer, Truck } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { DialogForm, IdempotencyKey } from '@/components/admin/orders/DialogForm';
import { InternalNotes } from '@/components/admin/orders/InternalNotes';
import {
  AddressFields,
  CheckField,
  SelectField,
  TextField,
  TextareaField,
} from '@/components/admin/orders/fields';
import { DefinitionList, OrderStatusBadge, PageHeader, Panel, ToneBadge } from '@/components/admin/ui';
import { ActionButton, ActionForm, SubmitButton } from '@/components/forms/ActionForm';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/misc';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  customerOf,
  customizationSummary,
  getOrderDetail,
  parseAddress,
  privateFileHref,
  refundedOrPending,
} from '@/lib/admin/orders';
import {
  cancelOrderAction,
  confirmCodAction,
  correctAddressAction,
  holdOrderAction,
  issueInvoiceAction,
  issueRefundAction,
  recordPaymentAction,
  releaseOrderAction,
  setExpectedDispatchAction,
  updateOrderStatusAction,
  verifyPaymentAction,
} from '@/lib/admin/orders-actions';
import { requirePermission } from '@/lib/auth/session';
import { invoiceUrl, packingSlipUrl } from '@/lib/documents/urls';
import {
  ORDER_STATUS_LABELS,
  PRODUCTION_LABELS,
  canTransition,
  isPaidStatus,
  nextStatuses,
  type StatusTone,
} from '@/lib/orders/state-machine';
import { formatDate, formatINR, round2, telLink, whatsappLink } from '@/lib/utils';
import { formatAddress } from '@/lib/validation/india';
import type { Enums } from '@/types/database';

export const metadata = { title: 'Order' };

const PAYMENT_TONE: Record<Enums<'payment_status'>, StatusTone> = {
  created: 'neutral',
  pending: 'warning',
  captured: 'success',
  failed: 'danger',
  rejected: 'danger',
  refunded: 'neutral',
};
const PAYMENT_LABEL: Record<Enums<'payment_status'>, string> = {
  created: 'Started',
  pending: 'To verify',
  captured: 'Received',
  failed: 'Failed',
  rejected: 'Rejected',
  refunded: 'Refunded',
};
const REFUND_TONE: Record<Enums<'refund_status'>, StatusTone> = {
  pending: 'warning',
  processed: 'success',
  failed: 'danger',
};
const SHIPMENT_TONE: Record<Enums<'shipment_status'>, StatusTone> = {
  pending: 'neutral',
  label_created: 'info',
  pickup_scheduled: 'info',
  in_transit: 'info',
  out_for_delivery: 'info',
  delivered: 'success',
  delivery_failed: 'danger',
  rto_initiated: 'danger',
  rto_delivered: 'danger',
  cancelled: 'neutral',
};
const METHOD_LABEL: Record<Enums<'payment_method'>, string> = {
  razorpay: 'Razorpay',
  upi: 'UPI',
  bank_transfer: 'Bank transfer',
  cod: 'Cash on delivery',
  cheque: 'Cheque',
  cash: 'Cash',
  credit: 'Credit terms',
};
const EVENT_LABEL: Record<string, string> = {
  status_change: 'Status',
  payment: 'Payment',
  refund: 'Refund',
  shipment: 'Shipment',
  production: 'Production',
  note: 'Note',
  invoice: 'Invoice',
  address: 'Address',
};
const human = (value: string) => value.replace(/_/g, ' ');

export default async function OrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission('orders');
  const { id } = await params;
  const detail = await getOrderDetail(id);
  if (!detail) notFound();
  const { order, items, events, payments, refunds, shipments, job, returns, quote, people, notes } = detail;

  const customer = customerOf(order, people);
  const shipping = parseAddress(order.shipping_address);
  const billing = parseAddress(order.billing_address);
  const pieces = items.reduce((sum, item) => sum + item.qty, 0);
  const pendingProofs = payments.filter((p) => p.status === 'pending');
  const captured = payments.filter((p) => p.status === 'captured');
  const refundable = captured
    .map((p) => ({
      payment: p,
      left: round2(Number(p.amount) - refundedOrPending(refunds.filter((r) => r.payment_id === p.id))),
    }))
    .filter((r) => r.left > 0);
  const orderRefundable = round2(Number(order.amount_paid) - refundedOrPending(refunds));
  const statusOptions = nextStatuses(order.status).filter((s) => s !== 'cancelled' && s !== 'on_hold');
  const awaitingPayment = order.status === 'pending_payment' || order.status === 'payment_verification';
  const addressEditable = !['delivered', 'cancelled', 'refunded'].includes(order.status);
  const interState = Number(order.igst_amount) > 0;

  return (
    <>
      <PageHeader
        back={{ href: '/admin/orders', label: 'Orders' }}
        title={
          <span className="flex flex-wrap items-center gap-2.5">
            {order.order_number}
            <OrderStatusBadge status={order.status} />
            <Badge variant={order.channel === 'b2b' ? 'default' : 'outline'}>
              {order.channel === 'b2b' ? 'B2B bulk' : 'D2C retail'}
            </Badge>
            {order.is_demo ? <Badge variant="warning">Demo data</Badge> : null}
          </span>
        }
        description={`Placed ${formatDate(order.created_at, 'en', 'datetime')} · ${pieces} piece${pieces === 1 ? '' : 's'} · ${formatINR(Number(order.total))}`}
        actions={
          <>
            {order.proforma_number || order.channel === 'b2b' ? (
              <Button asChild variant="outline" size="sm">
                <a href={invoiceUrl(order.id, 'proforma')} target="_blank" rel="noopener">
                  <Printer aria-hidden="true" />
                  Proforma
                </a>
              </Button>
            ) : null}
            {order.gst_invoice_number ? (
              <Button asChild variant="outline" size="sm">
                <a href={invoiceUrl(order.id, 'tax')} target="_blank" rel="noopener">
                  <Printer aria-hidden="true" />
                  Tax invoice
                </a>
              </Button>
            ) : isPaidStatus(order.status) ? (
              <ActionButton
                action={issueInvoiceAction.bind(null, order.id)}
                variant="outline"
                size="sm"
                confirm="Issue the tax invoice now? The invoice number is permanent and cannot be reused."
              >
                Issue tax invoice
              </ActionButton>
            ) : null}
            <Button asChild variant="outline" size="sm">
              <a href={packingSlipUrl(order.id)} target="_blank" rel="noopener">
                <Printer aria-hidden="true" />
                Packing slip
              </a>
            </Button>
          </>
        }
      />

      <div className="mb-5 space-y-3">
        {order.status === 'on_hold' ? (
          <Alert tone="warning" title="This order is on hold">
            It returns to “{ORDER_STATUS_LABELS[order.status_before_hold ?? 'confirmed'].en}” when the hold is
            released.
          </Alert>
        ) : null}
        {order.status === 'cancelled' ? (
          <Alert tone="danger" title="Cancelled">
            {order.cancelled_reason ?? 'No reason recorded.'}
            {orderRefundable > 0
              ? ` ${formatINR(orderRefundable, { paise: true })} is still to be refunded.`
              : ''}
          </Alert>
        ) : null}
        {order.payment_method === 'cod' && awaitingPayment ? (
          <Alert tone="warning" title="Cash on delivery — confirm by phone">
            Call the customer, confirm the order and address, then press “Confirm COD”.
          </Alert>
        ) : null}
        {pendingProofs.length > 0 ? (
          <Alert
            tone="warning"
            title={`${pendingProofs.length} payment${pendingProofs.length === 1 ? '' : 's'} waiting for verification`}
          >
            Check the UTR against the bank statement before approving.
          </Alert>
        ) : null}
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(20rem,1fr)]">
        {/* ------------------------------------------------------------------ main */}
        <div className="min-w-0 space-y-5">
          <Panel title={`Items (${pieces} pcs)`} padded={false}>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Item</TableHead>
                  <TableHead>HSN</TableHead>
                  <TableHead className="text-right">Qty</TableHead>
                  <TableHead className="text-right">Rate (excl. GST)</TableHead>
                  <TableHead className="text-right">GST</TableHead>
                  <TableHead className="text-right">Taxable</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((item) => {
                  const custom = customizationSummary(item.customization);
                  return (
                    <TableRow key={item.id}>
                      <TableCell>
                        <p className="font-medium">{item.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {[item.variant_label, item.sku].filter(Boolean).join(' · ')}
                        </p>
                        {custom.length > 0 ? (
                          <p className="mt-1 text-xs text-brand-strong">{custom.join(' · ')}</p>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-xs">{item.hsn_code ?? '—'}</TableCell>
                      <TableCell className="text-right tabular-nums">{item.qty}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatINR(Number(item.unit_price), { paise: true })}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{Number(item.gst_percent)}%</TableCell>
                      <TableCell className="text-right font-medium tabular-nums">
                        {formatINR(Number(item.line_total), { paise: true })}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            <dl className="ml-auto grid max-w-sm grid-cols-[1fr_auto] gap-x-8 gap-y-1.5 border-t border-border p-5 text-sm">
              <dt className="text-muted-foreground">Taxable value</dt>
              <dd className="text-right tabular-nums">
                {formatINR(Number(order.subtotal), { paise: true })}
              </dd>
              {Number(order.discount) > 0 ? (
                <>
                  <dt className="text-muted-foreground">
                    Discount{order.coupon_code ? ` (${order.coupon_code})` : ''}
                  </dt>
                  <dd className="text-right tabular-nums">
                    − {formatINR(Number(order.discount), { paise: true })}
                  </dd>
                </>
              ) : null}
              <dt className="text-muted-foreground">Shipping</dt>
              <dd className="text-right tabular-nums">
                {formatINR(Number(order.shipping_charge), { paise: true })}
              </dd>
              {Number(order.cod_fee) > 0 ? (
                <>
                  <dt className="text-muted-foreground">COD fee</dt>
                  <dd className="text-right tabular-nums">
                    {formatINR(Number(order.cod_fee), { paise: true })}
                  </dd>
                </>
              ) : null}
              {interState ? (
                <>
                  <dt className="text-muted-foreground">IGST</dt>
                  <dd className="text-right tabular-nums">
                    {formatINR(Number(order.igst_amount), { paise: true })}
                  </dd>
                </>
              ) : (
                <>
                  <dt className="text-muted-foreground">CGST</dt>
                  <dd className="text-right tabular-nums">
                    {formatINR(Number(order.cgst_amount), { paise: true })}
                  </dd>
                  <dt className="text-muted-foreground">SGST</dt>
                  <dd className="text-right tabular-nums">
                    {formatINR(Number(order.sgst_amount), { paise: true })}
                  </dd>
                </>
              )}
              <dt className="border-t border-border pt-2 font-semibold">Total</dt>
              <dd className="border-t border-border pt-2 text-right font-semibold tabular-nums">
                {formatINR(Number(order.total), { paise: true })}
              </dd>
              <dt className="text-muted-foreground">Received</dt>
              <dd className="text-right tabular-nums">
                {formatINR(Number(order.amount_paid), { paise: true })}
              </dd>
              {Number(order.amount_refunded) > 0 ? (
                <>
                  <dt className="text-muted-foreground">Refunded</dt>
                  <dd className="text-right tabular-nums">
                    − {formatINR(Number(order.amount_refunded), { paise: true })}
                  </dd>
                </>
              ) : null}
              <dt className="font-semibold">Balance due</dt>
              <dd className="text-right font-semibold tabular-nums">
                {formatINR(Number(order.balance_due), { paise: true })}
              </dd>
              {order.channel === 'b2b' ? (
                <>
                  <dt className="text-xs text-muted-foreground">
                    Advance to start production ({Number(order.advance_percent)}%)
                  </dt>
                  <dd className="text-right text-xs tabular-nums text-muted-foreground">
                    {formatINR(Number(order.advance_due), { paise: true })}
                  </dd>
                </>
              ) : null}
            </dl>
          </Panel>

          <Panel
            title="Payments"
            description={`Method chosen at checkout: ${order.payment_method ? METHOD_LABEL[order.payment_method] : 'not chosen yet'}${order.payment_terms ? ` · ${order.payment_terms}` : ''}`}
            padded={false}
            actions={
              <div className="flex flex-wrap gap-2">
                {order.status !== 'cancelled' &&
                order.status !== 'refunded' &&
                Number(order.balance_due) > 0 ? (
                  <DialogForm
                    trigger="Record payment"
                    title="Record a payment"
                    description="Money received outside the gateway: bank transfer you have already seen in the statement, cheque, cash or COD remittance."
                    action={recordPaymentAction}
                    submitLabel="Record payment"
                  >
                    <input type="hidden" name="order_id" value={order.id} />
                    <div className="grid gap-3 sm:grid-cols-2">
                      <TextField
                        name="amount"
                        label="Amount (₹)"
                        type="number"
                        step="0.01"
                        min="0"
                        required
                        defaultValue={
                          awaitingPayment &&
                          order.channel === 'b2b' &&
                          Number(order.advance_due) > Number(order.amount_paid)
                            ? round2(Number(order.advance_due) - Number(order.amount_paid))
                            : Number(order.balance_due)
                        }
                        hint={`Balance due ${formatINR(Number(order.balance_due), { paise: true })}`}
                      />
                      <SelectField
                        name="method"
                        label="Received by"
                        required
                        defaultValue={order.payment_method === 'cod' ? 'cod' : 'bank_transfer'}
                        options={[
                          { value: 'bank_transfer', label: 'Bank transfer (NEFT / RTGS / IMPS)' },
                          { value: 'upi', label: 'UPI' },
                          { value: 'cheque', label: 'Cheque' },
                          { value: 'cash', label: 'Cash' },
                          { value: 'cod', label: 'COD remittance' },
                        ]}
                      />
                      <TextField
                        name="reference"
                        label="UTR / cheque number"
                        hint="Required for transfer, UPI and cheque"
                      />
                      <SelectField
                        name="kind"
                        label="This is the"
                        defaultValue={
                          order.channel === 'b2b'
                            ? Number(order.amount_paid) > 0
                              ? 'balance'
                              : 'advance'
                            : 'full'
                        }
                        options={[
                          { value: 'advance', label: 'Advance' },
                          { value: 'balance', label: 'Balance' },
                          { value: 'full', label: 'Full payment' },
                          { value: 'other', label: 'Other' },
                        ]}
                      />
                    </div>
                    <TextareaField name="notes" label="Note (staff only)" />
                  </DialogForm>
                ) : null}
                {refundable.length > 0 && orderRefundable > 0 ? (
                  <DialogForm
                    trigger="Issue refund"
                    triggerVariant="outline"
                    title="Issue a refund"
                    description="Razorpay payments are refunded through Razorpay to the original method. For other methods, send the money first, then record it here."
                    action={issueRefundAction}
                    confirm="Refund this amount? This cannot be undone."
                    submitLabel="Refund"
                    submitVariant="destructive"
                  >
                    <input type="hidden" name="order_id" value={order.id} />
                    <IdempotencyKey name="refund_key" />
                    <SelectField
                      name="payment_id"
                      label="Refund against"
                      required
                      options={refundable.map(({ payment, left }) => ({
                        value: payment.id,
                        label: `${METHOD_LABEL[payment.method]} ${formatINR(Number(payment.amount), { paise: true })} · ${formatDate(payment.paid_at ?? payment.created_at)} · up to ${formatINR(Math.min(left, orderRefundable), { paise: true })}${payment.method === 'razorpay' ? ' (sent via Razorpay)' : ' (record only)'}`,
                      }))}
                    />
                    <TextField
                      name="amount"
                      label="Amount (₹)"
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      hint={`Refundable on this order: ${formatINR(orderRefundable, { paise: true })}`}
                    />
                    <TextareaField name="reason" label="Reason" required hint="Shown on the credit note." />
                  </DialogForm>
                ) : null}
              </div>
            }
          >
            {payments.length === 0 ? (
              <p className="p-5 text-sm text-muted-foreground">No payments yet.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Method</TableHead>
                    <TableHead>Reference</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {payments.map((payment) => (
                    <TableRow key={payment.id}>
                      <TableCell className="whitespace-nowrap text-xs">
                        {formatDate(payment.paid_at ?? payment.created_at, 'en', 'datetime')}
                      </TableCell>
                      <TableCell>
                        {METHOD_LABEL[payment.method]}
                        <span className="ml-1 text-xs capitalize text-muted-foreground">
                          · {payment.kind}
                        </span>
                      </TableCell>
                      <TableCell className="max-w-[14rem] text-xs">
                        <span className="break-all font-mono">
                          {payment.utr_number ?? payment.provider_payment_id ?? '—'}
                        </span>
                        {payment.proof_url ? (
                          <a
                            href={privateFileHref('proof', payment.id)}
                            target="_blank"
                            rel="noopener"
                            className="ml-2 inline-flex items-center gap-1 font-sans font-semibold text-brand-strong underline-offset-4 hover:underline"
                          >
                            <Paperclip className="size-3" aria-hidden="true" />
                            Proof
                          </a>
                        ) : null}
                        {payment.notes ? (
                          <p className="mt-0.5 font-sans text-muted-foreground">{payment.notes}</p>
                        ) : null}
                        {payment.verified_by ? (
                          <p className="mt-0.5 font-sans text-muted-foreground">
                            Checked by {people.get(payment.verified_by)?.name ?? 'staff'}
                          </p>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        <ToneBadge tone={PAYMENT_TONE[payment.status]}>
                          {PAYMENT_LABEL[payment.status]}
                        </ToneBadge>
                      </TableCell>
                      <TableCell className="text-right font-medium tabular-nums">
                        {formatINR(Number(payment.amount), { paise: true })}
                      </TableCell>
                      <TableCell className="text-right">
                        {payment.status === 'pending' ? (
                          <div className="flex justify-end gap-1.5">
                            <ActionForm
                              action={verifyPaymentAction}
                              confirm={`Confirm that ${formatINR(Number(payment.amount), { paise: true })} with UTR ${payment.utr_number ?? ''} is in the bank account?`}
                            >
                              <input type="hidden" name="payment_id" value={payment.id} />
                              <input type="hidden" name="decision" value="approve" />
                              <SubmitButton size="sm">Verify</SubmitButton>
                            </ActionForm>
                            <DialogForm
                              trigger="Reject"
                              triggerVariant="ghost"
                              title="Reject this payment"
                              description="The buyer is told that the payment could not be verified and can submit again."
                              action={verifyPaymentAction}
                              submitLabel="Reject payment"
                              submitVariant="destructive"
                            >
                              <input type="hidden" name="payment_id" value={payment.id} />
                              <input type="hidden" name="decision" value="reject" />
                              <TextareaField
                                name="reason"
                                label="Reason (sent to the buyer)"
                                required
                                placeholder="e.g. No credit with this UTR in our account"
                              />
                            </DialogForm>
                          </div>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
            {refunds.length > 0 ? (
              <div className="border-t border-border p-5">
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Refunds
                </h3>
                <ul className="space-y-2 text-sm">
                  {refunds.map((refund) => (
                    <li key={refund.id} className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        {formatDate(refund.created_at, 'en', 'datetime')} · {refund.reason ?? 'Refund'}
                        {refund.credit_note_number ? ` · ${refund.credit_note_number}` : ''}
                        {refund.created_by ? ` · by ${people.get(refund.created_by)?.name ?? 'staff'}` : ''}
                      </span>
                      <span className="flex items-center gap-2">
                        <ToneBadge tone={REFUND_TONE[refund.status]}>{refund.status}</ToneBadge>
                        <span className="font-medium tabular-nums">
                          {formatINR(Number(refund.amount), { paise: true })}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </Panel>

          <Panel
            title="Shipments"
            actions={
              ['confirmed', 'packed', 'returned'].includes(order.status) ? (
                <Button asChild variant="outline" size="sm">
                  <Link href={`/admin/dispatch?q=${encodeURIComponent(order.order_number)}`}>
                    <Truck aria-hidden="true" />
                    Create shipment in Dispatch
                  </Link>
                </Button>
              ) : null
            }
          >
            {shipments.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Nothing shipped yet.
                {order.expected_dispatch_date
                  ? ` Expected dispatch: ${formatDate(order.expected_dispatch_date)}.`
                  : ''}
              </p>
            ) : (
              <ul className="space-y-4">
                {shipments.map((shipment) => (
                  <li key={shipment.id} className="rounded-lg border border-border p-4 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold">
                        {shipment.mode === 'transport'
                          ? `${shipment.transporter_name ?? 'Transport'} · LR ${shipment.lr_number ?? '—'}`
                          : `${shipment.courier ?? 'Courier'} · AWB ${shipment.awb ?? '—'}`}
                      </p>
                      <ToneBadge tone={SHIPMENT_TONE[shipment.status]}>{human(shipment.status)}</ToneBadge>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {[
                        shipment.shipped_at
                          ? `Shipped ${formatDate(shipment.shipped_at, 'en', 'datetime')}`
                          : 'Not handed over yet',
                        shipment.delivered_at
                          ? `Delivered ${formatDate(shipment.delivered_at, 'en', 'datetime')}`
                          : null,
                        shipment.weight_grams ? `${(shipment.weight_grams / 1000).toFixed(2)} kg` : null,
                        shipment.eway_bill_number ? `E-way bill ${shipment.eway_bill_number}` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                    {shipment.failure_reason || shipment.rto_reason ? (
                      <p className="mt-1 text-xs font-medium text-destructive">
                        {shipment.rto_reason
                          ? `RTO: ${shipment.rto_reason}`
                          : `Delivery failed: ${shipment.failure_reason}`}
                      </p>
                    ) : null}
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs font-semibold text-brand-strong">
                      {shipment.tracking_url ? (
                        <a
                          href={shipment.tracking_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 hover:underline"
                        >
                          Track <ExternalLink className="size-3" aria-hidden="true" />
                        </a>
                      ) : null}
                      {shipment.label_url ? (
                        <a
                          href={shipment.label_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="hover:underline"
                        >
                          Print label
                        </a>
                      ) : null}
                      {shipment.lr_copy_url ? (
                        <a
                          href={privateFileHref('lr', shipment.id)}
                          target="_blank"
                          rel="noopener"
                          className="hover:underline"
                        >
                          LR copy
                        </a>
                      ) : null}
                      {shipment.eway_bill_url ? (
                        <a
                          href={privateFileHref('eway', shipment.id)}
                          target="_blank"
                          rel="noopener"
                          className="hover:underline"
                        >
                          E-way bill
                        </a>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          {job ? (
            <Panel
              title="Production"
              actions={
                <Button asChild variant="outline" size="sm">
                  <Link href={`/admin/production?job=${job.id}`}>Open on the board</Link>
                </Button>
              }
            >
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <Badge variant="info">{PRODUCTION_LABELS[job.status].en}</Badge>
                <div
                  className="h-2 min-w-[8rem] flex-1 overflow-hidden rounded-full bg-foreground/10"
                  aria-hidden="true"
                >
                  <div className="h-full bg-ink" style={{ width: `${job.progress_percent}%` }} />
                </div>
                <span className="tabular-nums">{job.progress_percent}%</span>
              </div>
              <DefinitionList
                className="mt-4"
                items={[
                  {
                    label: 'Planned',
                    value: `${formatDate(job.planned_start) || '—'} → ${formatDate(job.planned_end) || '—'}`,
                  },
                  {
                    label: 'Actual',
                    value: `${formatDate(job.actual_start) || '—'} → ${formatDate(job.actual_end) || '—'}`,
                  },
                  {
                    label: 'Assignee',
                    value: (job.assignee_id && people.get(job.assignee_id)?.name) || 'Unassigned',
                  },
                  { label: 'Note shown to the buyer', value: job.notes },
                ]}
              />
            </Panel>
          ) : null}

          <Panel
            title="Timeline"
            description="Everything that happened on this order, newest first. Staff-only entries are marked."
          >
            <ol className="space-y-4">
              {events.map((event) => (
                <li key={event.id} className="relative border-l-2 border-border pl-4 text-sm">
                  <span
                    className="absolute -left-[5px] top-1.5 size-2 rounded-full bg-foreground/40"
                    aria-hidden="true"
                  />
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">
                      {event.event_type === 'status_change' && event.to_status
                        ? `${event.from_status ? `${ORDER_STATUS_LABELS[event.from_status].en} → ` : ''}${ORDER_STATUS_LABELS[event.to_status].en}`
                        : (EVENT_LABEL[event.event_type] ?? human(event.event_type))}
                    </span>
                    {!event.is_customer_visible ? <Badge variant="neutral">Staff only</Badge> : null}
                  </p>
                  {event.note ? <p className="mt-0.5 whitespace-pre-wrap break-words">{event.note}</p> : null}
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {formatDate(event.created_at, 'en', 'datetime')}
                    {event.actor_id
                      ? ` · ${event.actor_id === order.user_id ? 'Customer' : (people.get(event.actor_id)?.name ?? 'Staff')}`
                      : ' · System'}
                  </p>
                </li>
              ))}
            </ol>
          </Panel>
        </div>

        {/* ------------------------------------------------------------------ side */}
        <div className="min-w-0 space-y-5">
          <Panel title="Actions">
            <div className="space-y-5">
              {order.payment_method === 'cod' && awaitingPayment ? (
                <ActionButton
                  action={confirmCodAction.bind(null, order.id)}
                  variant="brand"
                  size="sm"
                  className="w-full"
                  confirm="Have you spoken to the customer and confirmed this COD order?"
                >
                  Confirm COD (phone verified)
                </ActionButton>
              ) : null}

              {order.status === 'on_hold' ? (
                <ActionButton action={releaseOrderAction.bind(null, order.id)} size="sm" className="w-full">
                  Release hold
                </ActionButton>
              ) : statusOptions.length > 0 ? (
                <ActionForm action={updateOrderStatusAction} resetOnSuccess className="space-y-3">
                  <input type="hidden" name="order_id" value={order.id} />
                  <SelectField
                    name="to"
                    label="Move to"
                    required
                    hint="Only the steps allowed from the current status are listed."
                    options={statusOptions.map((s) => ({ value: s, label: ORDER_STATUS_LABELS[s].en }))}
                  />
                  <TextareaField name="note" label="Note" placeholder="Optional. Shown on the timeline." />
                  <CheckField
                    name="customer_visible"
                    label="Show to the customer and notify them"
                    hint="Unticked: a staff-only timeline entry, no e-mail / WhatsApp."
                    defaultChecked
                  />
                  <SubmitButton size="sm" className="w-full">
                    Update status
                  </SubmitButton>
                </ActionForm>
              ) : (
                <p className="text-sm text-muted-foreground">
                  This order is closed. No further status changes.
                </p>
              )}

              <ActionForm
                action={setExpectedDispatchAction}
                className="flex items-end gap-2 border-t border-border pt-4"
              >
                <input type="hidden" name="order_id" value={order.id} />
                <TextField
                  name="expected_dispatch_date"
                  label="Expected dispatch date"
                  type="date"
                  className="flex-1"
                  defaultValue={order.expected_dispatch_date ?? ''}
                />
                <SubmitButton size="sm" variant="secondary" className="h-10">
                  Save
                </SubmitButton>
              </ActionForm>

              {canTransition(order.status, 'on_hold') || canTransition(order.status, 'cancelled') ? (
                <div className="flex flex-wrap gap-2 border-t border-border pt-4">
                  {canTransition(order.status, 'on_hold') ? (
                    <DialogForm
                      trigger="Put on hold"
                      title="Put this order on hold"
                      description="Work stops until the hold is released. The customer is not notified."
                      action={holdOrderAction}
                      submitLabel="Put on hold"
                    >
                      <input type="hidden" name="order_id" value={order.id} />
                      <TextareaField name="note" label="Reason (staff only)" required />
                    </DialogForm>
                  ) : null}
                  {canTransition(order.status, 'cancelled') ? (
                    <DialogForm
                      trigger="Cancel order"
                      triggerVariant="ghost"
                      triggerClassName="text-destructive hover:text-destructive"
                      title="Cancel this order"
                      description="Reserved stock is released and the customer is notified. Money already received must be refunded separately."
                      action={cancelOrderAction}
                      confirm={`Cancel ${order.order_number}? This cannot be undone.`}
                      submitLabel="Cancel order"
                      submitVariant="destructive"
                    >
                      <input type="hidden" name="order_id" value={order.id} />
                      <TextareaField name="reason" label="Reason (shown to the customer)" required />
                    </DialogForm>
                  ) : null}
                </div>
              ) : null}
            </div>
          </Panel>

          <Panel title="Customer">
            <DefinitionList
              className="sm:grid-cols-1"
              items={[
                {
                  label: customer.isGuest ? 'Guest checkout' : 'Account',
                  value: order.user_id ? (
                    <Link
                      href={`/admin/customers/${order.user_id}`}
                      className="font-medium underline-offset-4 hover:underline"
                    >
                      {customer.name}
                    </Link>
                  ) : (
                    customer.name
                  ),
                },
                { label: 'Business', value: customer.business },
                { label: 'GSTIN', value: order.buyer_gst_number },
                {
                  label: 'Phone',
                  value: customer.phone ? (
                    <span className="flex flex-wrap gap-x-3">
                      <a href={telLink(customer.phone)} className="underline-offset-4 hover:underline">
                        {customer.phone}
                      </a>
                      <a
                        href={whatsappLink(
                          customer.phone,
                          `Hello ${customer.name}, regarding your order ${order.order_number}: `,
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-semibold text-[#0f7a41] underline-offset-4 hover:underline"
                      >
                        WhatsApp
                      </a>
                    </span>
                  ) : null,
                },
                {
                  label: 'Email',
                  value: customer.email ? (
                    <a
                      href={`mailto:${customer.email}`}
                      className="break-all underline-offset-4 hover:underline"
                    >
                      {customer.email}
                    </a>
                  ) : null,
                },
                { label: 'Language', value: order.language === 'hi' ? 'Hindi' : 'English' },
                {
                  label: 'From quote',
                  value: quote ? (
                    <Link href={`/admin/quotes/${quote.id}`} className="underline-offset-4 hover:underline">
                      {quote.quote_number}
                    </Link>
                  ) : null,
                },
                { label: 'Customer note', value: order.customer_notes },
              ].filter((row) => row.value)}
            />
          </Panel>

          <Panel
            title="Delivery address"
            actions={
              addressEditable ? (
                <DialogForm
                  trigger="Edit"
                  triggerVariant="ghost"
                  title="Correct the delivery address"
                  description="Use this before dispatch, or after a failed delivery so the parcel can be sent again."
                  action={correctAddressAction}
                  submitLabel="Save address"
                  wide
                >
                  <input type="hidden" name="order_id" value={order.id} />
                  <AddressFields defaults={shipping} />
                </DialogForm>
              ) : null
            }
          >
            {shipping ? (
              <address className="text-sm not-italic leading-relaxed">
                <span className="font-semibold">{shipping.name}</span>
                {shipping.business_name ? <span className="block">{shipping.business_name}</span> : null}
                <span className="block">{formatAddress(shipping)}</span>
                <span className="block text-muted-foreground">{shipping.phone}</span>
              </address>
            ) : (
              <p className="text-sm text-muted-foreground">No address on file.</p>
            )}
            {billing && formatAddress(billing) !== formatAddress(shipping) ? (
              <div className="mt-4 border-t border-border pt-4">
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Billing address
                </p>
                <address className="mt-1 text-sm not-italic leading-relaxed">
                  <span className="font-semibold">{billing.business_name ?? billing.name}</span>
                  <span className="block">{formatAddress(billing)}</span>
                  {billing.gst_number ? <span className="block">GSTIN {billing.gst_number}</span> : null}
                </address>
              </div>
            ) : null}
            <p className="mt-3 text-xs text-muted-foreground">
              Place of supply: {order.place_of_supply ?? shipping?.state ?? '—'} (
              {interState ? 'IGST' : 'CGST + SGST'})
            </p>
          </Panel>

          {returns.length > 0 ? (
            <Panel title="Returns & claims">
              <ul className="space-y-2 text-sm">
                {returns.map((request) => (
                  <li key={request.id} className="flex items-center justify-between gap-2">
                    <Link
                      href={`/admin/returns/${request.id}`}
                      className="capitalize underline-offset-4 hover:underline"
                    >
                      {human(request.type)} · {formatDate(request.created_at)}
                    </Link>
                    <Badge variant="neutral" className="capitalize">
                      {request.status}
                    </Badge>
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}

          <InternalNotes entityType="order" entityId={order.id} notes={notes} />
        </div>
      </div>
    </>
  );
}
