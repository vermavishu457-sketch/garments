import type { CartCustomization } from './customization';

/** "No customization" — in its own dependency-free module so client components can import it cheaply. */
export const EMPTY_CUSTOMIZATION: CartCustomization = {
  logo: 'none',
  woven_label: false,
  hang_tag: false,
  custom_packaging: false,
  notes: '',
  files: [],
};
