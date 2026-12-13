const mongoose = require('mongoose');

const TRIP_STATUSES = ['planned', 'ongoing', 'completed', 'cancelled'];

const itineraryItemSchema = new mongoose.Schema(
  {
    day: {
      type: Number,
      required: [true, 'Day number is required'],
      min: [1, 'Day number must be at least 1'],
      validate: {
        validator: Number.isInteger,
        message: 'Day number must be an integer',
      },
    },
    date: {
      type: Date,
      required: [true, 'Activity date is required'],
    },
    title: {
      type: String,
      required: [true, 'Activity title is required'],
      trim: true,
      maxlength: [150, 'Activity title cannot exceed 150 characters'],
    },
    description: {
      type: String,
      required: [true, 'Activity description is required'],
      trim: true,
      maxlength: [1000, 'Activity description cannot exceed 1000 characters'],
    },
    notes: {
      type: String,
      trim: true,
      maxlength: [500, 'Notes cannot exceed 500 characters'],
      default: '',
    },
  },
  { _id: true }
);

const tripSchema = new mongoose.Schema(
  {
    user_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User reference is required'],
    },
    title: {
      type: String,
      required: [true, 'Trip title is required'],
      trim: true,
      maxlength: [150, 'Trip title cannot exceed 150 characters'],
    },
    destination_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Destination',
      required: [true, 'Destination reference is required'],
    },
    startDate: {
      type: Date,
      required: [true, 'Start date is required'],
    },
    endDate: {
      type: Date,
      required: [true, 'End date is required'],
    },
    numberOfTravelers: {
      type: Number,
      required: [true, 'Number of travelers is required'],
      min: [1, 'Number of travelers must be at least 1'],
      validate: {
        validator: Number.isInteger,
        message: 'Number of travelers must be an integer',
      },
    },
    estimatedBudget: {
      type: Number,
      required: [true, 'Estimated budget is required'],
      min: [0, 'Estimated budget cannot be negative'],
    },
    itinerary: {
      type: [itineraryItemSchema],
      default: [],
    },
    status: {
      type: String,
      enum: {
        values: TRIP_STATUSES,
        message: 'Status must be one of: planned, ongoing, completed, cancelled',
      },
      default: 'planned',
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.__v;
        return ret;
      },
    },
  }
);

tripSchema.index({ user_id: 1 });
tripSchema.index({ destination_id: 1 });

module.exports = mongoose.model('Trip', tripSchema);
module.exports.TRIP_STATUSES = TRIP_STATUSES;
