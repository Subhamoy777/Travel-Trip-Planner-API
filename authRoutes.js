const express = require('express');
const authController = require('../controllers/authController');
const { protect } = require('../middleware/authMiddleware');
const { uploadProfileImage } = require('../middleware/uploadMiddleware');

const router = express.Router();

// Public authentication routes
router.post('/auth/register', authController.register);
router.post('/auth/login', authController.login);
router.post('/auth/admin/register', authController.registerAdmin);
router.post('/auth/admin/login', authController.loginAdmin);

// Authenticated profile routes
router.get('/profile', protect, authController.getProfile);
router.put('/profile', protect, authController.updateProfile);
router.post('/profile/image', protect, uploadProfileImage, authController.uploadProfileImage);

module.exports = router;
