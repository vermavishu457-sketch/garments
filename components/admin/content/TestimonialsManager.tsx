'use client';

import { Pencil, Plus, ShieldCheck, Star, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { MediaThumb } from '@/components/admin/media/MediaBrowser';
import { MediaUrlPicker } from '@/components/admin/media/MediaPicker';
import { ActionForm, FieldError, FormError, SubmitButton } from '@/components/forms/ActionForm';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input, NativeSelect, Textarea } from '@/components/ui/input';
import { Alert } from '@/components/ui/misc';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  deleteClientLogo,
  deleteTestimonial,
  reorderClientLogos,
  reorderTestimonials,
  saveClientLogo,
  saveTestimonial,
} from '@/lib/admin/content/testimonial-actions';
import type { Tables } from '@/types/database';
import { useRun, useSyncedState } from './hooks';
import { SortableList } from './SortableList';

type Testimonial = Tables<'testimonials'>;
type ClientLogo = Tables<'client_logos'>;

const checkboxClass = 'mt-0.5 size-5 shrink-0 accent-[rgb(var(--ink-900))]';

export function TestimonialsTabs({
  testimonials,
  logos,
}: {
  testimonials: Testimonial[];
  logos: ClientLogo[];
}) {
  const liveTestimonials = testimonials.filter(
    (t) => t.status === 'approved' && t.permission_confirmed,
  ).length;
  const liveLogos = logos.filter((l) => l.is_active && l.permission_confirmed).length;
  return (
    <Tabs defaultValue="testimonials">
      <TabsList>
        <TabsTrigger value="testimonials">
          Testimonials
          <span className="rounded-full bg-foreground/10 px-1.5 text-[0.6875rem] tabular-nums">
            {testimonials.length}
          </span>
        </TabsTrigger>
        <TabsTrigger value="logos">
          Client logos
          <span className="rounded-full bg-foreground/10 px-1.5 text-[0.6875rem] tabular-nums">
            {logos.length}
          </span>
        </TabsTrigger>
      </TabsList>
      <TabsContent value="testimonials">
        <Alert
          tone={liveTestimonials > 0 ? 'success' : 'warning'}
          title={
            liveTestimonials > 0
              ? `${liveTestimonials} testimonial${liveTestimonials === 1 ? ' is' : 's are'} live on the site`
              : 'The testimonials section is hidden on the site'
          }
          className="mb-4"
        >
          Only real testimonials from real customers may be approved, and only after the person has agreed to
          be quoted by name. Never write, edit the meaning of, or “improve” a testimonial. The public section
          stays hidden until at least one testimonial is approved with permission confirmed.
        </Alert>
        <TestimonialList testimonials={testimonials} />
      </TabsContent>
      <TabsContent value="logos">
        <Alert
          tone={liveLogos > 0 ? 'success' : 'warning'}
          title={
            liveLogos > 0
              ? `${liveLogos} client logo${liveLogos === 1 ? ' is' : 's are'} live on the site`
              : 'The client logos strip is hidden on the site'
          }
          className="mb-4"
        >
          Show only companies you have actually supplied, and only with their permission to display the logo.
          A logo appears publicly when it is both active and has permission confirmed.
        </Alert>
        <LogoList logos={logos} />
      </TabsContent>
    </Tabs>
  );
}

/* ---- testimonials ------------------------------------------------------------------ */

const STATUS_BADGE: Record<
  Testimonial['status'],
  { label: string; variant: 'success' | 'warning' | 'neutral' }
> = {
  approved: { label: 'Approved', variant: 'success' },
  pending: { label: 'Pending review', variant: 'warning' },
  hidden: { label: 'Hidden', variant: 'neutral' },
};

