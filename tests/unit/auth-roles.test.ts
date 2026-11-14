import { describe, expect, it } from 'vitest';
import { PERMISSIONS, can, isStaffRole } from '@/lib/auth/permissions';

/** Role rules used by proxy.ts, the layout guards and the server-action wrappers. */
describe('roles: customer · b2b · staff · admin', () => {
  it('only staff and admin may enter /admin', () => {
    expect(isStaffRole('admin')).toBe(true);
    expect(isStaffRole('staff')).toBe(true);
    expect(isStaffRole('b2b')).toBe(false);
    expect(isStaffRole('customer')).toBe(false);
    expect(isStaffRole(null)).toBe(false);
    expect(isStaffRole(undefined)).toBe(false);
  });

  it('admins hold every permission', () => {
    for (const permission of PERMISSIONS) expect(can({ role: 'admin' }, permission)).toBe(true);
  });

  it('customers and approved B2B buyers hold no admin permission, whatever staff_permissions says', () => {
    for (const role of ['customer', 'b2b']) {
      for (const permission of PERMISSIONS) {
        expect(can({ role, staff_permissions: [...PERMISSIONS] }, permission)).toBe(false);
      }
    }
    expect(can(null, 'orders')).toBe(false);
    expect(can(undefined, 'dashboard')).toBe(false);
  });

  it('staff get the dashboard plus exactly the areas granted to them', () => {
    const staff = { role: 'staff', staff_permissions: ['orders', 'dispatch'] };
    expect(can(staff, 'dashboard')).toBe(true);
    expect(can(staff, 'orders')).toBe(true);
    expect(can(staff, 'dispatch')).toBe(true);
    expect(can(staff, 'settings')).toBe(false);
    expect(can(staff, 'team')).toBe(false);
    expect(can({ role: 'staff', staff_permissions: null }, 'orders')).toBe(false);
  });
});
