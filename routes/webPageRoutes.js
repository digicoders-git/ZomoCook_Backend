const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const { protect } = require('../middleware/authMiddleware');
const {
  getPublicPageBySlug,
  getPublicPagesList,
  getPublicCmsConfig,
  getAllPages,
  getPageById,
  checkSlugAvailability,
  createPage,
  updatePage,
  restoreRevision,
  deletePage,
  getCmsItemsByKind,
  createOrUpsertCmsItem,
  updateCmsItem,
  deleteCmsItem
} = require('../controllers/webPageController');

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, 'uploads/'),
  filename: (req, file, cb) => cb(null, `cms-${Date.now()}${path.extname(file.originalname)}`)
});
const upload = multer({ storage });

// ── Public Website Endpoints ──────────────────────────────────────────────────
router.get('/public-list', getPublicPagesList);
router.get('/cms/public', getPublicCmsConfig);
router.get('/public/:slug(*)', getPublicPageBySlug);

// ── Admin CMS Items (menus, header_footer, media, faq, template, redirect, cms_settings, seo_global)
router.get('/cms/:kind', protect, getCmsItemsByKind);
router.post('/cms/:kind', protect, upload.single('file'), createOrUpsertCmsItem);
router.put('/cms/item/:id', protect, updateCmsItem);
router.delete('/cms/item/:id', protect, deleteCmsItem);

// ── Admin Page CRUD & Revisions ───────────────────────────────────────────────
router.get('/check-slug/:slug(*)', protect, checkSlugAvailability);
router.get('/', protect, getAllPages);
router.post('/', protect, createPage);
router.post('/:id/restore/:version', protect, restoreRevision);
router.get('/:id', protect, getPageById);
router.put('/:id', protect, updatePage);
router.delete('/:id', protect, deletePage);

module.exports = router;
