const mongoose = require('mongoose');

const projectSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    type: {
      type: String,
      default: 'Restaurant',
      trim: true,
    },
    contactName: {
      type: String,
      default: '',
      trim: true,
    },
    contactNo: {
      type: String,
      required: true,
      trim: true,
    },
    state: {
      type: String,
      required: true,
      trim: true,
    },
    city: {
      type: String,
      required: true,
      trim: true,
    },
    req: {
      type: [String],
      default: [],
    },
    opening: {
      type: String,
      default: '',
      trim: true,
    },
    capacity: {
      type: String,
      default: '',
      trim: true,
    },
    cuisine: {
      type: [String],
      default: [],
    },
    status: {
      type: String,
      enum: ['Upcoming', 'Running', 'Closed'],
      default: 'Upcoming',
    },
    manager: {
      type: String,
      default: 'Unassigned',
      trim: true,
    },
    bannerPhoto: {
      type: String,
      default: '',
    },
    description: {
      type: String,
      default: '',
      trim: true,
    },
    source: {
      type: String,
      enum: ['website', 'admin'],
      default: 'website',
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Project', projectSchema);
