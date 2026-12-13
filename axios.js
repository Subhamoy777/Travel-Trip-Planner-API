const axios = require('axios');

const DEFAULT_TIMEOUT_MS = 5000;
const parsedTimeout = Number.parseInt(process.env.WEATHER_API_TIMEOUT_MS, 10);
const requestTimeout = Number.isFinite(parsedTimeout) && parsedTimeout > 0 ? parsedTimeout : DEFAULT_TIMEOUT_MS;

const geocodingClient = axios.create({
  baseURL: process.env.OPEN_METEO_GEOCODING_URL || 'https://geocoding-api.open-meteo.com/v1/search',
  timeout: requestTimeout,
  headers: {
    Accept: 'application/json',
  },
});

const weatherClient = axios.create({
  baseURL: process.env.OPEN_METEO_WEATHER_URL || 'https://api.open-meteo.com/v1/forecast',
  timeout: requestTimeout,
  headers: {
    Accept: 'application/json',
  },
});

module.exports = {
  geocodingClient,
  weatherClient,
  requestTimeout,
};
