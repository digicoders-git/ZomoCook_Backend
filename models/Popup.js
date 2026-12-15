const mongoose = require('mongoose');

const popupSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    type: { type: String, required: true, trim: true },
    channels: { type: [String], default: ['Website'] },
    audience: { type: String, default: 'Everyone' },
    priority: { type: String, default: 'Normal' },
    heading: { type: String, default: '', trim: true },
    subheading: { type: String, default: '', trim: true },
    message: { type: String, default: '', trim: true },
    banner: { type: String, default: '' },
    theme: { type: String, default: 'navy' },

    // Offer / Discount fields
    couponCode: { type: String, default: '', trim: true },
    discountType: { type: String, default: 'Percentage' },
    discountValue: { type: Number, default: 0 },
    minBooking: { type: Number, default: 0 },
    maxDiscount: { type: Number, default: 0 },
    usageLimit: { type: Number, default: 0 },
    offerTerms: { type: String, default: '' },

    // Video Promotion fields
    videoUrl: { type: String, default: '' },
    videoDisplay: { type: String, default: '16:9' },
    videoAutoplay: { type: String, default: 'muted' },
    videoPoster: { type: String, default: '' },

    // CTAs
    ctaText: { type: String, default: 'Explore Now' },
    ctaUrl: { type: String, default: '' },
    secondaryText: { type: String, default: '' },
    secondaryUrl: { type: String, default: '' },

    // Rules & Schedule
    trigger: { type: String, default: 'On page / screen load' },
    frequency: { type: String, default: 'Once per session' },
    startDate: { type: Date, default: null },
    endDate: { type: Date, default: null },
    pageTarget: { type: String, default: '' },
    cityTarget: { type: String, default: '' },

    status: {
      type: String,
      enum: ['Active', 'Scheduled', 'Draft', 'Paused'],
      default: 'Active',
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Popup', popupSchema);
