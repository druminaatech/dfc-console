import loanDocumentService from './loan-document.service.js';
import asyncHandler from '../../utils/asyncHandler.js';
import ApiResponse from '../../utils/apiResponse.js';
import { PERMISSIONS } from '../../config/permissions.js';

export const getLoanData = asyncHandler(async (req, res) => {
  const { loanId } = req.params;
  const fullBankDetails = req.user.role === 'SUPER_ADMIN' || req.user.permissions.includes(PERMISSIONS.DOCUMENT_DOWNLOAD);
  const result = await loanDocumentService.getLoanWithFullData(loanId, { fullBankDetails });
  ApiResponse.success(res, result, 'Loan document data fetched');
});

// ?category=GOLD: that loan type's late fee; an unknown or missing one gets the default
export const getCharges = asyncHandler(async (req, res) => {
  ApiResponse.success(res, await loanDocumentService.getCharges(String(req.query.category ?? '')), 'Loan charges fetched');
});

export const logAction = asyncHandler(async (req, res) => {
  const { loanId } = req.params;
  const { docType, language, action } = req.body;
  await loanDocumentService.logDocumentAction({
    loanId,
    userId: req.user.id,
    action,
    docType,
    language,
  });
  ApiResponse.success(res, null, 'Action logged');
});

export const getHistory = asyncHandler(async (req, res) => {
  const { loanId } = req.params;
  const history = await loanDocumentService.getDocumentHistory(loanId);
  ApiResponse.success(res, history, 'Document history fetched');
});

export const saveVerification = asyncHandler(async (req, res) => {
  const result = await loanDocumentService.saveVerification({ loanId: req.params.loanId, userId: req.user.id, data: req.body });
  ApiResponse.success(res, result, 'Verification saved');
});

export const saveToVault = asyncHandler(async (req, res) => {
  const { loanId } = req.params;
  const { docType, language, version, docNo } = req.body;
  const result = await loanDocumentService.saveToVault({
    loanId,
    userId: req.user.id,
    docType,
    language,
    version: version || '1.0',
    docNo,
  });
  ApiResponse.success(res, result, 'Document saved to vault');
});
