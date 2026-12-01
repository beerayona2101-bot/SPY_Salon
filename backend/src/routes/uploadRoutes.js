/**
 * Image Upload REST API Routes
 */
const express = require('express');
const router = express.Router();
const upload = require('../middlewares/uploadMiddleware');
const { protect, authorize } = require('../middlewares/authMiddleware');
const { z, validate } = require('../middlewares/zodValidate');
const schemas = require('../middlewares/routeSchemas');
const { uploadSingleImage, uploadMultipleImages, getUploadedImage } = require('../controllers/uploadController');

// GET /api/v1/upload/file/:imageId (Serve Sharp-compressed WebP image from MongoDB)
router.get(
  '/file/:imageId',
  validate({
    params: z.object({ imageId: z.string().regex(/^img_[a-f0-9]+\.webp$/) }).strict(),
    query: schemas.emptyObj
  }),
  getUploadedImage
);

router.use(protect, authorize('admin', 'manager', 'receptionist', 'employee'));

// POST /api/v1/upload/single
router.post('/single', validate({ params: schemas.emptyObj, query: schemas.emptyObj }), upload.single('image'), uploadSingleImage);

// POST /api/v1/upload/multiple
router.post('/multiple', validate({ params: schemas.emptyObj, query: schemas.emptyObj }), upload.array('images', 5), uploadMultipleImages);

module.exports = router;
