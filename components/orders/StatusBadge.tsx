import { Badge, type BadgeProps } from '@/components/ui/badge';
import type { Locale } from '@/lib/i18n/routing';
import {
  ORDER_STATUS_LABELS,
  ORDER_STATUS_TONE,
  type OrderStatus,
  type StatusTone,
} from '@/lib/orders/state-machine';

const TONE_VARIANT: Record<StatusTone, NonNullable<BadgeProps['variant']>> = {
  neutral: 'neutral',
  info: 'info',
  warning: 'warning',
  success: 'success',
  danger: 'danger',
};

export function ToneBadge({ tone, children }: { tone: StatusTone; children: React.ReactNode }) {
  return <Badge variant={TONE_VARIANT[tone]}>{children}</Badge>;
}

/** Customer-facing order status pill (bilingual labels from the order state machine). */
export function OrderStatusBadge({ status, locale }: { status: OrderStatus; locale: Locale }) {
  return <ToneBadge tone={ORDER_STATUS_TONE[status]}>{ORDER_STATUS_LABELS[status][locale]}</ToneBadge>;
}
