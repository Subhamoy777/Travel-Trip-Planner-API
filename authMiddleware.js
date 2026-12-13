const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { AppError, asyncHandler } = require('./errorMiddleware');

/**
 * Authenticate requests via Bearer JWT and attach sanitized user to req.user.
 */
const protect = asyncHandler(async (req, _res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new AppError('Authentication required. Please provide a Bearer token.', 401);
  }

  const token = authHeader.split(' ')[1];
  if (!token) {
    throw new AppError('Authentication token is missing', 401);
  }

  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new AppError('Server authentication configuration error', 500);
  }

  const decoded = jwt.verify(token, secret);
  const user = await User.findById(decoded.id);

  if (!user) {
    throw new AppError('User associated with this token no longer exists', 401);
  }

  if (user.status !== 'active') {
    throw new AppError('Account is inactive. Please contact support.', 403);
  }

  req.user = user;
  next();
});

module.exports = {
  protect,
};
