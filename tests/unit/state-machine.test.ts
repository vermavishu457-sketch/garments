import { describe, expect, it } from 'vitest';
import {
  ACTIVE_STATUSES,
  canTransition,
  customerCanCancel,
  isPaidStatus,
  nextStatuses,
  ORDER_STATUS_LABELS,
  ORDER_STATUS_TONE,
  ORDER_STATUSES,
  orderStatusForProduction,
  PRODUCTION_LABELS,
  PRODUCTION_PROGRESS,
  PRODUCTION_STAGES,
  QUOTE_STATUS_LABELS,
  TERMINAL_STATUSES,
  timelineIndex,
  timelineSteps,
  type OrderStatus,
} from '@/lib/orders/state-machine';

/** The full matrix, written out by hand so a change to the machine must be a conscious one. */
const ALLOWED: Record<OrderStatus, OrderStatus[]> = {
  pending_payment: ['payment_verification', 'confirmed', 'cancelled', 'on_hold'],
  payment_verification: ['confirmed', 'pending_payment', 'cancelled', 'on_hold'],
  confirmed: ['in_production', 'packed', 'cancelled', 'on_hold', 'refunded'],
  in_production: ['qc', 'cancelled', 'on_hold'],
  qc: ['packed', 'in_production', 'on_hold'],
  packed: ['dispatched', 'cancelled', 'on_hold'],
  dispatched: ['out_for_delivery', 'delivered', 'returned', 'on_hold'],
  out_for_delivery: ['delivered', 'returned', 'dispatched'],
  delivered: ['returned', 'refunded'],
  cancelled: ['refunded'],
  returned: ['refunded', 'dispatched'],
  refunded: [],
  on_hold: [
    'pending_payment',
    'payment_verification',
    'confirmed',
    'in_production',
    'qc',
    'packed',
    'dispatched',
    'cancelled',
  ],
};

describe('order state machine – transition matrix', () => {
  const pairs = ORDER_STATUSES.flatMap((from) => ORDER_STATUSES.map((to) => [from, to] as const));

  it('covers all 13 statuses of the database enum', () => {
    expect(ORDER_STATUSES).toHaveLength(13);
    expect(new Set(ORDER_STATUSES).size).toBe(13);
    expect(Object.keys(ALLOWED).sort()).toEqual([...ORDER_STATUSES].sort());
  });

  it.each(pairs)('%s → %s', (from, to) => {
    expect(canTransition(from, to)).toBe(ALLOWED[from].includes(to));
  });

  it('nextStatuses agrees with canTransition for every status', () => {
    for (const from of ORDER_STATUSES) {
      const next = nextStatuses(from);
      expect(new Set(next).size).toBe(next.length);
      for (const to of ORDER_STATUSES) expect(next.includes(to)).toBe(canTransition(from, to));
    }
  });

  it('never allows a no-op transition', () => {
    for (const status of ORDER_STATUSES) expect(canTransition(status, status)).toBe(false);
  });
});

