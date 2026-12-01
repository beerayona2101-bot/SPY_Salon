/**
 * Image Upload Controller
 * Processes images through Sharp compression and saves to Cloudinary.
 */
const { compressAndUploadImage } = require('../services/cloudinaryService');
const UploadedImage = require('../models/UploadedImage');
const ApiResponse = require('../utils/apiResponse');
const ApiError = require('../utils/apiError');

const ALLOWED_FOLDERS = new Set(['services', 'gallery', 'profiles', 'branches']);

const hasValidImageMagicBytes = (buffer) => {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return false;
  // JPEG: FF D8 FF
  if (buffer[0] === 0xFF && buffer[1] === 0xD8 && buffer[2] === 0xFF) return true;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4E && buffer[3] === 0x47 &&
    buffer[4] === 0x0D && buffer[5] === 0x0A && buffer[6] === 0x1A && buffer[7] === 0x0A
  ) return true;
  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) return true;
  return false;
};

const resolveFolder = (requested, fallback = 'services') => {
  const clean = String(requested || '').trim().toLowerCase();
  return ALLOWED_FOLDERS.has(clean) ? clean : fallback;
};

/**
 * Handle Single Image Upload & Compression
 */
exports.uploadSingleImage = async (req, res, next) => {
  try {
    if (!req.file) {
      throw ApiError.badRequest('No image file selected for upload');
    }
    if (!hasValidImageMagicBytes(req.file.buffer)) {
      throw ApiError.badRequest('Invalid image file content. Only JPEG, PNG, and WebP are permitted.');
    }

    const folderCategory = resolveFolder(req.body?.folder, 'services');
    const uploadResult = await compressAndUploadImage(req.file.buffer, folderCategory, req.user?._id || null);

    return ApiResponse.success(res, {
      url: uploadResult.url,
      publicId: uploadResult.publicId,
      dimensions: { width: uploadResult.width, height: uploadResult.height },
      sizeBytes: uploadResult.bytes
    }, 'Image compressed and uploaded successfully');
  } catch (error) {
    next(error);
  }
};

/**
 * Handle Multiple Images Upload & Compression
 */
exports.uploadMultipleImages = async (req, res, next) => {
  try {
    if (!req.files || req.files.length === 0) {
      throw ApiError.badRequest('No image files uploaded');
    }

    for (const file of req.files) {
      if (!hasValidImageMagicBytes(file.buffer)) {
        throw ApiError.badRequest('Invalid image file content. Only JPEG, PNG, and WebP are permitted.');
      }
    }

    const folderCategory = resolveFolder(req.body?.folder, 'gallery');
    const uploadPromises = req.files.map(file => compressAndUploadImage(file.buffer, folderCategory, req.user?._id || null));
    const results = await Promise.all(uploadPromises);

    const uploadedUrls = results.map(r => r.url);

    return ApiResponse.success(res, {
      images: results,
      urls: uploadedUrls
    }, `${results.length} images compressed and uploaded successfully`);
  } catch (error) {
    next(error);
  }
};

exports.getUploadedImage = async (req, res, next) => {
  try {
    const doc = await UploadedImage.findOne({ imageId: req.params.imageId }).lean();
    if (!doc || !doc.data) {
      throw ApiError.notFound('Image not found');
    }

    const buf = Buffer.isBuffer(doc.data) ? doc.data : Buffer.from(doc.data.buffer || doc.data);
    res.setHeader('Content-Type', doc.mimeType || 'image/webp');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    return res.status(200).send(buf);
  } catch (error) {
    next(error);
  }
};

exports.hasValidImageMagicBytes = hasValidImageMagicBytes;
