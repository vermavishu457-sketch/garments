'use client';

import Link from 'next/link';
import { useState } from 'react';
import { SelectField, TextField, TextareaField } from '@/components/admin/orders/fields';
import { ActionForm, FieldError, SubmitButton } from '@/components/forms/ActionForm';
import { Badge } from '@/components/ui/badge';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/dialog';
import type { JobCard } from '@/lib/admin/production';
import { moveJobAction, updateJobAction } from '@/lib/admin/production-actions';
import { ORDER_STATUS_LABELS, PRODUCTION_LABELS, PRODUCTION_STAGES } from '@/lib/orders/state-machine';
import { cn, formatDate } from '@/lib/utils';
import { Kanban, type KanbanColumn } from './Kanban';

const COLUMNS: KanbanColumn[] = PRODUCTION_STAGES.map((stage) => ({
  id: stage,
  label: PRODUCTION_LABELS[stage].en,
}));

const short = (date: string | null) => (date ? formatDate(date, 'en', 'short') : '—');

/** Production kanban (stage columns) + the card detail drawer. */
export function ProductionBoard({
  jobs,
  staff,
  initialJobId,
}: {
  jobs: JobCard[];
  staff: Array<{ id: string; name: string }>;
  initialJobId?: string;
}) {
  const [openId, setOpenId] = useState<string | null>(initialJobId ?? null);
  const open = openId ? jobs.find((job) => job.id === openId) : undefined;

  return (
    <>
      <Kanban
        columns={COLUMNS}
        items={jobs}
        emptyLabel="No jobs at this stage"
        onMove={(job, to) => moveJobAction(job.id, to)}
        renderCard={(job) => (
          <div className="text-sm">
            <div className="flex items-start justify-between gap-2">
              <Link
                href={`/admin/orders/${job.orderId}`}
                className="font-semibold underline-offset-4 hover:underline"
              >
                {job.orderNumber}
              </Link>
              <span className="flex shrink-0 gap-1">
                {job.orderStatus === 'on_hold' ? <Badge variant="warning">On hold</Badge> : null}
                {job.late ? <Badge variant="danger">Late</Badge> : null}
              </span>
            </div>
            <p className="truncate text-xs text-muted-foreground">
              {job.customer} · {job.pieces} pcs
            </p>
            <div className="mt-2 flex items-center gap-2">
              <div
                className="h-1.5 flex-1 overflow-hidden rounded-full bg-foreground/10"
                role="progressbar"
                aria-valuenow={job.progress}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={`Progress of ${job.orderNumber}`}
              >
                <div
                  className={cn('h-full', job.late ? 'bg-destructive' : 'bg-ink')}
                  style={{ width: `${job.progress}%` }}
                />
              </div>
              <span className="text-xs font-semibold tabular-nums">{job.progress}%</span>
            </div>
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 text-[0.6875rem] leading-4">
              <dt className="text-muted-foreground">Plan</dt>
              <dd className={cn('tabular-nums', job.late && 'font-semibold text-destructive')}>
                {short(job.plannedStart)} → {short(job.plannedEnd)}
              </dd>
              <dt className="text-muted-foreground">Actual</dt>
              <dd className="tabular-nums">
                {short(job.actualStart)} → {short(job.actualEnd)}
              </dd>
              <dt className="text-muted-foreground">Owner</dt>
              <dd className="truncate">{job.assigneeName ?? 'Unassigned'}</dd>
            </dl>
            <button
              type="button"
              onClick={() => setOpenId(job.id)}
              className="mt-2 text-xs font-semibold text-brand-strong underline-offset-4 hover:underline"
            >
              Plan &amp; details
            </button>
          </div>
        )}
      />

      <Sheet open={Boolean(open)} onOpenChange={(next) => (next ? undefined : setOpenId(null))}>
        {open ? (
          <SheetContent>
            <SheetHeader>
              <SheetTitle>{open.orderNumber}</SheetTitle>
              <SheetDescription>
                {open.customer} · {open.pieces} pcs · {PRODUCTION_LABELS[open.column].en} · order is “
                {ORDER_STATUS_LABELS[open.orderStatus].en}”
              </SheetDescription>
            </SheetHeader>
            <JobForm key={open.id} job={open} staff={staff} onSaved={() => setOpenId(null)} />
            <dl className="grid grid-cols-2 gap-3 border-t border-border pt-4 text-sm">
              <div>
                <dt className="text-xs uppercase tracking-wide text-muted-foreground">Actual start</dt>
                <dd>{open.actualStart ? formatDate(open.actualStart) : 'Not started'}</dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wide text-muted-foreground">Actual end</dt>
                <dd>{open.actualEnd ? formatDate(open.actualEnd) : '—'}</dd>
              </div>
              <div className="col-span-2">
                <dt className="text-xs uppercase tracking-wide text-muted-foreground">Promised dispatch</dt>
                <dd>{open.expectedDispatch ? formatDate(open.expectedDispatch) : 'Not set on the order'}</dd>
              </div>
            </dl>
            <Link
              href={`/admin/orders/${open.orderId}`}
              className="text-sm font-semibold text-brand-strong underline-offset-4 hover:underline"
            >
              Open order {open.orderNumber}
            </Link>
          </SheetContent>
        ) : null}
      </Sheet>
    </>
  );
}

function JobForm({
  job,
  staff,
  onSaved,
}: {
  job: JobCard;
  staff: Array<{ id: string; name: string }>;
  onSaved: () => void;
}) {
  const [progress, setProgress] = useState(job.progress);
  return (
    <ActionForm action={updateJobAction} onSuccess={onSaved} className="space-y-4">
      <input type="hidden" name="job_id" value={job.id} />
      <div className="grid grid-cols-2 gap-3">
        <TextField
          name="planned_start"
          label="Planned start"
          type="date"
          defaultValue={job.plannedStart ?? ''}
        />
        <TextField name="planned_end" label="Planned end" type="date" defaultValue={job.plannedEnd ?? ''} />
      </div>
      <div className="space-y-1">
        <label
          htmlFor={`progress-${job.id}`}
          className="flex items-center justify-between text-xs font-semibold"
        >
          Progress
          <output htmlFor={`progress-${job.id}`} className="tabular-nums">
            {progress}%
          </output>
        </label>
        <input
          id={`progress-${job.id}`}
          type="range"
          name="progress_percent"
          min={0}
          max={100}
          step={5}
          value={progress}
          onChange={(event) => setProgress(Number(event.target.value))}
          className="h-6 w-full accent-[rgb(var(--ink-900))]"
        />
        <p className="text-xs text-muted-foreground">
          Moving the card to another stage resets this to the stage default. The buyer sees this percentage.
        </p>
        <FieldError name="progress_percent" />
      </div>
      <SelectField
        name="assignee_id"
        label="Assignee"
        placeholder="Unassigned"
        defaultValue={job.assigneeId ?? ''}
        options={staff.map((s) => ({ value: s.id, label: s.name }))}
      />
      <TextareaField
        name="notes"
        label="Note shown to the buyer"
        hint="Appears with the production progress on the buyer's order page. Keep it factual."
        defaultValue={job.notes ?? ''}
      />
      <SubmitButton size="sm" className="w-full">
        Save
      </SubmitButton>
    </ActionForm>
  );
}
