/**
 * Turning staff accounts on/off. Nobody may lock themselves out, and the last active super admin must stay. Database is mocked.
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const prismaMock = { user: { findFirst: jest.fn(), count: jest.fn(), update: jest.fn() } };
jest.unstable_mockModule('../../../config/database.js', () => ({ default: prismaMock }));

const { default: users } = await import('../user.service.js');
const ADMIN = { id: 'u1', role: 'ADMIN' };
const SUPER = { id: 'u1', role: 'SUPER_ADMIN' };

describe('toggling a user on/off', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prismaMock.user.update.mockImplementation(async ({ data }) => ({ id: 'u2', ...data }));
  });

  it('404s for a missing user', async () => {
    prismaMock.user.findFirst.mockResolvedValue(null);
    await expect(users.toggleActive('nope', ADMIN)).rejects.toMatchObject({ statusCode: 404 });
  });

  it('refuses to deactivate your own account', async () => {
    prismaMock.user.findFirst.mockResolvedValue({ id: 'u1', role: 'ADMIN', isActive: true });
    await expect(users.toggleActive('u1', ADMIN)).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('refuses to deactivate the last active super admin', async () => {
    prismaMock.user.findFirst.mockResolvedValue({ id: 'u2', role: 'SUPER_ADMIN', isActive: true });
    prismaMock.user.count.mockResolvedValue(1);
    await expect(users.toggleActive('u2', SUPER)).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('an admin cannot deactivate a super admin', async () => {
    prismaMock.user.findFirst.mockResolvedValue({ id: 'u2', role: 'SUPER_ADMIN', isActive: true });
    await expect(users.toggleActive('u2', ADMIN)).rejects.toMatchObject({ statusCode: 403 });
  });

  it('flips isActive for anyone else', async () => {
    prismaMock.user.findFirst.mockResolvedValue({ id: 'u2', role: 'LOAN_OFFICER', isActive: true });
    expect(await users.toggleActive('u2', ADMIN)).toMatchObject({ isActive: false });
  });
});

describe('listing users', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prismaMock.user.findMany = jest.fn().mockResolvedValue([]);
    prismaMock.user.count.mockResolvedValue(0);
  });

  it('keeps a branch user inside their own branch, whatever branchId they ask for', async () => {
    await users.list({ branchId: 'other' }, { role: 'BRANCH_MANAGER', branchId: 'b1' });
    expect(prismaMock.user.findMany.mock.calls[0][0].where.branchId).toBe('b1');
  });

  it('lets an admin filter by any branch', async () => {
    await users.list({ branchId: 'b9' }, { role: 'ADMIN', branchId: 'b1' });
    expect(prismaMock.user.findMany.mock.calls[0][0].where.branchId).toBe('b9');
  });
});
