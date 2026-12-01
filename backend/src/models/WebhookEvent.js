const mongoose = require('mongoose');

const webhookEventSchema = new mongoose.Schema({
  eventKey: {
    type: String,
    required: true,
    unique: true
  },
  provider: {
    type: String,
    default: 'razorpay'
  },
  processedAt: {
    type: Date,
    default: Date.now,
    expires: 60 * 60 * 24 * 30 // 30 days TTL
  }
});

module.exports = mongoose.model('WebhookEvent', webhookEventSchema);
