import 'server-only';

import type { ShippingProvider } from './provider';

/**
 * "Manual" provider: no courier API. Serviceability comes from our own shipping
 * zones / pincode rules, and staff enter the courier name + AWB (or transporter +
 * LR number) on the dispatch screen. Safe default until a courier is confirmed.
 */
export const manualProvider: ShippingProvider = {
  name: 'manual',
  automated: false,
  async checkServiceability() {
    return null; // unknown → caller falls back to shipping rules
  },
  async createShipment() {
    return {
      providerOrderId: null,
      providerShipmentId: null,
      awb: null,
      courier: null,
      labelUrl: null,
      trackingUrl: null,
    };
  },
  async schedulePickup() {
    return { scheduledAt: null };
  },
  async getLabelUrl() {
    return null;
  },
  async getManifestUrl() {
    return null;
  },
  async track() {
    return null;
  },
  async cancel() {
    return true;
  },
  async parseWebhook() {
    return null;
  },
};
