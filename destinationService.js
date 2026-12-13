const mongoose = require('mongoose');
const Destination = require('../models/Destination');
const { DESTINATION_CATEGORIES, DESTINATION_STATUSES } = require('../models/Destination');
const { AppError } = require('../middleware/errorMiddleware');

const SORT_FIELD_MAP = Object.freeze({
  name: 'name',
  estimatedBudget: 'estimatedBudget',
  budget: 'estimatedBudget',
  createdAt: 'createdAt',
});

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const parsePositiveInt = (raw, defaultValue, fieldName, max = 100) => {
  if (raw === undefined || raw === '') return defaultValue;
  const num = Number(raw);
  if (!Number.isInteger(num) || num < 1 || num > max) {
    throw new AppError(`${fieldName} must be an integer between 1 and ${max}`, 400);
  }
  return num;
};

const parseNonNegativeNumber = (raw, fieldName) => {
  if (raw === undefined || raw === '') return undefined;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) {
    throw new AppError(`${fieldName} must be a non-negative number`, 400);
  }
  return num;
};

/**
 * List destinations with pagination, filtering, searching, and allow-listed sorting.
 * @param {object} query
 */
const listDestinations = async (query = {}) => {
  const page = parsePositiveInt(query.page, 1, 'page', 10000);
  const limit = parsePositiveInt(query.limit, 10, 'limit', 100);
  const skip = (page - 1) * limit;

  const filter = {};

  if (query.status !== undefined && query.status !== '') {
    if (query.status !== 'all') {
      if (!DESTINATION_STATUSES.includes(query.status)) {
        throw new AppError(
          `Invalid status filter. Allowed values: ${DESTINATION_STATUSES.join(', ')}`,
          400
        );
      }
      filter.status = query.status;
    }
  } else {
    filter.status = 'active';
  }

  if (query.category !== undefined && query.category !== '') {
    if (!DESTINATION_CATEGORIES.includes(query.category)) {
      throw new AppError(
        `Invalid category filter. Allowed values: ${DESTINATION_CATEGORIES.join(', ')}`,
        400
      );
    }
    filter.category = query.category;
  }

  if (query.country !== undefined && query.country !== '') {
    if (typeof query.country !== 'string') {
      throw new AppError('country must be a string', 400);
    }
    filter.country = new RegExp(`^${escapeRegex(query.country.trim())}$`, 'i');
  }

  const minBudget = parseNonNegativeNumber(query.minBudget, 'minBudget');
  const maxBudget = parseNonNegativeNumber(query.maxBudget, 'maxBudget');

  if (minBudget !== undefined && maxBudget !== undefined && minBudget > maxBudget) {
    throw new AppError('minBudget cannot be greater than maxBudget', 400);
  }

  if (minBudget !== undefined || maxBudget !== undefined) {
    filter.estimatedBudget = {};
    if (minBudget !== undefined) filter.estimatedBudget.$gte = minBudget;
    if (maxBudget !== undefined) filter.estimatedBudget.$lte = maxBudget;
  }

  if (query.search !== undefined && query.search !== '') {
    if (typeof query.search !== 'string') {
      throw new AppError('search must be a string', 400);
    }
    const searchRegex = new RegExp(escapeRegex(query.search.trim()), 'i');
    filter.$or = [{ name: searchRegex }, { country: searchRegex }];
  }

  const requestedSortBy = query.sortBy ? String(query.sortBy) : 'createdAt';
  const mappedSortField = Object.hasOwn(SORT_FIELD_MAP, requestedSortBy)
    ? SORT_FIELD_MAP[requestedSortBy]
    : null;
  if (!mappedSortField) {
    throw new AppError(
      'Invalid sortBy field. Allowed fields: name, estimatedBudget, createdAt',
      400
    );
  }

  const requestedOrder = query.order ? String(query.order).toLowerCase() : 'desc';
  if (requestedOrder !== 'asc' && requestedOrder !== 'desc') {
    throw new AppError('Invalid sort order. Allowed values: asc, desc', 400);
  }
  const sortDirection = requestedOrder === 'asc' ? 1 : -1;

  const [destinations, total] = await Promise.all([
    Destination.find(filter)
      .sort({ [mappedSortField]: sortDirection })
      .skip(skip)
      .limit(limit),
    Destination.countDocuments(filter),
  ]);

  const totalPages = Math.ceil(total / limit) || 1;

  return {
    destinations,
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasNextPage: page < totalPages,
      hasPrevPage: page > 1,
    },
  };
};

/**
 * Retrieve a single destination by ObjectId.
 * @param {string} id
 */
const getDestinationById = async (id) => {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError('Invalid destination ID format', 400);
  }

  const destination = await Destination.findById(id);
  if (!destination) {
    throw new AppError('Destination not found', 404);
  }

  return destination;
};

/**
 * Create a new destination document.
 * @param {object} payload
 */
const createDestination = async (payload) => {
  const destination = await Destination.create(payload);
  return destination;
};

/**
 * Update an existing destination document by ObjectId.
 * @param {string} id
 * @param {object} updates
 */
const updateDestination = async (id, updates) => {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError('Invalid destination ID format', 400);
  }

  const destination = await Destination.findByIdAndUpdate(id, updates, {
    new: true,
    runValidators: true,
  });

  if (!destination) {
    throw new AppError('Destination not found', 404);
  }

  return destination;
};

/**
 * Delete a destination by ObjectId.
 * @param {string} id
 */
const deleteDestination = async (id) => {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError('Invalid destination ID format', 400);
  }

  const destination = await Destination.findByIdAndDelete(id);
  if (!destination) {
    throw new AppError('Destination not found', 404);
  }

  return destination;
};

/**
 * Append Cloudinary image URLs to a destination's images array.
 * @param {string} id
 * @param {string[]} imageUrls
 */
const addDestinationImages = async (id, imageUrls) => {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError('Invalid destination ID format', 400);
  }

  const destination = await Destination.findByIdAndUpdate(
    id,
    { $push: { images: { $each: imageUrls } } },
    { new: true, runValidators: true }
  );

  if (!destination) {
    throw new AppError('Destination not found', 404);
  }

  return destination;
};

module.exports = {
  listDestinations,
  getDestinationById,
  createDestination,
  updateDestination,
  deleteDestination,
  addDestinationImages,
  SORT_FIELD_MAP,
};
