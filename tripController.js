const mongoose = require('mongoose');
const Trip = require('../models/Trip');
const { TRIP_STATUSES } = require('../models/Trip');
const Destination = require('../models/Destination');
const { AppError, asyncHandler } = require('../middleware/errorMiddleware');

const MS_PER_DAY = 24 * 60 * 60 * 1000;

const toUtcDayTimestamp = (value, fieldName) => {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new AppError(`${fieldName} must be a valid date`, 400);
  }
  return {
    date: parsed,
    dayMs: Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate()),
  };
};

const validateTripDates = (startRaw, endRaw) => {
  const start = toUtcDayTimestamp(startRaw, 'startDate');
  const end = toUtcDayTimestamp(endRaw, 'endDate');

  if (end.dayMs < start.dayMs) {
    throw new AppError('endDate cannot be earlier than startDate', 400);
  }

  const totalDays = Math.floor((end.dayMs - start.dayMs) / MS_PER_DAY) + 1;
  return {
    startDate: start.date,
    endDate: end.date,
    startDayMs: start.dayMs,
    endDayMs: end.dayMs,
    totalDays,
  };
};

const validateItineraryItem = (item, tripRange) => {
  const { day, date, title, description, notes } = item || {};

  const parsedDay = Number(day);
  if (!Number.isInteger(parsedDay) || parsedDay < 1 || parsedDay > tripRange.totalDays) {
    throw new AppError(
      `Itinerary day must be an integer between 1 and ${tripRange.totalDays}`,
      400
    );
  }

  if (!date) {
    throw new AppError('Itinerary item date is required', 400);
  }

  const parsedItemDate = toUtcDayTimestamp(date, 'itinerary date');
  if (
    parsedItemDate.dayMs < tripRange.startDayMs ||
    parsedItemDate.dayMs > tripRange.endDayMs
  ) {
    throw new AppError(
      'Itinerary item date must fall within the trip startDate and endDate',
      400
    );
  }

  if (!title || typeof title !== 'string' || !title.trim()) {
    throw new AppError('Itinerary activity title is required', 400);
  }

  if (!description || typeof description !== 'string' || !description.trim()) {
    throw new AppError('Itinerary activity description is required', 400);
  }

  const validated = {
    day: parsedDay,
    date: parsedItemDate.date,
    title: title.trim(),
    description: description.trim(),
  };

  if (notes !== undefined) {
    if (typeof notes !== 'string') {
      throw new AppError('Itinerary notes must be a string', 400);
    }
    validated.notes = notes.trim();
  }

  return validated;
};

const ensureDestinationExists = async (destinationId) => {
  if (!mongoose.isValidObjectId(destinationId)) {
    throw new AppError('Invalid destination_id format', 400);
  }

  const destination = await Destination.findById(destinationId);
  if (!destination || destination.status !== 'active') {
    throw new AppError('Destination not found or inactive', 404);
  }

  return destination;
};

const findAuthorizedTrip = async (tripId, user, populateRefs = false) => {
  if (!mongoose.isValidObjectId(tripId)) {
    throw new AppError('Invalid trip ID format', 400);
  }

  let query = Trip.findById(tripId);
  if (populateRefs) {
    query = query
      .populate('destination_id')
      .populate('user_id', 'name email role profileImage');
  }

  const trip = await query;
  if (!trip) {
    throw new AppError('Trip not found', 404);
  }

  const ownerId =
    trip.user_id && trip.user_id._id
      ? trip.user_id._id.toString()
      : trip.user_id.toString();

  if (ownerId !== user._id.toString() && user.role !== 'admin') {
    throw new AppError('Forbidden: you can only access your own trips', 403);
  }

  return trip;
};

/**
 * POST /api/trips
 * Create a new trip for the authenticated user.
 */
