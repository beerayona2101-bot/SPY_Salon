/**
 * Database Image Upload & Sharp Compression Service
 * Stores all Sharp-reencoded WebP images directly in MongoDB (UploadedImage collection).
 */
const crypto = require('crypto');
const sharp = require('sharp');
const UploadedImage = require('../models/UploadedImage');

/**
 * Compress image buffer using Sharp and store directly in MongoDB
 * @param {Buffer} fileBuffer - Input image raw buffer from Multer
 * @param {String} folder - Target category ('services' | 'gallery' | 'profiles' | 'branches')
 * @param {String|null} uploadedBy - Authenticated user ID
 * @returns {Promise<Object>} Object containing url, publicId, dimensions, format, and bytes
 */
const compressAndUploadImage = async (fileBuffer, folder = 'services', uploadedBy = null) => {
  const { data: compressedBuffer, info } = await sharp(fileBuffer)
    .rotate()
    .resize({ width: 1200, withoutEnlargement: true })
    .webp({ quality: 82, effort: 4 })
    .toBuffer({ resolveWithObject: true });

  const imageId = `img_${crypto.randomBytes(16).toString('hex')}.webp`;

  await UploadedImage.create({
    imageId,
    folder,
    mimeType: 'image/webp',
    data: compressedBuffer,
    width: info.width || 0,
    height: info.height || 0,
    bytes: compressedBuffer.length,
    uploadedBy
  });

  return {
    url: `/api/v1/upload/file/${imageId}`,
    publicId: imageId,
    width: info.width || 0,
    height: info.height || 0,
    format: 'webp',
    bytes: compressedBuffer.length
  };
};

/**
 * Delete image from MongoDB by imageId / publicId
 */
const deleteCloudinaryImage = async (publicId) => {
  if (!publicId) return { result: 'ok' };
  await UploadedImage.deleteOne({ imageId: publicId });
  return { result: 'ok' };
};

module.exports = {
  compressAndUploadImage,
  deleteCloudinaryImage
};
