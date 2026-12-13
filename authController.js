const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { AppError, asyncHandler } = require('../middleware/errorMiddleware');
const { uploadImageToCloudinary, cleanupLocalFile } = require('../services/cloudinaryService');

const generateToken = (user) => {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new AppError('Server authentication configuration error', 500);
  }

  return jwt.sign(
    { id: user._id.toString(), role: user.role },
    secret,
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  );
};

/**
 * POST /api/auth/register
 * Public route to register a new customer account.
 */
const register = asyncHandler(async (req, res) => {
  const { name, email, password } = req.body || {};

  if (!name || typeof name !== 'string' || !name.trim()) {
    throw new AppError('Name is required', 400);
  }
  if (!email || typeof email !== 'string' || !email.trim()) {
    throw new AppError('Email is required', 400);
  }
  if (!password || typeof password !== 'string' || password.length < 6) {
    throw new AppError('Password is required and must be at least 6 characters', 400);
  }

  const normalizedEmail = email.trim().toLowerCase();
  const existingUser = await User.findOne({ email: normalizedEmail });
  if (existingUser) {
    throw new AppError('Email is already registered', 409);
  }

  // Never trust client-supplied role or status on public registration
  const user = await User.create({
    name: name.trim(),
    email: normalizedEmail,
    password,
    role: 'customer',
    status: 'active',
  });

  const token = generateToken(user);

  res.status(201).json({
    success: true,
    message: 'Customer registered successfully',
    data: {
      user: user.toJSON(),
      token,
    },
  });
});

/**
 * POST /api/auth/admin/register
 * Protected route for creating an administrator account.
 */
const registerAdmin = asyncHandler(async (req, res) => {
  const { name, email, password, adminSecret } = req.body || {};
  const configuredSecret = process.env.ADMIN_REGISTRATION_SECRET;

  if (!configuredSecret) {
    throw new AppError('Admin registration is not configured', 500);
  }
  if (typeof adminSecret !== 'string' || adminSecret !== configuredSecret) {
    throw new AppError('Invalid admin registration secret', 403);
  }

  if (!name || typeof name !== 'string' || !name.trim()) {
    throw new AppError('Name is required', 400);
  }
  if (!email || typeof email !== 'string' || !email.trim()) {
    throw new AppError('Email is required', 400);
  }
  if (!password || typeof password !== 'string' || password.length < 6) {
    throw new AppError('Password is required and must be at least 6 characters', 400);
  }

  const normalizedEmail = email.trim().toLowerCase();
  const existingUser = await User.findOne({ email: normalizedEmail });
  if (existingUser) {
    throw new AppError('Email is already registered', 409);
  }

  const user = await User.create({
    name: name.trim(),
    email: normalizedEmail,
    password,
    role: 'admin',
    status: 'active',
  });

  const token = generateToken(user);

  res.status(201).json({
    success: true,
    message: 'Admin registered successfully',
    data: {
      user: user.toJSON(),
      token,
    },
  });
});

/**
 * POST /api/auth/login
 * Public route to authenticate a user and return a JWT.
 */
const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body || {};

  if (!email || typeof email !== 'string' || !password || typeof password !== 'string') {
    throw new AppError('Email and password are required', 400);
  }

  const normalizedEmail = email.trim().toLowerCase();
  const user = await User.findOne({ email: normalizedEmail }).select('+password');

  if (!user) {
    throw new AppError('Invalid email or password', 401);
  }

  if (user.status !== 'active') {
    throw new AppError('Account is inactive. Please contact support.', 403);
  }

  const isMatch = await user.comparePassword(password);
  if (!isMatch) {
    throw new AppError('Invalid email or password', 401);
  }

  const token = generateToken(user);

  res.status(200).json({
    success: true,
    message: 'Login successful',
    data: {
      user: user.toJSON(),
      token,
    },
  });
});

/**
 * POST /api/auth/admin/login
 * Authenticate an administrator account.
 */
const loginAdmin = asyncHandler(async (req, res) => {
  const { email, password } = req.body || {};

  if (!email || typeof email !== 'string' || !password || typeof password !== 'string') {
    throw new AppError('Email and password are required', 400);
  }

  const normalizedEmail = email.trim().toLowerCase();
  const user = await User.findOne({ email: normalizedEmail }).select('+password');

  if (!user) {
    throw new AppError('Invalid email or password', 401);
  }
  if (user.status !== 'active') {
    throw new AppError('Account is inactive. Please contact support.', 403);
  }
  if (user.role !== 'admin') {
    throw new AppError('Admin access required', 403);
  }

  const isMatch = await user.comparePassword(password);
  if (!isMatch) {
    throw new AppError('Invalid email or password', 401);
  }

  const token = generateToken(user);

  res.status(200).json({
    success: true,
    message: 'Admin login successful',
    data: {
      user: user.toJSON(),
      token,
    },
  });
});

/**
 * GET /api/profile
 * Retrieve the currently authenticated user's profile.
 */
const getProfile = asyncHandler(async (req, res) => {
  res.status(200).json({
    success: true,
    message: 'Profile retrieved successfully',
    data: req.user,
  });
});

/**
 * PUT /api/profile
 * Update the authenticated user's own profile fields (name, email, password).
 */
const updateProfile = asyncHandler(async (req, res) => {
  const { name, email, password } = req.body || {};

  if (name === undefined && email === undefined && password === undefined) {
    throw new AppError('Provide at least one field to update (name, email, or password)', 400);
  }

  const user = await User.findById(req.user._id).select('+password');
  if (!user) {
    throw new AppError('User not found', 404);
  }

  if (name !== undefined) {
    if (typeof name !== 'string' || !name.trim()) {
      throw new AppError('Name must be a non-empty string', 400);
    }
    user.name = name.trim();
  }

  if (email !== undefined) {
    if (typeof email !== 'string' || !email.trim()) {
      throw new AppError('Email must be a non-empty string', 400);
    }
    const normalizedEmail = email.trim().toLowerCase();
    if (normalizedEmail !== user.email) {
      const existingUser = await User.findOne({ email: normalizedEmail });
      if (existingUser) {
        throw new AppError('Email is already in use', 409);
      }
      user.email = normalizedEmail;
    }
  }

  if (password !== undefined) {
    if (typeof password !== 'string' || password.length < 6) {
      throw new AppError('Password must be at least 6 characters long', 400);
    }
    user.password = password;
  }

  await user.save();

  res.status(200).json({
    success: true,
    message: 'Profile updated successfully',
    data: user.toJSON(),
  });
});

/**
 * POST /api/profile/image
 * Upload or replace the authenticated user's profile image via Cloudinary.
 */
const uploadProfileImageHandler = asyncHandler(async (req, res) => {
  const uploadedFile =
    req.file ||
    req.files?.image?.[0] ||
    req.files?.profileImage?.[0];

  if (!uploadedFile) {
    throw new AppError('Profile image file is required', 400);
  }

  let uploadResult;
  try {
    uploadResult = await uploadImageToCloudinary(uploadedFile.path, 'travel-planner/profiles');
  } catch (err) {
    await cleanupLocalFile(uploadedFile.path);
    throw err;
  }

  const updatedUser = await User.findByIdAndUpdate(
    req.user._id,
    { profileImage: uploadResult.url },
    { new: true, runValidators: true }
  );

  res.status(200).json({
    success: true,
    message: 'Profile image uploaded successfully',
    data: updatedUser,
  });
});

module.exports = {
  register,
  login,
  registerAdmin,
  loginAdmin,
  getProfile,
  updateProfile,
  uploadProfileImage: uploadProfileImageHandler,
};
