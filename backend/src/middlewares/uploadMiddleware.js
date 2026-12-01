/**
 * Multer Memory Storage Middleware for Image Uploads
 * Buffers uploaded files into memory for Sharp compression before streaming to Cloudinary.
 */
const multer = require('multer');
const ApiError = require('../utils/apiError');

// Memory storage engine keeps files in Buffer memory
const storage = multer.memoryStorage();

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp'
]);

// File filter: accept raster image types only (explicitly rejects SVG/HTML)
const imageFileFilter = (req, file, cb) => {
  if (file.mimetype && ALLOWED_MIME_TYPES.has(file.mimetype.toLowerCase())) {
    cb(null, true);
  } else {
    cb(ApiError.badRequest('Only JPEG, PNG, and WebP image files are allowed!'), false);
  }
};

const upload = multer({
  storage: storage,
  fileFilter: imageFileFilter,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB Max File Size Limit
    files: 5
  }
});

module.exports = upload;
