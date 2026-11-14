import { BadgeCheck } from 'lucide-react';
import Link from 'next/link';
import { DefinitionList, PageHeader, Pagination, Panel } from '@/components/admin/ui';
import { ActionForm, FieldError, FormError, SubmitButton } from '@/components/forms/ActionForm';
import { Badge } from '@/components/ui/badge';
import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/input';
import { Alert, EmptyState } from '@/components/ui/misc';
import {
  BUSINESS_TYPE_LABELS,
  b2bStatusCounts,
  creditTermsLabel,
  listB2bApplications,
} from '@/lib/admin/customers';
import { approveB2b, rejectB2b } from '@/lib/admin/customers-actions';
import { param, type SearchParams } from '@/lib/admin/list';
import { requirePermission } from '@/lib/auth/session';
import { isSupabaseConfigured } from '@/lib/env';
import { isAdminClientConfigured } from '@/lib/supabase/admin';
import { cn, formatDate, formatINR, telLink } from '@/lib/utils';
import { CreditFields } from '../CreditFields';
import { GstCheck } from '../GstCheck';

export const metadata = { title: 'B2B approvals' };

const BASE = '/admin/customers/b2b';
const TABS = [
  { status: 'pending', label: 'Waiting for review' },
  { status: 'approved', label: 'Approved' },
  { status: 'rejected', label: 'Rejected' },
] as const;
type TabStatus = (typeof TABS)[number]['status'];

export default async function B2bApprovalsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requirePermission('customers');
  const sp = await searchParams;

  if (!isSupabaseConfigured || !isAdminClientConfigured()) {
    return (
      <>
        <PageHeader title="B2B approvals" back={{ href: '/admin/customers', label: 'Customers' }} />
        <Alert tone="warning" title="Supabase is not connected">
          Add the Supabase keys (including the service role key) to review business account applications.
        </Alert>
      </>
    );
  }

  const requested = param(sp, 'status');
  const status: TabStatus = TABS.some((tab) => tab.status === requested)
    ? (requested as TabStatus)
    : 'pending';
  const [{ rows, total, params }, counts] = await Promise.all([
    listB2bApplications(status, sp),
    b2bStatusCounts(),
  ]);

  return (
    <>
      <PageHeader
        title="B2B approvals"
        back={{ href: '/admin/customers', label: 'Customers' }}
        description="Business buyers apply for wholesale pricing. Check the GSTIN, then approve (optionally with a credit limit) or reject with a reason. The applicant is notified either way."
      />

      <nav aria-label="Application status" className="mb-5 flex flex-wrap gap-1.5">
        {TABS.map((tab) => {
          const active = tab.status === status;
          return (
            <Link
              key={tab.status}
              href={tab.status === 'pending' ? BASE : `${BASE}?status=${tab.status}`}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold transition-colors',
                active
                  ? 'border-ink bg-ink text-paper'
                  : 'border-border bg-card text-muted-foreground hover:text-foreground',
              )}
            >
              {tab.label}
              <span
                className={cn('text-xs tabular-nums', active ? 'text-paper/70' : 'text-muted-foreground')}
              >
                {counts[tab.status]}
              </span>
            </Link>
          );
        })}
      </nav>

      {rows.length === 0 ? (
        <EmptyState
          icon={<BadgeCheck aria-hidden="true" />}
          title={status === 'pending' ? 'No applications waiting' : `No ${status} accounts`}
          description={
            status === 'pending'
              ? 'New business account applications appear here, with a notification.'
              : undefined
          }
        />
      ) : (
        <div className="space-y-5">
          {rows.map(({ profile, gst, reviewer }) => {
            const name = profile.business_name || profile.full_name || profile.email || 'Unnamed applicant';
            return (
              <Panel
                key={profile.id}
                title={
                  <Link href={`/admin/customers/${profile.id}`} className="hover:underline">
                    {name}
                  </Link>
                }
                description={
                  status === 'pending'
                    ? `Applied ${formatDate(profile.updated_at, 'en', 'datetime')}`
                    : `${status === 'approved' ? 'Approved' : 'Rejected'} ${formatDate(profile.b2b_reviewed_at, 'en', 'datetime')}${reviewer ? ` by ${reviewer}` : ''}`
                }
                actions={
                  profile.business_type ? (
                    <Badge variant="outline">{BUSINESS_TYPE_LABELS[profile.business_type]}</Badge>
                  ) : null
                }
              >
                <div className="grid gap-6 lg:grid-cols-2">
                  <div className="space-y-5">
                    <DefinitionList
                      items={[
                        { label: 'Contact person', value: profile.full_name },
                        {
                          label: 'Phone',
                          value: profile.phone ? (
                            <a href={telLink(profile.phone)} className="hover:underline">
                              {profile.phone}
                            </a>
                          ) : null,
                        },
                        {
                          label: 'E-mail',
                          value: profile.email ? (
                            <a href={`mailto:${profile.email}`} className="break-all hover:underline">
                              {profile.email}
                            </a>
                          ) : null,
                        },
                        {
                          label: 'Location',
                          value: [profile.city, profile.state].filter(Boolean).join(', '),
                        },
                        { label: 'Expected monthly volume', value: profile.expected_monthly_volume },
                        { label: 'PAN', value: profile.pan },
                      ]}
                    />
                    {status === 'approved' ? (
                      <p className="text-sm text-muted-foreground">
                        Credit: {formatINR(Number(profile.credit_limit))} ·{' '}
                        {creditTermsLabel(profile.credit_terms_days)}.{' '}
                        <Link
                          href={`/admin/customers/${profile.id}`}
                          className="font-semibold text-brand-strong hover:underline"
                        >
                          Edit on the customer page
                        </Link>
                      </p>
                    ) : null}
                  </div>
                  <div>
                    <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      GSTIN check
                    </p>
                    <GstCheck review={gst} profileState={profile.state} />
                  </div>
                </div>

                {status === 'pending' ? (
                  <div className="mt-6 grid gap-5 border-t border-border pt-5 lg:grid-cols-2">
                    <ActionForm
                      action={approveB2b}
                      className="space-y-3"
                      confirm={
                        gst.check?.valid
                          ? undefined
                          : `${name} has no valid GSTIN. Approve the business account anyway?`
                      }
                    >
                      <input type="hidden" name="id" value={profile.id} />
                      <p className="text-sm font-semibold">Approve</p>
                      <CreditFields idPrefix={`approve-${profile.id}`} />
                      <FormError />
                      <SubmitButton size="sm">Approve business account</SubmitButton>
                    </ActionForm>
                    <ActionForm
                      action={rejectB2b}
                      className="space-y-3"
                      confirm={`Reject the application from ${name}? They will be told the reason.`}
                    >
                      <input type="hidden" name="id" value={profile.id} />
                      <p className="text-sm font-semibold">Reject</p>
                      <Field id={`reject-${profile.id}`} label="Reason (sent to the applicant)" required>
                        <Textarea
                          id={`reject-${profile.id}`}
                          name="reason"
                          rows={3}
                          maxLength={500}
                          className="min-h-[5.25rem]"
                          placeholder="e.g. The GSTIN could not be verified on the GST portal. Please re-apply with the correct number."
                          required
                        />
                        <FieldError name="reason" />
                      </Field>
                      <SubmitButton size="sm" variant="outline">
                        Reject application
                      </SubmitButton>
                    </ActionForm>
                  </div>
                ) : null}
              </Panel>
            );
          })}
        </div>
      )}

      <Pagination
        page={params.page}
        pageSize={params.pageSize}
        total={total}
        searchParams={sp}
        basePath={BASE}
      />
    </>
  );
}
