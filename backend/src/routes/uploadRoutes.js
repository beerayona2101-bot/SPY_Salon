/**
 * Image Upload REST API Routes
 */
const express = require('express');
const router = express.Router();
const upload = require('../middlewares/uploadMiddleware');
const { protect, authorize } = require('../middlewares/authMiddleware');
const { validate } = require('../middlewares/zodValidate');
const schemas = require('../middlewares/routeSchemas');
const { uploadSingleImage, uploadMultipleImages } = require('../controllers/uploadController');

router.use(protect, authorize('admin', 'manager', 'receptionist', 'employee'));

// POST /api/v1/upload/single
router.post('/single', validate({ params: schemas.emptyObj, query: schemas.emptyObj }), upload.single('image'), uploadSingleImage);

// POST /api/v1/upload/multiple
router.post('/multiple', validate({ params: schemas.emptyObj, query: schemas.emptyObj }), upload.array('images', 5), uploadMultipleImages);

module.exports = router;