describe('order state machine – business rules', () => {
  it('refunded is final', () => {
    expect(nextStatuses('refunded')).toEqual([]);
  });

  it('a cancelled order can only be refunded, never revived', () => {
    expect(nextStatuses('cancelled')).toEqual(['refunded']);
  });

  it.each([
    // payment must be settled before anything physical happens
    ['pending_payment', 'in_production'],
    ['pending_payment', 'packed'],
    ['pending_payment', 'dispatched'],
    ['pending_payment', 'delivered'],
    ['payment_verification', 'dispatched'],
    // no skipping quality check or packing
    ['in_production', 'packed'],
    ['in_production', 'dispatched'],
    ['qc', 'dispatched'],
    ['confirmed', 'dispatched'],
    ['confirmed', 'delivered'],
    // once it has left the factory it cannot be cancelled, only returned
    ['dispatched', 'cancelled'],
    ['out_for_delivery', 'cancelled'],
    ['delivered', 'cancelled'],
    // no going back to unpaid
    ['confirmed', 'pending_payment'],
    ['delivered', 'pending_payment'],
    ['delivered', 'dispatched'],
    ['refunded', 'confirmed'],
    ['cancelled', 'confirmed'],
    ['cancelled', 'pending_payment'],
    // a refund needs a paid order
    ['pending_payment', 'refunded'],
    ['payment_verification', 'refunded'],
  ] as Array<[OrderStatus, OrderStatus]>)('forbids %s → %s', (from, to) => {
    expect(canTransition(from, to)).toBe(false);
  });

  it('every status is reachable from pending_payment', () => {
    const seen = new Set<OrderStatus>(['pending_payment']);
    const queue: OrderStatus[] = ['pending_payment'];
    while (queue.length) {
      for (const next of nextStatuses(queue.shift()!)) {
        if (!seen.has(next)) {
          seen.add(next);
          queue.push(next);
        }
      }
    }
    expect([...seen].sort()).toEqual([...ORDER_STATUSES].sort());
  });

  it('every status except refunded has a way forward (no dead ends)', () => {
    for (const status of ORDER_STATUSES) {
      if (status !== 'refunded') expect(nextStatuses(status).length).toBeGreaterThan(0);
    }
  });

  it('an order put on hold can always be released back to where it was', () => {
    for (const status of ORDER_STATUSES) {
      if (canTransition(status, 'on_hold')) expect(canTransition('on_hold', status)).toBe(true);
    }
    // and on_hold never jumps to a state that could not have been held
    for (const target of nextStatuses('on_hold')) {
      if (target !== 'cancelled') expect(canTransition(target, 'on_hold')).toBe(true);
    }
  });

  it('failed delivery can be re-dispatched (RTO / re-attempt)', () => {
    expect(canTransition('returned', 'dispatched')).toBe(true);
    expect(canTransition('out_for_delivery', 'dispatched')).toBe(true);
  });

  it('a rejected payment proof sends the order back to awaiting payment', () => {
    expect(canTransition('payment_verification', 'pending_payment')).toBe(true);
  });
});

describe('terminal / active / paid', () => {
  it('terminal and active statuses partition the enum', () => {
    expect([...TERMINAL_STATUSES].sort()).toEqual(['cancelled', 'delivered', 'refunded', 'returned']);
    expect([...ACTIVE_STATUSES, ...TERMINAL_STATUSES].sort()).toEqual([...ORDER_STATUSES].sort());
    for (const s of ACTIVE_STATUSES) expect(TERMINAL_STATUSES.includes(s)).toBe(false);
  });

  it.each([
    ['pending_payment', false],
    ['payment_verification', false],
    ['cancelled', false],
    ['confirmed', true],
    ['in_production', true],
    ['qc', true],
    ['packed', true],
    ['dispatched', true],
    ['out_for_delivery', true],
    ['delivered', true],
    ['returned', true],
    ['refunded', true],
    ['on_hold', true],
  ] as Array<[OrderStatus, boolean]>)('isPaidStatus(%s) = %s', (status, paid) => {
    expect(isPaidStatus(status)).toBe(paid);
  });
});

describe('customerCanCancel', () => {
  const d2cAllowed: OrderStatus[] = ['pending_payment', 'payment_verification', 'confirmed'];
  const b2bAllowed: OrderStatus[] = ['pending_payment', 'payment_verification'];

  it.each(ORDER_STATUSES.map((s) => [s] as const))('%s', (status) => {
    expect(customerCanCancel(status, 'd2c')).toBe(d2cAllowed.includes(status));
    expect(customerCanCancel(status, 'b2b')).toBe(b2bAllowed.includes(status));
  });

  it('B2B (made to order) cannot self-cancel once the advance is confirmed', () => {
    expect(customerCanCancel('confirmed', 'b2b')).toBe(false);
    expect(customerCanCancel('in_production', 'b2b')).toBe(false);
  });

  it('whenever a customer may cancel, the machine allows → cancelled', () => {
    for (const status of ORDER_STATUSES) {
      for (const channel of ['d2c', 'b2b'] as const) {
        if (customerCanCancel(status, channel)) expect(canTransition(status, 'cancelled')).toBe(true);
      }
    }
  });
});

