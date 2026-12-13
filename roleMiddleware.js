const { AppError } = require('./errorMiddleware');

/**
 * Restrict route access to users matching one of the allowed roles.
 * @param {...string} allowedRoles
 * @returns {Function}
 */
const authorizeRoles = (...allowedRoles) => (req, _res, next) => {
  if (!req.user) {
    return next(new AppError('Authentication required', 401));
  }

  if (!allowedRoles.includes(req.user.role)) {
    return next(
      new AppError('Forbidden: you do not have permission to perform this action', 403)
    );
  }

  return next();
};

module.exports = {
  authorizeRoles,
};
