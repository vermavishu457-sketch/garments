import { getSiteSettings } from '@/lib/data/settings';
import { getIndexableCatalog } from '@/lib/seo/catalog-facts';
import { buildMerchantFeed, loadFeedVariants } from '@/lib/seo/merchant-feed';
import { xmlResponse } from '@/lib/seo/xml';

/**
 * Google Merchant Center product feed → submit this URL as a "Scheduled fetch"
 * (see docs/SEO-CHECKLIST.md). Demo products are excluded on a connected site;
 * they only appear when the whole site runs in demo mode.
 */
export const revalidate = 3600;

export async function GET(): Promise<Response> {
  const [{ products, categories }, variants, settings] = await Promise.all([
    getIndexableCatalog(),
    loadFeedVariants(),
    getSiteSettings(),
  ]);
  const { xml } = buildMerchantFeed({ products, categories, variants, settings });
  return xmlResponse(xml);
}
