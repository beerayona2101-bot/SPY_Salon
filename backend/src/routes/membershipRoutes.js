const express = require('express');
const router = express.Router();
const membershipController = require('../controllers/membershipController');

const { protect, authorize } = require('../middlewares/authMiddleware');

// Public Plan Routes
router.get('/plans', membershipController.getPlans);
router.get('/plan/:tier', membershipController.getPlanDetails);

// Verified Payment Webhook (signature checked in controller)
router.post('/webhook', membershipController.handlePaymentWebhook);

// Purchase & Manage Routes (Authenticated)
router.get('/my-membership', protect, membershipController.getMyMembership);
router.post('/create-order', protect, membershipController.createOrder);
router.post('/purchase', protect, membershipController.purchase);
router.post('/cancel', protect, membershipController.cancelMembership);

// Admin Routes (requires admin/manager role)
router.get('/admin/analytics', protect, authorize('admin', 'manager'), membershipController.getAdminAnalytics);
router.patch('/admin/status', protect, authorize('admin', 'manager'), membershipController.updateStatus);

module.exports = router;
