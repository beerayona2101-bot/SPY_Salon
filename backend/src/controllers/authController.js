/**
 * Production-Level Authentication Controller for SPY Salon Enterprise REST API
 * Supports Email Address or Mobile Phone Number login.
 */
const authService = require('../services/authService');
const ApiResponse = require('../utils/apiResponse');
const ApiError = require('../utils/apiError');

const getReqMeta = (req) => ({
  ipAddress: req.ip || req.headers['x-forwarded-for'] || req.connection?.remoteAddress || '127.0.0.1',
  userAgent: req.headers['user-agent'] || ''
});

exports.loginUser = async (req, res, next) => {
  try {
    const { email, phone, identifier, username, password, role, totpCode } = req.body;
    const loginInput = identifier || email || phone || username;
    const reqMeta = getReqMeta(req);
    const result = await authService.login(loginInput, password, role, reqMeta, totpCode);

    return ApiResponse.success(res, {
      user: result.user,
      token: result.token,
      refreshToken: result.refreshToken
    }, `Welcome back, ${result.user.name}!`);
  } catch (error) {
    next(error);
  }
};

exports.registerUser = async (req, res, next) => {
  try {
    const { name, email, phone, password, termsAccepted, privacyPolicyAccepted, termsVersion, privacyPolicyVersion } = req.body;
    const reqMeta = getReqMeta(req);
    const result = await authService.register(name, email, phone, password, reqMeta, {
      termsAccepted,
      privacyPolicyAccepted,
      termsVersion,
      privacyPolicyVersion
    });
    return ApiResponse.created(res, {
      user: result.user,
      token: result.token,
      refreshToken: result.refreshToken
    }, 'Account registered successfully! Please sign in with your credentials.');
  } catch (error) {
    next(error);
  }
};

exports.refreshToken = async (req, res, next) => {
  try {
    const { refreshToken } = req.body;
    const reqMeta = getReqMeta(req);
    const result = await authService.refreshToken(refreshToken, reqMeta);
    return ApiResponse.success(res, result, 'Access token refreshed successfully');
  } catch (error) {
    next(error);
  }
};

exports.sendOTP = async (req, res, next) => {
  try {
    const { email, phone } = req.body;
    const identifier = email || phone;
    const result = await authService.sendLoginOtp(identifier);
    return ApiResponse.success(res, null, result.message);
  } catch (error) {
    next(error);
  }
};
exports.sendOtp = exports.sendOTP;

exports.verifyOTP = async (req, res, next) => {
  try {
    const { otp, email, phone } = req.body;
    const identifier = email || phone;
    const reqMeta = getReqMeta(req);
    const result = await authService.verifyLoginOtp(identifier, otp, reqMeta);
    return ApiResponse.success(res, {
      user: result.user,
      token: result.token,
      refreshToken: result.refreshToken
    }, 'OTP verified successfully');
  } catch (error) {
    next(error);
  }
};
exports.verifyOtp = exports.verifyOTP;

exports.forgotPassword = async (req, res, next) => {
  try {
    const { email } = req.body;
    const result = await authService.requestPasswordReset(email);
    return ApiResponse.success(res, null, result.message);
  } catch (error) {
    next(error);
  }
};

exports.resetPassword = async (req, res, next) => {
  try {
    const { email, otp, password } = req.body;
    const result = await authService.resetPasswordWithOtp(email, otp, password);
    return ApiResponse.success(res, null, result.message);
  } catch (error) {
    next(error);
  }
};

exports.changePassword = async (req, res, next) => {
  try {
    const userId = req.user._id || req.user.id;
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword) {
      throw ApiError.badRequest('Current password is required.');
    }

    if (!newPassword || newPassword.length < 8) {
      throw ApiError.badRequest('Please provide a new password (minimum 8 characters).');
    }

    const User = require('../models/User');
    const RefreshToken = require('../models/RefreshToken');
    const ActivityLog = require('../models/ActivityLog');

    const user = await User.findById(userId).select('+password');
    if (!user) throw ApiError.notFound('Account not found');

    const isMatch = await user.matchPassword(currentPassword);
    if (!isMatch) {
      throw ApiError.unauthorized('Current password is incorrect.');
    }

    user.password = newPassword;
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save();

    await RefreshToken.updateMany(
      { user: user._id, isRevoked: false },
      { $set: { isRevoked: true, revokedAt: new Date() } }
    );

    await ActivityLog.create({
      action: 'Password Changed',
      details: `${user.name} updated account password securely.`,
      user: user.name,
      branchId: user.branchId || null
    });

    return ApiResponse.success(res, null, 'Password updated successfully! Please log in again.');
  } catch (error) {
    next(error);
  }
};

exports.logoutUser = async (req, res, next) => {
  try {
    const { refreshToken } = req.body;
    await authService.logout(refreshToken);
    return ApiResponse.success(res, null, 'Session ended and logged out successfully');
  } catch (error) {
    next(error);
  }
};

exports.getMe = async (req, res, next) => {
  try {
    if (!req.user) {
      throw ApiError.unauthorized('Not authorized to access user profile');
    }
    req.user.password = undefined;
    return ApiResponse.success(res, req.user, 'User session profile retrieved');
  } catch (error) {
    next(error);
  }
};

