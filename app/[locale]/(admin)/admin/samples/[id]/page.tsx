import { Paperclip } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { DialogForm } from '@/components/admin/orders/DialogForm';
import { InternalNotes } from '@/components/admin/orders/InternalNotes';
import { CheckField, SelectField, TextField, TextareaField } from '@/components/admin/orders/fields';
import { DefinitionList, PageHeader, Panel, ToneBadge } from '@/components/admin/ui';
import { ActionForm, SubmitButton } from '@/components/forms/ActionForm';
import { Alert } from '@/components/ui/misc';
import { customizationSummary, parseAddress, privateFileHref } from '@/lib/admin/orders';
import { SAMPLE_STATUS_LABELS, SAMPLE_STATUS_TONE, getSampleDetail, sampleBuyer } from '@/lib/admin/samples';
import {
  dispatchSampleAction,
  markSamplePaidAction,
  rejectSamplePaymentAction,
  sampleOutcomeAction,
  setSampleChargesAction,
} from '@/lib/admin/samples-actions';
import { requirePermission } from '@/lib/auth/session';
import { getSiteSettings } from '@/lib/data/settings';
import { fallbackTrackingUrl } from '@/lib/shipping/provider';
import { formatDate, formatINR, telLink } from '@/lib/utils';
import { formatAddress } from '@/lib/validation/india';

export const metadata = { title: 'Sample' };

