import reportService from './report.service.js';
import asyncHandler from '../../utils/asyncHandler.js';
import ApiResponse from '../../utils/apiResponse.js';
import { branchOf } from '../../utils/branchScope.js';

// Everyone except admins only sees their own branch's numbers, whatever branchId they ask for
const scoped = (req) => {
  const branchId = branchOf(req.user);
  return branchId ? { ...req.query, branchId } : { ...req.query };
};

const handler = (method, message) =>
  asyncHandler(async (req, res) => { ApiResponse.success(res, await reportService[method](scoped(req)), message); });

export default {
  getTransactionHistory:    handler('getTransactionHistory', 'Transaction history fetched'),
  getCashReconciliation:    handler('getCashReconciliation', 'Cash reconciliation fetched'),
  getOutstanding:           handler('getOutstanding', 'Outstanding dues fetched'),
  getPortfolioAtRisk:       handler('getPortfolioAtRisk', 'Portfolio at risk fetched'),
  getIncomeReport:          handler('getIncomeReport', 'Income report fetched'),
  getDisbursementReport:    handler('getDisbursementReport', 'Disbursement report fetched'),
};
