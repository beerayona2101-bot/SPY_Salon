/**
 * User Controller for SPY Salon Enterprise REST API & Realtime Sync
 */
const mongoose = require('mongoose');
const Appointment = require('../models/Appointment');
const CustomerMembership = require('../models/CustomerMembership');
const Notification = require('../models/Notification');
const User = require('../models/User');
const ActivityLog = require('../models/ActivityLog');
const ApiResponse = require('../utils/apiResponse');
const ApiError = require('../utils/apiError');
const { broadcastEvent } = require('../utils/socket');

const buildUserIdentityConditions = (user) => {
  const userConditions = [];
  if (user?._id) {
    userConditions.push({ customerId: user._id.toString() });
  }
  if (user?.email) {
    const cleanEmail = String(user.email).toLowerCase().trim();
    if (cleanEmail.length > 0) {
      userConditions.push({ customerEmail: new RegExp(`^${cleanEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') });
    }
  }
  if (user?.phone) {
    const cleanPhone = String(user.phone).trim();
    if (cleanPhone.length > 0) {
      const digits = cleanPhone.replace(/\D/g, '');
      if (digits.length >= 7) {
        userConditions.push({ customerPhone: new RegExp(digits.slice(-10) + '$', 'i') });
      } else {
        userConditions.push({ customerPhone: new RegExp(`^${cleanPhone.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') });
      }
    }
  }
  return userConditions;
};

exports.getUserHistory = async (req, res, next) => {
  try {
    if (!req.user) {
      throw ApiError.unauthorized('Authentication required to access customer history.');
    }
    if (req.user.role === 'admin' || req.user.role === 'employee') {
      throw ApiError.forbidden(`Role '${req.user.role}' is not authorized to access customer history.`);
    }

    const userConditions = buildUserIdentityConditions(req.user);

    if (userConditions.length === 0) {
      return ApiResponse.success(res, [], 'Customer history retrieved');
    }

    const historyItems = await Appointment.find({
      $or: userConditions
    }).sort({ createdAt: -1 });

    return ApiResponse.success(res, historyItems, 'Customer history retrieved successfully');
  } catch (error) {
    next(error);
  }
};

exports.getUserAppointments = async (req, res, next) => {
  try {
    if (!req.user) {
      throw ApiError.unauthorized('Authentication required to access appointments.');
    }

    const userConditions = buildUserIdentityConditions(req.user);

    if (userConditions.length === 0) {
      return ApiResponse.success(res, [], 'User appointments retrieved');
    }

    const appointments = await Appointment.find({
      $or: userConditions
    }).sort({ createdAt: -1 });

    const adminService = require('../services/adminService');
    const sanitized = await adminService.sanitizeAppointmentsList(appointments);

    return ApiResponse.success(res, sanitized, 'User appointments retrieved');
  } catch (error) {
    next(error);
  }
};

const parseAppointmentStartMs = (dateStr, timeStr) => {
  if (!dateStr) return null;
  const cleanDate = String(dateStr).trim();
  const cleanTime = String(timeStr || '09:00 AM').trim().toUpperCase();
  const match = cleanTime.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/);
  if (!match) return null;
  let hours = parseInt(match[1], 10);
  const minutes = parseInt(match[2], 10);
  const meridiem = match[3];
  if (meridiem === 'PM' && hours !== 12) hours += 12;
  if (meridiem === 'AM' && hours === 12) hours = 0;
  const iso = `${cleanDate}T${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:00+05:30`;
  const parsed = Date.parse(iso);
  return Number.isNaN(parsed) ? null : parsed;
};

const assertCustomerChangeWindow = (appointment, user) => {
  if (!user || user.role === 'admin') return;
  const cutoffHours = Number(process.env.BOOKING_CHANGE_CUTOFF_HOURS ?? 2);
  if (!(cutoffHours > 0)) return;
  const startMs = parseAppointmentStartMs(appointment.appointmentDate, appointment.appointmentTime);
  if (startMs !== null && (startMs - Date.now()) < cutoffHours * 3600 * 1000) {
    throw ApiError.badRequest(`Bookings can only be cancelled or rescheduled at least ${cutoffHours} hours before the scheduled start time.`);
  }
};

exports.requestReschedule = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { newDate, newTime, reason } = req.body;
    const userId = req.user._id.toString();

    const query = mongoose.Types.ObjectId.isValid(id) ? { _id: id } : { bookingId: id };
    const appointment = await Appointment.findOne(query);
    if (!appointment) throw ApiError.notFound('Appointment not found');

    // Robust Ownership Authorization check
    const userEmail = (req.user.email || '').toLowerCase().trim();
    const userPhone = (req.user.phone || '').trim().replace(/\D/g, '');
    const appCustEmail = (appointment.customerEmail || '').toLowerCase().trim();
    const appCustPhone = (appointment.customerPhone || '').trim().replace(/\D/g, '');

    const isOwner = (appointment.customerId && appointment.customerId === userId) ||
                    (userEmail && appCustEmail && userEmail === appCustEmail) ||
                    (userPhone.length >= 7 && appCustPhone.length >= 7 && (userPhone.endsWith(appCustPhone.slice(-10)) || appCustPhone.endsWith(userPhone.slice(-10))));

    if (!isOwner && req.user.role !== 'admin') {
      throw ApiError.notFound('Appointment not found');
    }

    assertCustomerChangeWindow(appointment, req.user);

    // Eligibility check
    const currentStatus = appointment.status || 'Pending';
    if (['Completed', 'Cancelled'].includes(currentStatus)) {
      throw ApiError.badRequest(`Cannot request reschedule for appointment with status '${currentStatus}'.`);
    }

    const { getKolkataCurrentDateStr } = require('../utils/timezoneHelper');
    const { checkSlotConflict } = require('../utils/appointmentHelper');
    const todayKolkata = getKolkataCurrentDateStr();

    let targetDate = newDate;
    if (!targetDate || targetDate < todayKolkata) {
      targetDate = todayKolkata;
    }

    const targetTime = newTime || appointment.appointmentTime || '11:30 AM';
    const totalDuration = appointment.totalDuration || 30;

    // Check conflict for target slot if specialist is specified
    const conflict = await checkSlotConflict({
      appointmentDate: targetDate,
      appointmentTime: targetTime,
      durationMinutes: totalDuration,
      specialistName: appointment.specialistName,
      excludeAppointmentId: appointment._id
    });

    if (conflict.hasConflict) {
      throw ApiError.badRequest(conflict.reason || 'Requested date and time slot is not available.');
    }

    appointment.rescheduleRequested = true;
    appointment.rescheduleData = {
      requestedDate: targetDate,
      requestedTime: targetTime,
      reason: reason || 'Customer requested date/time change',
      requestedAt: new Date().toISOString()
    };
    appointment.status = 'Reschedule Requested';
    appointment.statusHistory.push({
      fromStatus: currentStatus,
      toStatus: 'Reschedule Requested',
      updatedBy: req.user.name || appointment.customerName,
      updatedRole: req.user.role || 'customer',
      timestamp: new Date(),
      note: `Customer requested reschedule to ${targetDate} at ${targetTime}`
    });
    await appointment.save();

    // Create Admin In-app Alert Notification
    const notificationController = require('./notificationController');
    await notificationController.dispatchNotification(req.app, {
      role: 'admin',
      title: 'Reschedule Requested 📅',
      message: `Client ${appointment.customerName} requested to reschedule #${appointment.bookingId} to ${targetDate} at ${targetTime}.`,
      type: 'booking',
      bookingId: appointment.bookingId,
      appointmentId: appointment._id.toString()
    });

    // Audit Log Entry
    await ActivityLog.create({
      action: 'Reschedule Requested',
      details: `${appointment.customerName} requested reschedule for #${appointment.bookingId} to ${targetDate} at ${targetTime}.`,
      user: appointment.customerName,
      branchId: appointment.branchId
    });

    broadcastEvent('appointment:rescheduled', appointment);
    broadcastEvent('appointment:updated', { appointment });
    return ApiResponse.success(res, appointment, 'Reschedule request submitted successfully!');
  } catch (error) {
    next(error);
  }
};

