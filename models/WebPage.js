const mongoose = require('mongoose');

const sectionSchema = new mongoose.Schema({
  id: { type: String, required: true },
  type: {
    type: String,
    required: true,
    enum: [
      'hero',
      'text',
      'services',
      'why_choose_us',
      'how_it_works',
      'pricing',
      'testimonials',
      'faqs',
      'cta',
      'gallery',
      'video',
      'enquiry_form'
    ]
  },
  label: { type: String, default: '' },
  enabled: { type: Boolean, default: true },
  content: { type: mongoose.Schema.Types.Mixed, default: {} },
  design: {
    backgroundColor: { type: String, default: '#ffffff' },
    textColor: { type: String, default: '#0f172a' },
    accentColor: { type: String, default: '#dc2626' },
    paddingY: { type: String, default: 'md' },
    alignment: { type: String, default: 'center' }
  },
  advanced: {
    customClass: { type: String, default: '' },
    anchorId: { type: String, default: '' },
    hideOnMobile: { type: Boolean, default: false },
    hideOnDesktop: { type: Boolean, default: false }
  }
}, { _id: false });

const revisionSchema = new mongoose.Schema({
  version: { type: Number, required: true },
  savedAt: { type: Date, default: Date.now },
  savedBy: { type: String, default: 'Admin' },
  note: { type: String, default: '' },
  title: { type: String, default: '' },
  slug: { type: String, default: '' },
  status: { type: String, default: 'Draft' },
  sections: { type: [sectionSchema], default: [] },
  seo: { type: mongoose.Schema.Types.Mixed, default: {} }
}, { _id: false });

// Reuse existing 'masters' collection so MongoDB Atlas 500-collection limit is not exceeded
const webPageSchema = new mongoose.Schema({
  category: { type: String, default: '__cms_web_page__', immutable: true },
  title: { type: String, required: true, trim: true },
  slug: { type: String, required: true, trim: true, lowercase: true },
  pageType: {
    type: String,
    default: 'Service Page',
    enum: ['Service Page', 'City Page', 'Landing Page', 'Blog Post', 'FAQ Page', 'Custom', 'Custom Page']
  },
  template: { type: String, default: 'Service Page Template' },
  status: { type: String, default: 'Draft', enum: ['Draft', 'Published', 'Archived'] },
  isFullWidth: { type: Boolean, default: false },
  cityName: { type: String, default: '' },
  sections: { type: [sectionSchema], default: [] },
  seo: {
    metaTitle: { type: String, default: '' },
    metaDescription: { type: String, default: '' },
    keywords: { type: [String], default: [] },
    indexPage: { type: Boolean, default: true },
    followLinks: { type: Boolean, default: true },
    canonicalUrl: { type: String, default: '' },
    ogImage: { type: String, default: '' }
  },
  revisions: { type: [revisionSchema], default: [] },
  publishedAt: { type: Date, default: null },
  createdBy: { type: String, default: 'Admin' },
  updatedBy: { type: String, default: 'Admin' }
}, {
  timestamps: true,
  collection: 'masters'
});

const injectCategoryFilter = function () {
  this.where({ category: '__cms_web_page__' });
};

webPageSchema.pre('find', injectCategoryFilter);
webPageSchema.pre('findOne', injectCategoryFilter);
webPageSchema.pre('countDocuments', injectCategoryFilter);
webPageSchema.pre('findOneAndUpdate', injectCategoryFilter);
webPageSchema.pre('findOneAndDelete', injectCategoryFilter);
webPageSchema.pre('updateOne', injectCategoryFilter);
webPageSchema.pre('deleteOne', injectCategoryFilter);

module.exports = mongoose.model('WebPage', webPageSchema);