export default async function SampleDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission('quotes');
  const { id } = await params;
  const [detail, settings] = await Promise.all([getSampleDetail(id), getSiteSettings()]);
  if (!detail) notFound();
  const { sample, payments, notes } = detail;
  const buyer = sampleBuyer(sample);
  const address = parseAddress(sample.shipping_address);
  const custom = customizationSummary(sample.customization);
  const due = Number(sample.sample_charge) + Number(sample.shipping_charge);
  const pending = payments.filter((p) => p.status === 'pending');
  const closed = sample.status === 'approved' || sample.status === 'rejected';
  const tracking = fallbackTrackingUrl(sample.courier, sample.awb);
  // A brand-new request has no charge yet: suggest the standard charge from Site settings → Commerce.
  const chargeUnset = sample.status === 'requested' && due === 0;

  return (
    <>
      <PageHeader
        back={{ href: '/admin/samples', label: 'Samples' }}
        title={
          <span className="flex flex-wrap items-center gap-2.5">
            {sample.sample_number}
            <ToneBadge tone={SAMPLE_STATUS_TONE[sample.status]}>
              {SAMPLE_STATUS_LABELS[sample.status]}
            </ToneBadge>
          </span>
        }
        description={`Requested ${formatDate(sample.created_at, 'en', 'datetime')}`}
      />

      <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(20rem,1fr)]">
        <div className="min-w-0 space-y-5">
          <Panel title="Sample">
            <DefinitionList
              items={[
                { label: 'Product', value: sample.product_name },
                { label: 'Variant', value: sample.variant_label },
                { label: 'Quantity', value: `${sample.qty} pc${sample.qty === 1 ? '' : 's'}` },
                { label: 'Customization', value: custom.length ? custom.join(' · ') : 'None' },
                {
                  label: 'Sample charge',
                  value: `${formatINR(Number(sample.sample_charge))} + ${formatINR(Number(sample.shipping_charge))} shipping`,
                },
                {
                  label: 'Adjusted against the bulk order',
                  value: sample.refundable_against_order ? 'Yes' : 'No',
                },
                {
                  label: 'Tracking',
                  value: sample.awb ? (
                    tracking ? (
                      <a
                        href={tracking}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline underline-offset-4"
                      >
                        {sample.courier} · {sample.awb}
                      </a>
                    ) : (
                      `${sample.courier ?? ''} · ${sample.awb}`
                    )
                  ) : null,
                },
                { label: 'Feedback', value: sample.feedback },
              ]}
            />
          </Panel>

          {sample.status === 'requested' ? (
            <Panel
              title="1 · Charges"
              description="Set what the buyer pays for this sample. They are notified with the amount."
            >
              {chargeUnset ? (
                <Alert tone="info" className="mb-4">
                  No charge has been set yet. The standard sample charge in Site settings is{' '}
                  {formatINR(settings.commerce.sample_charge)}
                  {settings.commerce.sample_refundable_against_order
                    ? ', adjusted against the bulk order'
                    : ''}
                  .
                </Alert>
              ) : null}
              <ActionForm action={setSampleChargesAction} className="space-y-4">
                <input type="hidden" name="sample_id" value={sample.id} />
                <div className="grid gap-3 sm:grid-cols-2">
                  <TextField
                    name="sample_charge"
                    label="Sample charge (₹)"
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    defaultValue={
                      chargeUnset ? settings.commerce.sample_charge : Number(sample.sample_charge)
                    }
                  />
                  <TextField
                    name="shipping_charge"
                    label="Shipping (₹)"
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    defaultValue={Number(sample.shipping_charge)}
                  />
                </div>
                <CheckField
                  name="refundable_against_order"
                  label="Adjust this charge against the bulk order"
                  defaultChecked={
                    chargeUnset
                      ? settings.commerce.sample_refundable_against_order
                      : sample.refundable_against_order
                  }
                />
                <SubmitButton size="sm" variant="secondary">
                  Save charges
                </SubmitButton>
              </ActionForm>
            </Panel>
          ) : null}

          <Panel title={sample.status === 'requested' ? '2 · Payment' : 'Payment'}>
            {payments.length > 0 ? (
              <ul className="divide-y divide-border text-sm">
                {payments.map((payment) => (
                  <li
                    key={payment.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                  >
                    <div>
                      <p className="font-medium">
                        {formatINR(Number(payment.amount), { paise: true })} ·{' '}
                        <span className="capitalize">{payment.method.replace('_', ' ')}</span> ·{' '}
                        <span className="capitalize">
                          {payment.status === 'captured' ? 'received' : payment.status}
                        </span>
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {formatDate(payment.paid_at ?? payment.created_at, 'en', 'datetime')}
                        {payment.utr_number ? ` · UTR ${payment.utr_number}` : ''}
                        {payment.notes ? ` · ${payment.notes}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {payment.proof_url ? (
                        <a
                          href={privateFileHref('proof', payment.id)}
                          target="_blank"
                          rel="noopener"
                          className="inline-flex items-center gap-1 text-xs font-semibold text-brand-strong underline-offset-4 hover:underline"
                        >
                          <Paperclip className="size-3" aria-hidden="true" />
                          Proof
                        </a>
                      ) : null}
                      {payment.status === 'pending' && sample.status === 'requested' ? (
                        <>
                          <ActionForm
                            action={markSamplePaidAction}
                            confirm={`Confirm that ${formatINR(Number(payment.amount), { paise: true })} with UTR ${payment.utr_number ?? ''} is in the bank account?`}
                          >
                            <input type="hidden" name="sample_id" value={sample.id} />
                            <input type="hidden" name="payment_id" value={payment.id} />
                            <SubmitButton size="sm">Verify &amp; mark paid</SubmitButton>
                          </ActionForm>
                          <DialogForm
                            trigger="Reject"
                            triggerVariant="ghost"
                            title="Reject this payment"
                            action={rejectSamplePaymentAction}
                            submitLabel="Reject payment"
                            submitVariant="destructive"
                          >
                            <input type="hidden" name="payment_id" value={payment.id} />
                            <TextareaField name="reason" label="Reason" required />
                          </DialogForm>
                        </>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            ) : sample.status !== 'requested' ? (
              <p className="text-sm text-muted-foreground">No payment was needed for this sample.</p>
            ) : null}

            {sample.status === 'requested' && pending.length === 0 ? (
              due > 0 ? (
                <ActionForm
                  action={markSamplePaidAction}
                  className={payments.length > 0 ? 'mt-4 space-y-4 border-t border-border pt-4' : 'space-y-4'}
                >
                  <input type="hidden" name="sample_id" value={sample.id} />
                  <p className="text-sm text-muted-foreground">
                    The buyer has not submitted a payment online. If you received {formatINR(due)} directly,
                    record it here.
                  </p>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <TextField
                      name="amount"
                      label="Amount (₹)"
                      type="number"
                      min="0"
                      step="0.01"
                      required
                      defaultValue={due}
                    />
                    <SelectField
                      name="method"
                      label="Received by"
                      required
                      options={[
                        { value: 'upi', label: 'UPI' },
                        { value: 'bank_transfer', label: 'Bank transfer' },
                        { value: 'cash', label: 'Cash' },
                        { value: 'cheque', label: 'Cheque' },
                      ]}
                    />
                    <TextField name="reference" label="UTR / cheque no." />
                  </div>
                  <SubmitButton size="sm">Record payment &amp; mark paid</SubmitButton>
                </ActionForm>
              ) : (
                <ActionForm action={markSamplePaidAction} confirm="Send this sample free of charge?">
                  <input type="hidden" name="sample_id" value={sample.id} />
                  <p className="mb-3 text-sm text-muted-foreground">
                    The charge is ₹0. Set a charge above, or approve it as a free sample.
                  </p>
                  <SubmitButton size="sm" variant="secondary">
                    Approve as free sample
                  </SubmitButton>
                </ActionForm>
              )
            ) : null}
          </Panel>

          {sample.status === 'paid' ? (
            <Panel
              title="Dispatch the sample"
              description="The buyer is notified with the courier and tracking number."
            >
              <ActionForm action={dispatchSampleAction} className="space-y-4">
                <input type="hidden" name="sample_id" value={sample.id} />
                <div className="grid gap-3 sm:grid-cols-2">
                  <TextField
                    name="courier"
                    label="Courier"
                    required
                    placeholder="e.g. Delhivery, DTDC, India Post"
                  />
                  <TextField name="awb" label="AWB / tracking number" required />
                </div>
                <SubmitButton size="sm">Mark dispatched</SubmitButton>
              </ActionForm>
            </Panel>
          ) : null}

          {!closed ? (
            <Panel
              title="Buyer's verdict"
              description={
                sample.status === 'dispatched'
                  ? 'Record what the buyer said about the sample.'
                  : 'A sample can be approved after dispatch. You can close a request you cannot fulfil as rejected.'
              }
            >
              <ActionForm action={sampleOutcomeAction} className="space-y-4">
                <input type="hidden" name="sample_id" value={sample.id} />
                <SelectField
                  name="outcome"
                  label="Outcome"
                  required
                  options={[
                    ...(sample.status === 'dispatched'
                      ? [{ value: 'approved', label: 'Approved by the buyer' }]
                      : []),
                    { value: 'rejected', label: 'Rejected / closed' },
                  ]}
                />
                <TextareaField
                  name="feedback"
                  label="Feedback / reason"
                  hint="Required when rejecting. The buyer can see this."
                />
                <SubmitButton size="sm" variant="secondary">
                  Save outcome
                </SubmitButton>
              </ActionForm>
            </Panel>
          ) : null}
        </div>

        <div className="min-w-0 space-y-5">
          <Panel title="Buyer">
            <DefinitionList
              className="sm:grid-cols-1"
              items={[
                {
                  label: 'Name',
                  value: sample.user_id ? (
                    <Link
                      href={`/admin/customers/${sample.user_id}`}
                      className="underline-offset-4 hover:underline"
                    >
                      {buyer.name}
                    </Link>
                  ) : (
                    buyer.name
                  ),
                },
                {
                  label: 'Phone',
                  value: buyer.phone ? (
                    <a href={telLink(buyer.phone)} className="underline-offset-4 hover:underline">
                      {buyer.phone}
                    </a>
                  ) : null,
                },
                { label: 'Email', value: buyer.email },
                {
                  label: 'Quote',
                  value: sample.quote ? (
                    <Link
                      href={`/admin/quotes/${sample.quote.id}`}
                      className="underline-offset-4 hover:underline"
                    >
                      {sample.quote.quote_number}
                    </Link>
                  ) : null,
                },
                {
                  label: 'Ship to',
                  value: address ? (
                    <span>
                      {address.name}, {formatAddress(address)} · {address.phone}
                    </span>
                  ) : (
                    'No address given yet'
                  ),
                },
              ].filter((row) => row.value)}
            />
          </Panel>
          <InternalNotes entityType="sample" entityId={sample.id} notes={notes} />
        </div>
      </div>
    </>
  );
}
