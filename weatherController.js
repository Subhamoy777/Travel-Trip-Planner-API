const { asyncHandler } = require('../middleware/errorMiddleware');
const weatherService = require('../services/weatherService');

/**
 * GET /api/weather?city=Darjeeling
 * Retrieve current weather information for a destination city.
 */
const getWeather = asyncHandler(async (req, res) => {
  const weatherData = await weatherService.getWeatherByCity(req.query.city);

  res.status(200).json({
    success: true,
    message: 'Weather fetched successfully',
    data: weatherData,
  });
});

module.exports = {
  getWeather,
};
