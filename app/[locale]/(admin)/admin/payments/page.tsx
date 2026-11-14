import { Paperclip } from 'lucide-react';
import Link from 'next/link';
import { DialogForm } from '@/components/admin/orders/DialogForm';
import { TextareaField } from '@/components/admin/orders/fields';
import { PageHeader, Pagination, Panel } from '@/components/admin/ui';
import { ActionForm, SubmitButton } from '@/components/forms/ActionForm';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/misc';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { listParams, type SearchParams } from '@/lib/admin/list';
import { customerOf, fetchPendingPayments, privateFileHref } from '@/lib/admin/orders';
import { verifyPaymentAction } from '@/lib/admin/orders-actions';
import { requirePermission } from '@/lib/auth/session';
import { formatDate, formatINR } from '@/lib/utils';

export const metadata = { title: 'Payments to verify' };

/** Bank-transfer / UPI proofs submitted by buyers, oldest first, for fast verification against the bank statement. */
export default async function PaymentsQueuePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requirePermission('orders');
  const sp = await searchParams;
  const list = listParams(sp);
  const { rows, total, people } = await fetchPendingPayments(list);

  return (
    <>
      <PageHeader
        title="Payments to verify"
        description="Buyers who paid by bank transfer or UPI submit the UTR here. Match it with the bank statement, then verify. Verifying confirms the order automatically once enough has been received."
      />
      {rows.length === 0 ? (
        <EmptyState
          title="Nothing to verify"
          description="New payment proofs appear here the moment a buyer submits one."
        />
      ) : (
        <Panel padded={false}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Submitted</TableHead>
                <TableHead>For</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>UTR / reference</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead>Proof</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((payment) => {
                const customer = payment.order ? customerOf(payment.order, people) : null;
                const amount = Number(payment.amount);
                return (
                  <TableRow key={payment.id}>
                    <TableCell className="whitespace-nowrap text-xs">
                      {formatDate(payment.created_at, 'en', 'datetime')}
                    </TableCell>
                    <TableCell>
                      {payment.order ? (
                        <>
                          <Link
                            href={`/admin/orders/${payment.order.id}`}
                            className="font-semibold underline-offset-4 hover:underline"
                          >
                            {payment.order.order_number}
                          </Link>
                          <p className="text-xs text-muted-foreground">
                            {payment.order.channel === 'b2b'
                              ? `Advance ${formatINR(Number(payment.order.advance_due))} · balance ${formatINR(Number(payment.order.balance_due))}`
                              : `Order total ${formatINR(Number(payment.order.total))}`}
                          </p>
                        </>
                      ) : payment.sample ? (
                        <>
                          <Link
                            href={`/admin/samples/${payment.sample.id}`}
                            className="font-semibold underline-offset-4 hover:underline"
                          >
                            {payment.sample.sample_number}
                          </Link>
                          <p className="text-xs text-muted-foreground">
                            Sample · {payment.sample.product_name}
                          </p>
                        </>
                      ) : (
                        '—'
                      )}
                    </TableCell>
                    <TableCell>
                      {customer ? (
                        <>
                          <p className="font-medium">{customer.business ?? customer.name}</p>
                          <p className="text-xs text-muted-foreground">
                            {customer.phone ?? customer.email ?? ''}
                          </p>
                        </>
                      ) : (
                        '—'
                      )}
                    </TableCell>
                    <TableCell>
                      <span className="break-all font-mono text-xs">{payment.utr_number ?? '—'}</span>
                      <Badge variant="outline" className="ml-2 uppercase">
                        {payment.method === 'bank_transfer' ? 'Bank' : payment.method}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">
                      {formatINR(amount, { paise: true })}
                    </TableCell>
                    <TableCell>
                      {payment.proof_url ? (
                        <a
                          href={privateFileHref('proof', payment.id)}
                          target="_blank"
                          rel="noopener"
                          className="inline-flex items-center gap-1 text-sm font-semibold text-brand-strong underline-offset-4 hover:underline"
                        >
                          <Paperclip className="size-3.5" aria-hidden="true" />
                          View
                        </a>
                      ) : (
                        <span className="text-xs text-muted-foreground">None</span>
                      )}
                    </TableCell>
                    <TableCell>
                      {payment.order ? (
                        <div className="flex justify-end gap-1.5">
                          <ActionForm
                            action={verifyPaymentAction}
                            confirm={`Confirm that ${formatINR(amount, { paise: true })} with UTR ${payment.utr_number ?? ''} is in the bank account?`}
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
                      ) : payment.sample ? (
                        <div className="flex justify-end">
                          <Button asChild variant="outline" size="sm">
                            <Link href={`/admin/samples/${payment.sample.id}`}>Open sample</Link>
                          </Button>
                        </div>
                      ) : null}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Panel>
      )}
      <Pagination
        page={list.page}
        pageSize={list.pageSize}
        total={total}
        searchParams={sp}
        basePath="/admin/payments"
      />
    </>
  );
}
