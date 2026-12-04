/**
 * Related views offered by Ctrl+H (Change View) and Ctrl+J (Exception Reports)
 * on the inventory and GST report screens.
 */
export interface ViewChoice {
  id: string;
  label: string;
  screen: string;
  params?: Record<string, unknown>;
}

export const INVENTORY_VIEWS: ViewChoice[] = [
  { id: 'ss', label: 'Stock Summary', screen: 'report.stock-summary' },
  { id: 'gd', label: 'Godown Summary', screen: 'report.godown-summary' },
  { id: 'cat', label: 'Stock Category Summary', screen: 'report.stock-category-summary' },
  { id: 'mv', label: 'Movement Analysis', screen: 'report.movement-analysis' },
  { id: 'ro', label: 'Reorder Status', screen: 'report.reorder-status' },
  { id: 'neg', label: 'Negative Stock', screen: 'report.negative-stock' },
  {
    id: 'so',
    label: 'Sales Order Outstandings',
    screen: 'report.order-outstanding',
    params: { kind: 'sales' },
  },
  {
    id: 'po',
    label: 'Purchase Order Outstandings',
    screen: 'report.order-outstanding',
    params: { kind: 'purchase' },
  },
];

export const INVENTORY_EXCEPTIONS: ViewChoice[] = [
  { id: 'neg', label: 'Negative Stock', screen: 'report.negative-stock' },
  { id: 'ro', label: 'Reorder Status', screen: 'report.reorder-status' },
];

export const GST_VIEWS: ViewChoice[] = [
  { id: 'g1', label: 'GSTR-1', screen: 'report.gstr1' },
  { id: 'g3', label: 'GSTR-3B', screen: 'report.gstr3b' },
  {
    id: 'hsn',
    label: 'HSN/SAC Summary (Outward)',
    screen: 'report.gst-hsn',
    params: { direction: 'outward' },
  },
  {
    id: 'hsni',
    label: 'HSN/SAC Summary (Inward)',
    screen: 'report.gst-hsn',
    params: { direction: 'inward' },
  },
];

export const GST_EXCEPTIONS: ViewChoice[] = [
  {
    id: 'unc',
    label: 'Uncertain Transactions (GSTR-1)',
    screen: 'report.gstr1',
    params: { section: 'uncertain' },
  },
  { id: 'nr', label: 'Not Relevant for GSTR-1', screen: 'report.gstr1', params: { section: 'not-relevant' } },
];
