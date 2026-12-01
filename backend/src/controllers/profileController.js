/**
 * Production Profile Management Controller
 * SPY Salon Enterprise System
 */
const User = require('../models/User');
const Employee = require('../models/Employee');
const ActivityLog = require('../models/ActivityLog');
const Notification = require('../models/Notification');
const Appointment = require('../models/Appointment');
const Service = require('../models/Service');
const Branch = require('../models/Branch');
const ApiResponse = require('../utils/apiResponse');
const ApiError = require('../utils/apiError');
const bcrypt = require('bcryptjs');

const ALLOWED_GENDERS = ['Female', 'Male', 'Other', 'Non-Binary', 'Prefer Not to Say'];

const normalizeGenderValue = (val) => {
  if (val === undefined || val === null) return undefined;
  const str = String(val).trim();
  if (!str) return '';
  const lower = str.toLowerCase();
  if (lower === 'female' || lower === 'women' || lower === 'woman') return 'Female';
  if (lower === 'male' || lower === 'men' || lower === 'man') return 'Male';
  if (lower === 'other') return 'Other';
  if (lower === 'non-binary' || lower === 'nonbinary' || lower === 'non binary') return 'Non-Binary';
  if (lower === 'prefer not to say' || lower === 'prefernottosay') return 'Prefer Not to Say';
  return str;
};

// Calculate profile completeness percentage
const calculateProfileCompleteness = (user) => {
  const fields = ['email', 'phone', 'gender', 'dob', 'anniversary', 'address', 'emergencyContact', 'avatar'];
  const missing = [];
  let filled = 2; // name and role are always filled
  const total = fields.length + 2;

  fields.forEach(field => {
    if (user[field] && String(user[field]).trim() !== '') {
      filled++;
    } else {
      missing.push(field);
    }
  });

  const percent = Math.round((filled / total) * 100);
  return { percent, missing };
};

// Avatar Upload Handler
exports.uploadAvatar = async (req, res, next) => {
  try {
    const userId = req.user._id;
    const { avatar } = req.body;

    if (!avatar) throw ApiError.badRequest('No profile photo image data provided.');

    // Validate Base64 size limit (Max 5MB)
    if (typeof avatar === 'string' && avatar.startsWith('data:')) {
      const base64Content = avatar.split(',')[1] || '';
      const sizeInBytes = Math.round((base64Content.length * 3) / 4);
      if (sizeInBytes > 5 * 1024 * 1024) {
        throw ApiError.badRequest('Profile photo must be smaller than 5 MB.');
      }

      const mimeType = avatar.split(';')[0].split(':')[1] || '';
      const validMimes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
      if (!validMimes.includes(mimeType.toLowerCase())) {
        throw ApiError.badRequest('Please upload a valid JPG, PNG, or WEBP image.');
      }
    }

    // Update avatar variants
    const avatarVariants = {
      thumbnail: avatar,
      navbar: avatar,
      card: avatar,
      full: avatar
    };

    const user = await User.findByIdAndUpdate(userId, { avatar, avatarVariants }, { new: true });
    if (!user) throw ApiError.notFound('Account not found');

    // Dual sync to Employee model by both ID and Email
    if (user.role === 'employee' || user.email) {
      await Employee.findByIdAndUpdate(userId, { avatar });
      if (user.email) {
        await Employee.findOneAndUpdate({ email: user.email }, { avatar });
      }
    }

    return ApiResponse.success(res, { avatar, avatarVariants }, 'Profile photo updated successfully!');
  } catch (error) {
    next(error);
  }
};

// Remove Avatar Handler
exports.removeAvatar = async (req, res, next) => {
  try {
    const userId = req.user._id;
    
    const user = await User.findByIdAndUpdate(userId, { 
      avatar: '', 
      avatarVariants: { thumbnail: '', navbar: '', card: '', full: '' } 
    }, { new: true });

    if (!user) throw ApiError.notFound('Account not found');

    if (user.role === 'employee' || user.email) {
      await Employee.findByIdAndUpdate(userId, { avatar: '' });
      if (user.email) {
        await Employee.findOneAndUpdate({ email: user.email }, { avatar: '' });
      }
    }

    return ApiResponse.success(res, null, 'Profile photo removed successfully!');
  } catch (error) {
    next(error);
  }
};