exports.cancelAppointment = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { reason } = req.body;
    const userId = req.user._id.toString();

    const query = mongoose.Types.ObjectId.isValid(id) ? { _id: id } : { bookingId: id };
    const appointment = await Appointment.findOne(query);
    if (!appointment) throw ApiError.notFound('Appointment not found');

    // Robust Ownership Authorization check
    const userEmail = (req.user.email || '').toLowerCase().trim();
    const userPhone = (req.user.phone || '').trim().replace(/\D/g, '');
    const appCustEmail = (appointment.customerEmail || '').toLowerCase().trim();
    const appCustPhone = (appointment.customerPhone || '').trim().replace(/\D/g, '');

    const isOwner = (appointment.customerId && appointment.customerId === userId) ||
                    (userEmail && appCustEmail && userEmail === appCustEmail) ||
                    (userPhone.length >= 7 && appCustPhone.length >= 7 && (userPhone.endsWith(appCustPhone.slice(-10)) || appCustPhone.endsWith(userPhone.slice(-10))));

    if (!isOwner && req.user.role !== 'admin') {
      throw ApiError.notFound('Appointment not found');
    }

    assertCustomerChangeWindow(appointment, req.user);

    const currentStatus = appointment.status || 'Pending';
    if (['Completed', 'Cancelled', 'No Show'].includes(currentStatus)) {
      throw ApiError.badRequest(`Cannot cancel appointment that is already ${currentStatus}.`);
    }

    appointment.status = 'Cancelled';
    appointment.slotKeys = [];
    appointment.cancellationReason = reason || 'Cancelled by customer';
    appointment.statusHistory.push({
      fromStatus: currentStatus,
      toStatus: 'Cancelled',
      updatedBy: req.user.name || appointment.customerName,
      updatedRole: req.user.role || 'customer',
      timestamp: new Date(),
      note: reason || 'Cancelled by customer'
    });
    await appointment.save();

    // Notify admins
    const notificationController = require('./notificationController');
    await notificationController.dispatchNotification(req.app, {
      role: 'admin',
      title: 'Appointment Cancelled 🔴',
      message: `Booking #${appointment.bookingId} (${appointment.service}) was cancelled by client.`,
      type: 'booking',
      bookingId: appointment.bookingId,
      appointmentId: appointment._id.toString()
    });

    // Audit log
    await ActivityLog.create({
      action: 'Appointment Cancelled',
      details: `Booking #${appointment.bookingId} cancelled. Reason: ${appointment.cancellationReason}`,
      user: appointment.customerName,
      branchId: appointment.branchId
    });

    broadcastEvent('appointment:cancelled', appointment);
    broadcastEvent('appointment:updated', { appointment });

    return ApiResponse.success(res, appointment, 'Appointment cancelled successfully');
  } catch (error) {
    next(error);
  }
};

