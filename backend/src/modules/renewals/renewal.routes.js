import { Router } from 'express';
import { z } from 'zod';
import renewalService from './renewal.service.js';
import asyncHandler from '../../utils/asyncHandler.js';
import ApiResponse from '../../utils/apiResponse.js';
import { authenticateUser, requirePermission } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import { PERMISSIONS } from '../../config/permissions.js';

const router = Router();
router.use(authenticateUser);

const renewalSchema = z.object({
  amount: z.number().positive(),
  interestRate: z.number().positive(),
  tenure: z.number().int().positive(),
  interestType: z.enum(['FLAT', 'REDUCING']).optional(),
  loanTypeId: z.string().uuid().optional(),
  loanCategory: z.enum(['GOLD', 'PERSONAL', 'VEHICLE', 'BUSINESS', 'EDUCATION', 'HOME', 'AGRICULTURE']).optional(),
  processingFee: z.number().min(0).optional(),
  insuranceAmount: z.number().min(0).optional(),
  purpose: z.string().max(500).optional(),
  notes: z.string().max(1000).optional(),
});

router.get('/eligibility/:loanId', requirePermission(PERMISSIONS.LOAN_VIEW), asyncHandler(async (req, res) => {
  ApiResponse.success(res, await renewalService.checkEligibility(req.params.loanId), 'Eligibility checked');
}));

router.post('/:loanId', requirePermission(PERMISSIONS.LOAN_CREATE), validate(renewalSchema), asyncHandler(async (req, res) => {
  ApiResponse.success(res, await renewalService.createRenewal(req.params.loanId, req.body, req.user.id), 'Renewal loan created', 201);
}));

router.get('/loan/:loanId', requirePermission(PERMISSIONS.LOAN_VIEW), asyncHandler(async (req, res) => {
  ApiResponse.success(res, await renewalService.listRenewals(req.params.loanId), 'Renewals fetched');
}));

router.get('/', requirePermission(PERMISSIONS.LOAN_VIEW), asyncHandler(async (req, res) => {
  ApiResponse.success(res, await renewalService.listAll(req.query), 'All renewals fetched');
}));

export default router;
