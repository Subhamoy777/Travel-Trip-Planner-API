const cloudinary = require('cloudinary').v2;

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const PLACEHOLDER_VALUES = new Set([
  '',
  'your_cloud_name',
  'your_api_key',
  'your_api_secret',
]);

/**
 * Verify that real Cloudinary credentials are present in environment variables.
 * @returns {boolean}
 */
const isCloudinaryConfigured = () => {
  const { CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET } = process.env;
  return Boolean(
    CLOUDINARY_CLOUD_NAME &&
      CLOUDINARY_API_KEY &&
      CLOUDINARY_API_SECRET &&
      !PLACEHOLDER_VALUES.has(CLOUDINARY_CLOUD_NAME) &&
      !PLACEHOLDER_VALUES.has(CLOUDINARY_API_KEY) &&
      !PLACEHOLDER_VALUES.has(CLOUDINARY_API_SECRET)
  );
};

module.exports = {
  cloudinary,
  isCloudinaryConfigured,
};
