const mongoose = require('mongoose');

// Reuse existing 'masters' collection so MongoDB Atlas 500-collection limit is not exceeded
const webCmsItemSchema = new mongoose.Schema({
  category: { type: String, default: '__cms_web_item__', immutable: true },
  kind: {
    type: String,
    required: true,
    enum: [
      'menu',
      'header_footer',
      'media',
      'faq',
      'template',
      'redirect',
      'cms_settings',
      'seo_global'
    ]
  },
  name: { type: String, default: '' },
  key: { type: String, default: '' },
  status: { type: String, default: 'active' },
  order: { type: Number, default: 0 },
  data: { type: mongoose.Schema.Types.Mixed, default: {} }
}, {
  timestamps: true,
  collection: 'masters'
});

const injectCategoryFilter = function () {
  this.where({ category: '__cms_web_item__' });
};

webCmsItemSchema.pre('find', injectCategoryFilter);
webCmsItemSchema.pre('findOne', injectCategoryFilter);
webCmsItemSchema.pre('countDocuments', injectCategoryFilter);
webCmsItemSchema.pre('findOneAndUpdate', injectCategoryFilter);
webCmsItemSchema.pre('findOneAndDelete', injectCategoryFilter);
webCmsItemSchema.pre('updateOne', injectCategoryFilter);
webCmsItemSchema.pre('deleteOne', injectCategoryFilter);

module.exports = mongoose.model('WebCmsItem', webCmsItemSchema);
