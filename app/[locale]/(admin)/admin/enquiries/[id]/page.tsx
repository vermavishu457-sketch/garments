import { ExternalLink, Mail, Phone, StickyNote } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { WhatsAppIcon } from '@/components/blocks/shared/icons';
import { DefinitionList, PageHeader, Panel, ToneBadge } from '@/components/admin/ui';
import { ActionButton, ActionForm, FieldError, SubmitButton } from '@/components/forms/ActionForm';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/input';
import { Alert } from '@/components/ui/misc';
import {
  ENQUIRY_STATUS_LABELS,
  ENQUIRY_STATUS_TONE,
  ENQUIRY_TYPE_LABELS,
  fillCannedReplies,
  getEnquiry,
  listAssignableStaff,
} from '@/lib/admin/enquiries';
import { addEnquiryNote, setEnquiryStatus } from '@/lib/admin/enquiries-actions';
import { can } from '@/lib/auth/permissions';
import { requirePermission } from '@/lib/auth/session';
import { getSiteSettings } from '@/lib/data/settings';
import { SITE_URL, isSupabaseConfigured } from '@/lib/env';
import { isAdminClientConfigured } from '@/lib/supabase/admin';
import { formatDate, isRecord, telLink, truncate, whatsappLink } from '@/lib/utils';
import { AssignSelect } from './AssignSelect';
import { ReplyComposer } from './ReplyComposer';

export const metadata = { title: 'Enquiry' };