const createTrip = asyncHandler(async (req, res) => {
  const {
    title,
    destination_id,
    startDate,
    endDate,
    numberOfTravelers,
    estimatedBudget,
    itinerary,
    status,
  } = req.body || {};

  if (!title || typeof title !== 'string' || !title.trim()) {
    throw new AppError('Trip title is required', 400);
  }
  if (!destination_id) {
    throw new AppError('destination_id is required', 400);
  }
  if (!startDate || !endDate) {
    throw new AppError('startDate and endDate are required', 400);
  }

  await ensureDestinationExists(destination_id);
  const dateRange = validateTripDates(startDate, endDate);

  const travelers = Number(numberOfTravelers);
  if (!Number.isInteger(travelers) || travelers < 1) {
    throw new AppError('numberOfTravelers must be an integer of at least 1', 400);
  }

  const budget = Number(estimatedBudget);
  if (!Number.isFinite(budget) || budget < 0) {
    throw new AppError('estimatedBudget must be a non-negative number', 400);
  }

  if (status !== undefined && !TRIP_STATUSES.includes(status)) {
    throw new AppError(
      `Invalid trip status. Allowed values: ${TRIP_STATUSES.join(', ')}`,
      400
    );
  }

  let validatedItinerary = [];
  if (itinerary !== undefined) {
    if (!Array.isArray(itinerary)) {
      throw new AppError('itinerary must be an array', 400);
    }
    validatedItinerary = itinerary.map((item) => validateItineraryItem(item, dateRange));
  }

  // Always derive user_id from the authenticated JWT user
  const trip = await Trip.create({
    user_id: req.user._id,
    title: title.trim(),
    destination_id,
    startDate: dateRange.startDate,
    endDate: dateRange.endDate,
    numberOfTravelers: travelers,
    estimatedBudget: budget,
    itinerary: validatedItinerary,
    ...(status !== undefined ? { status } : {}),
  });

  await trip.populate([
    { path: 'destination_id' },
    { path: 'user_id', select: 'name email role profileImage' },
  ]);

  res.status(201).json({
    success: true,
    message: 'Trip created successfully',
    data: trip,
  });
});

/**
 * GET /api/trips
 * Retrieve authenticated customer's own trips (or all trips for admin).
 */
const getTrips = asyncHandler(async (req, res) => {
  const filter = req.user.role === 'admin' ? {} : { user_id: req.user._id };

  const trips = await Trip.find(filter)
    .populate('destination_id')
    .populate('user_id', 'name email role profileImage')
    .sort({ createdAt: -1 });

  res.status(200).json({
    success: true,
    message: 'Trips retrieved successfully',
    data: trips,
  });
});

/**
 * GET /api/trips/:id
 * Retrieve single trip details (owner or admin).
 */
const getTripById = asyncHandler(async (req, res) => {
  const trip = await findAuthorizedTrip(req.params.id, req.user, true);

  res.status(200).json({
    success: true,
    message: 'Trip retrieved successfully',
    data: trip,
  });
});

/**
 * PUT /api/trips/:id
 * Update trip details (owner or admin).
 */
const updateTrip = asyncHandler(async (req, res) => {
  const trip = await findAuthorizedTrip(req.params.id, req.user, false);
  const {
    title,
    destination_id,
    startDate,
    endDate,
    numberOfTravelers,
    estimatedBudget,
    status,
  } = req.body || {};

  if (
    title === undefined &&
    destination_id === undefined &&
    startDate === undefined &&
    endDate === undefined &&
    numberOfTravelers === undefined &&
    estimatedBudget === undefined &&
    status === undefined
  ) {
    throw new AppError('Provide at least one valid trip field to update', 400);
  }

  if (title !== undefined) {
    if (typeof title !== 'string' || !title.trim()) {
      throw new AppError('Trip title must be a non-empty string', 400);
    }
    trip.title = title.trim();
  }

  if (destination_id !== undefined) {
    await ensureDestinationExists(destination_id);
    trip.destination_id = destination_id;
  }

  const nextStart = startDate !== undefined ? startDate : trip.startDate;
  const nextEnd = endDate !== undefined ? endDate : trip.endDate;
  const dateRange = validateTripDates(nextStart, nextEnd);

  if (startDate !== undefined || endDate !== undefined) {
    for (const item of trip.itinerary) {
      const itemDay = toUtcDayTimestamp(item.date, 'itinerary date');
      if (
        itemDay.dayMs < dateRange.startDayMs ||
        itemDay.dayMs > dateRange.endDayMs ||
        item.day > dateRange.totalDays
      ) {
        throw new AppError(
          'Updated trip dates conflict with existing itinerary items',
          400
        );
      }
    }
    trip.startDate = dateRange.startDate;
    trip.endDate = dateRange.endDate;
  }

  if (numberOfTravelers !== undefined) {
    const travelers = Number(numberOfTravelers);
    if (!Number.isInteger(travelers) || travelers < 1) {
      throw new AppError('numberOfTravelers must be an integer of at least 1', 400);
    }
    trip.numberOfTravelers = travelers;
  }

  if (estimatedBudget !== undefined) {
    const budget = Number(estimatedBudget);
    if (!Number.isFinite(budget) || budget < 0) {
      throw new AppError('estimatedBudget must be a non-negative number', 400);
    }
    trip.estimatedBudget = budget;
  }

  if (status !== undefined) {
    if (!TRIP_STATUSES.includes(status)) {
      throw new AppError(
        `Invalid trip status. Allowed values: ${TRIP_STATUSES.join(', ')}`,
        400
      );
    }
    trip.status = status;
  }

  await trip.save();
  await trip.populate([
    { path: 'destination_id' },
    { path: 'user_id', select: 'name email role profileImage' },
  ]);

  res.status(200).json({
    success: true,
    message: 'Trip updated successfully',
    data: trip,
  });
});

