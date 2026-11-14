import type { BadgeProps } from '@/components/ui/badge';
import { todayIST } from '@/lib/quotes/schema';
import type { Enums } from '@/types/database';

export type QuoteStatus = Enums<'quote_status'>;
export type SampleStatus = Enums<'sample_status'>;

export const QUOTE_STATUS_VARIANT: Record<QuoteStatus, NonNullable<BadgeProps['variant']>> = {
  new: 'neutral',
  in_review: 'info',
  quoted: 'soft',
  negotiating: 'warning',
  accepted: 'success',
  rejected: 'danger',
  expired: 'outline',
  converted: 'success',
};

export const SAMPLE_STATUS_VARIANT: Record<SampleStatus, NonNullable<BadgeProps['variant']>> = {
  requested: 'neutral',
  paid: 'info',
  dispatched: 'warning',
  approved: 'success',
  rejected: 'danger',
};

/** Status to show: an open quotation past its validity date reads as expired even before the row is updated. */
export function effectiveQuoteStatus(quote: {
  status: QuoteStatus;
  quote_valid_until: string | null;
}): QuoteStatus {
  const open = quote.status === 'quoted' || quote.status === 'negotiating';
  return open && quote.quote_valid_until && quote.quote_valid_until < todayIST() ? 'expired' : quote.status;
}
