/**
 * A customer with an overdue loan still has an active loan.
 * Run: npm test -- --testPathPattern="customer-active-loans"
 */
import { it, expect, jest } from '@jest/globals';

const prismaMock = {
  customer: { findFirst: jest.fn().mockResolvedValue({ id: 'c1' }), update: jest.fn() },
  loan: { count: jest.fn().mockResolvedValue(1) },
};
jest.unstable_mockModule('../../../config/database.js', () => ({ default: prismaMock }));
jest.unstable_mockModule('../../../config/s3.js', () => ({ default: {}, s3: {} }));
jest.unstable_mockModule('../../sms/sms.service.js', () => ({ default: { notify: jest.fn() } }));

const { default: customerService } = await import('../customer.service.js');

it('refuses to deactivate a customer whose only loan is overdue', async () => {
  await expect(customerService.deactivate('c1', 'u1')).rejects.toMatchObject({ statusCode: 400 });
  // Open loans are "anything not finished", so OVERDUE, DEFAULTED and loans under review all count
  const finished = prismaMock.loan.count.mock.calls[0][0].where.status.notIn;
  for (const open of ['OVERDUE', 'DEFAULTED', 'UNDER_REVIEW', 'PENDING_APPROVAL']) expect(finished).not.toContain(open);
  expect(prismaMock.customer.update).not.toHaveBeenCalled();
});
