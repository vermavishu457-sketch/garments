import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { withParams, type SearchParams } from '@/lib/admin/list';
import {
  ORDER_STATUS_LABELS,
  ORDER_STATUS_TONE,
  QUOTE_STATUS_LABELS,
  type StatusTone,
} from '@/lib/orders/state-machine';
import { cn } from '@/lib/utils';
import type { Enums } from '@/types/database';

/* Admin UI kit — server components. The admin is English-only and uses plain next/link. */

export function PageHeader({
  title,
  description,
  actions,
  back,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  back?: { href: string; label: string };
}) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        {back ? (
          <Link
            href={back.href}
            className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ChevronLeft className="size-4" aria-hidden="true" />
            {back.label}
          </Link>
        ) : null}
        <h1 className="font-sans text-2xl font-semibold tracking-tight">{title}</h1>
        {description ? <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function Panel({
  title,
  description,
  actions,
  children,
  className,
  padded = true,
}: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  padded?: boolean;
}) {
  return (
    <section className={cn('rounded-xl border border-border bg-card shadow-soft', className)}>
      {title || actions ? (
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3.5">
          <div>
            <h2 className="font-sans text-[0.9375rem] font-semibold tracking-normal">{title}</h2>
            {description ? <p className="mt-0.5 text-xs text-muted-foreground">{description}</p> : null}
          </div>
          {actions}
        </header>
      ) : null}
      <div className={padded ? 'p-5' : undefined}>{children}</div>
    </section>
  );
}

export function StatCard({
  label,
  value,
  hint,
  href,
  tone = 'neutral',
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  href?: string;
  tone?: StatusTone;
}) {
  const toneClass: Record<StatusTone, string> = {
    neutral: 'border-border',
    info: 'border-sky-200',
    warning: 'border-amber-300 bg-amber-50/60',
    success: 'border-emerald-200',
    danger: 'border-red-200 bg-red-50/60',
  };
  const body = (
    <div
      className={cn(
        'h-full rounded-xl border bg-card p-4 shadow-soft transition-colors',
        toneClass[tone],
        href && 'hover:border-foreground/40',
      )}
    >
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-2 font-sans text-2xl font-semibold tabular-nums tracking-tight">{value}</p>
      {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

const TONE_TO_BADGE: Record<StatusTone, BadgeProps['variant']> = {
  neutral: 'neutral',
  info: 'info',
  warning: 'warning',
  success: 'success',
  danger: 'danger',
};

export function ToneBadge({ tone, children }: { tone: StatusTone; children: ReactNode }) {
  return <Badge variant={TONE_TO_BADGE[tone]}>{children}</Badge>;
}

export function OrderStatusBadge({
  status,
  locale = 'en',
}: {
  status: Enums<'order_status'>;
  locale?: 'en' | 'hi';
}) {
  return <ToneBadge tone={ORDER_STATUS_TONE[status]}>{ORDER_STATUS_LABELS[status][locale]}</ToneBadge>;
}

const QUOTE_TONE: Record<Enums<'quote_status'>, StatusTone> = {
  new: 'warning',
  in_review: 'info',
  quoted: 'info',
  negotiating: 'warning',
  accepted: 'success',
  rejected: 'danger',
  expired: 'neutral',
  converted: 'success',
};
export function QuoteStatusBadge({
  status,
  locale = 'en',
}: {
  status: Enums<'quote_status'>;
  locale?: 'en' | 'hi';
}) {
  return <ToneBadge tone={QUOTE_TONE[status]}>{QUOTE_STATUS_LABELS[status][locale]}</ToneBadge>;
}

/** GET form: filters live in the URL, so lists are shareable and server-rendered. */
export function FilterBar({
  children,
  q,
  placeholder = 'Search…',
  action,
}: {
  children?: ReactNode;
  q?: string;
  placeholder?: string;
  action?: string;
}) {
  return (
    <form method="get" action={action} className="mb-4 flex flex-wrap items-end gap-2">
      <div className="relative min-w-[14rem] flex-1">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          type="search"
          name="q"
          defaultValue={q}
          placeholder={placeholder}
          aria-label="Search"
          className="h-10 pl-9"
        />
      </div>
      {children}
      <Button type="submit" variant="secondary" size="sm" className="h-10">
        Apply
      </Button>
    </form>
  );
}

export function Pagination({
  page,
  pageSize,
  total,
  searchParams,
  basePath,
}: {
  page: number;
  pageSize: number;
  total: number;
  searchParams: SearchParams;
  basePath: string;
}) {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize) {
    return (
      <p className="mt-4 text-xs text-muted-foreground">
        {total} result{total === 1 ? '' : 's'}
      </p>
    );
  }
  const link = (target: number) =>
    `${basePath}${withParams(searchParams, { page: target === 1 ? undefined : target })}`;
  return (
    <nav aria-label="Pagination" className="mt-4 flex items-center justify-between gap-3 text-sm">
      <p className="text-xs text-muted-foreground">
        {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of {total}
      </p>
      <div className="flex items-center gap-1">
        <Button
          asChild
          variant="outline"
          size="sm"
          className={cn(page <= 1 && 'pointer-events-none opacity-40')}
        >
          <Link href={link(Math.max(1, page - 1))} aria-disabled={page <= 1}>
            <ChevronLeft aria-hidden="true" />
            Previous
          </Link>
        </Button>
        <span className="px-2 text-xs tabular-nums text-muted-foreground">
          {page} / {pageCount}
        </span>
        <Button
          asChild
          variant="outline"
          size="sm"
          className={cn(page >= pageCount && 'pointer-events-none opacity-40')}
        >
          <Link href={link(Math.min(pageCount, page + 1))} aria-disabled={page >= pageCount}>
            Next
            <ChevronRight aria-hidden="true" />
          </Link>
        </Button>
      </div>
    </nav>
  );
}

/** Label + value rows for detail pages. */
export function DefinitionList({
  items,
  className,
}: {
  items: Array<{ label: string; value: ReactNode }>;
  className?: string;
}) {
  return (
    <dl className={cn('grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2', className)}>
      {items.map((item) => (
        <div key={item.label}>
          <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{item.label}</dt>
          <dd className="mt-0.5 break-words">{item.value || '—'}</dd>
        </div>
      ))}
    </dl>
  );
}
