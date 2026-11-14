/** View types shared by the admin catalog pages (server) and editors (client). */
import type { Enums, Tables } from '@/types/database';
import type { ImageInput } from './schemas';

export type CategoryOption = {
  id: string;
  name: string;
  slug: string;
  parent_id: string | null;
  depth: number;
  default_moq: number | null;
  default_lead_time_days: number | null;
  is_active: boolean;
};

export type SizeChartOption = { id: string; name: string; unit: string };

export type ProductListRow = {
  id: string;
  slug: string;
  name_en: string;
  category_id: string | null;
  status: Enums<'product_status'>;
  image: string | null;
  min_price: number | null;
  moq: number;
  total_stock: number;
  made_to_order: boolean;
  retail_enabled: boolean;
  b2b_enabled: boolean;
  is_featured: boolean;
  is_demo: boolean;
  updated_at: string;
};

/** Variant row in the editor; `locked` = appears in past orders, so it can only be deactivated. */
export type EditorVariant = {
  key: string;
  id: string | null;
  sku: string;
  color: string;
  color_hex: string;
  size: string;
  // numeric fields stay strings while editing so a cleared input is not coerced to 0
  retail_price: string;
  mrp: string;
  stock_qty: string;
  weight_grams: string;
  barcode: string;
  is_active: boolean;
  locked: boolean;
};

export type ProductEditorData = {
  id: string | null;
  name_en: string;
  name_hi: string;
  slug: string;
  category_id: string;
  short_description: string;
  short_description_hi: string;
  description: string;
  description_hi: string;
  status: Enums<'product_status'>;
  is_featured: boolean;
  fabric: string;
  gsm: string;
  fit: string;
  gender: Enums<'gender'>;
  season: string;
  wash_care: string;
  specs: Array<{ label: string; value: string }>;
  size_chart_id: string;
  hsn_code: string;
  gst_percent: number;
  moq: string;
  lead_time_days: string;
  retail_enabled: boolean;
  b2b_enabled: boolean;
  customization_available: boolean;
  made_to_order: boolean;
  b2b_price_visibility: Enums<'b2b_price_visibility'> | '';
  images: ImageInput[];
  video_url: string;
  variants: EditorVariant[];
  tiers: Array<{ key: string; min_qty: string; max_qty: string; price_per_piece: string }>;
  seo_title: string;
  seo_description: string;
  og_image: string;
  faqs: EditorFaq[];
  /** read-only context */
  is_demo: boolean;
  published_at: string | null;
  updated_at: string | null;
};

export type EditorFaq = {
  key: string;
  id: string | null;
  question_en: string;
  question_hi: string;
  answer_en: string;
  answer_hi: string;
  is_active: boolean;
};

export type InventoryRow = {
  id: string;
  sku: string;
  color: string;
  color_hex: string | null;
  size: string;
  retail_price: number;
  mrp: number | null;
  stock_qty: number;
  is_active: boolean;
  product: { id: string; name_en: string; slug: string; made_to_order: boolean; status: string };
};

export type CategoryListRow = Pick<
  Tables<'categories'>,
  | 'id'
  | 'slug'
  | 'name_en'
  | 'name_hi'
  | 'parent_id'
  | 'sort_order'
  | 'is_active'
  | 'is_demo'
  | 'image'
  | 'default_moq'
  | 'default_lead_time_days'
> & { product_count: number };

export type CategoryEditorData = {
  id: string | null;
  name_en: string;
  name_hi: string;
  slug: string;
  parent_id: string;
  description: string;
  description_hi: string;
  summary_en: string;
  summary_hi: string;
  image: string;
  default_moq: string;
  default_lead_time_days: string;
  sort_order: string;
  seo_title: string;
  seo_description: string;
  is_active: boolean;
  faqs: EditorFaq[];
};

export type PickerProduct = {
  id: string;
  name_en: string;
  slug: string;
  image: string | null;
  status: Enums<'product_status'>;
};

export type CollectionEditorData = {
  id: string | null;
  name_en: string;
  name_hi: string;
  slug: string;
  description: string;
  image: string;
  sort_order: string;
  is_active: boolean;
  products: PickerProduct[];
};

export type SizeChartEditorData = {
  id: string | null;
  name: string;
  unit: 'in' | 'cm';
  columns: string[];
  rows: string[][];
  notes: string;
};
