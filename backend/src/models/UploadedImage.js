const mongoose = require('mongoose');

const uploadedImageSchema = new mongoose.Schema({
  imageId: {
    type: String,
    required: true,
    unique: true,
    index: true
  },
  folder: {
    type: String,
    enum: ['services', 'gallery', 'profiles', 'branches', 'spy_salon'],
    default: 'services'
  },
  mimeType: {
    type: String,
    default: 'image/webp'
  },
  data: {
    type: Buffer,
    required: true
  },
  width: {
    type: Number,
    default: 0
  },
  height: {
    type: Number,
    default: 0
  },
  bytes: {
    type: Number,
    required: true
  },
  uploadedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  }
}, { timestamps: true });

module.exports = mongoose.model('UploadedImage', uploadedImageSchema);
