import { Router } from 'express';
import { z } from 'zod';
import * as ctrl from './document.controller.js';
import documentService from './document.service.js';
import { authenticateUser, requirePermission } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import { upload } from '../../middlewares/upload.js';
import { PERMISSIONS } from '../../config/permissions.js';
import { requireInBranch } from '../../utils/branchScope.js';

const router = Router();
router.use(authenticateUser);

// Every /:id route: the document must be inside the caller's branch
router.param('id', requireInBranch((id, branchId) => documentService.findInBranch(id, branchId)));

const metaSchema = z.object({
  entityType: z.enum(['CUSTOMER', 'LOAN', 'GUARANTOR', 'NOMINEE', 'DRAFT']),
  entityId: z.string().uuid(),
  documentType: z.enum(['AADHAAR', 'PAN', 'PHOTO', 'INCOME_PROOF', 'ADDRESS_PROOF', 'BANK_STATEMENT', 'RC_BOOK', 'INSURANCE', 'VEHICLE_IMAGE', 'INVOICE', 'SALARY_SLIP', 'ITR', 'FORM_16', 'PROPERTY_PAPER', 'AGREEMENT', 'OTHER']),
  loanId: z.string().uuid().optional(),
  customerId: z.string().uuid().optional(),
  draftId: z.string().uuid().optional(),
});

router.post('/upload',                     requirePermission(PERMISSIONS.DOCUMENT_UPLOAD), upload.single('file'), validate(metaSchema, 'body'), ctrl.upload);
router.get('/:id/download',                requirePermission(PERMISSIONS.DOCUMENT_DOWNLOAD), ctrl.download);
router.get('/entity/:entityType/:entityId', requirePermission(PERMISSIONS.DOCUMENT_VIEW), ctrl.listByEntity);
router.patch('/:id/verify',                requirePermission(PERMISSIONS.DOCUMENT_UPLOAD), ctrl.verify);
router.delete('/:id',                      requirePermission(PERMISSIONS.DOCUMENT_UPLOAD), ctrl.remove);

export default router;
