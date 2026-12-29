/**
 * The dashboard route must apply the same branch limit as the reports.
 */
import { describe, it, expect, jest } from '@jest/globals';

const getDashboard = jest.fn().mockResolvedValue({});
jest.unstable_mockModule('../../reports/report.service.js', () => ({ default: { getDashboard } }));
const pass = (_req, _res, next) => next();
jest.unstable_mockModule('../../../middlewares/auth.js', () => ({ authenticateUser: pass, requirePermission: () => pass }));

const { default: router } = await import('../dashboard.routes.js');
const handler = router.stack.find((l) => l.route?.path === '/').route.stack.at(-1).handle;
const run = (user) => handler({ user }, { status: () => ({ json: () => {} }), json: () => {} }, () => {});

describe('dashboard route', () => {
  it('limits staff to their own branch', async () => {
    await run({ role: 'COLLECTION_AGENT', branchId: 'b1' });
    expect(getDashboard).toHaveBeenLastCalledWith({ branchId: 'b1' });
  });

  it('shows admins every branch', async () => {
    await run({ role: 'ADMIN', branchId: 'b1' });
    expect(getDashboard).toHaveBeenLastCalledWith({ branchId: null });
  });
});