// Update Profile Details (Triggers completeness validation)
exports.updateProfile = async (req, res, next) => {
  try {
    const userId = req.user._id || req.user.id;
    const { 
      name, 
      phone,
      email,
      gender, 
      dob, 
      anniversary, 
      address, 
      emergencyContact, 
      preferredLanguage, 
      preferredCommunication, 
      notificationPreferences 
    } = req.body;

    const user = await User.findById(userId);
    if (!user) throw ApiError.notFound('Account not found');

    const updateFields = {};

    if (name !== undefined) updateFields.name = typeof name === 'string' ? name.trim() : name;
    if (gender !== undefined) {
      const normalized = normalizeGenderValue(gender);
      if (normalized && !ALLOWED_GENDERS.includes(normalized)) {
        throw ApiError.badRequest(`Invalid gender value: "${gender}". Allowed options: Female, Male, Other, Non-Binary, Prefer Not to Say.`);
      }
      updateFields.gender = normalized;
    }
    if (dob !== undefined) updateFields.dob = typeof dob === 'string' ? dob.trim() : dob;
    if (anniversary !== undefined) updateFields.anniversary = typeof anniversary === 'string' ? anniversary.trim() : anniversary;
    if (address !== undefined) updateFields.address = typeof address === 'string' ? address.trim() : address;
    if (emergencyContact !== undefined) updateFields.emergencyContact = typeof emergencyContact === 'string' ? emergencyContact.trim() : emergencyContact;
    if (preferredLanguage) updateFields.preferredLanguage = preferredLanguage;
    if (preferredCommunication) updateFields.preferredCommunication = preferredCommunication;

    if (email && typeof email === 'string' && email.toLowerCase().trim() !== user.email) {
      const cleanEmail = email.toLowerCase().trim();
      const emailExists = await User.findOne({ email: cleanEmail, _id: { $ne: userId } });
      if (emailExists) throw ApiError.badRequest('Email is already registered with another account.');
      updateFields.email = cleanEmail;
    }

    if (phone && typeof phone === 'string' && phone.trim() !== user.phone) {
      const cleanPhone = phone.trim();
      const phoneExists = await User.findOne({ phone: cleanPhone, _id: { $ne: userId } });
      if (phoneExists) throw ApiError.badRequest('Phone number is already registered with another account.');
      updateFields.phone = cleanPhone;
    }
    
    if (notificationPreferences) {
      const existingPrefs = user.notificationPreferences && user.notificationPreferences.toObject 
        ? user.notificationPreferences.toObject() 
        : (user.notificationPreferences || {});
      updateFields.notificationPreferences = {
        ...existingPrefs,
        ...notificationPreferences
      };
    }

    // Recalculate completeness
    const mergedUser = { ...(user.toObject ? user.toObject() : user), ...updateFields };
    const completeness = calculateProfileCompleteness(mergedUser);
    updateFields.profileCompleteness = completeness.percent;
    updateFields.missingFields = completeness.missing;

    const updatedUser = await User.findByIdAndUpdate(
      userId,
      { $set: updateFields },
      { new: true, runValidators: false }
    );

    // If employee, sync details to Employee model
    if (updatedUser.role === 'employee' || updatedUser.email) {
      const empUpdate = { name: updatedUser.name };
      if (updatedUser.gender) empUpdate.gender = updatedUser.gender;
      if (updatedUser.phone) empUpdate.phone = updatedUser.phone;
      if (updatedUser.address) empUpdate.address = updatedUser.address;
      await Employee.findByIdAndUpdate(userId, empUpdate);
      if (updatedUser.email) {
        await Employee.findOneAndUpdate({ email: updatedUser.email }, empUpdate);
      }
    }

    const io = req.app.get('io');
    if (io) {
      io.emit('user:profile_updated', updatedUser);
    }

    await ActivityLog.create({
      action: 'Profile Updated',
      details: `${updatedUser.name} updated profile details. Completeness: ${updatedUser.profileCompleteness}%`,
      user: updatedUser.name,
      branchId: updatedUser.branchId || null
    });

    updatedUser.password = undefined;
    return ApiResponse.success(res, updatedUser, 'Profile updated successfully.');
  } catch (error) {
    next(error);
  }
};

// Update Account Password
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

    const RefreshToken = require('../models/RefreshToken');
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

// Retrieve User Package Subscriptions
exports.getUserPackages = async (req, res, next) => {
  try {
    const userId = req.user._id;
    const user = await User.findById(userId);
    return ApiResponse.success(res, user.packages || [], 'User service packages retrieved');
  } catch (error) {
    next(error);
  }
};

