/**
 * Image Upload REST API Routes
 */
const express = require('express');
const router = express.Router();
const upload = require('../middlewares/uploadMiddleware');
const { protect, authorize } = require('../middlewares/authMiddleware');
const { uploadSingleImage, uploadMultipleImages } = require('../controllers/uploadController');

router.use(protect, authorize('admin', 'manager', 'receptionist', 'employee'));

// POST /api/v1/upload/single
router.post('/single', upload.single('image'), uploadSingleImage);

// POST /api/v1/upload/multiple
router.post('/multiple', upload.array('images', 5), uploadMultipleImages);

module.exports = router;
