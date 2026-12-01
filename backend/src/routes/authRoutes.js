const express = require('express');
const router = express.Router();
const {
  registerUser,
  loginUser,
  sendOTP,
  verifyOTP,
  forgotPassword,
  resetPassword,
  changePassword,
  refreshToken,
  logoutUser,
  getMe,
  getSessions,
  revokeSession,
  logoutAllSessions,
  deleteAccount,
  setupTotp,
  verifyAndEnableTotp,
  disableTotp
} = require('../controllers/authController');
const { protect, authorize } = require('../middlewares/authMiddleware');
const { z, validate } = require('../middlewares/zodValidate');
const schemas = require('../middlewares/routeSchemas');
const rateLimiter = require('../middlewares/rateLimiter');
const profileController = require('../controllers/profileController');

const registerSchema = z.object({
  name: z.string().min(1).max(120),
  email: z.string().email().optional(),
  phone: z.string().min(7).max(20).optional(),
  password: z.string().min(8).max(128),
  termsAccepted: z.boolean().optional(),
  privacyPolicyAccepted: z.boolean().optional(),
  termsVersion: z.string().max(20).optional(),
  privacyPolicyVersion: z.string().max(20).optional()
}).strict();

const loginSchema = z.object({
  email: z.string().min(1).max(120).optional(),
  identifier: z.string().min(1).max(120).optional(),
  password: z.string().min(1).max(128),
  role: z.string().max(30).optional(),
  totpCode: z.string().regex(/^\d{6}$/).optional()
}).strict();

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8).max(128)
}).strict();

const loginLimiter = rateLimiter({ windowMs: 1 * 60 * 1000, max: 100, message: 'Too many login attempts. Please try again after a minute.' });
const otpSendLimiter = rateLimiter({ windowMs: 2 * 60 * 1000, max: 30, message: 'Too many OTP requests. Please try again after 2 minutes.' });
const otpVerifyLimiter = rateLimiter({ windowMs: 2 * 60 * 1000, max: 50, message: 'Too many verification attempts. Please try again after 2 minutes.' });

router.post('/register', loginLimiter, validate({ body: registerSchema, params: schemas.emptyObj, query: schemas.emptyObj }), registerUser);
router.post('/login', loginLimiter, validate({ body: loginSchema, params: schemas.emptyObj, query: schemas.emptyObj }), loginUser);
router.post('/send-otp', otpSendLimiter, validate({ body: schemas.sendOtpBody, params: schemas.emptyObj, query: schemas.emptyObj }), sendOTP);
router.post('/verify-otp', otpVerifyLimiter, validate({ body: schemas.verifyOtpBody, params: schemas.emptyObj, query: schemas.emptyObj }), verifyOTP);
router.post('/forgot-password', otpSendLimiter, validate({ body: schemas.forgotPasswordBody, params: schemas.emptyObj, query: schemas.emptyObj }), forgotPassword);
router.post('/reset-password', otpVerifyLimiter, validate({ body: schemas.resetPasswordBody, params: schemas.emptyObj, query: schemas.emptyObj }), resetPassword);

// Protected routes
router.post('/change-password', protect, validate({ body: changePasswordSchema, params: schemas.emptyObj, query: schemas.emptyObj }), changePassword);
router.delete('/account', protect, validate({ body: schemas.deleteAccountBody, params: schemas.emptyObj, query: schemas.emptyObj }), deleteAccount);
router.post('/refresh', validate({ body: schemas.refreshBody, params: schemas.emptyObj, query: schemas.emptyObj }), refreshToken);
router.post('/logout', validate({ body: schemas.logoutBody, params: schemas.emptyObj, query: schemas.emptyObj }), logoutUser);
router.get('/me', protect, validate(schemas.strictEmptyGet), getMe);
router.get('/profile', protect, validate(schemas.strictEmptyGet), getMe);
router.put('/profile', protect, validate({ params: schemas.emptyObj, query: schemas.emptyObj }), profileController.updateProfile);

// Admin & Manager TOTP 2FA routes
router.post('/2fa/setup', protect, authorize('admin', 'manager'), validate({ body: schemas.emptyObj, params: schemas.emptyObj, query: schemas.emptyObj }), setupTotp);
router.post('/2fa/verify', protect, authorize('admin', 'manager'), validate({ body: schemas.totpCodeBody, params: schemas.emptyObj, query: schemas.emptyObj }), verifyAndEnableTotp);
router.post('/2fa/disable', protect, authorize('admin', 'manager'), validate({ body: schemas.totpCodeBody, params: schemas.emptyObj, query: schemas.emptyObj }), disableTotp);

// Centralized Session Management Routes
router.get('/sessions', protect, validate(schemas.strictEmptyGet), getSessions);
router.post('/sessions/logout-all', protect, validate({ body: schemas.logoutBody, params: schemas.emptyObj, query: schemas.emptyObj }), logoutAllSessions);
router.delete('/sessions/logout-all', protect, validate({ body: schemas.logoutBody, params: schemas.emptyObj, query: schemas.emptyObj }), logoutAllSessions);
router.delete('/sessions/:sessionId', protect, validate({ params: z.object({ sessionId: z.string().min(1).max(80) }).strict(), query: schemas.emptyObj }), revokeSession);

module.exports = router;
