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
  deleteAccount
} = require('../controllers/authController');
const { protect } = require('../middlewares/authMiddleware');
const { validateRequest } = require('../middlewares/validateRequest');
const { z, validate } = require('../middlewares/zodValidate');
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
  role: z.string().max(30).optional()
}).strict();

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8).max(128)
}).strict();

const loginLimiter = rateLimiter({ windowMs: 1 * 60 * 1000, max: 100, message: 'Too many login attempts. Please try again after a minute.' });
const otpSendLimiter = rateLimiter({ windowMs: 2 * 60 * 1000, max: 30, message: 'Too many OTP requests. Please try again after 2 minutes.' });
const otpVerifyLimiter = rateLimiter({ windowMs: 2 * 60 * 1000, max: 50, message: 'Too many verification attempts. Please try again after 2 minutes.' });

router.post('/register', loginLimiter, validate({ body: registerSchema }), registerUser);
router.post('/login', loginLimiter, validate({ body: loginSchema }), loginUser);
router.post('/send-otp', otpSendLimiter, validateRequest({}), sendOTP);
router.post('/verify-otp', otpVerifyLimiter, validateRequest({ required: ['otp'] }), verifyOTP);
router.post('/forgot-password', otpSendLimiter, validateRequest({}), forgotPassword);
router.post('/reset-password', otpVerifyLimiter, validateRequest({ required: ['password'], password: ['password'] }), resetPassword);

// Protected routes
router.post('/change-password', protect, validate({ body: changePasswordSchema }), changePassword);
router.delete('/account', protect, deleteAccount);
router.post('/refresh', refreshToken);
router.post('/logout', logoutUser);
router.get('/me', protect, getMe);
router.get('/profile', protect, getMe);
router.put('/profile', protect, profileController.updateProfile);

// Centralized Session Management Routes
router.get('/sessions', protect, getSessions);
router.post('/sessions/logout-all', protect, logoutAllSessions);
router.delete('/sessions/logout-all', protect, logoutAllSessions);
router.delete('/sessions/:sessionId', protect, revokeSession);

module.exports = router;
