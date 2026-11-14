import { describe, expect, it } from 'vitest';
import { isOpenReturn, payCta, returnWindow } from '@/lib/account/order-rules';

describe('payCta (Pay now / Pay balance on the account order page)', () => {
  const base = {
    status: 'pending_payment',
    balance_due: 1000,
    amount_paid: 0,
    payment_method: null,
  } as const;

  it('offers "pay" when nothing is paid and "balance" after an advance', () => {
    expect(payCta(base)).toBe('pay');
    expect(payCta({ ...base, status: 'in_production', amount_paid: 500, balance_due: 500 })).toBe('balance');
    expect(payCta({ ...base, status: 'delivered', amount_paid: 500, payment_method: 'credit' })).toBe(
      'balance',
    );
  });

  it('offers nothing when the order is settled', () => {
    expect(payCta({ ...base, status: 'confirmed', balance_due: 0, amount_paid: 1000 })).toBeNull();
  });

  it.each(['payment_verification', 'cancelled', 'refunded', 'returned', 'on_hold'] as const)(
    'offers nothing while %s',
    (status) => {
      expect(payCta({ ...base, status })).toBeNull();
    },
  );

  it('does not offer online payment for cash-on-delivery orders', () => {
    expect(payCta({ ...base, status: 'confirmed', payment_method: 'cod' })).toBeNull();
  });
});

describe('returnWindow', () => {
  const delivered = '2026-03-01T06:30:00.000Z';
  const input = { status: 'delivered', channel: 'd2c', deliveredAt: delivered, windowDays: 7 } as const;

  it('is open inside the window with all request kinds for retail orders', () => {
    const result = returnWindow({ ...input, now: new Date('2026-03-05T00:00:00.000Z') });
    expect(result.open).toBe(true);
    expect(result.kinds).toEqual(['return', 'exchange', 'defect_claim']);
    expect(result.deadline?.toISOString()).toBe('2026-03-08T06:30:00.000Z');
  });

  it('offers only a defect claim for made-to-order bulk orders', () => {
    const result = returnWindow({ ...input, channel: 'b2b', now: new Date('2026-03-05T00:00:00.000Z') });
    expect(result).toMatchObject({ open: true, kinds: ['defect_claim'] });
  });

  it('closes after the window, when switched off, or before delivery', () => {
    expect(returnWindow({ ...input, now: new Date('2026-03-09T00:00:00.000Z') }).open).toBe(false);
    expect(returnWindow({ ...input, windowDays: 0, now: new Date('2026-03-02T00:00:00.000Z') }).open).toBe(
      false,
    );
    expect(
      returnWindow({ ...input, status: 'dispatched', now: new Date('2026-03-02T00:00:00.000Z') }).open,
    ).toBe(false);
    expect(returnWindow({ ...input, deliveredAt: null }).open).toBe(false);
    expect(returnWindow({ ...input, deliveredAt: 'not a date' }).open).toBe(false);
  });

  it('knows which return requests are still being handled', () => {
    expect(isOpenReturn('requested')).toBe(true);
    expect(isOpenReturn('approved')).toBe(true);
    expect(isOpenReturn('received')).toBe(true);
    expect(isOpenReturn('rejected')).toBe(false);
    expect(isOpenReturn('refunded')).toBe(false);
    expect(isOpenReturn('closed')).toBe(false);
  });
});
