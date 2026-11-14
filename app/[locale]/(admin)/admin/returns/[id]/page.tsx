import Link from 'next/link';
import { notFound } from 'next/navigation';
import { InternalNotes } from '@/components/admin/orders/InternalNotes';
import { SelectField, TextareaField } from '@/components/admin/orders/fields';
import { DefinitionList, OrderStatusBadge, PageHeader, Panel, ToneBadge } from '@/components/admin/ui';
import { ActionForm, SubmitButton } from '@/components/forms/ActionForm';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/misc';
import { privateFileHref } from '@/lib/admin/orders';
import {
  RETURN_NEXT,
  RETURN_STATUS_LABELS,
  RETURN_STATUS_TONE,
  RETURN_TYPE_LABELS,
  getReturnDetail,
} from '@/lib/admin/returns';
import { updateReturnAction } from '@/lib/admin/returns-actions';
import { requirePermission } from '@/lib/auth/session';
import { formatDate, formatINR, telLink } from '@/lib/utils';

export const metadata = { title: 'Return request' };

export default async function ReturnDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission('orders');
  const { id } = await params;
  const detail = await getReturnDetail(id);
  if (!detail) notFound();
  const { request, order, customer, items, photoCount, refunds, handler, notes } = detail;
  const next = RETURN_NEXT[request.status];
  const refundable = Number(order.amount_paid) - Number(order.amount_refunded);

  return (
    <>
      <PageHeader
        back={{ href: '/admin/returns', label: 'Returns' }}
        title={
          <span className="flex flex-wrap items-center gap-2.5">
            {RETURN_TYPE_LABELS[request.type]} · {order.order_number}
            <ToneBadge tone={RETURN_STATUS_TONE[request.status]}>
              {RETURN_STATUS_LABELS[request.status]}
            </ToneBadge>
          </span>
        }
        description={`Requested ${formatDate(request.created_at, 'en', 'datetime')} by ${customer.name}`}
        actions={
          <Button asChild variant="outline" size="sm">
            <Link href={`/admin/orders/${order.id}`}>Open order</Link>
          </Button>
        }
      />

      <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(20rem,1fr)]">
        <div className="min-w-0 space-y-5">
          <Panel title="Request">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Customer&apos;s reason
            </p>
            <p className="mt-1 whitespace-pre-wrap break-words text-sm">{request.reason}</p>

            <p className="mt-5 text-xs font-medium uppercase tracking-wide text-muted-foreground">Items</p>
            {items.length === 0 ? (
              <p className="mt-1 text-sm text-muted-foreground">Whole order.</p>
            ) : (
              <ul className="mt-1 divide-y divide-border text-sm">
                {items.map((item, index) => (
                  <li key={index} className="flex items-center justify-between gap-3 py-2">
                    <span>
                      {item.name}
                      {item.variant ? <span className="text-muted-foreground"> · {item.variant}</span> : null}
                    </span>
                    <span className="tabular-nums">
                      {item.qty}
                      {item.orderedQty !== null ? (
                        <span className="text-muted-foreground"> of {item.orderedQty}</span>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
            )}

            <p className="mt-5 text-xs font-medium uppercase tracking-wide text-muted-foreground">Photos</p>
            {photoCount === 0 ? (
              <p className="mt-1 text-sm text-muted-foreground">No photos were uploaded.</p>
            ) : (
              <ul className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {Array.from({ length: photoCount }, (_, index) => (
                  <li key={index}>
                    <a
                      href={privateFileHref('return', request.id, index)}
                      target="_blank"
                      rel="noopener"
                      className="block overflow-hidden rounded-lg border border-border bg-foreground/5 hover:border-foreground"
                    >
                      {/* Private bucket: served through the staff-only signed-URL route, so next/image cannot optimise it. */}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={privateFileHref('return', request.id, index)}
                        alt={`Photo ${index + 1} from the customer`}
                        loading="lazy"
                        className="aspect-square w-full object-cover"
                      />
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Decision" description="The customer is notified by e-mail / WhatsApp with your note.">
            {request.resolution_notes ? (
              <Alert tone="neutral" title="Latest note to the customer" className="mb-4">
                {request.resolution_notes}
                {handler ? (
                  <span className="block text-xs text-muted-foreground">by {handler.name}</span>
                ) : null}
              </Alert>
            ) : null}
            {next.length === 0 ? (
              <p className="text-sm text-muted-foreground">This request is closed.</p>
            ) : (
              <ActionForm
                action={updateReturnAction}
                confirm="Update this request and notify the customer?"
                className="space-y-4"
              >
                <input type="hidden" name="return_id" value={request.id} />
                <SelectField
                  name="status"
                  label="Mark as"
                  required
                  options={next.map((status) => ({ value: status, label: RETURN_STATUS_LABELS[status] }))}
                  hint={
                    next.includes('refunded')
                      ? 'Before “Refunded”: issue the refund on the order page. Before “Exchanged”: ship the replacement.'
                      : undefined
                  }
                />
                <TextareaField
                  name="resolution_notes"
                  label="Note to the customer"
                  hint="Required when rejecting. E.g. pickup details, where to send the goods, why it was declined."
                />
                <SubmitButton size="sm">Update request</SubmitButton>
              </ActionForm>
            )}
          </Panel>
        </div>

        <div className="min-w-0 space-y-5">
          <Panel title="Order">
            <DefinitionList
              className="sm:grid-cols-1"
              items={[
                {
                  label: 'Order',
                  value: (
                    <span className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/admin/orders/${order.id}`}
                        className="font-medium underline-offset-4 hover:underline"
                      >
                        {order.order_number}
                      </Link>
                      <OrderStatusBadge status={order.status} />
                      <Badge variant="outline">{order.channel === 'b2b' ? 'B2B' : 'D2C'}</Badge>
                    </span>
                  ),
                },
                { label: 'Customer', value: customer.name },
                {
                  label: 'Phone',
                  value: customer.phone ? (
                    <a href={telLink(customer.phone)} className="underline-offset-4 hover:underline">
                      {customer.phone}
                    </a>
                  ) : null,
                },
                { label: 'Email', value: customer.email },
                { label: 'Order total', value: formatINR(Number(order.total), { paise: true }) },
                {
                  label: 'Paid / refunded',
                  value: `${formatINR(Number(order.amount_paid), { paise: true })} / ${formatINR(Number(order.amount_refunded), { paise: true })}`,
                },
              ].filter((row) => row.value)}
            />
            {refunds.length > 0 ? (
              <ul className="mt-4 space-y-1 border-t border-border pt-4 text-sm">
                {refunds.map((refund) => (
                  <li key={refund.id} className="flex justify-between gap-2">
                    <span>
                      Refund · {formatDate(refund.created_at)} ·{' '}
                      <span className="capitalize">{refund.status}</span>
                    </span>
                    <span className="tabular-nums">{formatINR(Number(refund.amount), { paise: true })}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            {refundable > 0 && request.status !== 'rejected' && request.status !== 'closed' ? (
              <Button asChild variant="secondary" size="sm" className="mt-4 w-full">
                <Link href={`/admin/orders/${order.id}`}>Issue refund on the order</Link>
              </Button>
            ) : null}
          </Panel>
          <InternalNotes entityType="return" entityId={request.id} notes={notes} />
        </div>
      </div>
    </>
  );
}
