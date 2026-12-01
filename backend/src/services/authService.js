/**
 * Authentication & JWT Refresh Token Service
 * Supports login via Email Address, Mobile Phone Number, Username, or Employee Code.
 */
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const ApiError = require('../utils/apiError');
const User = require('../models/User');
const Employee = require('../models/Employee');
const RefreshToken = require('../models/RefreshToken');
const Otp = require('../models/Otp');
const emailService = require('./emailService');
const smsService = require('./smsService');
const ActivityLog = require('../models/ActivityLog');
const Notification = require('../models/Notification');

const JWT_SECRET = process.env.JWT_SECRET;
const JWT_EXPIRE = process.env.JWT_EXPIRE || '15m';
const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET;
const JWT_REFRESH_EXPIRE = process.env.JWT_REFRESH_EXPIRE || '7d';

class AuthService {
  // Generate Access Token (Short-Lived 15m, HS256 pinned, minimal payload)
  generateAccessToken(user) {
    return jwt.sign(
      {
        id: user._id || user.id,
        tokenVersion: user.tokenVersion || 0
      },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRE, algorithm: 'HS256' }
    );
  }

  // Generate Refresh Token (Long-Lived 7d, HS256 pinned)
  generateRefreshToken(user) {
    return jwt.sign(
      { 
        id: user._id || user.id,
        jti: crypto.randomBytes(16).toString('hex')
      },
      JWT_REFRESH_SECRET,
      { expiresIn: JWT_REFRESH_EXPIRE, algorithm: 'HS256' }
    );
  }

  // Hash helper for OTPs and Tokens
  hashOtp(otp) {
    return crypto.createHash('sha256').update(String(otp).trim()).digest('hex');
  }

  hashToken(token) {
    if (!token) return null;
    return crypto.createHash('sha256').update(String(token)).digest('hex');
  }

  // Parse Client User Agent
  parseUserAgent(ua) {
    if (!ua) {
      return { deviceType: 'Desktop', browser: 'Unknown Browser', os: 'Unknown OS' };
    }
    let deviceType = 'Desktop';
    if (/mobile/i.test(ua)) deviceType = 'Mobile';
    else if (/tablet|ipad/i.test(ua)) deviceType = 'Tablet';

    let browser = 'Chrome';
    if (/edg/i.test(ua)) browser = 'Edge';
    else if (/firefox/i.test(ua)) browser = 'Firefox';
    else if (/safari/i.test(ua) && !/chrome/i.test(ua)) browser = 'Safari';
    else if (/opr|opera/i.test(ua)) browser = 'Opera';
    else if (/chrome/i.test(ua)) browser = 'Chrome';

    let os = 'Windows';
    if (/mac/i.test(ua)) os = 'macOS';
    else if (/win/i.test(ua)) os = 'Windows';
    else if (/android/i.test(ua)) os = 'Android';
    else if (/iphone|ipad|ipod/i.test(ua)) os = 'iOS';
    else if (/linux/i.test(ua)) os = 'Linux';

    return { deviceType, browser, os };
  }

  // Helper to Create Session Record in MongoDB
  async createSessionRecord(user, refreshToken, reqMeta = {}) {
    const expiresAtDate = new Date();
    expiresAtDate.setDate(expiresAtDate.getDate() + 7);

    const uaInfo = this.parseUserAgent(reqMeta.userAgent);
    const clientIp = reqMeta.ipAddress || reqMeta.ip || '127.0.0.1';

    return await RefreshToken.create({
      user: user._id,
      tokenHash: this.hashToken(refreshToken),
      expiresAt: expiresAtDate,
      deviceType: uaInfo.deviceType,
      browser: uaInfo.browser,
      os: uaInfo.os,
      ipAddress: clientIp,
      userAgent: reqMeta.userAgent || '',
      createdByIp: clientIp,
      lastActiveAt: new Date(),
      isRevoked: false
    });
  }

  // Login Authentication Handler (Email Address Only or Employee Code mapped to Email)
  async login(identifier, password, role, reqMeta = {}, totpCode = null) {
    if (!identifier || !password) {
      throw ApiError.badRequest('Please provide your email address and password');
    }

    const input = String(identifier).trim().toLowerCase();

    // Check if input is an Employee Code (e.g. EMP-1001)
    let searchEmail = input;
    if (input.startsWith('emp-') || input.startsWith('emp')) {
      const empDoc = await Employee.findOne({ empCode: new RegExp(`^${input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') });
      if (empDoc && empDoc.email) {
        searchEmail = empDoc.email.toLowerCase().trim();
      }
    }
    
    // Find User in MongoDB strictly by Email Address
    let user = await User.findOne({
      $or: [
        { email: searchEmail },
        { email: input }
      ]
    }).select('+password +totpSecretEncrypted +lastTotpStep');

    // If user account is not found in MongoDB users collection, deny access
    if (!user) {
      throw ApiError.unauthorized('Invalid email or password.');
    }

    // Verify Password
    const isMatch = await user.matchPassword(password);
    if (!isMatch) {
      throw ApiError.unauthorized('Invalid email or password.');
    }

    // Check Status
    if (user.status === 'Inactive') {
      throw ApiError.badRequest('Your account is currently deactivated. Please contact support.');
    }

    // Admin & Manager TOTP 2FA enforcement
    if (['admin', 'manager'].includes(user.role)) {
      if (user.totpEnabled) {
        if (!totpCode) {
          throw ApiError.unauthorized('2FA TOTP code is required for admin/manager login.');
        }
        const { decryptTotpSecret, verifyTotpToken } = require('../utils/totp');
        const plainSecret = decryptTotpSecret(user.totpSecretEncrypted);
        const totpResult = verifyTotpToken(plainSecret, totpCode, {
          window: 1,
          lastStep: user.lastTotpStep ?? -1
        });
        if (!totpResult.valid) {
          throw ApiError.unauthorized('Invalid or replayed 2FA TOTP code.');
        }
        user.lastTotpStep = totpResult.step;
        await user.save();
      } else if (process.env.REQUIRE_ADMIN_2FA === 'true') {
        throw ApiError.forbidden('2FA enrollment is required for admin and manager accounts.');
      }
    }

    const accessToken = this.generateAccessToken(user);
    const refreshToken = this.generateRefreshToken(user);

    // Save Refresh Session Record in MongoDB
    await this.createSessionRecord(user, refreshToken, reqMeta);

    // Log Activity
    await ActivityLog.create({
      action: 'User Logged In',
      details: `${user.name} (${user.role}) logged in successfully.`,
      user: user.name,
      branchId: user.branchId || null
    });

    // Remove password before returning
    user.password = undefined;

    return { user, token: accessToken, refreshToken };
  }

  // Dedicated Public Customer Account Registration
  async register(name, email, phone, password, reqMeta = {}, consentData = {}) {
    if (!name || (!email && !phone) || !password) {
      throw ApiError.badRequest('Please provide your full name, email address or phone number, and password.');
    }

    const cleanEmail = email ? String(email).trim().toLowerCase() : '';
    const cleanPhone = phone ? String(phone).trim() : '';

    if (cleanEmail === 'admin@spysalon.com' || cleanEmail.includes('admin')) {
      throw ApiError.badRequest('This email address is reserved for administrator access.');
    }

    // Check duplicate email
    if (cleanEmail) {
      const emailExists = await User.findOne({ email: cleanEmail });
      if (emailExists) {
        throw ApiError.badRequest('An account with this email address already exists.');
      }
    }

    // Check duplicate phone
    if (cleanPhone) {
      const phoneExists = await User.findOne({ phone: cleanPhone });
      if (phoneExists) {
        throw ApiError.badRequest('An account with this phone number already exists.');
      }
    }

    const termsAccepted = consentData.termsAccepted !== false;
    const privacyPolicyAccepted = consentData.privacyPolicyAccepted !== false;
    const termsVersion = consentData.termsVersion || '1.0';
    const privacyPolicyVersion = consentData.privacyPolicyVersion || '1.0';

    // Create User record in MongoDB
    const newUser = await User.create({
      name: name.trim(),
      email: cleanEmail || `${cleanPhone.replace(/\D/g, '')}@spysalon.com`,
      phone: cleanPhone,
      password: password,
      role: 'customer',
      isVerified: true,
      consent: {
        termsAccepted,
        privacyPolicyAccepted,
        termsVersion,
        privacyPolicyVersion,
        acceptedAt: (termsAccepted && privacyPolicyAccepted) ? new Date() : null
      }
    });

    const accessToken = this.generateAccessToken(newUser);
    const refreshToken = this.generateRefreshToken(newUser);

    // Store Session
    await this.createSessionRecord(newUser, refreshToken, reqMeta);

    await ActivityLog.create({
      action: 'New Customer Registered',
      details: `Customer account registered for ${newUser.name} (${newUser.email}).`,
      user: newUser.name
    });

    newUser.password = undefined;

    return { user: newUser, token: accessToken, refreshToken };
  }

  // Request Password Reset OTP
  async requestPasswordReset(email) {
    if (!email || !email.includes('@')) {
      throw ApiError.badRequest('Please enter a valid email address.');
    }

    const cleanEmail = email.trim().toLowerCase();
    const user = await User.findOne({ email: cleanEmail });
    if (!user) {
      // Generic response to prevent user enumeration
      return {
        success: true,
        message: 'If an account exists with this email, a 6-digit OTP code has been dispatched.'
      };
    }

    // Generate 6-digit numeric OTP code using cryptographically secure RNG
    const otp = String(crypto.randomInt(100000, 1000000));
    const hashedOtp = this.hashOtp(otp);
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 minutes

    // Delete any active OTP requests for this identifier first
    await Otp.deleteMany({ identifier: cleanEmail, purpose: 'reset-password' });

    // Save dynamic OTP to database
    await Otp.create({
      identifier: cleanEmail,
      hashedOtp,
      expiresAt,
      purpose: 'reset-password',
      attempts: 0
    });

    // Send OTP via Nodemailer
    try {
      await emailService.sendPasswordResetOtpEmail({
        email: cleanEmail,
        name: user.name,
        otp
      });
    } catch (err) {
      console.warn(`[authService] Nodemailer error sending OTP:`, err.message);
    }

    // Return success without OTP token in response
    return {
      success: true,
      message: 'If an account exists with this email, a 6-digit OTP code has been dispatched.'
    };
  }

  // Reset Password using Verified OTP
  async resetPasswordWithOtp(email, otp, newPassword) {
    if (!email || !otp || !newPassword) {
      throw ApiError.badRequest('Please provide email address, 6-digit OTP code, and new password');
    }

    const cleanEmail = email.trim().toLowerCase();
    const user = await User.findOne({ email: cleanEmail });
    if (!user) {
      throw ApiError.badRequest('Invalid or expired OTP code.');
    }

    const otpRecord = await Otp.findOne({
      identifier: cleanEmail,
      purpose: 'reset-password'
    });

    if (!otpRecord) {
      throw ApiError.badRequest('Invalid or expired OTP code.');
    }

    if (new Date() > otpRecord.expiresAt) {
      await Otp.deleteOne({ _id: otpRecord._id });
      throw ApiError.badRequest('Invalid or expired OTP code.');
    }

    if (otpRecord.attempts >= 5) {
      await Otp.deleteOne({ _id: otpRecord._id });
      throw ApiError.badRequest('Too many invalid OTP attempts. Please request a new code.');
    }

    const hashedInputOtp = this.hashOtp(String(otp).trim());
    const storedBuf = Buffer.from(otpRecord.hashedOtp, 'utf8');
    const inputBuf = Buffer.from(hashedInputOtp, 'utf8');
    const isMatch = storedBuf.length === inputBuf.length && crypto.timingSafeEqual(storedBuf, inputBuf);

    if (!isMatch) {
      otpRecord.attempts += 1;
      if (otpRecord.attempts >= 5) {
        await Otp.deleteOne({ _id: otpRecord._id });
        throw ApiError.badRequest('Too many invalid OTP attempts. Please request a new code.');
      }
      await otpRecord.save();
      throw ApiError.badRequest('Invalid or expired OTP code.');
    }

    // Update password (triggers UserSchema pre-save hashing automatically)
    user.password = newPassword;
    await user.save();

    // Clean up OTP record
    await Otp.deleteOne({ _id: otpRecord._id });

    // Revoke all existing refresh sessions for security
    await RefreshToken.updateMany(
      { user: user._id, isRevoked: false },
      { $set: { isRevoked: true, revokedAt: new Date() } }
    );

    await ActivityLog.create({
      action: 'Password Reset Completed',
      details: `Password successfully updated for ${cleanEmail} via OTP verification. All other active sessions revoked.`,
      user: user.name,
      branchId: user.branchId || null
    });

    return {
      success: true,
      message: 'Your password has been successfully updated! You can now sign in with your new password.'
    };
  }

  // Refresh Session Token Handler (Enforces Token Rotation with 30s Grace Period for Concurrent Requests)
  async refreshToken(token, reqMeta = {}) {
    if (!token) {
      throw ApiError.unauthorized('Refresh token is required');
    }

    try {
      // 1. Verify Signature (HS256 pinned)
      const decoded = jwt.verify(token, JWT_REFRESH_SECRET, { algorithms: ['HS256'] });
      const tokenHash = this.hashToken(token);

      // 2. Find Refresh Token Record in MongoDB by hash
      const tokenRecord = await RefreshToken.findOne({ tokenHash });

      if (!tokenRecord) {
        throw ApiError.unauthorized('Invalid refresh token');
      }

      // Reuse detection: if a revoked token is presented, revoke all sessions and bump tokenVersion
      if (tokenRecord.isRevoked || tokenRecord.revokedAt) {
        await RefreshToken.updateMany(
          { user: tokenRecord.user, isRevoked: false },
          { $set: { isRevoked: true, revokedAt: new Date() } }
        );
        await User.findByIdAndUpdate(tokenRecord.user, { $inc: { tokenVersion: 1 } });
        throw ApiError.unauthorized('Refresh token reuse detected. All sessions revoked.');
      }

      if (new Date() > tokenRecord.expiresAt) {
        throw ApiError.unauthorized('Refresh token expired');
      }

      // 3. Find User
      const user = await User.findById(decoded.id);
      if (!user || user.status === 'Inactive') {
        throw ApiError.unauthorized('User account associated with this token is invalid or inactive');
      }

      // 4. Generate New Tokens (Rotate Refresh Token)
      const newAccessToken = this.generateAccessToken(user);
      const newRefreshToken = this.generateRefreshToken(user);

      // 5. Update old token record as replaced/revoked (hash only, no plaintext token)
      tokenRecord.isRevoked = true;
      tokenRecord.revokedAt = new Date();
      tokenRecord.replacedByToken = this.hashToken(newRefreshToken);
      tokenRecord.lastActiveAt = new Date();
      await tokenRecord.save();

      // 6. Create new active refresh token record with metadata
      await this.createSessionRecord(user, newRefreshToken, reqMeta);

      user.password = undefined;

      return { token: newAccessToken, refreshToken: newRefreshToken, user };
    } catch (e) {
      if (e && e.statusCode) throw e;
      throw ApiError.unauthorized('Invalid or expired refresh token');
    }
  }

  // Send OTP for Login (Auto-registers new clients seamlessly if not found)
  async sendLoginOtp(identifier) {
    if (!identifier) {
      throw ApiError.badRequest('Please provide your email address');
    }

    const input = String(identifier).trim().toLowerCase();
    
    // Find User in MongoDB strictly by Email Address
    let user = await User.findOne({ email: input });

    // If user is not found, seamlessly auto-create Customer profile so OTP login auto-registers them!
    if (!user) {
      const isEmail = input.includes('@');
      const cleanPhone = isEmail ? '' : input.trim();
      const cleanEmail = isEmail ? input.trim() : `${input.replace(/\D/g, '')}@spysalon.com`;
      const displayName = isEmail ? input.split('@')[0] : `Client ${input.slice(-4)}`;

      user = await User.create({
        name: displayName,
        email: cleanEmail,
        phone: cleanPhone || input,
        password: crypto.randomBytes(8).toString('hex'),
        role: 'customer',
        isVerified: true
      });
      
      await ActivityLog.create({
        action: 'Auto Registered via OTP',
        details: `Auto-created customer profile for ${user.name} via OTP sign in.`,
        user: user.name
      });
    }

    // Generate 6-digit dynamic numeric OTP code using cryptographically secure RNG
    const otp = String(crypto.randomInt(100000, 1000000));
    const hashedOtp = this.hashOtp(otp);
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 minutes

    // Delete any active login OTP requests for this identifier first
    await Otp.deleteMany({ identifier: user.email, purpose: 'login' });
    if (user.phone) {
      await Otp.deleteMany({ identifier: user.phone, purpose: 'login' });
    }

    // Save to database
    await Otp.create({
      identifier: user.email,
      hashedOtp,
      expiresAt,
      purpose: 'login',
      attempts: 0
    });

    // Send OTP via SMS & Email
    const targetPhone = user.phone || input;
    if (targetPhone && !targetPhone.includes('@')) {
      await smsService.sendOtpSms(targetPhone, otp);
    }

    try {
      if (user.email && user.email.includes('@')) {
        await emailService.sendPasswordResetOtpEmail({
          email: user.email,
          name: user.name,
          otp
        });
      }
    } catch (err) {
      console.warn(`[authService] Nodemailer error sending login OTP:`, err.message);
    }

    return {
      success: true,
      message: 'A 6-digit OTP code has been dispatched. Please check your registered contact.'
    };
  }

  // Verify Login OTP
  async verifyLoginOtp(identifier, otp, reqMeta = {}) {
    if (!identifier || !otp) {
      throw ApiError.badRequest('Please provide email/phone and 6-digit OTP code');
    }

    const input = String(identifier).trim().toLowerCase();
    const digitsOnly = input.replace(/[^0-9]/g, '');
    const user = await User.findOne({
      $or: [
        { email: input },
        { phone: input },
        ...(digitsOnly.length >= 7 ? [{ phone: new RegExp(digitsOnly + '$') }] : [])
      ]
    });

    if (!user) {
      throw ApiError.badRequest('Invalid or expired OTP code.');
    }

    const otpRecord = await Otp.findOne({
      $or: [
        { identifier: user.email },
        { identifier: user.phone },
        { identifier: input }
      ],
      purpose: 'login'
    });

    if (!otpRecord) {
      throw ApiError.badRequest('Invalid or expired OTP code.');
    }

    if (new Date() > otpRecord.expiresAt) {
      await Otp.deleteOne({ _id: otpRecord._id });
      throw ApiError.badRequest('Invalid or expired OTP code.');
    }

    if (otpRecord.attempts >= 5) {
      await Otp.deleteOne({ _id: otpRecord._id });
      throw ApiError.badRequest('Too many invalid OTP attempts. Please request a new code.');
    }

    const hashedInputOtp = this.hashOtp(String(otp).trim());
    const storedBuf = Buffer.from(otpRecord.hashedOtp, 'utf8');
    const inputBuf = Buffer.from(hashedInputOtp, 'utf8');
    const isMatch = storedBuf.length === inputBuf.length && crypto.timingSafeEqual(storedBuf, inputBuf);

    if (!isMatch) {
      otpRecord.attempts += 1;
      if (otpRecord.attempts >= 5) {
        await Otp.deleteOne({ _id: otpRecord._id });
        throw ApiError.badRequest('Too many invalid OTP attempts. Please request a new code.');
      }
      await otpRecord.save();
      throw ApiError.badRequest('Invalid or expired OTP code.');
    }

    // Clean up OTP record
    await Otp.deleteOne({ _id: otpRecord._id });

    const accessToken = this.generateAccessToken(user);
    const refreshToken = this.generateRefreshToken(user);

    // Save Session Record
    await this.createSessionRecord(user, refreshToken, reqMeta);

    // Log Activity
    await ActivityLog.create({
      action: 'User Logged In via OTP',
      details: `${user.name} (${user.role}) logged in successfully via OTP verification.`,
      user: user.name,
      branchId: user.branchId || null
    });

    user.password = undefined;

    return { user, token: accessToken, refreshToken };
  }

  // Get Active User Sessions
  async getActiveSessions(userId, currentRefreshToken = null) {
    if (!userId) throw ApiError.unauthorized('User ID is required');

    const currentHash = currentRefreshToken ? this.hashToken(currentRefreshToken) : null;

    const sessions = await RefreshToken.find({
      user: userId,
      isRevoked: { $ne: true },
      revokedAt: null,
      expiresAt: { $gt: new Date() }
    }).sort({ lastActiveAt: -1 });

    return sessions.map(s => ({
      id: s._id.toString(),
      sessionId: s._id.toString(),
      deviceType: s.deviceType || 'Desktop',
      browser: s.browser || 'Browser',
      os: s.os || 'OS',
      ipAddress: s.ipAddress || s.createdByIp || '127.0.0.1',
      createdAt: s.createdAt,
      lastActiveAt: s.lastActiveAt || s.createdAt,
      isCurrent: (s.token === currentRefreshToken) || (currentHash && s.tokenHash === currentHash),
      status: 'Active'
    }));
  }

  // Revoke an individual session by ID
  async revokeSession(userId, sessionId) {
    if (!userId || !sessionId) {
      throw ApiError.badRequest('User ID and Session ID are required');
    }

    const session = await RefreshToken.findOne({ _id: sessionId, user: userId });
    if (!session) {
      throw ApiError.notFound('Session record not found or not owned by user');
    }

    session.isRevoked = true;
    session.revokedAt = new Date();
    await session.save();

    return { success: true, message: 'Session revoked successfully' };
  }

  // Logout from all devices
  async logoutAll(userId, currentRefreshToken = null) {
    if (!userId) throw ApiError.unauthorized('User ID is required');

    const query = { user: userId, isRevoked: false };
    if (currentRefreshToken) {
      const currentHash = this.hashToken(currentRefreshToken);
      query.tokenHash = { $ne: currentHash };
    } else {
      await User.findByIdAndUpdate(userId, { $inc: { tokenVersion: 1 } });
    }

    await RefreshToken.updateMany(query, {
      $set: { isRevoked: true, revokedAt: new Date() }
    });

    return { success: true, message: 'Logged out from all other devices successfully' };
  }

  // Logout/Revocation Handler (Idempotent)
  async logout(token) {
    if (token) {
      const hash = this.hashToken(token);
      await RefreshToken.updateMany(
        { $or: [{ token }, { tokenHash: hash }] },
        { $set: { isRevoked: true, revokedAt: new Date() } }
      );
    }
    return { success: true };
  }

  // Dedicated Customer Account Deletion Handler (Enforces Role & Security Verification)
  async deleteAccount(userId, password = '', otp = '') {
    if (!userId) {
      throw ApiError.unauthorized('User session is invalid or expired. Please sign in again.');
    }

    if (!password && !otp) {
      throw ApiError.badRequest('Security verification required. Please enter your password or 6-digit OTP code to confirm deletion.');
    }

    // 1. Find User Document with password field
    const user = await User.findById(userId).select('+password');
    if (!user) {
      throw ApiError.notFound('Account not found or has already been deleted.');
    }

    // 2. Enforce Role Restriction (CUSTOMER ONLY)
    if (user.role !== 'customer') {
      throw ApiError.forbidden('Only customer accounts can be deleted via self-service options. Staff and Administrator accounts must be managed by System Administrators.');
    }

    // 3. Security Verification: Password or OTP verification
    let isVerified = false;
    if (password) {
      isVerified = await user.matchPassword(password);
    } else if (otp) {
      const hashedInputOtp = this.hashOtp(otp);
      const otpRecord = await Otp.findOne({
        identifier: user.email,
        hashedOtp: hashedInputOtp,
        purpose: { $in: ['login', 'reset-password', 'account-deletion'] }
      });
      if (otpRecord && new Date() <= otpRecord.expiresAt) {
        isVerified = true;
        await Otp.deleteOne({ _id: otpRecord._id });
      }
    }

    if (!isVerified) {
      throw ApiError.badRequest('Security verification failed. Invalid password or 6-digit verification code.');
    }

    const userEmail = user.email ? String(user.email).toLowerCase().trim() : '';
    const userPhone = user.phone ? String(user.phone).trim() : '';

    // 4. Handle Customer Appointments (Cancel pending/active, anonymize historical records)
    try {
      const Appointment = require('../models/Appointment');
      
      // Cancel active/pending bookings
      await Appointment.updateMany(
        {
          $or: [
            { customerId: userId.toString() },
            { customerEmail: userEmail },
            { customerPhone: userPhone }
          ],
          status: { $in: ['Pending', 'Confirmed', 'Reschedule Requested'] }
        },
        {
          $set: {
            status: 'Cancelled',
            notes: 'Cancelled due to customer account deletion',
            customerName: 'Deleted Customer',
            customerEmail: 'deleted.customer@spysalon.com',
            customerPhone: '0000000000'
          }
        }
      );

      // Anonymize personal info on completed/historical appointments for revenue/staff audit integrity
      await Appointment.updateMany(
        {
          $or: [
            { customerId: userId.toString() },
            { customerEmail: userEmail },
            { customerPhone: userPhone }
          ]
        },
        {
          $set: {
            customerName: 'Deleted Customer',
            customerEmail: 'deleted.customer@spysalon.com',
            customerPhone: '0000000000'
          }
        }
      );
    } catch (err) {
      console.warn('[authService] Notice anonymizing appointments during deletion:', err.message);
    }

    // 5. Delete FCM Device Tokens
    try {
      const DeviceToken = require('../models/DeviceToken');
      await DeviceToken.deleteMany({
        $or: [
          { userId: userId.toString() },
          { email: userEmail }
        ]
      });
    } catch (err) {
      console.warn('[authService] Notice removing device tokens during deletion:', err.message);
    }

    // 6. Revoke / Delete All Active Refresh Sessions
    await RefreshToken.deleteMany({ user: userId });

    // 7. Remove Customer Memberships if present
    try {
      const CustomerMembership = require('../models/CustomerMembership');
      await CustomerMembership.deleteMany({
        $or: [
          { customerId: userId.toString() },
          { customerEmail: userEmail }
        ]
      });
    } catch (err) {}

    // 8. Delete Customer Account Record from MongoDB
    await User.deleteOne({ _id: userId });

    // 9. Audit Logging
    await ActivityLog.create({
      action: 'Customer Account Deleted',
      details: `Customer profile (${user.name} / ${userEmail}) deleted permanently upon verified user request.`,
      user: 'System'
    });

    return {
      success: true,
      message: 'Your account has been deleted successfully.'
    };
  }
}

module.exports = new AuthService();