/**
 * DELETE /api/trips/:id
 * Delete a trip (owner or admin).
 */
const deleteTrip = asyncHandler(async (req, res) => {
  const trip = await findAuthorizedTrip(req.params.id, req.user, false);
  await trip.deleteOne();

  res.status(200).json({
    success: true,
    message: 'Trip deleted successfully',
    data: trip,
  });
});

/**
 * POST /api/trips/:id/itinerary
 * Add a daily activity to the trip itinerary (owner or admin).
 */
const addItineraryItem = asyncHandler(async (req, res) => {
  const trip = await findAuthorizedTrip(req.params.id, req.user, false);
  const dateRange = validateTripDates(trip.startDate, trip.endDate);
  const validatedItem = validateItineraryItem(req.body, dateRange);

  trip.itinerary.push(validatedItem);
  await trip.save();
  await trip.populate([
    { path: 'destination_id' },
    { path: 'user_id', select: 'name email role profileImage' },
  ]);

  res.status(201).json({
    success: true,
    message: 'Itinerary item added successfully',
    data: trip,
  });
});

/**
 * PUT /api/trips/:id/itinerary/:itemId
 * Update an itinerary item (owner or admin).
 */
const updateItineraryItem = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.itemId)) {
    throw new AppError('Invalid itinerary item ID format', 400);
  }

  const trip = await findAuthorizedTrip(req.params.id, req.user, false);
  const item = trip.itinerary.id(req.params.itemId);

  if (!item) {
    throw new AppError('Itinerary item not found', 404);
  }

  const { day, date, title, description, notes } = req.body || {};
  if (
    day === undefined &&
    date === undefined &&
    title === undefined &&
    description === undefined &&
    notes === undefined
  ) {
    throw new AppError('Provide at least one itinerary field to update', 400);
  }

  const dateRange = validateTripDates(trip.startDate, trip.endDate);
  const candidate = {
    day: day !== undefined ? day : item.day,
    date: date !== undefined ? date : item.date,
    title: title !== undefined ? title : item.title,
    description: description !== undefined ? description : item.description,
    notes: notes !== undefined ? notes : item.notes,
  };

  const validated = validateItineraryItem(candidate, dateRange);
  item.day = validated.day;
  item.date = validated.date;
  item.title = validated.title;
  item.description = validated.description;
  item.notes = validated.notes ?? '';

  await trip.save();
  await trip.populate([
    { path: 'destination_id' },
    { path: 'user_id', select: 'name email role profileImage' },
  ]);

  res.status(200).json({
    success: true,
    message: 'Itinerary item updated successfully',
    data: trip,
  });
});

/**
 * DELETE /api/trips/:id/itinerary/:itemId
 * Delete an itinerary item (owner or admin).
 */
const deleteItineraryItem = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.itemId)) {
    throw new AppError('Invalid itinerary item ID format', 400);
  }

  const trip = await findAuthorizedTrip(req.params.id, req.user, false);
  const item = trip.itinerary.id(req.params.itemId);

  if (!item) {
    throw new AppError('Itinerary item not found', 404);
  }

  item.deleteOne();
  await trip.save();
  await trip.populate([
    { path: 'destination_id' },
    { path: 'user_id', select: 'name email role profileImage' },
  ]);

  res.status(200).json({
    success: true,
    message: 'Itinerary item deleted successfully',
    data: trip,
  });
});

module.exports = {
  createTrip,
  getTrips,
  getTripById,
  updateTrip,
  deleteTrip,
  addItineraryItem,
  updateItineraryItem,
  deleteItineraryItem,
};
