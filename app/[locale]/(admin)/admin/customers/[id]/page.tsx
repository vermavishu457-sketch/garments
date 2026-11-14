import { ExternalLink } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { WhatsAppIcon } from '@/components/blocks/shared/icons';
import {
  DefinitionList,
  OrderStatusBadge,
  PageHeader,
  Panel,
  QuoteStatusBadge,
  StatCard,
} from '@/components/admin/ui';
import { ActionForm, FieldError, FormError, SubmitButton } from '@/components/forms/ActionForm';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/input';
import { Alert } from '@/components/ui/misc';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  B2B_STATUS_LABELS,
  BUSINESS_TYPE_LABELS,
  creditTermsLabel,
  getCustomer,
  type B2bStatus,
} from '@/lib/admin/customers';
import { addCustomerNote, approveB2b, rejectB2b, updateCredit } from '@/lib/admin/customers-actions';
import { istDay } from '@/lib/admin/dashboard';
import { can } from '@/lib/auth/permissions';
import { requirePermission } from '@/lib/auth/session';
import { getSiteSettings } from '@/lib/data/settings';
import { isSupabaseConfigured } from '@/lib/env';
import { isAdminClientConfigured } from '@/lib/supabase/admin';
import { formatDate, formatINR, telLink, whatsappLink } from '@/lib/utils';
import { formatAddress } from '@/lib/validation/india';
import { CreditFields } from '../CreditFields';
import { GstCheck } from '../GstCheck';

export const metadata = { title: 'Customer' };

const B2B_BADGE: Record<B2bStatus, BadgeProps['variant']> = {
  none: 'neutral',
  pending: 'warning',
  approved: 'success',
  rejected: 'danger',
};

