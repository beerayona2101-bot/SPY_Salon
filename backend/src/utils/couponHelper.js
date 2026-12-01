const Offer = require('../models/Offer');
const Appointment = require('../models/Appointment');
const MembershipTransaction = require('../models/MembershipTransaction');
const ApiError = require('./apiError');

/**
 * Validate a coupon code strictly on the server (expiry, global usageLimit, perUserLimit, service eligibility)
 * and return { offer, discountAmount, finalAmount }.
 */
const validateAndComputeCoupon = async ({
  couponCode,
  baseAmount,
  serviceName = null,
  userId = null,
  customerPhone = null,
  customerEmail = null,
  scope = 'booking'
}) => {
  if (!couponCode || !String(couponCode).trim()) {
    return { offer: null, discountAmount: 0, finalAmount: baseAmount };
  }

  const normalizedCode = String(couponCode).trim();
  const offer = await Offer.findOne({
    code: new RegExp(`^${normalizedCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
    isActive: true
  });

  if (!offer) {
    throw ApiError.badRequest('Invalid or inactive coupon code.');
  }

  if (offer.validUntil && new Date() > new Date(offer.validUntil)) {
    throw ApiError.badRequest('This coupon code has expired.');
  }

  if (offer.usageLimit !== null && offer.usageLimit !== undefined && offer.usedCount >= offer.usageLimit) {
    throw ApiError.badRequest('This coupon code has reached its maximum usage limit.');
  }

  if (serviceName && Array.isArray(offer.applicableServices) && offer.applicableServices.length > 0) {
    const svcLower = String(serviceName).toLowerCase();
    const matches = offer.applicableServices.some(s => svcLower.includes(String(s).toLowerCase()));
    if (!matches) {
      throw ApiError.badRequest('This coupon code is not applicable to the selected service.');
    }
  }

  const perUserLimit = offer.perUserLimit ?? 1;
  const userOr = [];
  if (userId) userOr.push({ [scope === 'membership' ? 'userId' : 'customerId']: String(userId) });
  if (customerPhone) userOr.push({ customerPhone: String(customerPhone).trim() });
  if (customerEmail) userOr.push({ customerEmail: String(customerEmail).trim().toLowerCase() });

  if (userOr.length > 0 && perUserLimit > 0) {
    const Model = scope === 'membership' ? MembershipTransaction : Appointment;
    const statusFilter = scope === 'membership'
      ? { paymentStatus: { $in: ['Paid', 'Pending'] } }
      : { status: { $ne: 'Cancelled' } };

    const userUsage = await Model.countDocuments({
      couponCode: offer.code,
      $or: userOr,
      ...statusFilter
    });

    if (userUsage >= perUserLimit) {
      throw ApiError.badRequest('You have already reached the usage limit for this coupon code.');
    }
  }

  const discountPct = Math.min(Math.max(Number(offer.discountPercentage || 0), 0), 100);
  const discountAmount = Math.round((Number(baseAmount) * discountPct) / 100);
  const finalAmount = Math.max(0, Number(baseAmount) - discountAmount);

  return { offer, discountAmount, finalAmount };
};

module.exports = { validateAndComputeCoupon };
