'use client';

import Link from 'next/link';
import { Kanban, type KanbanColumn } from '@/components/admin/production/Kanban';
import { Badge } from '@/components/ui/badge';
import type { QuoteCard } from '@/lib/admin/quotes';
import { moveQuoteAction } from '@/lib/admin/quotes-actions';
import { cn, formatINR } from '@/lib/utils';

/** RFQ pipeline: new → in review → quoted → negotiating → accepted / rejected → converted. */
export function QuoteBoard({ cards, closedDays }: { cards: QuoteCard[]; closedDays: number }) {
  const columns: KanbanColumn[] = [
    { id: 'new', label: 'New' },
    { id: 'in_review', label: 'In review' },
    { id: 'quoted', label: 'Quoted', hint: 'Sent to the buyer' },
    { id: 'negotiating', label: 'Negotiating' },
    { id: 'accepted', label: 'Accepted' },
    { id: 'rejected', label: 'Rejected', hint: `Last ${closedDays} days` },
    { id: 'converted', label: 'Converted', hint: `Orders · last ${closedDays} days` },
  ];

  return (
    <Kanban
      columns={columns}
      items={cards}
      emptyLabel="No quotes"
      onMove={(card, to) => moveQuoteAction(card.id, to)}
      // Same rules as the server action, checked here first so the card does not jump and snap back.
      canMove={(card, to) => {
        if (card.status === 'converted') return 'This quote is already an order.';
        if (to === 'converted')
          return 'Open the quote and use “Convert to order” (it needs a delivery address).';
        if (to === 'quoted' && !card.wasSent) return 'Open the quote, price it and press “Send to buyer”.';
        if ((to === 'accepted' || to === 'negotiating') && !card.hasQuotation)
          return 'There is no quotation yet. Price and send it first.';
        return null;
      }}
      renderCard={(card) => (
        <div className={cn('text-sm', card.expired && 'opacity-60')}>
          <div className="flex items-start justify-between gap-2">
            <Link
              href={`/admin/quotes/${card.id}`}
              className="font-semibold underline-offset-4 hover:underline"
            >
              {card.quoteNumber}
            </Link>
            <span className="flex shrink-0 gap-1">
              {card.expired ? <Badge variant="neutral">Expired</Badge> : null}
              {card.isDemo ? <Badge variant="warning">Demo</Badge> : null}
            </span>
          </div>
          <p className="truncate font-medium">{card.business}</p>
          {card.city ? <p className="truncate text-xs text-muted-foreground">{card.city}</p> : null}
          <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
            <div>
              <dt className="text-muted-foreground">Pieces</dt>
              <dd className="font-semibold tabular-nums">{card.pieces.toLocaleString('en-IN')}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Amount</dt>
              <dd className="font-semibold tabular-nums">
                {card.amount === null ? 'Not priced' : formatINR(card.amount)}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Age</dt>
              <dd
                className={cn(
                  'tabular-nums',
                  card.column === 'new' && card.ageDays >= 2 && 'font-semibold text-destructive',
                )}
              >
                {card.ageDays === 0 ? 'Today' : `${card.ageDays} day${card.ageDays === 1 ? '' : 's'}`}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Owner</dt>
              <dd className="truncate">{card.assigneeName ?? 'Unassigned'}</dd>
            </div>
          </dl>
        </div>
      )}
    />
  );
}
