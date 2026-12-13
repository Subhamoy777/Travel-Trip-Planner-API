const mongoose = require('mongoose');

const DESTINATION_CATEGORIES = ['beach', 'mountain', 'historical', 'adventure', 'city'];
const DESTINATION_STATUSES = ['active', 'inactive'];

const destinationSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Destination name is required'],
      trim: true,
      maxlength: [150, 'Destination name cannot exceed 150 characters'],
    },
    country: {
      type: String,
      required: [true, 'Country is required'],
      trim: true,
      maxlength: [100, 'Country cannot exceed 100 characters'],
    },
    state: {
      type: String,
      trim: true,
      maxlength: [100, 'State cannot exceed 100 characters'],
      default: '',
    },
    description: {
      type: String,
      required: [true, 'Description is required'],
      trim: true,
      maxlength: [2000, 'Description cannot exceed 2000 characters'],
    },
    category: {
      type: String,
      required: [true, 'Category is required'],
      enum: {
        values: DESTINATION_CATEGORIES,
        message: 'Category must be one of: beach, mountain, historical, adventure, city',
      },
    },
    estimatedBudget: {
      type: Number,
      required: [true, 'Estimated budget is required'],
      min: [0, 'Estimated budget cannot be negative'],
    },
    bestSeason: {
      type: String,
      trim: true,
      maxlength: [100, 'Best season cannot exceed 100 characters'],
      default: '',
    },
    images: {
      type: [String],
      default: [],
    },
    latitude: {
      type: Number,
      required: [true, 'Latitude is required'],
      min: [-90, 'Latitude must be between -90 and 90'],
      max: [90, 'Latitude must be between -90 and 90'],
    },
    longitude: {
      type: Number,
      required: [true, 'Longitude is required'],
      min: [-180, 'Longitude must be between -180 and 180'],
      max: [180, 'Longitude must be between -180 and 180'],
    },
    status: {
      type: String,
      enum: {
        values: DESTINATION_STATUSES,
        message: 'Status must be either active or inactive',
      },
      default: 'active',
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

destinationSchema.index({ name: 1 });
destinationSchema.index({ country: 1 });
destinationSchema.index({ category: 1 });
destinationSchema.index({ estimatedBudget: 1 });

module.exports = mongoose.model('Destination', destinationSchema);
module.exports.DESTINATION_CATEGORIES = DESTINATION_CATEGORIES;
module.exports.DESTINATION_STATUSES = DESTINATION_STATUSES;