describe('customer timeline', () => {
  const retail = timelineSteps('d2c', false);
  const bulk = timelineSteps('b2b', false);

  it('retail ready-stock: payment → confirmed → packed → dispatched → out for delivery → delivered', () => {
    expect(retail).toEqual([
      'pending_payment',
      'confirmed',
      'packed',
      'dispatched',
      'out_for_delivery',
      'delivered',
    ]);
  });

  it('bulk and made-to-order show the production steps', () => {
    expect(bulk).toEqual([
      'pending_payment',
      'confirmed',
      'in_production',
      'qc',
      'packed',
      'dispatched',
      'delivered',
    ]);
    expect(timelineSteps('d2c', true)).toEqual(bulk);
    expect(timelineSteps('b2b', true)).toEqual(bulk);
  });

  it('every consecutive pair of happy-path steps is an allowed transition', () => {
    for (const steps of [retail, bulk]) {
      for (let i = 0; i < steps.length - 1; i++) {
        expect(canTransition(steps[i]!, steps[i + 1]!), `${steps[i]} → ${steps[i + 1]}`).toBe(true);
      }
    }
  });

  it.each([
    ['pending_payment', 0, 0],
    ['payment_verification', 0, 0],
    ['confirmed', 1, 1],
    // production steps collapse onto "confirmed" on the short retail timeline
    ['in_production', 1, 2],
    ['qc', 1, 3],
    ['packed', 2, 4],
    ['dispatched', 3, 5],
    // the bulk timeline has no separate out-for-delivery step
    ['out_for_delivery', 4, 5],
    ['delivered', 5, 6],
    // off the happy path
    ['cancelled', -1, -1],
    ['returned', -1, -1],
    ['refunded', -1, -1],
    ['on_hold', -1, -1],
  ] as Array<[OrderStatus, number, number]>)('timelineIndex(%s) → retail %d, bulk %d', (status, r, b) => {
    expect(timelineIndex(retail, status)).toBe(r);
    expect(timelineIndex(bulk, status)).toBe(b);
  });

  it('progress never moves backwards along the happy path', () => {
    for (const steps of [retail, bulk]) {
      const indexes = steps.map((s) => timelineIndex(steps, s));
      expect(indexes).toEqual(steps.map((_, i) => i));
    }
  });
});

describe('labels and tones', () => {
  it('every order status has an English and a Hindi label and a tone', () => {
    for (const status of ORDER_STATUSES) {
      expect(ORDER_STATUS_LABELS[status].en.trim()).not.toBe('');
      expect(ORDER_STATUS_LABELS[status].hi).toMatch(/[ऀ-ॿ]/);
      expect(['neutral', 'info', 'warning', 'success', 'danger']).toContain(ORDER_STATUS_TONE[status]);
    }
    expect(Object.keys(ORDER_STATUS_LABELS).sort()).toEqual([...ORDER_STATUSES].sort());
  });

  it('every quote status has an English and a Hindi label', () => {
    const statuses = [
      'new',
      'in_review',
      'quoted',
      'negotiating',
      'accepted',
      'rejected',
      'expired',
      'converted',
    ];
    expect(Object.keys(QUOTE_STATUS_LABELS).sort()).toEqual([...statuses].sort());
    for (const label of Object.values(QUOTE_STATUS_LABELS)) {
      expect(label.en.trim()).not.toBe('');
      expect(label.hi).toMatch(/[ऀ-ॿ]/);
    }
  });
});

describe('production stages', () => {
  it('lists the seven factory stages in order, each with labels', () => {
    expect(PRODUCTION_STAGES).toEqual([
      'queued',
      'cutting',
      'stitching',
      'finishing',
      'qc',
      'packing',
      'ready',
    ]);
    for (const stage of PRODUCTION_STAGES) {
      expect(PRODUCTION_LABELS[stage].en.trim()).not.toBe('');
      expect(PRODUCTION_LABELS[stage].hi).toMatch(/[ऀ-ॿ]/);
    }
  });

  it('default progress rises strictly from 0 to 100', () => {
    const progress = PRODUCTION_STAGES.map((s) => PRODUCTION_PROGRESS[s]);
    expect(progress[0]).toBe(0);
    expect(progress.at(-1)).toBe(100);
    for (let i = 1; i < progress.length; i++) expect(progress[i]!).toBeGreaterThan(progress[i - 1]!);
  });

  it.each([
    ['queued', 'in_production'],
    ['cutting', 'in_production'],
    ['stitching', 'in_production'],
    ['finishing', 'in_production'],
    ['qc', 'qc'],
    ['packing', 'packed'],
    ['ready', 'packed'],
  ] as const)('stage %s implies order status %s', (stage, status) => {
    expect(orderStatusForProduction(stage)).toBe(status);
  });

  it('walking the stages in order only asks for allowed order transitions', () => {
    let current: OrderStatus = 'confirmed';
    for (const stage of PRODUCTION_STAGES) {
      const implied = orderStatusForProduction(stage);
      if (implied !== current) {
        expect(canTransition(current, implied), `${current} → ${implied} (stage ${stage})`).toBe(true);
        current = implied;
      }
    }
    expect(current).toBe('packed');
  });
});
