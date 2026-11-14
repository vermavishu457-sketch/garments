'use server';

import type { ReactNode } from 'react';
import { OrderDetails } from '@/components/checkout/OrderDetails';
import { OrderStatusBadge } from '@/components/orders/StatusBadge';
import { formDataToObject, publicAction } from '@/lib/actions';
import { localePath } from '@/lib/i18n/routing';
import { botFieldsFromFormData, checkBot } from '@/lib/security/bot';
import { LIMITS, rateLimit } from '@/lib/security/rate-limit';
import { createAdminClient } from '@/lib/supabase/admin';
import { fail, formatDate, formatINR, normalizePhone, ok, type ActionResult } from '@/lib/utils';
import { addressSnapshotSchema } from '@/lib/validation/india';
import { orderPaths } from './access';
import { actionI18n, translateFieldErrors } from './i18n';
import { loadOrderView } from './order-view';
import { amountDueNow } from './orders';
import { trackSchema } from './schema';

/**
 * Public order tracking (/track): order number + the phone number used on the order.
 * No login. The page itself is static; this action renders the result on the server and
 * returns it as UI. Wrong number, wrong phone and unknown order all give the SAME answer
 * so the form cannot be used to discover order numbers or phone numbers.
 */
export async function trackOrderAction(formData: FormData): Promise<ActionResult<{ node: ReactNode }>> {
  return publicAction(async () => {
    const { t, locale } = await actionI18n('tracking', formData.get('locale'));
    if (!(await rateLimit('track', LIMITS.track)).ok) return fail(t('errors.rateLimited'));
    if (!(await checkBot({ honeypot: botFieldsFromFormData(formData).honeypot })).ok)
      return fail(t('errors.notFound'));
    const parsed = trackSchema.safeParse(formDataToObject(formData));
    if (!parsed.success)
      return fail(t('errors.checkFields'), translateFieldErrors(parsed.error.flatten().fieldErrors, t));

    const supabase = createAdminClient();
    const { data: order } = await supabase
      .from('orders')
      .select('*')
      .eq('order_number', parsed.data.order_number)
      .maybeSingle();
    if (!order) return fail(t('errors.notFound'));

    // Any phone attached to the order counts: guest phone, delivery phone, or the account's phone.
    const phones = new Set<string>();
    phones.add(normalizePhone(order.guest_phone));
    const address = addressSnapshotSchema.safeParse(order.shipping_address);
    if (address.success) phones.add(normalizePhone(address.data.phone));
    if (order.user_id) {
      const { data: profile } = await supabase
        .from('profiles')
        .select('phone')
        .eq('id', order.user_id)
        .maybeSingle();
      phones.add(normalizePhone(profile?.phone));
    }
    phones.delete('');
    if (!phones.has(parsed.data.phone)) return fail(t('errors.notFound'));

    const view = await loadOrderView(order);
    // Guest orders: order number + phone is the same proof the guest link carries, so the pay / order
    // links get a token. Account orders are opened after signing in (their pages show the full address).
    const paths = orderPaths(order);
    const due = amountDueNow(order);
    const awaitingPayment = order.status === 'pending_payment' && due > 0;

    const node = (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-card p-5 shadow-soft sm:p-6">
          <div>
            <p className="text-sm text-muted-foreground">{t('result.order')}</p>
            <p className="mt-0.5 text-xl font-semibold">{order.order_number}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {t('result.placedOn', { date: formatDate(order.created_at, locale, 'long') })}
            </p>
          </div>
          <div className="flex flex-col items-start gap-3 sm:items-end">
            <OrderStatusBadge status={order.status} locale={locale} />
            {order.expected_dispatch_date &&
            ['confirmed', 'in_production', 'qc', 'packed'].includes(order.status) ? (
              <p className="text-sm text-muted-foreground">
                {t('result.expectedDispatch', {
                  date: formatDate(order.expected_dispatch_date, locale, 'medium'),
                })}
              </p>
            ) : null}
          </div>
        </div>

        {awaitingPayment ? (
          <div className="flex flex-col gap-3 rounded-xl border border-amber-300 bg-amber-50 p-5 text-amber-950 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm font-medium">
              {t('result.paymentDue', { amount: formatINR(due, { paise: !Number.isInteger(due) }) })}
            </p>
            <a
              href={localePath(locale, paths.pay)}
              className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-md bg-ink px-5 text-sm font-semibold text-paper"
            >
              {t('result.payNow')}
            </a>
          </div>
        ) : null}

        <OrderDetails view={view} locale={locale} />

        <p className="text-sm">
          {/* plain anchors: this tree is rendered inside a server action, outside the page's routing context */}
          <a
            href={localePath(locale, paths.confirmation)}
            className="font-semibold text-brand-strong hover:underline"
          >
            {t('result.fullOrder')}
          </a>
        </p>
      </div>
    );
    return ok({ node });
  });
}