const humanise = (key: string) => key.replace(/[_-]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

export default async function EnquiryDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission('enquiries');
  const { id } = await params;
  if (!isSupabaseConfigured || !isAdminClientConfigured()) notFound();

  const [detail, staff, settings] = await Promise.all([
    getEnquiry(id),
    listAssignableStaff('enquiries'),
    getSiteSettings(),
  ]);
  if (!detail) notFound();
  const { enquiry, thread, related } = detail;

  const firstName = enquiry.name.trim().split(/\s+/)[0] ?? enquiry.name;
  const templates = fillCannedReplies(
    {
      name: firstName,
      brand: settings.brand.name,
      phone: settings.contact.phone,
      whatsapp: settings.contact.whatsapp,
      email: settings.contact.email,
      site: SITE_URL,
    },
    enquiry.type,
  );
  const greeting =
    enquiry.language === 'hi'
      ? `नमस्ते ${firstName} जी, ${settings.brand.name} से बात कर रहे हैं। आपकी पूछताछ के लिए धन्यवाद।`
      : `Hello ${firstName}, this is ${settings.brand.name}. Thank you for your enquiry.`;
  const meta = isRecord(enquiry.meta)
    ? Object.entries(enquiry.meta).filter(
        ([, value]) => ['string', 'number', 'boolean'].includes(typeof value) && value !== '',
      )
    : [];
  const utm = [
    { label: 'Form / page', value: enquiry.source },
    { label: 'UTM source', value: enquiry.utm_source },
    { label: 'UTM medium', value: enquiry.utm_medium },
    { label: 'UTM campaign', value: enquiry.utm_campaign },
    { label: 'UTM term', value: enquiry.utm_term },
    { label: 'UTM content', value: enquiry.utm_content },
  ].filter((item) => item.value);
  const looksLikeRfq = enquiry.type === 'bulk' || enquiry.type === 'custom';

  return (
    <>
      <PageHeader
        back={{ href: '/admin/enquiries', label: 'Enquiries' }}
        title={
          <span className="flex flex-wrap items-center gap-2.5">
            {enquiry.name}
            <ToneBadge tone={ENQUIRY_STATUS_TONE[enquiry.status]}>
              {ENQUIRY_STATUS_LABELS[enquiry.status]}
            </ToneBadge>
          </span>
        }
        description={`${ENQUIRY_TYPE_LABELS[enquiry.type]} enquiry · received ${formatDate(enquiry.created_at, 'en', 'datetime')}`}
      />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="min-w-0 space-y-5">
          <Panel title="Message">
            <p className="whitespace-pre-wrap break-words text-[0.9375rem] leading-relaxed">
              {enquiry.message}
            </p>
            {meta.length > 0 ? (
              <DefinitionList
                className="mt-5 border-t border-border pt-4"
                items={meta.map(([key, value]) => ({
                  label: humanise(key),
                  value: typeof value === 'boolean' ? (value ? 'Yes' : 'No') : String(value),
                }))}
              />
            ) : null}
          </Panel>

          <Panel title="Replies and notes" description="Notes are internal: the customer never sees them.">
            {thread.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing yet. Send a reply or add a note below.</p>
            ) : (
              <ol className="space-y-3">
                {thread.map((entry) =>
                  entry.kind === 'reply' ? (
                    <li key={entry.id} className="rounded-lg border border-border bg-background/60 p-4">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                        <Mail className="size-3.5" aria-hidden="true" />
                        <span className="font-semibold text-foreground">{entry.author}</span>
                        replied by {entry.channel === 'email' ? 'e-mail' : entry.channel}
                        <span>· {formatDate(entry.at, 'en', 'datetime')}</span>
                        {entry.sentAt ? (
                          <Badge variant="success">Sent</Badge>
                        ) : (
                          <Badge
                            variant="warning"
                            title="The e-mail did not go out. See Settings → Message log."
                          >
                            Not sent
                          </Badge>
                        )}
                      </div>
                      {entry.subject ? <p className="mt-2 text-sm font-semibold">{entry.subject}</p> : null}
                      <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed">
                        {entry.body}
                      </p>
                    </li>
                  ) : (
                    <li key={entry.id} className="rounded-lg border border-amber-200 bg-amber-50/70 p-4">
                      <div className="flex flex-wrap items-center gap-x-2 text-xs text-amber-900/80">
                        <StickyNote className="size-3.5" aria-hidden="true" />
                        <span className="font-semibold text-amber-950">{entry.author}</span>
                        internal note
                        <span>· {formatDate(entry.at, 'en', 'datetime')}</span>
                      </div>
                      <p className="mt-1.5 whitespace-pre-wrap break-words text-sm leading-relaxed text-amber-950">
                        {entry.body}
                      </p>
                    </li>
                  ),
                )}
              </ol>
            )}
          </Panel>

          <Panel title="Reply by e-mail">
            {enquiry.email ? (
              <ReplyComposer
                enquiryId={enquiry.id}
                to={enquiry.email}
                templates={templates}
                defaultLanguage={enquiry.language}
                defaultSubject={`Re: your enquiry with ${settings.brand.name}`}
              />
            ) : (
              <Alert tone="info">
                This person did not leave an e-mail address. Use WhatsApp or call them, then mark the enquiry
                as replied.
              </Alert>
            )}
          </Panel>

          <Panel title="Add an internal note">
            <ActionForm action={addEnquiryNote} resetOnSuccess className="space-y-3">
              <input type="hidden" name="enquiry_id" value={enquiry.id} />
              <Textarea
                name="body"
                aria-label="Internal note"
                rows={3}
                maxLength={2000}
                placeholder="e.g. Called at 3 pm, wants 500 polo t-shirts with embroidery, will send artwork."
                required
              />
              <FieldError name="body" />
              <SubmitButton variant="secondary" size="sm">
                Save note
              </SubmitButton>
            </ActionForm>
          </Panel>
        </div>

        <aside className="space-y-5">
          <Panel title="Contact">
            <ul className="space-y-2.5 text-sm">
              {enquiry.email ? (
                <li>
                  <a
                    href={`mailto:${enquiry.email}`}
                    className="inline-flex items-center gap-2 break-all hover:underline"
                  >
                    <Mail className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    {enquiry.email}
                  </a>
                </li>
              ) : null}
              {enquiry.phone ? (
                <li>
                  <a href={telLink(enquiry.phone)} className="inline-flex items-center gap-2 hover:underline">
                    <Phone className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    {enquiry.phone}
                  </a>
                </li>
              ) : null}
              <li className="text-xs text-muted-foreground">
                Prefers {enquiry.language === 'hi' ? 'Hindi' : 'English'}
              </li>
            </ul>
            {enquiry.phone ? (
              <Button asChild variant="whatsapp" size="sm" className="mt-4 w-full">
                <a href={whatsappLink(enquiry.phone, greeting)} target="_blank" rel="noopener noreferrer">
                  <WhatsAppIcon aria-hidden="true" />
                  Chat on WhatsApp
                </a>
              </Button>
            ) : null}
            {enquiry.user_id && can(user.profile, 'customers') ? (
              <Link
                href={`/admin/customers/${enquiry.user_id}`}
                className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-strong hover:underline"
              >
                View customer account
                <ExternalLink className="size-3.5" aria-hidden="true" />
              </Link>
            ) : null}
          </Panel>

          <Panel title="Status">
            <div className="flex flex-wrap gap-2">
              {enquiry.status !== 'replied' ? (
                <ActionButton
                  action={setEnquiryStatus.bind(null, enquiry.id, 'replied')}
                  variant="outline"
                  size="sm"
                >
                  Mark replied
                </ActionButton>
              ) : null}
              {enquiry.status !== 'closed' ? (
                <ActionButton
                  action={setEnquiryStatus.bind(null, enquiry.id, 'closed')}
                  variant="outline"
                  size="sm"
                >
                  Close
                </ActionButton>
              ) : null}
              {enquiry.status === 'closed' || enquiry.status === 'spam' ? (
                <ActionButton
                  action={setEnquiryStatus.bind(null, enquiry.id, 'new')}
                  variant="outline"
                  size="sm"
                >
                  Reopen
                </ActionButton>
              ) : null}
              {enquiry.status !== 'spam' ? (
                <ActionButton
                  action={setEnquiryStatus.bind(null, enquiry.id, 'spam')}
                  confirm="Mark this enquiry as spam? It will be hidden from the inbox."
                  variant="ghost"
                  size="sm"
                  className="text-destructive hover:bg-destructive/10"
                >
                  Spam
                </ActionButton>
              ) : null}
            </div>
            <div className="mt-4 border-t border-border pt-4">
              <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Assigned to
              </p>
              <AssignSelect enquiryId={enquiry.id} assignedTo={enquiry.assigned_to} staff={staff} />
            </div>
          </Panel>

          {looksLikeRfq ? (
            <Panel title="Next step">
              <p className="text-sm leading-relaxed text-muted-foreground">
                This looks like a bulk requirement. Once you have the quantities, sizes and customisation, ask
                the buyer to submit the bulk order form so it becomes a quote (RFQ) you can price and convert
                to an order.
              </p>
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-sm font-semibold">
                <a
                  href={`${SITE_URL}/bulk-order`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-brand-strong hover:underline"
                >
                  Bulk order form
                </a>
                {can(user.profile, 'quotes') ? (
                  <Link href="/admin/quotes" className="text-brand-strong hover:underline">
                    Open quotes
                  </Link>
                ) : null}
              </div>
            </Panel>
          ) : null}

          {utm.length > 0 ? (
            <Panel title="Source">
              <DefinitionList
                className="sm:grid-cols-1"
                items={utm.map((u) => ({ label: u.label, value: u.value }))}
              />
            </Panel>
          ) : null}

          {related.length > 0 ? (
            <Panel title="Earlier enquiries from this contact">
              <ul className="space-y-3 text-sm">
                {related.map((item) => (
                  <li key={item.id}>
                    <Link href={`/admin/enquiries/${item.id}`} className="font-medium hover:underline">
                      {truncate(item.message, 70)}
                    </Link>
                    <p className="text-xs text-muted-foreground">
                      {formatDate(item.created_at)} · {ENQUIRY_TYPE_LABELS[item.type]} ·{' '}
                      {ENQUIRY_STATUS_LABELS[item.status]}
                    </p>
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}
        </aside>
      </div>
    </>
  );
}
