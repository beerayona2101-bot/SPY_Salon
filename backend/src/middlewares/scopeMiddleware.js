const ApiError = require('../utils/apiError');

/**
 * Central multi-branch (tenant) isolation middleware.
 * - admin: unrestricted across branches (may filter via query.branchId).
 * - manager / receptionist / employee: strictly locked to req.user.branchId.
 */
const scopeToBranch = (req, res, next) => {
  if (!req.user) {
    return next(ApiError.unauthorized('Authentication required.'));
  }

  if (req.user.role === 'admin') {
    req.branchScope = null;
    return next();
  }

  if (!req.user.branchId) {
    return next(ApiError.forbidden('Branch assignment is required for this role.'));
  }

  const branchId = String(req.user.branchId);
  req.branchScope = branchId;

  if (req.query && typeof req.query === 'object') {
    req.query.branchId = branchId;
  }
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    req.body.branchId = branchId;
  }

  return next();
};

/**
 * Helper to verify a document belongs to the caller's branchScope; throws 404 on cross-branch access.
 */
const assertBranchAccessOr404 = (doc, req, resourceName = 'Resource') => {
  if (!doc) {
    throw ApiError.notFound(`${resourceName} not found`);
  }
  if (req.branchScope && String(doc.branchId || '') !== req.branchScope) {
    throw ApiError.notFound(`${resourceName} not found`);
  }
};

module.exports = {
  scopeToBranch,
  assertBranchAccessOr404
};