export default async function CustomerDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission('customers');
  const { id } = await params;
  if (!isSupabaseConfigured || !isAdminClientConfigured()) notFound();

  const [detail, settings] = await Promise.all([getCustomer(id), getSiteSettings()]);
  if (!detail) notFound();
  const { profile, gst, addresses, orders, quotes, notes, totals, reviewer } = detail;
  const name =
    profile.full_name || profile.business_name || profile.email || profile.phone || 'Unnamed account';
  const canOrders = can(user.profile, 'orders');
  const canQuotes = can(user.profile, 'quotes');
  const isTeam = profile.role === 'admin' || profile.role === 'staff';
  const today = istDay(new Date());

  return (
    <>
      <PageHeader
        back={{ href: '/admin/customers', label: 'Customers' }}
        title={
          <span className="flex flex-wrap items-center gap-2.5">
            {name}
            <Badge variant={B2B_BADGE[profile.b2b_status]}>{B2B_STATUS_LABELS[profile.b2b_status]}</Badge>
            {isTeam ? (
              <Badge variant="default" className="capitalize">
                {profile.role}
              </Badge>
            ) : null}
          </span>
        }
        description={`Customer since ${formatDate(profile.created_at, 'en', 'long')}`}
        actions={
          profile.phone ? (
            <Button asChild variant="whatsapp" size="sm">
              <a
                href={whatsappLink(
                  profile.phone,
                  profile.preferred_language === 'hi'
                    ? `नमस्ते ${profile.full_name ?? ''} जी, ${settings.brand.name} से बात कर रहे हैं।`
                    : `Hello ${profile.full_name ?? ''}, this is ${settings.brand.name}.`,
                )}
                target="_blank"
                rel="noopener noreferrer"
              >
                <WhatsAppIcon aria-hidden="true" />
                WhatsApp
              </a>
            </Button>
          ) : null
        }
      />

      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <StatCard label="Orders" value={totals.orders} hint="Excluding cancelled" />
        <StatCard label="Lifetime value" value={formatINR(totals.spent)} hint="Confirmed orders, incl. GST" />
        <StatCard
          label="Outstanding balance"
          value={formatINR(totals.outstanding)}
          tone={totals.outstanding > 0 ? 'warning' : 'neutral'}
          hint={
            profile.b2b_status === 'approved'
              ? `Credit limit ${formatINR(Number(profile.credit_limit))}`
              : undefined
          }
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-5">
          <Panel title="Profile">
            <DefinitionList
              items={[
                { label: 'Name', value: profile.full_name },
                {
                  label: 'E-mail',
                  value: profile.email ? (
                    <a href={`mailto:${profile.email}`} className="break-all hover:underline">
                      {profile.email}
                    </a>
                  ) : null,
                },
                {
                  label: 'Phone',
                  value: profile.phone ? (
                    <a href={telLink(profile.phone)} className="hover:underline">
                      {profile.phone}
                    </a>
                  ) : null,
                },
                { label: 'Location', value: [profile.city, profile.state].filter(Boolean).join(', ') },
                { label: 'Language', value: profile.preferred_language === 'hi' ? 'Hindi' : 'English' },
                {
                  label: 'Messaging consent',
                  value:
                    [
                      profile.whatsapp_opt_in ? 'WhatsApp updates' : null,
                      profile.marketing_opt_in ? 'Marketing' : null,
                    ]
                      .filter(Boolean)
                      .join(', ') || 'Transactional only',
                },
                { label: 'Business name', value: profile.business_name },
                {
                  label: 'Business type',
                  value: profile.business_type ? BUSINESS_TYPE_LABELS[profile.business_type] : null,
                },
                { label: 'Expected monthly volume', value: profile.expected_monthly_volume },
                { label: 'PAN', value: profile.pan },
              ]}
            />
          </Panel>

          <Panel
            title="Orders"
            description={totals.ordersShown >= 100 ? 'Showing the 100 most recent orders' : undefined}
            padded={orders.length === 0}
          >
            {orders.length === 0 ? (
              <p className="text-sm text-muted-foreground">No orders on this account yet.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Order</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Channel</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                    <TableHead className="text-right">Paid</TableHead>
                    <TableHead className="text-right">Balance</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {orders.map((order) => {
                    const balance = Number(order.balance_due);
                    const overdue =
                      balance > 0 && order.credit_due_date !== null && order.credit_due_date < today;
                    return (
                      <TableRow key={order.id}>
                        <TableCell className="font-medium">
                          {canOrders ? (
                            <Link href={`/admin/orders/${order.id}`} className="hover:underline">
                              {order.order_number}
                            </Link>
                          ) : (
                            order.order_number
                          )}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                          {formatDate(order.created_at)}
                        </TableCell>
                        <TableCell className="uppercase">{order.channel}</TableCell>
                        <TableCell>
                          <OrderStatusBadge status={order.status} />
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {formatINR(Number(order.total))}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {formatINR(Number(order.amount_paid))}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {balance > 0 && order.status !== 'cancelled' ? (
                            <>
                              <span className="font-semibold">{formatINR(balance)}</span>
                              {order.credit_due_date ? (
                                <span
                                  className={`block text-xs ${overdue ? 'font-semibold text-red-700' : 'text-muted-foreground'}`}
                                >
                                  {overdue ? 'Overdue since' : 'Due'} {formatDate(order.credit_due_date)}
                                </span>
                              ) : null}
                            </>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </Panel>

          <Panel title="Quotes (RFQ)" padded={quotes.length === 0}>
            {quotes.length === 0 ? (
              <p className="text-sm text-muted-foreground">No quote requests from this account.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Quote</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Quoted amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {quotes.map((quote) => (
                    <TableRow key={quote.id}>
                      <TableCell className="font-medium">
                        {canQuotes ? (
                          <Link href={`/admin/quotes/${quote.id}`} className="hover:underline">
                            {quote.quote_number}
                          </Link>
                        ) : (
                          quote.quote_number
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                        {formatDate(quote.created_at)}
                      </TableCell>
                      <TableCell>
                        <QuoteStatusBadge status={quote.status} />
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {quote.quoted_amount === null ? (
                          <span className="text-muted-foreground">Not quoted yet</span>
                        ) : (
                          formatINR(Number(quote.quoted_amount))
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Panel>

          <Panel title="Addresses">
            {addresses.length === 0 ? (
              <p className="text-sm text-muted-foreground">No saved addresses.</p>
            ) : (
              <ul className="grid gap-3 sm:grid-cols-2">
                {addresses.map((address) => (
                  <li key={address.id} className="rounded-lg border border-border p-3.5 text-sm">
                    <p className="flex flex-wrap items-center gap-1.5 font-semibold">
                      {address.label}
                      {address.is_default ? <Badge variant="neutral">Default</Badge> : null}
                      {address.is_billing ? <Badge variant="outline">Billing</Badge> : null}
                    </p>
                    <p className="mt-1.5">{address.name}</p>
                    <p className="text-muted-foreground">{formatAddress(address)}</p>
                    <p className="mt-1 text-muted-foreground">{address.phone}</p>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>

        <aside className="space-y-5">
          <Panel title="Business account">
            {isTeam ? (
              <Alert tone="info" className="mb-4">
                This is a team account. Its admin role is managed in Team &amp; roles and is not changed by
                B2B approval.
              </Alert>
            ) : null}
            {profile.b2b_status === 'none' ? (
              <p className="text-sm text-muted-foreground">
                Retail customer. They have not applied for a business (B2B) account.
              </p>
            ) : (
              <>
                {profile.b2b_reviewed_at ? (
                  <p className="mb-3 text-xs text-muted-foreground">
                    {profile.b2b_status === 'approved' ? 'Approved' : 'Reviewed'}{' '}
                    {formatDate(profile.b2b_reviewed_at, 'en', 'datetime')}
                    {reviewer ? ` by ${reviewer}` : ''}
                  </p>
                ) : null}
                <GstCheck review={gst} profileState={profile.state} />
              </>
            )}

            {profile.b2b_status === 'pending' || profile.b2b_status === 'rejected' ? (
              <ActionForm
                action={approveB2b}
                className="mt-5 space-y-3 border-t border-border pt-4"
                confirm={
                  gst.check?.valid ? undefined : 'There is no valid GSTIN on this account. Approve anyway?'
                }
              >
                <input type="hidden" name="id" value={profile.id} />
                <p className="text-sm font-semibold">
                  {profile.b2b_status === 'rejected' ? 'Approve after all' : 'Approve'}
                </p>
                <CreditFields idPrefix="approve" />
                <FormError />
                <SubmitButton size="sm">Approve business account</SubmitButton>
              </ActionForm>
            ) : null}

            {profile.b2b_status === 'approved' ? (
              <ActionForm action={updateCredit} className="mt-5 space-y-3 border-t border-border pt-4">
                <input type="hidden" name="id" value={profile.id} />
                <p className="text-sm font-semibold">Credit</p>
                <p className="text-xs text-muted-foreground">
                  Currently {formatINR(Number(profile.credit_limit))} ·{' '}
                  {creditTermsLabel(profile.credit_terms_days)}
                </p>
                <CreditFields
                  idPrefix="credit"
                  limit={Number(profile.credit_limit)}
                  terms={profile.credit_terms_days}
                />
                <FormError />
                <SubmitButton size="sm" variant="secondary">
                  Save credit terms
                </SubmitButton>
              </ActionForm>
            ) : null}

            {profile.b2b_status === 'pending' || profile.b2b_status === 'approved' ? (
              <ActionForm
                action={rejectB2b}
                className="mt-5 space-y-3 border-t border-border pt-4"
                confirm={
                  profile.b2b_status === 'approved'
                    ? 'Revoke B2B access? Wholesale pricing and credit are removed and the buyer is notified.'
                    : 'Reject this application? The applicant is told the reason.'
                }
              >
                <input type="hidden" name="id" value={profile.id} />
                <Field
                  id="reject-reason"
                  label={profile.b2b_status === 'approved' ? 'Revoke B2B access' : 'Reject application'}
                  hint="The reason is sent to the customer."
                >
                  <Textarea
                    id="reject-reason"
                    name="reason"
                    rows={2}
                    maxLength={500}
                    className="min-h-[4.5rem]"
                    required
                  />
                  <FieldError name="reason" />
                </Field>
                <SubmitButton size="sm" variant="outline">
                  {profile.b2b_status === 'approved' ? 'Revoke access' : 'Reject'}
                </SubmitButton>
              </ActionForm>
            ) : null}

            {profile.b2b_status === 'pending' ? (
              <Link
                href="/admin/customers/b2b"
                className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-strong hover:underline"
              >
                Back to the approvals queue
                <ExternalLink className="size-3.5" aria-hidden="true" />
              </Link>
            ) : null}
          </Panel>

          <Panel title="Internal notes" description="Only your team can see these.">
            <ActionForm action={addCustomerNote} resetOnSuccess className="space-y-3">
              <input type="hidden" name="customer_id" value={profile.id} />
              <Textarea
                name="body"
                aria-label="New note"
                rows={3}
                maxLength={2000}
                className="min-h-[5rem]"
                placeholder="e.g. Prefers transport delivery, pays by RTGS."
                required
              />
              <FieldError name="body" />
              <SubmitButton size="sm" variant="secondary">
                Add note
              </SubmitButton>
            </ActionForm>
            {notes.length > 0 ? (
              <ul className="mt-5 space-y-3 border-t border-border pt-4">
                {notes.map((note) => (
                  <li key={note.id} className="text-sm">
                    <p className="whitespace-pre-wrap break-words leading-relaxed">{note.body}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {note.author} · {formatDate(note.created_at, 'en', 'datetime')}
                    </p>
                  </li>
                ))}
              </ul>
            ) : null}
          </Panel>
        </aside>
      </div>
    </>
  );
}
