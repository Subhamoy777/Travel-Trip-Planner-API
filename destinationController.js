const { AppError, asyncHandler } = require('../middleware/errorMiddleware');
const destinationService = require('../services/destinationService');
const {
  uploadMultipleImagesToCloudinary,
  cleanupLocalFile,
} = require('../services/cloudinaryService');

const ALLOWED_DESTINATION_FIELDS = [
  'name',
  'country',
  'state',
  'description',
  'category',
  'estimatedBudget',
  'bestSeason',
  'images',
  'latitude',
  'longitude',
  'status',
];

const pickDestinationFields = (body = {}) => {
  const picked = {};
  for (const field of ALLOWED_DESTINATION_FIELDS) {
    if (body[field] !== undefined) {
      picked[field] = body[field];
    }
  }
  return picked;
};

const validateNumericFields = (payload) => {
  for (const numField of ['estimatedBudget', 'latitude', 'longitude']) {
    if (payload[numField] !== undefined) {
      const parsed = Number(payload[numField]);
      if (!Number.isFinite(parsed)) {
        throw new AppError(`${numField} must be a valid number`, 400);
      }
      payload[numField] = parsed;
    }
  }

  if (payload.images !== undefined && !Array.isArray(payload.images)) {
    throw new AppError('images must be an array of URLs', 400);
  }
};

/**
 * GET /api/destinations
 * List destinations with pagination, filtering, searching, and sorting.
 */
const getDestinations = asyncHandler(async (req, res) => {
  const result = await destinationService.listDestinations(req.query);

  res.status(200).json({
    success: true,
    message: 'Destinations retrieved successfully',
    data: result.destinations,
    pagination: result.pagination,
  });
});

/**
 * GET /api/destinations/:id
 * Retrieve single destination details.
 */
const getDestinationById = asyncHandler(async (req, res) => {
  const destination = await destinationService.getDestinationById(req.params.id);

  res.status(200).json({
    success: true,
    message: 'Destination retrieved successfully',
    data: destination,
  });
});

/**
 * POST /api/destinations
 * Admin: create a new destination.
 */
const createDestination = asyncHandler(async (req, res) => {
  const payload = pickDestinationFields(req.body);
  validateNumericFields(payload);

  const destination = await destinationService.createDestination(payload);

  res.status(201).json({
    success: true,
    message: 'Destination created successfully',
    data: destination,
  });
});

/**
 * PUT /api/destinations/:id
 * Admin: update an existing destination.
 */
const updateDestination = asyncHandler(async (req, res) => {
  const updates = pickDestinationFields(req.body);

  if (Object.keys(updates).length === 0) {
    throw new AppError('Provide at least one valid destination field to update', 400);
  }

  validateNumericFields(updates);

  const destination = await destinationService.updateDestination(req.params.id, updates);

  res.status(200).json({
    success: true,
    message: 'Destination updated successfully',
    data: destination,
  });
});

/**
 * DELETE /api/destinations/:id
 * Admin: delete a destination.
 */
const deleteDestination = asyncHandler(async (req, res) => {
  const destination = await destinationService.deleteDestination(req.params.id);

  res.status(200).json({
    success: true,
    message: 'Destination deleted successfully',
    data: destination,
  });
});

/**
 * POST /api/destinations/:id/images
 * Admin: upload multiple destination images to Cloudinary.
 */
const uploadDestinationImagesHandler = asyncHandler(async (req, res) => {
  const files = Array.isArray(req.files) ? req.files : [];

  try {
    await destinationService.getDestinationById(req.params.id);

    if (files.length === 0) {
      throw new AppError('At least one destination image file is required', 400);
    }

    const imageUrls = await uploadMultipleImagesToCloudinary(
      files,
      'travel-planner/destinations'
    );

    const updatedDestination = await destinationService.addDestinationImages(
      req.params.id,
      imageUrls
    );

    res.status(200).json({
      success: true,
      message: 'Destination images uploaded successfully',
      data: updatedDestination,
    });
  } catch (err) {
    await Promise.all(files.map((file) => cleanupLocalFile(file.path)));
    throw err;
  }
});

module.exports = {
  getDestinations,
  getDestinationById,
  createDestination,
  updateDestination,
  deleteDestination,
  uploadDestinationImages: uploadDestinationImagesHandler,
};
