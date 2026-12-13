const express = require('express');
const weatherController = require('../controllers/weatherController');
const { protect } = require('../middleware/authMiddleware');

const router = express.Router();

router.get('/', protect, weatherController.getWeather);

module.exports = router;