exports.getUserMembership = async (req, res, next) => {
  try {
    const email = req.user.email;
    const membership = await CustomerMembership.findOne({ customerEmail: email, status: 'Active' });

    const membershipData = {
      hasActiveMembership: !!membership,
      membership: membership || null,
      offers: [
        { id: 'o1', title: 'WELCOME LUXURY 20', code: 'SPYFIRST20', discountPercentage: 20, description: 'Get flat 20% off on your first salon service booking.', validUntil: '2026-12-31' },
        { id: 'o2', title: 'GOLD FACIAL SPECIAL', code: 'GOLDFACIAL', discountPercentage: 25, description: 'Save 25% on all 24K Gold & Diamond Skin Care treatments.', validUntil: '2026-12-31' },
        { id: 'o3', title: 'SPA WEEKEND RELAX', code: 'SPAWEEKEND', discountPercentage: 15, description: 'Special 15% discount on Aromatherapy & Deep Tissue Massage packages.', validUntil: '2026-12-31' }
      ]
    };
    return ApiResponse.success(res, membershipData, 'User membership offers retrieved');
  } catch (error) {
    next(error);
  }
};

exports.getUserNotifications = async (req, res, next) => {
  try {
    const userId = req.user._id.toString();
    const email = req.user.email ? req.user.email.toLowerCase().trim() : '';

    // Query notifications meant for this customer
    let list = await Notification.find({
      $or: [
        { userId: userId },
        { email: email },
        { recipientUserId: userId }
      ]
    }).sort({ createdAt: -1 });

    // Welcome Notification: Created automatically if empty
    if (list.length === 0) {
      const welcome = await Notification.create({
        role: 'user',
        userId: userId,
        email: email,
        title: 'Welcome to SPY Salon 🌸',
        message: 'Book hair & skin appointments online with instant specialist selection.',
        type: 'system'
      });
      list = [welcome];
    }

    return ApiResponse.success(res, list, 'User notifications retrieved');
  } catch (error) {
    next(error);
  }
};

exports.markNotificationRead = async (req, res, next) => {
  try {
    const { notificationId } = req.body;
    const userId = req.user._id.toString();

    const query = { $or: [{ userId }, { recipientUserId: userId }] };
    if (notificationId) query._id = notificationId;

    await Notification.updateMany(query, { isRead: true, read: true });

    broadcastEvent('notification:read', { notificationId, userId });
    return ApiResponse.success(res, null, 'Notification marked as read');
  } catch (error) {
    next(error);
  }
};

exports.clearUserNotifications = async (req, res, next) => {
  try {
    const userId = req.user._id.toString();
    await Notification.deleteMany({ $or: [{ userId }, { recipientUserId: userId }] });

    broadcastEvent('notification:cleared', { userId });
    return ApiResponse.success(res, null, 'All notifications cleared.');
  } catch (error) {
    next(error);
  }
};
