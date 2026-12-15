const express = require('express');
const router = express.Router();
const {
  getPopups,
  createPopup,
  updatePopup,
  togglePopupStatus,
  deletePopup,
} = require('../controllers/popupController');
const { protect } = require('../middleware/authMiddleware');

router.route('/').get(getPopups).post(protect, createPopup);
router.route('/:id').put(protect, updatePopup).delete(protect, deletePopup);
router.patch('/:id/status', protect, togglePopupStatus);

module.exports = router;
