'use client';

import { useTranslations } from 'next-intl';
import { useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from 'react';
import { Alert } from '@/components/ui/misc';
import { Link } from '@/lib/i18n/navigation';
import { cn } from '@/lib/utils';
import { BulkPanel } from './BulkPanel';
import { RetailPanel } from './RetailPanel';
import { BUY_BAR_SLOT_ID, type BuyMode, type BuyProduct, type CustomizationConfig } from './types';

const noop = () => () => {};
function subscribeHash(onChange: () => void) {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
}

/**
 * The buy box: a clear toggle between "Buy for myself (retail)" and
 * "Buy in bulk (B2B)", showing only the channels the product enables.
 * Both panels are server-rendered (the inactive one is `hidden`), so prices, MOQ
 * and public tier tables are in the HTML. `#bulk` / `#retail` in the URL
 * pre-selects a tab (used by links from the bulk-order pages).
 */
export function BuyPanel({
  product,
  customization,
  demo,
  sizeChart,
}: {
  product: BuyProduct;
  customization: CustomizationConfig;
  /** Supabase is not connected: cart actions will return the friendly failure */
  demo: boolean;
  /** size-chart trigger + dialog, rendered on the server */
  sizeChart?: ReactNode;
}) {
  const t = useTranslations('catalog');
  const both = product.retailEnabled && product.b2bEnabled;
  const fallback: BuyMode = product.retailEnabled ? 'retail' : 'bulk';
  const [choice, setChoice] = useState<BuyMode | null>(null);
  const hash = useSyncExternalStore(
    subscribeHash,
    () => window.location.hash,
    () => '',
  );
  const barSlot = useSyncExternalStore(
    noop,
    () => document.getElementById(BUY_BAR_SLOT_ID),
    () => null,
  );
  const mode: BuyMode = !both
    ? fallback
    : (choice ?? (hash === '#bulk' ? 'bulk' : hash === '#retail' ? 'retail' : fallback));

  if (!product.retailEnabled && !product.b2bEnabled) {
    return (
      <Alert tone="neutral" className="mt-6">
        {t('buy.unavailable')}{' '}
        <Link href="/contact" className="font-semibold underline underline-offset-4">
          {t('buy.contact')}
        </Link>
      </Alert>
    );
  }

  const tabs: Array<{ mode: BuyMode; title: string; hint: string }> = [
    { mode: 'retail', title: t('buy.retailTab'), hint: t('buy.retailHint') },
    { mode: 'bulk', title: t('buy.bulkTab'), hint: t('buy.bulkHint', { count: product.moq }) },
  ];

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const next: BuyMode = mode === 'retail' ? 'bulk' : 'retail';
    setChoice(next);
    document.getElementById(`buy-tab-${next}`)?.focus();
  }

  return (
    <section id="buy" aria-label={t('buy.label')} className="mt-7 scroll-mt-[calc(var(--header-h)+1rem)]">
      {demo ? (
        <Alert tone="warning" className="mb-4">
          {t('buy.demo')}
        </Alert>
      ) : null}

      {both ? (
        <div
          role="tablist"
          aria-label={t('buy.label')}
          onKeyDown={onKeyDown}
          className="grid grid-cols-2 gap-1 rounded-xl bg-foreground/[0.06] p-1"
        >
          {tabs.map((tab) => (
            <button
              key={tab.mode}
              id={`buy-tab-${tab.mode}`}
              type="button"
              role="tab"
              aria-selected={mode === tab.mode}
              aria-controls={`buy-panel-${tab.mode}`}
              tabIndex={mode === tab.mode ? 0 : -1}
              onClick={() => setChoice(tab.mode)}
              className={cn(
                'flex min-h-14 flex-col items-center justify-center rounded-lg px-2 py-2 text-center transition-colors',
                mode === tab.mode
                  ? 'bg-card text-foreground shadow-soft'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <span className="text-sm font-semibold leading-tight">{tab.title}</span>
              <span className="mt-0.5 text-[0.6875rem] leading-tight">{tab.hint}</span>
            </button>
          ))}
        </div>
      ) : (
        <p className="eyebrow">{mode === 'retail' ? t('buy.retailTab') : t('buy.bulkTab')}</p>
      )}

      {sizeChart ? <div className="mt-3 flex justify-end">{sizeChart}</div> : null}

      {product.retailEnabled ? (
        <div
          id="buy-panel-retail"
          role={both ? 'tabpanel' : undefined}
          aria-labelledby={both ? 'buy-tab-retail' : undefined}
          hidden={mode !== 'retail'}
          className="mt-4"
        >
          <RetailPanel product={product} active={mode === 'retail'} barSlot={barSlot} />
        </div>
      ) : null}
      {product.b2bEnabled ? (
        <div
          id="buy-panel-bulk"
          role={both ? 'tabpanel' : undefined}
          aria-labelledby={both ? 'buy-tab-bulk' : undefined}
          hidden={mode !== 'bulk'}
          className="mt-4"
        >
          <BulkPanel
            product={product}
            customization={customization}
            active={mode === 'bulk'}
            barSlot={barSlot}
          />
        </div>
      ) : null}
    </section>
  );
}