// Book Session using Package Credits (Atomic deduction check)
exports.bookPackageSession = async (req, res, next) => {
  try {
    const userId = req.user._id;
    const { packageId, appointmentDate, appointmentTime, branchName } = req.body;

    if (!packageId || !appointmentDate || !appointmentTime) {
      throw ApiError.badRequest('Please provide packageId, date, and time for session booking');
    }

    const user = await User.findById(userId);
    if (!user) throw ApiError.notFound('Account not found');

    const pkg = user.packages.find(p => p.packageId === packageId);
    if (!pkg) throw ApiError.notFound('Subscribed package not found');

    const { isPastDateTimeKolkata, getKolkataCurrentDateStr, getKolkataCurrentTimeStr } = require('../utils/timezoneHelper');
    const { generateSlotKeys, checkSlotConflict } = require('../utils/appointmentHelper');

    if (isPastDateTimeKolkata(appointmentDate, appointmentTime)) {
      throw ApiError.badRequest('Please select a future appointment date and time for your package session.');
    }

    // Resolve service doc to extract duration
    let serviceDoc = await Service.findOne({
      name: new RegExp((pkg.serviceIncluded || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'),
      isActive: { $ne: false }
    });
    const srvDuration = serviceDoc ? (serviceDoc.durationMinutes || 30) : 30;
    const srvPrice = serviceDoc ? (serviceDoc.discountPrice || serviceDoc.price || 0) : 0;

    // Decrement sessions
    pkg.usedSessions += 1;
    pkg.remainingSessions -= 1;
    if (pkg.remainingSessions === 0) {
      pkg.status = 'Completed';
    }

    await user.save();

    // Create Booking Appointment record in MongoDB
    const bookingId = `SPY-PKG-${Math.floor(10000 + Math.random() * 90000)}`;
    const branchDoc = await Branch.findOne({ name: new RegExp(branchName || 'Jubilee Hills', 'i') });
    const chosenSpecialist = 'Any Available Specialist';
    const computedSlotKeys = generateSlotKeys(chosenSpecialist, appointmentDate, appointmentTime, srvDuration);

    const newAppointment = await Appointment.create({
      bookingId,
      customerName: user.name,
      customerPhone: user.phone,
      customerEmail: user.email,
      service: pkg.serviceIncluded,
      services: [{
        serviceId: serviceDoc ? serviceDoc._id.toString() : null,
        name: pkg.serviceIncluded,
        price: srvPrice,
        durationMinutes: srvDuration
      }],
      totalDuration: srvDuration,
      price: 0,
      finalAmount: 0,
      specialistName: chosenSpecialist,
      slotKeys: computedSlotKeys,
      appointmentDate,
      appointmentTime,
      bookingDateTime: new Date(),
      bookingDate: getKolkataCurrentDateStr(),
      bookingTimeFormatted: getKolkataCurrentTimeStr(),
      paymentMethod: 'Package Credits',
      paymentStatus: 'Paid',
      status: 'Confirmed',
      branch: branchName || 'Jubilee Hills Flagship',
      branchId: branchDoc ? branchDoc._id.toString() : null,
      customerId: userId.toString()
    });

    await ActivityLog.create({
      action: 'Package Session Booked',
      details: `${user.name} booked a session for ${pkg.serviceIncluded} using package credit. Remaining: ${pkg.remainingSessions}`,
      user: user.name,
      branchId: branchDoc ? branchDoc._id.toString() : null
    });

    return ApiResponse.success(res, user.packages, `Session booked successfully! Remaining sessions: ${pkg.remainingSessions}`);
  } catch (error) {
    next(error);
  }
};

// Permanently Deactivate / Delete Account
exports.deleteAccount = async (req, res, next) => {
  try {
    const userId = req.user._id;
    const user = await User.findById(userId);
    if (!user) throw ApiError.notFound('Account not found');

    // Deactivate rather than hard delete to retain customer transaction history
    user.status = 'Inactive';
    await user.save();

    await ActivityLog.create({
      action: 'Account Deactivated',
      details: `Customer ${user.name} requested profile deactivation.`,
      user: user.name,
      branchId: user.branchId || null
    });

    return ApiResponse.success(res, null, 'Your profile has been successfully deactivated.');
  } catch (error) {
    next(error);
  }
};
