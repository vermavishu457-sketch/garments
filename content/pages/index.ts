/**
 * Default content for the built-in pages. A page renders from here until it has
 * been published from Admin → Pages (after which the database version wins).
 * `npm run db:seed` copies these into the database so they can be edited.
 */
import { aboutPage } from './about';
import { bulkOrderPage } from './bulk-order';
import { catalogPage } from './catalog';
import { contactPage } from './contact';
import { dealershipPage } from './dealership';
import { fabricGuidePage } from './fabric-guide';
import { factoryPage } from './factory';
import { howToOrderPage } from './how-to-order';
import { paymentsPage } from './payments';
import { privacyPage } from './privacy';
import { privateLabelPage } from './private-label';
import { returnsPage } from './returns';
import { shippingPage } from './shipping';
import { sizeGuidePage } from './size-guide';
import { termsPage } from './terms';
import { uniformsPage } from './uniforms';
import type { PageDefaults } from './helpers';
import { home } from './home';

export const DEFAULT_PAGES: Record<string, PageDefaults> = {
  home,
  about: aboutPage,
  factory: factoryPage,
  'private-label': privateLabelPage,
  uniforms: uniformsPage,
  dealership: dealershipPage,
  contact: contactPage,
  catalog: catalogPage,
  'size-guide': sizeGuidePage,
  'fabric-guide': fabricGuidePage,
  terms: termsPage,
  privacy: privacyPage,
  'bulk-order': bulkOrderPage,
  'how-to-order': howToOrderPage,
  payments: paymentsPage,
  shipping: shippingPage,
  returns: returnsPage,
};

export function getDefaultPage(slug: string): PageDefaults | undefined {
  return DEFAULT_PAGES[slug];
}
