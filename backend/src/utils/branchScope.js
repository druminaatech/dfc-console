import AppError from './appError.js';

/** Everyone except admins works only in their own branch. Null means all branches (admins only). */
export const branchOf = ({ role, branchId }) => {
  if (role === 'SUPER_ADMIN' || role === 'ADMIN') return null;
  // Staff with no branch used to see every branch; now they see nothing until an admin assigns one
  if (!branchId) throw new AppError('Your account has no branch. Ask an admin to assign one.', 403);
  return branchId;
};

/** Add to a loan `where`. */
export const loanInBranch = (branchId) => (branchId ? { customer: { branchId } } : {});

/** Add to a payment `where`. */
export const paymentInBranch = (branchId) => (branchId ? { emi: { loan: loanInBranch(branchId) } } : {});

/**
 * router.param guard: a record outside the caller's branch answers 404, as if it did not exist.
 * `exists(id, branchId)` resolves truthy when the record is in that branch.
 */
export const requireInBranch = (exists) => async (req, _res, next, id) => {
  try {
    const branchId = req.user && branchOf(req.user);
    if (branchId && !(await exists(id, branchId))) return next(new AppError('Not found', 404));
    next();
  } catch (err) {
    next(err);
  }
};
