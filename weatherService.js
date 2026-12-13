const { geocodingClient, weatherClient } = require('../config/axios');
const { AppError } = require('../middleware/errorMiddleware');

const WMO_WEATHER_CONDITIONS = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Depositing rime fog',
  51: 'Light drizzle',
  53: 'Moderate drizzle',
  55: 'Dense drizzle',
  56: 'Light freezing drizzle',
  57: 'Dense freezing drizzle',
  61: 'Slight rain',
  63: 'Moderate rain',
  65: 'Heavy rain',
  66: 'Light freezing rain',
  67: 'Heavy freezing rain',
  71: 'Slight snow fall',
  73: 'Moderate snow fall',
  75: 'Heavy snow fall',
  77: 'Snow grains',
  80: 'Slight rain showers',
  81: 'Moderate rain showers',
  82: 'Violent rain showers',
  85: 'Slight snow showers',
  86: 'Heavy snow showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm with slight hail',
  99: 'Thunderstorm with heavy hail',
};

const getWeatherConditionLabel = (code) => {
  if (code === undefined || code === null) return 'Unknown';
  return WMO_WEATHER_CONDITIONS[code] || 'Unknown';
};

const mapExternalApiError = (err) => {
  if (err instanceof AppError) {
    return err;
  }

  if (err.code === 'ECONNABORTED' || err.code === 'ETIMEDOUT') {
    return new AppError('External weather service request timed out', 504);
  }

  if (err.response) {
    return new AppError('External weather service is currently unavailable', 502);
  }

  return new AppError('Unable to connect to external weather service', 503);
};

/**
 * Fetch current weather for a city using Open-Meteo Geocoding and Forecast APIs.
 * @param {string} city
 * @param {{ geocodingApi?: object, weatherApi?: object }} [clients]
 */
const getWeatherByCity = async (
  city,
  clients = { geocodingApi: geocodingClient, weatherApi: weatherClient }
) => {
  if (typeof city !== 'string' || !city.trim()) {
    throw new AppError('Query parameter "city" is required', 400);
  }

  const sanitizedCity = city.trim();
  const geocodingApi = clients.geocodingApi || geocodingClient;
  const weatherApi = clients.weatherApi || weatherClient;

  try {
    const geoResponse = await geocodingApi.get('', {
      params: {
        name: sanitizedCity,
        count: 1,
        language: 'en',
        format: 'json',
      },
    });

    const results = geoResponse?.data?.results;
    if (!Array.isArray(results) || results.length === 0) {
      throw new AppError(`Destination "${sanitizedCity}" not found`, 404);
    }

    const location = results[0];
    if (
      typeof location.latitude !== 'number' ||
      typeof location.longitude !== 'number'
    ) {
      throw new AppError('External geocoding service returned invalid coordinates', 502);
    }

    const weatherResponse = await weatherApi.get('', {
      params: {
        latitude: location.latitude,
        longitude: location.longitude,
        current: 'temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code',
      },
    });

    const current = weatherResponse?.data?.current;
    if (!current || typeof current.temperature_2m !== 'number') {
      throw new AppError('External weather service returned incomplete data', 502);
    }

    return {
      location: {
        name: location.name,
        country: location.country || '',
        latitude: location.latitude,
        longitude: location.longitude,
      },
      current: {
        temperature_2m: current.temperature_2m,
        relative_humidity_2m: current.relative_humidity_2m,
        wind_speed_10m: current.wind_speed_10m,
        weather_code: current.weather_code,
        condition: getWeatherConditionLabel(current.weather_code),
      },
    };
  } catch (err) {
    throw mapExternalApiError(err);
  }
};

module.exports = {
  getWeatherByCity,
  getWeatherConditionLabel,
  WMO_WEATHER_CONDITIONS,
};