function TestimonialList({ testimonials }: { testimonials: Testimonial[] }) {
  const [rows, setRows] = useSyncedState(testimonials);
  const [editing, setEditing] = useState<Testimonial | 'new' | null>(null);
  const { run } = useRun();

  return (
    <div className="rounded-xl border border-border bg-card shadow-soft">
      <header className="flex items-center justify-between gap-3 border-b border-border px-5 py-3.5">
        <p className="text-xs text-muted-foreground">Drag to set the order shown on the site.</p>
        <Button type="button" size="sm" onClick={() => setEditing('new')}>
          <Plus aria-hidden="true" />
          Add testimonial
        </Button>
      </header>
      {rows.length === 0 ? (
        <p className="px-5 py-10 text-center text-sm text-muted-foreground">
          No testimonials yet. Add one when a customer has sent you feedback and agreed to be quoted.
        </p>
      ) : (
        <SortableList
          items={rows}
          onReorder={(next) => {
            setRows(next);
            run(() => reorderTestimonials(next.map((row) => row.id)), { quiet: true });
          }}
          className="divide-y divide-border"
          itemClassName="bg-card"
          renderItem={(row, handle) => (
            <div className="flex items-start gap-2 px-3 py-3">
              {handle}
              <div className="relative mt-1 size-10 shrink-0 overflow-hidden rounded-full bg-paper-300">
                {row.avatar ? <MediaThumb url={row.avatar} alt="" sizes="40px" /> : null}
              </div>
              <div className="min-w-0 flex-1 py-0.5">
                <p className="font-medium">
                  {row.name}
                  <span className="font-normal text-muted-foreground">
                    {[row.designation, row.company, row.city].filter(Boolean).length > 0
                      ? ` · ${[row.designation, row.company, row.city].filter(Boolean).join(', ')}`
                      : ''}
                  </span>
                </p>
                <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground">“{row.quote_en}”</p>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <Badge variant={STATUS_BADGE[row.status].variant}>{STATUS_BADGE[row.status].label}</Badge>
                  {row.permission_confirmed ? (
                    <Badge variant="neutral">
                      <ShieldCheck className="size-3" aria-hidden="true" />
                      Permission confirmed
                    </Badge>
                  ) : (
                    <Badge variant="danger">No permission yet</Badge>
                  )}
                  {row.rating ? (
                    <span className="inline-flex items-center gap-0.5 text-xs text-muted-foreground">
                      <Star className="size-3 fill-current" aria-hidden="true" />
                      {row.rating}/5
                    </span>
                  ) : null}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1 py-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Edit testimonial from ${row.name}`}
                  onClick={() => setEditing(row)}
                >
                  <Pencil aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="text-destructive hover:bg-red-50"
                  aria-label={`Delete testimonial from ${row.name}`}
                  onClick={() => {
                    if (window.confirm(`Delete the testimonial from ${row.name}?`))
                      run(() => deleteTestimonial(row.id));
                  }}
                >
                  <Trash2 aria-hidden="true" />
                </Button>
              </div>
            </div>
          )}
        />
      )}

      <Dialog open={editing !== null} onOpenChange={(open) => (open ? null : setEditing(null))}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>{editing === 'new' ? 'Add testimonial' : 'Edit testimonial'}</DialogTitle>
            <DialogDescription>
              Enter the customer’s own words. Keep proof of their consent (message, e-mail) in your records.
            </DialogDescription>
          </DialogHeader>
          {editing ? (
            <TestimonialForm
              key={editing === 'new' ? 'new' : editing.id}
              testimonial={editing === 'new' ? null : editing}
              onDone={() => setEditing(null)}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function TestimonialForm({ testimonial, onDone }: { testimonial: Testimonial | null; onDone: () => void }) {
  const [avatar, setAvatar] = useState<string | null>(testimonial?.avatar ?? null);
  return (
    <ActionForm action={saveTestimonial} onSuccess={onDone} className="space-y-5">
      <input type="hidden" name="id" value={testimonial?.id ?? ''} />
      <input type="hidden" name="avatar" value={avatar ?? ''} />
      <FormError />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="t-name" label="Name" required>
          <Input id="t-name" name="name" defaultValue={testimonial?.name ?? ''} maxLength={80} />
          <FieldError name="name" />
        </Field>
        <Field id="t-designation" label="Designation" hint="e.g. Owner, Purchase manager">
          <Input
            id="t-designation"
            name="designation"
            defaultValue={testimonial?.designation ?? ''}
            maxLength={80}
          />
        </Field>
        <Field id="t-company" label="Company / shop / school">
          <Input id="t-company" name="company" defaultValue={testimonial?.company ?? ''} maxLength={120} />
        </Field>
        <Field id="t-city" label="City">
          <Input id="t-city" name="city" defaultValue={testimonial?.city ?? ''} maxLength={80} />
        </Field>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Field id="t-quote-en" label="Quote (English)" required>
          <Textarea
            id="t-quote-en"
            name="quote_en"
            defaultValue={testimonial?.quote_en ?? ''}
            rows={5}
            maxLength={1200}
          />
          <FieldError name="quote_en" />
        </Field>
        <Field
          id="t-quote-hi"
          label="Quote (Hindi)"
          hint="If the customer wrote in Hindi, put their words here and a faithful English version on the left."
        >
          <Textarea
            id="t-quote-hi"
            name="quote_hi"
            lang="hi"
            defaultValue={testimonial?.quote_hi ?? ''}
            rows={5}
            maxLength={1200}
          />
          <FieldError name="quote_hi" />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="t-rating" label="Rating" hint="Only if the customer gave one.">
          <NativeSelect
            id="t-rating"
            name="rating"
            defaultValue={testimonial?.rating ? String(testimonial.rating) : ''}
          >
            <option value="">No rating</option>
            {[5, 4, 3, 2, 1].map((n) => (
              <option key={n} value={n}>
                {n} / 5
              </option>
            ))}
          </NativeSelect>
          <FieldError name="rating" />
        </Field>
        <MediaUrlPicker label="Photo (optional, with their consent)" value={avatar} onChange={setAvatar} />
      </div>
      <div className="space-y-4 rounded-lg border border-amber-300 bg-amber-50/70 p-4">
        <label className="flex items-start gap-2.5 text-sm">
          <input
            type="checkbox"
            name="permission_confirmed"
            defaultChecked={testimonial?.permission_confirmed ?? false}
            className={checkboxClass}
          />
          <span>
            <span className="font-semibold">Permission confirmed.</span> This is a real customer, these are
            their own words, and they agreed to be quoted with this name{avatar ? ' and photo' : ''} on our
            website.
          </span>
        </label>
        <FieldError name="permission_confirmed" />
        <Field id="t-status" label="Status" hint="“Approved” is only possible with permission confirmed.">
          <NativeSelect
            id="t-status"
            name="status"
            defaultValue={testimonial?.status ?? 'pending'}
            className="bg-card"
          >
            <option value="pending">Pending review (not shown)</option>
            <option value="approved">Approved (shown on the site)</option>
            <option value="hidden">Hidden (kept, not shown)</option>
          </NativeSelect>
          <FieldError name="status" />
        </Field>
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <SubmitButton variant="brand">Save testimonial</SubmitButton>
      </div>
    </ActionForm>
  );
}

/* ---- client logos -------------------------------------------------------------------- */

function LogoList({ logos }: { logos: ClientLogo[] }) {
  const [rows, setRows] = useSyncedState(logos);
  const [editing, setEditing] = useState<ClientLogo | 'new' | null>(null);
  const { run } = useRun();

  return (
    <div className="rounded-xl border border-border bg-card shadow-soft">
      <header className="flex items-center justify-between gap-3 border-b border-border px-5 py-3.5">
        <p className="text-xs text-muted-foreground">Drag to set the order shown on the site.</p>
        <Button type="button" size="sm" onClick={() => setEditing('new')}>
          <Plus aria-hidden="true" />
          Add client logo
        </Button>
      </header>
      {rows.length === 0 ? (
        <p className="px-5 py-10 text-center text-sm text-muted-foreground">
          No client logos yet. The “trusted by” strip stays hidden until a real client logo is live.
        </p>
      ) : (
        <SortableList
          items={rows}
          onReorder={(next) => {
            setRows(next);
            run(() => reorderClientLogos(next.map((row) => row.id)), { quiet: true });
          }}
          className="divide-y divide-border"
          itemClassName="bg-card"
          renderItem={(row, handle) => (
            <div className="flex items-center gap-3 px-3 py-3">
              {handle}
              <div className="relative h-12 w-24 shrink-0 overflow-hidden rounded-md border border-border bg-white">
                <MediaThumb url={row.logo} alt="" sizes="96px" contain className="p-1.5" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-medium">{row.name}</p>
                {row.url ? <p className="truncate text-xs text-muted-foreground">{row.url}</p> : null}
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {row.is_active && row.permission_confirmed ? (
                    <Badge variant="success">Live</Badge>
                  ) : (
                    <Badge variant="neutral">Not shown</Badge>
                  )}
                  {row.permission_confirmed ? (
                    <Badge variant="neutral">
                      <ShieldCheck className="size-3" aria-hidden="true" />
                      Permission confirmed
                    </Badge>
                  ) : (
                    <Badge variant="danger">No permission yet</Badge>
                  )}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Edit ${row.name}`}
                  onClick={() => setEditing(row)}
                >
                  <Pencil aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="text-destructive hover:bg-red-50"
                  aria-label={`Delete ${row.name}`}
                  onClick={() => {
                    if (window.confirm(`Delete the logo of ${row.name}?`))
                      run(() => deleteClientLogo(row.id));
                  }}
                >
                  <Trash2 aria-hidden="true" />
                </Button>
              </div>
            </div>
          )}
        />
      )}

      <Dialog open={editing !== null} onOpenChange={(open) => (open ? null : setEditing(null))}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>{editing === 'new' ? 'Add client logo' : 'Edit client logo'}</DialogTitle>
            <DialogDescription>
              Use the client’s official logo file (SVG or transparent PNG works best).
            </DialogDescription>
          </DialogHeader>
          {editing ? (
            <LogoForm
              key={editing === 'new' ? 'new' : editing.id}
              logo={editing === 'new' ? null : editing}
              onDone={() => setEditing(null)}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function LogoForm({ logo, onDone }: { logo: ClientLogo | null; onDone: () => void }) {
  const [image, setImage] = useState<string | null>(logo?.logo ?? null);
  return (
    <ActionForm action={saveClientLogo} onSuccess={onDone} className="space-y-5">
      <input type="hidden" name="id" value={logo?.id ?? ''} />
      <input type="hidden" name="logo" value={image ?? ''} />
      <FormError />
      <Field id="l-name" label="Client name" required hint="Also used as the logo’s alt text.">
        <Input id="l-name" name="name" defaultValue={logo?.name ?? ''} maxLength={120} />
        <FieldError name="name" />
      </Field>
      <div>
        <MediaUrlPicker label="Logo" value={image} onChange={setImage} contain />
        <FieldError name="logo" />
      </div>
      <Field id="l-url" label="Website (optional)">
        <Input id="l-url" name="url" type="url" defaultValue={logo?.url ?? ''} placeholder="https://" />
        <FieldError name="url" />
      </Field>
      <div className="space-y-3 rounded-lg border border-amber-300 bg-amber-50/70 p-4 text-sm">
        <label className="flex items-start gap-2.5">
          <input
            type="checkbox"
            name="permission_confirmed"
            defaultChecked={logo?.permission_confirmed ?? false}
            className={checkboxClass}
          />
          <span>
            <span className="font-semibold">Permission confirmed.</span> We have supplied this client and they
            allow us to show their logo on our website.
          </span>
        </label>
        <FieldError name="permission_confirmed" />
        <label className="flex items-start gap-2.5">
          <input
            type="checkbox"
            name="is_active"
            defaultChecked={logo?.is_active ?? false}
            className={checkboxClass}
          />
          <span>
            <span className="font-semibold">Active.</span> Show this logo on the site (needs permission
            confirmed).
          </span>
        </label>
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <SubmitButton variant="brand">Save logo</SubmitButton>
      </div>
    </ActionForm>
  );
}
