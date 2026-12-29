/**
 * requireInBranch: branch staff get 404 for another branch's record; admins are not limited; staff with no branch get 403.
 * Run: npm test -- --testPathPatterns="branchScope"
 */
import { it, expect, jest } from '@jest/globals';
import { requireInBranch } from '../branchScope.js';

const run = async (user, found) => {
  const exists = jest.fn().mockResolvedValue(found);
  const next = jest.fn();
  await requireInBranch(exists)({ user }, {}, next, 'rec1');
  return { exists, err: next.mock.calls[0][0] };
};

it('lets branch staff through to a record in their branch', async () => {
  const { exists, err } = await run({ role: 'EMPLOYEE', branchId: 'B1' }, { id: 'rec1' });
  expect(exists).toHaveBeenCalledWith('rec1', 'B1');
  expect(err).toBeUndefined();
});

it('answers 404 for a record in another branch', async () => {
  const { err } = await run({ role: 'MANAGER', branchId: 'B1' }, null);
  expect(err).toMatchObject({ statusCode: 404 });
});

it.each([
  [{ role: 'ADMIN', branchId: 'B1' }],
  [{ role: 'SUPER_ADMIN', branchId: null }],
])('does not limit %o', async (user) => {
  const { exists, err } = await run(user, null);
  expect(exists).not.toHaveBeenCalled();
  expect(err).toBeUndefined();
});

it('refuses staff with no branch instead of showing every branch', async () => {
  const { exists, err } = await run({ role: 'EMPLOYEE', branchId: null }, { id: 'rec1' });
  expect(exists).not.toHaveBeenCalled();
  expect(err).toMatchObject({ statusCode: 403 });
});
