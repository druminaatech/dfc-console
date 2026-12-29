import { Router } from 'express';
import { z } from 'zod';
import * as ctrl from './guarantor.controller.js';
import { authenticateUser, requirePermission } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import { PERMISSIONS } from '../../config/permissions.js';

const router = Router();
router.use(authenticateUser);

const schema = z.object({
  loanId: z.string().uuid().optional(),
  customerId: z.string().uuid().optional(),
  slot: z.number().int().min(1).max(2).default(1),
  name: z.string().min(2).max(100),
  phone: z.string().regex(/^\d{10}$/),
  dob: z.string().optional(),
  age: z.number().int().optional(),
  idProofType: z.string().max(50).optional(),
  identificationNo: z.string().max(50).optional(),
  address: z.string().trim().max(300).optional(),
  pan: z.string().trim().toUpperCase().regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/).optional().or(z.literal('').transform(() => null)),
  photoPath: z.string().optional(),
  bankAccountNo: z.string().max(30).optional(),
  bankHolderName: z.string().max(100).optional(),
  bankName: z.string().max(100).optional(),
  bankBranch: z.string().max(100).optional(),
  bankIfsc: z.string().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/).optional(),
});

router.get('/customer/:customerId', requirePermission(PERMISSIONS.CUSTOMER_VIEW), ctrl.listByCustomer);
router.get('/loan/:loanId',         requirePermission(PERMISSIONS.LOAN_VIEW), ctrl.listByLoan);
router.post('/',                    requirePermission(PERMISSIONS.LOAN_CREATE), validate(schema), ctrl.create);
router.put('/:id',                  requirePermission(PERMISSIONS.LOAN_UPDATE), validate(schema.partial()), ctrl.update);
router.delete('/:id',               requirePermission(PERMISSIONS.LOAN_UPDATE), ctrl.remove);

export default router;
