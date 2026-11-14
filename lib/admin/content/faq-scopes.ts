/**
 * FAQ groups editable in Admin → Content → FAQs. The value is `faqs.scope`; the FAQ
 * block and the built-in pages read a group with `getFaqs(scope, locale)`.
 * `product` / `category` FAQs carry a `ref_id` and are edited on those screens.
 */
export const FAQ_SCOPES = [
  { value: 'global', label: 'General', hint: 'Shown wherever a page asks for the general FAQ list' },
  { value: 'home', label: 'Home page', hint: '' },
  { value: 'bulk-order', label: 'Bulk order', hint: 'MOQ, pricing tiers, lead time, payment terms' },
  { value: 'how-to-order', label: 'How to order & pay', hint: '' },
  { value: 'shipping', label: 'Shipping & delivery', hint: '' },
  { value: 'returns', label: 'Returns & refunds', hint: '' },
  { value: 'private-label', label: 'Private label', hint: '' },
  { value: 'uniforms', label: 'Uniforms', hint: '' },
] as const;

export type FaqScope = (typeof FAQ_SCOPES)[number]['value'];

export const FAQ_SCOPE_VALUES = FAQ_SCOPES.map((scope) => scope.value) as [FaqScope, ...FaqScope[]];
