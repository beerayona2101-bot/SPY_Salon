const express = require('express');
const router = express.Router();
const publicController = require('../controllers/publicController');
const { cacheMiddleware } = require('../middlewares/cacheMiddleware');
const { validateRequest } = require('../middlewares/validateRequest');
const { optionalAuth } = require('../middlewares/authMiddleware');
const { z, validate } = require('../middlewares/zodValidate');
const schemas = require('../middlewares/routeSchemas');
const rateLimiter = require('../middlewares/rateLimiter');

const publicBookIpLimiter = rateLimiter.createKeyedRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.PUBLIC_BOOK_IP_LIMIT || 10),
  message: 'Too many booking requests from this IP. Please try again later.',
  keyGenerator: (req) => `ip:${req.ip || req.socket?.remoteAddress || 'unknown'}`
});

const publicBookPhoneLimiter = rateLimiter.createKeyedRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.PUBLIC_BOOK_PHONE_LIMIT || 5),
  message: 'Too many booking requests for this phone number. Please try again later.',
  keyGenerator: (req) => {
    const digits = String(req.body?.customerPhone || '').replace(/\D/g, '');
    return digits ? `phone:${digits.slice(-10)}` : '';
  }
});

// Public catalog routes with 5-minute memory cache
router.get('/landing-settings', validate(schemas.strictEmptyGet), publicController.getLandingSettings);
router.get('/public/landing-settings', validate(schemas.strictEmptyGet), publicController.getLandingSettings);
router.get('/services', cacheMiddleware(300), validate(schemas.strictEmptyGet), publicController.getServices);
router.get('/services/:id', cacheMiddleware(300), validate({ params: schemas.idParam, query: schemas.emptyObj }), publicController.getServiceById);
router.get('/specialists', cacheMiddleware(300), validate(schemas.strictEmptyGet), publicController.getSpecialists);
router.get('/reviews', cacheMiddleware(180), validate(schemas.strictEmptyGet), publicController.getReviews);
router.get('/branches', cacheMiddleware(600), validate(schemas.strictEmptyGet), publicController.getBranches);
router.get('/offers', cacheMiddleware(300), validate(schemas.strictEmptyGet), publicController.getOffers);

router.post('/reviews', validate({ params: schemas.emptyObj, query: schemas.emptyObj }), validateRequest({ required: ['customerName', 'rating', 'comment'] }), publicController.submitReview);
router.get('/appointments/booked-slots', validate({ query: z.object({ date: z.string().max(30).optional(), specialist: z.string().max(80).optional(), branch: z.string().max(80).optional() }).strict(), params: schemas.emptyObj }), publicController.getBookedSlots);
router.post('/appointments/webhook', validate({ params: schemas.emptyObj, query: schemas.emptyObj }), publicController.handleBookingWebhook);
router.post('/appointments/create-order', optionalAuth, publicBookIpLimiter, publicBookPhoneLimiter, validate({ body: schemas.publicBookBody, params: schemas.emptyObj, query: schemas.emptyObj }), publicController.createBookingOrder);
router.post('/appointments/verify-payment', optionalAuth, validate({ body: schemas.verifyBookingPaymentBody, params: schemas.emptyObj, query: schemas.emptyObj }), publicController.verifyBookingPayment);
router.post('/appointments/public-book', optionalAuth, publicBookIpLimiter, publicBookPhoneLimiter, validate({ body: schemas.publicBookBody, params: schemas.emptyObj, query: schemas.emptyObj }), publicController.bookAppointment);
router.post('/contact', validate({ params: schemas.emptyObj, query: schemas.emptyObj }), validateRequest({ required: ['name', 'phone'], phone: ['phone'], email: ['email'] }), publicController.submitContact);

module.exports = router;

