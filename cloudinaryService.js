const fs = require('fs');
const { cloudinary, isCloudinaryConfigured } = require('../config/cloudinary');
const { AppError } = require('../middleware/errorMiddleware');

/**
 * Safely delete a temporary local file if it exists.
 * @param {string} filePath
 */
const cleanupLocalFile = async (filePath) => {
  if (!filePath) return;
  try {
    await fs.promises.unlink(filePath);
  } catch (err) {
    if (err.code !== 'ENOENT') {
      // Ignore cleanup errors for missing files, log others softly if needed
    }
  }
};

/**
 * Upload a single local image file to Cloudinary and remove the local copy.
 * @param {string} filePath
 * @param {string} [folder='travel-planner']
 * @returns {Promise<{ url: string, publicId: string }>}
 */
const uploadImageToCloudinary = async (filePath, folder = 'travel-planner') => {
  try {
    if (!isCloudinaryConfigured()) {
      throw new AppError(
        'Cloudinary credentials are not configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET in .env.',
        500
      );
    }

    const result = await cloudinary.uploader.upload(filePath, {
      folder,
      resource_type: 'image',
    });

    return {
      url: result.secure_url,
      publicId: result.public_id,
    };
  } catch (err) {
    if (err instanceof AppError) {
      throw err;
    }
    throw new AppError('Failed to upload image to Cloudinary', 502);
  } finally {
    await cleanupLocalFile(filePath);
  }
};

/**
 * Upload multiple local image files to Cloudinary and return their secure URLs.
 * Ensures all local temporary files are removed even if an upload fails.
 * @param {Array<{ path: string }>} files
 * @param {string} [folder='travel-planner/destinations']
 * @returns {Promise<string[]>}
 */
const uploadMultipleImagesToCloudinary = async (
  files,
  folder = 'travel-planner/destinations'
) => {
  if (!Array.isArray(files) || files.length === 0) {
    throw new AppError('At least one image file is required', 400);
  }

  try {
    const results = await Promise.all(
      files.map((file) => uploadImageToCloudinary(file.path, folder))
    );
    return results.map((item) => item.url);
  } finally {
    await Promise.all(files.map((file) => cleanupLocalFile(file.path)));
  }
};

module.exports = {
  uploadImageToCloudinary,
  uploadMultipleImagesToCloudinary,
  cleanupLocalFile,
};
