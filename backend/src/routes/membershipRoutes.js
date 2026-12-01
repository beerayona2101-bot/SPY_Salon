const express = require('express');
const router = express.Router();
const membershipController = require('../controllers/membershipController');

const { protect, authorize } = require('../middlewares/authMiddleware');
const { z, validate } = require('../middlewares/zodValidate');
const schemas = require('../middlewares/routeSchemas');

// Public Plan Routes
router.get('/plans', validate(schemas.strictEmptyGet), membershipController.getPlans);
router.get('/plan/:tier', validate({ params: z.object({ tier: z.string().min(1).max(40) }).strict(), query: schemas.emptyObj }), membershipController.getPlanDetails);

// Verified Payment Webhook (signature checked in controller)
router.post('/webhook', validate({ params: schemas.emptyObj, query: schemas.emptyObj }), membershipController.handlePaymentWebhook);

// Purchase & Manage Routes (Authenticated)
router.get('/my-membership', protect, validate(schemas.strictEmptyGet), membershipController.getMyMembership);
router.post('/create-order', protect, validate({ body: schemas.createMembershipOrderBody, params: schemas.emptyObj, query: schemas.emptyObj }), membershipController.createOrder);
router.post('/purchase', protect, validate({ body: schemas.purchaseMembershipBody, params: schemas.emptyObj, query: schemas.emptyObj }), membershipController.purchase);
router.post('/cancel', protect, validate({ body: schemas.cancelMembershipBody, params: schemas.emptyObj, query: schemas.emptyObj }), membershipController.cancelMembership);

// Admin Routes (requires admin/manager role)
router.get('/admin/analytics', protect, authorize('admin', 'manager'), validate(schemas.strictEmptyGet), membershipController.getAdminAnalytics);
router.patch('/admin/status', protect, authorize('admin', 'manager'), validate({ params: schemas.emptyObj, query: schemas.emptyObj }), membershipController.updateStatus);

module.exports = router;