// Session Management Controllers
exports.getSessions = async (req, res, next) => {
  try {
    const userId = req.user._id || req.user.id;
    const currentRefreshToken = req.headers['x-refresh-token'] || req.body?.refreshToken || req.query?.refreshToken;
    const sessions = await authService.getActiveSessions(userId, currentRefreshToken);
    return ApiResponse.success(res, sessions, 'Active user sessions retrieved');
  } catch (error) {
    next(error);
  }
};

exports.revokeSession = async (req, res, next) => {
  try {
    const userId = req.user._id || req.user.id;
    const sessionId = req.params.sessionId || req.params.id;
    const result = await authService.revokeSession(userId, sessionId);
    return ApiResponse.success(res, null, result.message);
  } catch (error) {
    next(error);
  }
};

exports.logoutAllSessions = async (req, res, next) => {
  try {
    const userId = req.user._id || req.user.id;
    const currentRefreshToken = req.headers['x-refresh-token'] || req.body?.refreshToken;
    const result = await authService.logoutAll(userId, currentRefreshToken);
    return ApiResponse.success(res, null, result.message);
  } catch (error) {
    next(error);
  }
};

exports.deleteAccount = async (req, res, next) => {
  try {
    const userId = req.user._id || req.user.id;
    const { password, otp } = req.body;
    const result = await authService.deleteAccount(userId, password, otp);
    return ApiResponse.success(res, null, result.message);
  } catch (error) {
    next(error);
  }
};

exports.setupTotp = async (req, res, next) => {
  try {
    const User = require('../models/User');
    const ActivityLog = require('../models/ActivityLog');
    const { generateTotpSecret, encryptTotpSecret } = require('../utils/totp');

    const secret = generateTotpSecret();
    const encrypted = encryptTotpSecret(secret);
    await User.findByIdAndUpdate(req.user._id, {
      totpSecretEncrypted: encrypted,
      totpEnabled: false,
      lastTotpStep: -1
    });

    const issuer = encodeURIComponent('SPY Salon');
    const label = encodeURIComponent(req.user.email || req.user.name || 'Admin');
    const otpauthUrl = `otpauth://totp/${issuer}:${label}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;

    await ActivityLog.create({
      action: '2FA Setup Initiated',
      details: `${req.user.name} (${req.user.role}) initiated TOTP 2FA setup.`,
      user: req.user.name,
      branchId: req.user.branchId || null
    });

    return ApiResponse.success(res, { secret, otpauthUrl }, 'TOTP 2FA secret generated. Verify a 6-digit code to enable.');
  } catch (error) {
    next(error);
  }
};

exports.verifyAndEnableTotp = async (req, res, next) => {
  try {
    const User = require('../models/User');
    const ActivityLog = require('../models/ActivityLog');
    const { decryptTotpSecret, verifyTotpToken } = require('../utils/totp');

    const user = await User.findById(req.user._id).select('+totpSecretEncrypted +lastTotpStep');
    if (!user || !user.totpSecretEncrypted) {
      throw ApiError.badRequest('TOTP setup has not been initiated.');
    }

    const plainSecret = decryptTotpSecret(user.totpSecretEncrypted);
    const result = verifyTotpToken(plainSecret, req.body.code, {
      window: 1,
      lastStep: user.lastTotpStep ?? -1
    });
    if (!result.valid) {
      throw ApiError.unauthorized('Invalid or replayed TOTP code.');
    }

    user.totpEnabled = true;
    user.lastTotpStep = result.step;
    await user.save();

    await ActivityLog.create({
      action: '2FA Enabled',
      details: `${user.name} (${user.role}) enabled TOTP 2FA.`,
      user: user.name,
      branchId: user.branchId || null
    });

    return ApiResponse.success(res, { totpEnabled: true }, 'TOTP 2FA enabled successfully.');
  } catch (error) {
    next(error);
  }
};

exports.disableTotp = async (req, res, next) => {
  try {
    const User = require('../models/User');
    const ActivityLog = require('../models/ActivityLog');
    const { decryptTotpSecret, verifyTotpToken } = require('../utils/totp');

    const user = await User.findById(req.user._id).select('+totpSecretEncrypted +lastTotpStep');
    if (!user || !user.totpEnabled || !user.totpSecretEncrypted) {
      throw ApiError.badRequest('TOTP 2FA is not enabled.');
    }

    const plainSecret = decryptTotpSecret(user.totpSecretEncrypted);
    const result = verifyTotpToken(plainSecret, req.body.code, {
      window: 1,
      lastStep: user.lastTotpStep ?? -1
    });
    if (!result.valid) {
      throw ApiError.unauthorized('Invalid or replayed TOTP code.');
    }

    user.totpEnabled = false;
    user.totpSecretEncrypted = undefined;
    user.lastTotpStep = -1;
    await user.save();

    await ActivityLog.create({
      action: '2FA Disabled',
      details: `${user.name} (${user.role}) disabled TOTP 2FA.`,
      user: user.name,
      branchId: user.branchId || null
    });

    return ApiResponse.success(res, { totpEnabled: false }, 'TOTP 2FA disabled.');
  } catch (error) {
    next(error);
  }
};
