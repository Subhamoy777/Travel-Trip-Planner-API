const express = require('express');
const destinationController = require('../controllers/destinationController');
const { protect } = require('../middleware/authMiddleware');
const { authorizeRoles } = require('../middleware/roleMiddleware');
const { uploadDestinationImages } = require('../middleware/uploadMiddleware');

const router = express.Router();

// Public destination discovery routes
router.get('/', destinationController.getDestinations);
router.get('/:id', destinationController.getDestinationById);

// Admin-only destination management routes
router.post('/', protect, authorizeRoles('admin'), destinationController.createDestination);
router.put('/:id', protect, authorizeRoles('admin'), destinationController.updateDestination);
router.delete('/:id', protect, authorizeRoles('admin'), destinationController.deleteDestination);
router.post(
  '/:id/images',
  protect,
  authorizeRoles('admin'),
  uploadDestinationImages,
  destinationController.uploadDestinationImages
);

module.exports = router;
