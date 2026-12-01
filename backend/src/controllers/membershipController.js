/**
 * SPY Salon VIP Membership Controller
 * Endpoint handlers for membership plans, purchases, status checks, and admin management.
 */

const membershipService = require('../services/membershipService');
const CustomerMembership = require('../models/CustomerMembership');
const User = require('../models/User');

// GET /api/v1/membership/plans
exports.getPlans = async (req, res) => {
  try {
    const plans = await membershipService.getMembershipPlans();
    return res.status(200).json({
      success: true,
      data: plans
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch membership plans.',
      error: error.message
    });
  }
};

// GET /api/v1/membership/plan/:tier
exports.getPlanDetails = async (req, res) => {
  try {
    const tier = req.params.tier;
    const plan = await membershipService.getPlanByCode(tier);
    if (!plan) {
      return res.status(404).json({
        success: false,
        message: `Membership plan '${tier}' not found.`
      });
    }

    return res.status(200).json({
      success: true,
      data: plan
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: 'Error retrieving package details.',
      error: error.message
    });
  }
};

// POST /api/v1/membership/create-order
exports.createOrder = async (req, res) => {
  try {
    const { planCode, billingCycle, paymentMethod, couponCode } = req.body;
    if (!planCode) {
      return res.status(400).json({
        success: false,
        message: 'Please select a membership plan.'
      });
    }

    const order = await membershipService.createMembershipOrder({
      user: req.user,
      planCode,
      billingCycle: billingCycle || 'monthly',
      paymentMethod: paymentMethod || 'UPI / Online Gateway',
      couponCode: couponCode || null
    });

    return res.status(201).json({
      success: true,
      message: 'Membership payment order created.',
      data: order
    });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || 'Failed to create membership order.'
    });
  }
};

// POST /api/v1/membership/purchase
exports.purchase = async (req, res) => {
  try {
    const { orderId, paymentId, signature, paymentMethod } = req.body;

    if (!orderId || !paymentId || !signature) {
      return res.status(400).json({
        success: false,
        message: 'Verified payment details (orderId, paymentId, signature) are required.'
      });
    }

    const result = await membershipService.purchaseMembership({
      user: req.user,
      orderId,
      paymentId,
      signature,
      paymentMethod: paymentMethod || 'UPI / Online Card',
      app: req.app
    });

    return res.status(200).json({
      success: true,
      message: `🎉 Membership activated successfully! Welcome to SPY Salon ${result.membership.planName}!`,
      data: result
    });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || 'Failed to process membership purchase.'
    });
  }
};

// POST /api/v1/membership/webhook
exports.handlePaymentWebhook = async (req, res) => {
  try {
    const signature = req.headers['x-razorpay-signature'] || req.headers['x-payment-signature'] || '';
    const eventId = req.headers['x-razorpay-event-id'] || req.headers['x-webhook-event-id'] || null;
    const rawBody = Buffer.isBuffer(req.body) ? req.body : req.rawBody;
    const result = await membershipService.processMembershipWebhook({
      rawBody,
      signature,
      eventId,
      app: req.app
    });

    return res.status(200).json({ success: true, data: result });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || 'Webhook processing failed.'
    });
  }
};

// GET /api/v1/membership/my-membership
exports.getMyMembership = async (req, res) => {
  try {
    const userId = req.user?._id;
    const email = req.user?.email;
    const phone = req.user?.phone;

    const conditions = [];
    if (userId) conditions.push({ userId });
    if (email) conditions.push({ customerEmail: String(email).toLowerCase() });
    if (phone) conditions.push({ customerPhone: String(phone) });

    if (conditions.length === 0) {
      return res.status(200).json({
        success: true,
        data: null
      });
    }

    const membership = await membershipService.getCustomerMembership({ $or: conditions });

    return res.status(200).json({
      success: true,
      data: membership
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch customer membership.'
    });
  }
};

// POST /api/v1/membership/cancel
exports.cancelMembership = async (req, res) => {
  try {
    const { membershipId } = req.body;
    if (!membershipId) {
      return res.status(400).json({ success: false, message: 'Membership ID required.' });
    }

    const ownerConditions = [{ userId: req.user._id }];
    if (req.user.email) {
      ownerConditions.push({ customerEmail: String(req.user.email).toLowerCase() });
    }

    const membershipRecord = await CustomerMembership.findOneAndUpdate(
      { membershipId, $or: ownerConditions },
      { status: 'Cancelled', autoRenewal: false },
      { new: true }
    );

    if (!membershipRecord) {
      return res.status(404).json({ success: false, message: 'Membership not found.' });
    }

    await User.findByIdAndUpdate(req.user._id, { 'membership.status': 'Cancelled' });

    return res.status(200).json({
      success: true,
      message: 'Membership auto-renewal cancelled successfully.'
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// GET /api/v1/membership/admin/analytics
exports.getAdminAnalytics = async (req, res) => {
  try {
    const analytics = await membershipService.getAdminMembershipAnalytics();
    return res.status(200).json({
      success: true,
      data: analytics
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch admin membership analytics.',
      error: error.message
    });
  }
};

// PATCH /api/v1/membership/admin/status
exports.updateStatus = async (req, res) => {
  try {
    const { membershipId, status, renew } = req.body;
    if (!membershipId || !status) {
      return res.status(400).json({ success: false, message: 'Membership ID and new status required.' });
    }

    const membershipRecord = await CustomerMembership.findOne({ membershipId });
    if (!membershipRecord) {
      return res.status(404).json({ success: false, message: `Membership with ID ${membershipId} not found.` });
    }

    const updateFields = { status };

    // When renewing or setting to Active, recalculate validity starting from present date
    const shouldRenew = renew === true || status === 'Active';
    if (shouldRenew) {
      const now = new Date();
      const isYearly = String(membershipRecord.billingCycle).toLowerCase() === 'yearly';
      const newExpiry = new Date(now);
      if (isYearly) {
        newExpiry.setDate(newExpiry.getDate() + 365);
      } else {
        newExpiry.setDate(newExpiry.getDate() + 30);
      }

      updateFields.startDate = now;
      updateFields.expiryDate = newExpiry;
      updateFields.autoRenewal = true;
    }

    const updatedMembership = await CustomerMembership.findOneAndUpdate(
      { membershipId },
      { $set: updateFields },
      { new: true }
    );

    // Also update User profile
    const userUpdate = {
      'membership.status': status
    };
    if (updateFields.startDate) {
      userUpdate['membership.startDate'] = updateFields.startDate;
      userUpdate['membership.expiryDate'] = updateFields.expiryDate;
      userUpdate['membership.tier'] = membershipRecord.planName || membershipRecord.planCode;
      userUpdate['membership.code'] = membershipRecord.planCode;
      userUpdate['membership.badge'] = membershipRecord.badge;
      userUpdate['membership.membershipId'] = membershipRecord.membershipId;
      userUpdate['membership.discountPercent'] = membershipRecord.discountPercentage;
    }

    await User.findOneAndUpdate(
      { email: membershipRecord.customerEmail },
      { $set: userUpdate }
    );

    return res.status(200).json({
      success: true,
      message: `Membership ${membershipId} renewed from present date until ${updateFields.expiryDate ? updateFields.expiryDate.toLocaleDateString() : 'next cycle'}.`,
      data: updatedMembership
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};
