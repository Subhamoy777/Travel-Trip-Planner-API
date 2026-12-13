const express = require('express');
const tripController = require('../controllers/tripController');
const { protect } = require('../middleware/authMiddleware');
const { authorizeRoles } = require('../middleware/roleMiddleware');

const router = express.Router();

router.use(protect);

router.post('/', authorizeRoles('customer', 'admin'), tripController.createTrip);
router.get('/', authorizeRoles('customer', 'admin'), tripController.getTrips);

router.get('/:id', tripController.getTripById);
router.put('/:id', tripController.updateTrip);
router.delete('/:id', tripController.deleteTrip);

router.post('/:id/itinerary', tripController.addItineraryItem);
router.put('/:id/itinerary/:itemId', tripController.updateItineraryItem);
router.delete('/:id/itinerary/:itemId', tripController.deleteItineraryItem);

module.exports = router;
