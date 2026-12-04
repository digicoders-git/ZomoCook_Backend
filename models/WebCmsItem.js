const mongoose = require('mongoose');

const webCmsItemSchema = new mongoose.Schema({
  kind: {
    type: String,
    required: true,
    index: true,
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
}, { timestamps: true });

module.exports = mongoose.model('WebCmsItem', webCmsItemSchema);
