const Popup = require('../models/Popup');

const getPopups = async (req, res) => {
  try {
    const { channel, activeOnly } = req.query;
    const query = {};

    if (channel) {
      query.channels = { $in: [channel, 'All Channels'] };
    }

    if (activeOnly === 'true') {
      const now = new Date();
      query.$or = [
        { status: 'Active' },
        {
          status: 'Scheduled',
          $and: [
            { $or: [{ startDate: null }, { startDate: { $exists: false } }, { startDate: { $lte: now } }] },
            { $or: [{ endDate: null }, { endDate: { $exists: false } }, { endDate: { $gte: now } }] },
          ],
        },
      ];
    }

    const popups = await Popup.find(query).sort({ createdAt: -1 });
    res.json({ success: true, popups });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const createPopup = async (req, res) => {
  try {
    const payload = { ...req.body };
    if (payload.couponCode) {
      payload.couponCode = String(payload.couponCode).trim().toUpperCase();
    }
    if (!payload.startDate) payload.startDate = null;
    if (!payload.endDate) payload.endDate = null;

    const popup = await Popup.create(payload);
    res.status(201).json({ success: true, popup });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};

const updatePopup = async (req, res) => {
  try {
    const payload = { ...req.body };
    if (payload.couponCode) {
      payload.couponCode = String(payload.couponCode).trim().toUpperCase();
    }
    if (!payload.startDate) payload.startDate = null;
    if (!payload.endDate) payload.endDate = null;

    const popup = await Popup.findByIdAndUpdate(req.params.id, payload, {
      new: true,
      runValidators: true,
    });
    if (!popup) {
      return res.status(404).json({ success: false, message: 'Popup not found' });
    }
    res.json({ success: true, popup });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};

const togglePopupStatus = async (req, res) => {
  try {
    const popup = await Popup.findById(req.params.id);
    if (!popup) {
      return res.status(404).json({ success: false, message: 'Popup not found' });
    }
    popup.status = req.body.status || (popup.status === 'Active' ? 'Paused' : 'Active');
    await popup.save();
    res.json({ success: true, popup });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};

const deletePopup = async (req, res) => {
  try {
    const popup = await Popup.findByIdAndDelete(req.params.id);
    if (!popup) {
      return res.status(404).json({ success: false, message: 'Popup not found' });
    }
    res.json({ success: true, message: 'Popup deleted successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  getPopups,
  createPopup,
  updatePopup,
  togglePopupStatus,
  deletePopup,
};
