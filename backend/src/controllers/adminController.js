/**
 * Production-Level Admin Controller for SPY Salon Enterprise REST API
 * Consumes AdminService and returns standardized ApiResponse objects.
 */
const mongoose = require('mongoose');
const adminService = require('../services/adminService');
const ApiResponse = require('../utils/apiResponse');
const ApiError = require('../utils/apiError');
const User = require('../models/User');
const Employee = require('../models/Employee');
const Service = require('../models/Service');
const MembershipPlan = require('../models/MembershipPlan');
const Appointment = require('../models/Appointment');
const Leave = require('../models/Leave');
const Attendance = require('../models/Attendance');
const Review = require('../models/Review');
const Payroll = require('../models/Payroll');
const Transaction = require('../models/Transaction');
const Notification = require('../models/Notification');
const Enquiry = require('../models/Enquiry');
const LandingSettings = require('../models/LandingSettings');
const ActivityLog = require('../models/ActivityLog');
const Offer = require('../models/Offer');
const { sendEnquiryResolutionEmail } = require('../services/emailService');
const { broadcastEvent } = require('../utils/socket');

const DEFAULT_GALLERY_ITEMS = [
  { id: '1', title: 'Balayage Blonde Transformation', category: 'Hair', url: '' },
  { id: '2', title: '24K Gold Ritual Treatment', category: 'Facials', url: '' },
  { id: '3', title: 'Royal HD Bridal Glam', category: 'Bridal', url: '' },
  { id: '4', title: 'Jubilee Hills VIP Suite', category: 'Interiors', url: '' },
  { id: '5', title: 'Keratin Gloss Finish', category: 'Hair', url: '' },
  { id: '6', title: 'Aroma Hydro Therapy', category: 'Facials', url: '' }
];

const DEFAULT_FAQ_ITEMS = [
  { id: '1', question: 'How do I book an online appointment at SPY Salon?', answer: 'You can book in under 30 seconds using our online booking wizard on this website. Simply pick your outlet, select your treatment, date, and time slot.' },
  { id: '2', question: 'What safety and hygiene measures are followed?', answer: 'All our tools undergo hospital-grade UV sterilization after every client. We use single-use towels and disposable aprons.' },
  { id: '3', question: 'Can I reschedule or cancel my appointment?', answer: 'Yes, you can reschedule or cancel up to 2 hours prior to your slot duration by calling our hotline or via SMS link.' },
  { id: '4', question: 'Do you offer bridal and group booking packages?', answer: 'Absolutely! We offer customized pre-bridal care, HD makeup, and private spa lounge reservations for group celebrations.' }
];

const DEFAULT_WEBSITE_LINKS = [
  { id: '1', label: 'Popular Services', url: '/services', isExternal: false, isActive: true, category: 'Quick Link' },
  { id: '2', label: 'Pricing & Packages', url: '/pricing', isExternal: false, isActive: true, category: 'Quick Link' },
  { id: '3', label: 'Offers & Coupons', url: '/offers', isExternal: false, isActive: true, category: 'Quick Link' },
  { id: '4', label: 'Lookbook & Gallery', url: '/gallery', isExternal: false, isActive: true, category: 'Quick Link' },
  { id: '5', label: 'About Our Stylists', url: '/about', isExternal: false, isActive: true, category: 'Quick Link' },
  { id: '6', label: 'Frequently Asked Questions', url: '/faqs', isExternal: false, isActive: true, category: 'Quick Link' },
  { id: '7', label: 'VIP Membership', url: '/membership', isExternal: false, isActive: true, category: 'Quick Link' },
  { id: '8', label: 'Career Opportunities', url: '/careers', isExternal: false, isActive: true, category: 'Quick Link' },
  { id: '9', label: 'Privacy Policy', url: '/privacy', isExternal: false, isActive: true, category: 'Legal' },
  { id: '10', label: 'Terms & Conditions', url: '/terms', isExternal: false, isActive: true, category: 'Legal' }
];

exports.getAdminLandingSettings = async (req, res, next) => {
  try {
    let settings = await LandingSettings.findOne({ key: 'main_landing_settings' });
    if (!settings) {
      settings = await LandingSettings.create({ 
        key: 'main_landing_settings',
        heroTitle: 'Hairs make perfectly',
        heroSubtitle: 'Style come from the hair style',
        contactTitle: 'Contact Us & Outlets',
        contactDescription: 'Have questions about our luxury treatments or wish to book a private VIP session? Our team is available 7 days a week.',
        googleMapsUrl: 'https://maps.google.com/?q=SPY+Salon+Jubilee+Hills',
        galleryItems: DEFAULT_GALLERY_ITEMS,
        faqItems: DEFAULT_FAQ_ITEMS,
        websiteLinks: DEFAULT_WEBSITE_LINKS
      });
    } else {
      let updated = false;
      if (settings.heroTitle === 'SPY Salon | Luxury Beauty Studio & MedSpa' || settings.heroTitle === 'Unveil Your Radiant Beauty' || settings.heroTitle === 'Hairs make perfect') {
        settings.heroTitle = 'Hairs make perfectly';
        updated = true;
      }
      if (!settings.heroSubtitle) {
        settings.heroSubtitle = 'Style come from the hair style';
        updated = true;
      }
      if (!settings.contactTitle) {
        settings.contactTitle = 'Contact Us & Outlets';
        updated = true;
      }
      if (!settings.contactDescription) {
        settings.contactDescription = 'Have questions about our luxury treatments or wish to book a private VIP session? Our team is available 7 days a week.';
        updated = true;
      }
      if (!settings.googleMapsUrl) {
        settings.googleMapsUrl = 'https://maps.google.com/?q=SPY+Salon+Jubilee+Hills';
        updated = true;
      }
      if (settings.galleryItems === undefined) {
        settings.galleryItems = DEFAULT_GALLERY_ITEMS;
        updated = true;
      } else if (Array.isArray(settings.galleryItems)) {
        for (let i = 0; i < settings.galleryItems.length; i++) {
          if (settings.galleryItems[i].url && settings.galleryItems[i].url.includes('unsplash.com')) {
            settings.galleryItems[i].url = '';
            updated = true;
          }
        }
      }
      if (settings.faqItems === undefined) {
        settings.faqItems = DEFAULT_FAQ_ITEMS;
        updated = true;
      }
      if (settings.websiteLinks === undefined || !Array.isArray(settings.websiteLinks) || settings.websiteLinks.length === 0) {
        settings.websiteLinks = DEFAULT_WEBSITE_LINKS;
        updated = true;
      }
      if (updated) {
        await settings.save();
      }
    }
    return ApiResponse.success(res, settings, 'Landing settings retrieved');
  } catch (error) {
    next(error);
  }
};

const { clearAllCache } = require('../middlewares/cacheMiddleware');

exports.updateLandingSettings = async (req, res, next) => {
  try {
    let settings = await LandingSettings.findOneAndUpdate(
      { key: 'main_landing_settings' },
      { $set: req.body },
      { new: true, upsert: true }
    );

    // Invalidate response cache so public GET endpoints return updated data immediately
    clearAllCache();

    // Broadcast Socket.IO real-time event to all connected clients & browsers
    const io = req.app.get('io');
    if (io) {
      io.emit('landing_settings_updated', settings);
    }
    broadcastEvent('landing_settings_updated', settings);

    return ApiResponse.success(res, settings, 'Home Page & Website Settings saved successfully');
  } catch (error) {
    next(error);
  }
};

// Helper to filter query parameters by branch depending on user role
const applyBranchFilter = (req, queryObj = {}) => {
  const filter = { ...queryObj };
  if (req.user.role !== 'admin') {
    filter.branchId = req.user.branchId;
  }
  return filter;
};

// ================= ANALYTICS & REPORTS =================
exports.getAnalytics = async (req, res, next) => {
  try {
    const branchId = req.user.role === 'admin' ? req.query.branchId : req.user.branchId;
    const summary = await adminService.getAnalyticsSummary(branchId);
    return ApiResponse.success(res, summary, 'Analytics summary retrieved successfully');
  } catch (error) {
    next(error);
  }
};

exports.getActivityLogs = async (req, res, next) => {
  try {
    const filter = applyBranchFilter(req, req.query);
    const result = await adminService.getActivityLogs(filter);
    return ApiResponse.paginated(res, result.data, 1, result.data.length, result.total, 'Activity logs retrieved');
  } catch (error) {
    next(error);
  }
};

exports.createActivityLog = async (req, res, next) => {
  try {
    const branchId = req.user.role === 'admin' ? req.body.branchId : req.user.branchId;
    const { action, details, user } = req.body;
    const logItem = await adminService.createActivityLog({ action, details, user, branchId });
    return ApiResponse.created(res, logItem, 'Activity log created successfully');
  } catch (error) {
    next(error);
  }
};

exports.getNotifications = async (req, res, next) => {
  try {
    const branchId = req.user.role === 'admin' ? req.query.branchId : req.user.branchId;
    const notifications = await adminService.getNotifications(branchId);
    return ApiResponse.success(res, notifications, 'Notifications retrieved successfully');
  } catch (error) {
    next(error);
  }
};

exports.markNotificationRead = async (req, res, next) => {
  try {
    const { notificationId } = req.body;
    const branchId = req.user.role === 'admin' ? null : req.user.branchId;
    
    const query = { recipientRole: 'admin' };
    if (notificationId) query._id = notificationId;
    if (branchId) query.branchId = branchId;

    await Notification.updateMany(query, { read: true, readAt: new Date().toISOString() });

    broadcastEvent('notification:admin_read', { notificationId });
    return ApiResponse.success(res, null, 'Notifications marked as read');
  } catch (error) {
    next(error);
  }
};

exports.getAiPowerBiReport = async (req, res, next) => {
  try {
    const report = await adminService.getAiPowerBiReport();
    return ApiResponse.success(res, report, 'Executive report dataset generated');
  } catch (error) {
    next(error);
  }
};

// ================= EMPLOYEE MANAGEMENT =================
exports.getEmployees = async (req, res, next) => {
  try {
    const filter = applyBranchFilter(req, req.query);
    const result = await adminService.getEmployees(filter);
    return ApiResponse.paginated(res, result.data, result.page, result.limit, result.total, 'Employees list retrieved');
  } catch (error) {
    next(error);
  }
};

exports.getEmployeeById = async (req, res, next) => {
  try {
    const employee = await adminService.getEmployeeById(req.params.id);
    if (req.user.role !== 'admin' && String(employee.branchId) !== String(req.user.branchId)) {
      throw ApiError.notFound('Employee profile not found');
    }
    return ApiResponse.success(res, employee, 'Employee profile retrieved');
  } catch (error) {
    next(error);
  }
};

exports.createEmployee = async (req, res, next) => {
  try {
    const branchId = req.user.role === 'admin' ? req.body.branchId : req.user.branchId;
    const result = await adminService.createEmployee({ ...req.body, branchId });
    return res.status(201).json({
      success: true,
      statusCode: 201,
      message: 'Employee registered successfully',
      data: result.data,
      credentials: result.credentials
    });
  } catch (error) {
    next(error);
  }
};

exports.updateEmployee = async (req, res, next) => {
  try {
    const emp = await Employee.findById(req.params.id);
    if (!emp) throw ApiError.notFound('Employee profile not found');
    if (req.user.role !== 'admin' && String(emp.branchId) !== String(req.user.branchId)) {
      throw ApiError.notFound('Employee profile not found');
    }

    const updated = await adminService.updateEmployee(req.params.id, req.body);
    return ApiResponse.success(res, updated, 'Employee profile updated');
  } catch (error) {
    next(error);
  }
};

exports.deleteEmployee = async (req, res, next) => {
  try {
    const emp = await Employee.findById(req.params.id);
    if (!emp) throw ApiError.notFound('Employee profile not found');
    if (req.user.role !== 'admin' && String(emp.branchId) !== String(req.user.branchId)) {
      throw ApiError.notFound('Employee profile not found');
    }

    await adminService.deleteEmployee(req.params.id);
    return ApiResponse.success(res, null, 'Employee record deleted');
  } catch (error) {
    next(error);
  }
};

// ================= CUSTOMERS MANAGEMENT =================
exports.getCustomers = async (req, res, next) => {
  try {
    const result = await adminService.getCustomers(req.query);
    return ApiResponse.paginated(res, result.data, result.page, result.limit, result.total, 'Customer directory retrieved');
  } catch (error) {
    next(error);
  }
};

exports.createCustomer = async (req, res, next) => {
  try {
    const created = await adminService.createCustomer(req.body);
    return ApiResponse.created(res, created, 'Customer created successfully');
  } catch (error) {
    next(error);
  }
};

exports.updateCustomer = async (req, res, next) => {
  try {
    const updated = await adminService.updateCustomer(req.params.id, req.body);
    return ApiResponse.success(res, updated, 'Customer account updated');
  } catch (error) {
    next(error);
  }
};

exports.deleteCustomer = async (req, res, next) => {
  try {
    await adminService.deleteCustomer(req.params.id);
    return ApiResponse.success(res, null, 'Customer account deleted');
  } catch (error) {
    next(error);
  }
};

// ================= SERVICES PRICING MENU =================
exports.getAdminServices = async (req, res, next) => {
  try {
    const filter = applyBranchFilter(req, req.query);
    const result = await adminService.getServices(filter);
    return ApiResponse.success(res, result.data, 'Services menu retrieved');
  } catch (error) {
    next(error);
  }
};

exports.createService = async (req, res, next) => {
  try {
    const branchId = req.user.role === 'admin' ? req.body.branchId : req.user.branchId;
    const created = await adminService.createService({ ...req.body, branchId });
    return ApiResponse.created(res, created, 'New service added to pricing menu');
  } catch (error) {
    next(error);
  }
};

exports.updateService = async (req, res, next) => {
  try {
    const service = await Service.findById(req.params.id);
    if (!service) throw ApiError.notFound('Service not found');
    if (req.user.role !== 'admin' && String(service.branchId) !== String(req.user.branchId)) {
      throw ApiError.forbidden('Unauthorized access to this service.');
    }

    const updated = await adminService.updateService(req.params.id, req.body);
    return ApiResponse.success(res, updated, 'Service item updated');
  } catch (error) {
    next(error);
  }
};

exports.deleteService = async (req, res, next) => {
  try {
    const service = await Service.findById(req.params.id);
    if (!service) throw ApiError.notFound('Service not found');
    if (req.user.role !== 'admin' && String(service.branchId) !== String(req.user.branchId)) {
      throw ApiError.forbidden('Unauthorized access to this service.');
    }

    await adminService.deleteService(req.params.id);
    return ApiResponse.success(res, null, 'Service item removed from menu');
  } catch (error) {
    next(error);
  }
};

// ================= MEMBERSHIP PLANS CRUD =================
exports.getAdminMemberships = async (req, res, next) => {
  try {
    const result = await adminService.getMemberships();
    return ApiResponse.success(res, result.data, 'Membership packages retrieved');
  } catch (error) {
    next(error);
  }
};

exports.createMembership = async (req, res, next) => {
  try {
    const created = await adminService.createMembership(req.body);
    return ApiResponse.created(res, created, 'New membership package created');
  } catch (error) {
    next(error);
  }
};

exports.updateMembership = async (req, res, next) => {
  try {
    const updated = await adminService.updateMembership(req.params.id, req.body);
    return ApiResponse.success(res, updated, 'Membership package updated');
  } catch (error) {
    next(error);
  }
};

exports.deleteMembership = async (req, res, next) => {
  try {
    await adminService.deleteMembership(req.params.id);
    return ApiResponse.success(res, null, 'Membership package removed');
  } catch (error) {
    next(error);
  }
};

// ================= APPOINTMENTS DESK =================
exports.getAdminAppointments = async (req, res, next) => {
  try {
    const filter = applyBranchFilter(req, req.query);
    const result = await adminService.getAppointments(filter);
    return ApiResponse.paginated(res, result.data, result.page, result.limit, result.total, 'Appointments list retrieved');
  } catch (error) {
    next(error);
  }
};

exports.createAdminAppointment = async (req, res, next) => {
  try {
    const branchId = req.user.role === 'admin' ? req.body.branchId : req.user.branchId;
    const created = await adminService.createAppointment({ ...req.body, branchId });
    return ApiResponse.created(res, created, 'Appointment booked successfully');
  } catch (error) {
    next(error);
  }
};

exports.updateAppointmentStatus = async (req, res, next) => {
  try {
    const app = await Appointment.findById(req.params.id);
    if (!app) throw ApiError.notFound('Appointment not found');
    if (req.user.role !== 'admin' && String(app.branchId) !== String(req.user.branchId)) {
      throw ApiError.notFound('Appointment not found');
    }

    const { status, paymentStatus } = req.body;
    const updaterInfo = {
      name: req.user.name || 'Admin Executive Desk',
      role: req.user.role || 'admin'
    };

    const updated = await adminService.updateAppointmentStatus(
      req.params.id, 
      status || app.status, 
      paymentStatus || app.paymentStatus,
      updaterInfo
    );
    return ApiResponse.success(res, updated, 'Appointment status updated');
  } catch (error) {
    next(error);
  }
};

exports.respondReschedule = async (req, res, next) => {
  try {
    const app = await Appointment.findById(req.params.id);
    if (!app) throw ApiError.notFound('Appointment not found');
    if (req.user.role !== 'admin' && String(app.branchId) !== String(req.user.branchId)) {
      throw ApiError.notFound('Appointment not found');
    }

    const { action, rejectionReason, newDate, newTime } = req.body;
    const updated = await adminService.respondReschedule(
      req.params.id,
      action || 'Approve',
      rejectionReason,
      {
        name: req.user.name || 'Admin',
        role: req.user.role || 'admin',
        newDate,
        newTime
      }
    );
    return ApiResponse.success(res, updated, `Reschedule request ${action === 'Reject' ? 'rejected' : 'approved'}`);
  } catch (error) {
    next(error);
  }
};

exports.rescheduleAppointment = async (req, res, next) => {
  try {
    const app = await Appointment.findById(req.params.id);
    if (!app) throw ApiError.notFound('Appointment not found');
    if (req.user.role !== 'admin' && String(app.branchId) !== String(req.user.branchId)) {
      throw ApiError.forbidden('Unauthorized access to this appointment.');
    }

    const { newDate, newTime, reason } = req.body;
    const updated = await adminService.rescheduleAppointment(
      req.params.id,
      newDate,
      newTime,
      reason,
      { name: req.user.name || 'Admin', role: req.user.role || 'admin' }
    );
    return ApiResponse.success(res, updated, `Appointment rescheduled successfully to ${updated.appointmentDate} at ${updated.appointmentTime}`);
  } catch (error) {
    next(error);
  }
};

exports.deleteAppointment = async (req, res, next) => {
  try {
    const app = await Appointment.findById(req.params.id);
    if (!app) throw ApiError.notFound('Appointment not found');
    if (req.user.role !== 'admin' && String(app.branchId) !== String(req.user.branchId)) {
      throw ApiError.notFound('Appointment not found');
    }

    await adminService.deleteAppointment(req.params.id);
    return ApiResponse.success(res, null, 'Appointment cancelled and removed');
  } catch (error) {
    next(error);
  }
};

// ================= LEAVES & ATTENDANCE =================
exports.getLeaves = async (req, res, next) => {
  try {
    const branchId = req.user.role === 'admin' ? req.query.branchId : req.user.branchId;
    const filter = branchId ? { branchId } : {};
    const leaves = await Leave.find(filter).sort({ createdAt: -1 });
    return ApiResponse.success(res, leaves, 'Leave applications retrieved');
  } catch (error) {
    next(error);
  }
};

exports.getLeaveById = async (req, res, next) => {
  try {
    const leave = await Leave.findById(req.params.id);
    if (!leave) throw ApiError.notFound('Leave request not found');
    return ApiResponse.success(res, leave, 'Leave request details retrieved');
  } catch (error) {
    next(error);
  }
};

exports.createLeave = async (req, res, next) => {
  try {
    const branchId = req.user.role === 'admin' ? req.body.branchId : req.user.branchId;
    const newLeave = await Leave.create({
      employeeName: req.body.employeeName || 'Staff Member',
      employeeId: req.body.employeeId || req.user._id.toString(),
      employee: req.body.employeeId || req.user._id,
      startDate: req.body.startDate || new Date().toISOString().split('T')[0],
      endDate: req.body.endDate || new Date().toISOString().split('T')[0],
      reason: req.body.reason || 'Personal leave request',
      status: 'Pending',
      branchId
    });
    return ApiResponse.created(res, newLeave, 'Leave application submitted');
  } catch (error) {
    next(error);
  }
};

// Helper function for processing leave decision atomically
const processLeaveDecision = async (req, res, targetStatus, rejectionReasonInput) => {
  const { id } = req.params;
  const adminId = req.user._id.toString();
  const adminName = req.user.name || 'Admin Management';

  // Atomic state transition: status MUST be Pending
  const updatedLeave = await Leave.findOneAndUpdate(
    { _id: id, status: 'Pending' },
    {
      status: targetStatus,
      actionByAdminId: adminId,
      actionByAdminName: adminName,
      rejectionReason: targetStatus === 'Rejected' ? (rejectionReasonInput || 'Management rejected leave request') : null,
      actionTimestamp: new Date()
    },
    { new: true }
  );

  if (!updatedLeave) {
    const existingLeave = await Leave.findById(id);
    if (!existingLeave) {
      throw ApiError.notFound('Leave request not found');
    }
    throw ApiError.badRequest(`Leave request has already been processed (Current status: ${existingLeave.status}).`);
  }

  // Resolve original Admin leave notifications so decision actions do not repeat
  try {
    const Notification = require('../models/Notification');
    await Notification.updateMany(
      { leaveRequestId: updatedLeave._id.toString(), role: 'admin' },
      { 
        $set: { 
          isRead: true, 
          title: `Leave Request ${targetStatus} (${updatedLeave.employeeName})`,
          message: `Leave request from ${updatedLeave.startDate} to ${updatedLeave.endDate} for ${updatedLeave.employeeName} has been ${targetStatus.toLowerCase()}.`
        } 
      }
    );
  } catch (resolveErr) {
    console.warn('[AdminController] Leave notification resolution notice:', resolveErr.message);
  }

  // Target notification strictly to the original staff member
  try {
    const notificationController = require('./notificationController');
    const isApproved = targetStatus === 'Approved';
    const recipientStaffId = String(updatedLeave.employeeId || updatedLeave.employee);
    
    await notificationController.dispatchNotification(req.app, {
      userId: recipientStaffId,
      role: 'employee',
      title: isApproved ? 'Leave Request Approved' : 'Leave Request Rejected',
      message: isApproved
        ? `Your leave request from ${updatedLeave.startDate} to ${updatedLeave.endDate} has been approved by Admin.`
        : `Your leave request from ${updatedLeave.startDate} to ${updatedLeave.endDate} has been rejected by Admin.`,
      type: 'leave',
      priority: 'high',
      leaveRequestId: updatedLeave._id.toString(),
      link: '/employee?tab=calendar'
    });
  } catch (staffNotifErr) {
    console.error('[AdminController] Staff leave notification error:', staffNotifErr);
  }

  // Trigger appointment reschedule side-effects on approval
  if (targetStatus === 'Approved') {
    try {
      const affectedAppointments = await Appointment.find({
        specialistName: new RegExp(updatedLeave.employeeName.split(' ')[0], 'i'),
        appointmentDate: { $gte: updatedLeave.startDate, $lte: updatedLeave.endDate },
        status: { $nin: ['Cancelled'] }
      });

      for (const app of affectedAppointments) {
        app.status = 'Reschedule Requested';
        app.rescheduleRequested = true;
        app.rescheduleData = {
          requestedDate: app.appointmentDate,
          requestedTime: app.appointmentTime,
          reason: `Specialist ${updatedLeave.employeeName} approved leave on these dates.`,
          requestedAt: new Date().toISOString()
        };
        await app.save();

        const notificationController = require('./notificationController');
        await notificationController.dispatchNotification(req.app, {
          userId: app.customerId ? String(app.customerId) : null,
          role: 'user',
          title: 'Reschedule Needed 📅',
          message: `Your booking #${app.bookingId} for ${app.service} needs rescheduling as specialist is on leave.`,
          type: 'appointment',
          appointmentId: app._id.toString()
        });
      }
    } catch (sideErr) {
      console.warn('[AdminController] Affected appointments side-effect notice:', sideErr.message);
    }
  }

  await ActivityLog.create({
    action: `Leave Request ${targetStatus}`,
    details: `Admin ${adminName} marked leave request for ${updatedLeave.employeeName} (${updatedLeave.startDate} to ${updatedLeave.endDate}) as ${targetStatus}.`,
    user: adminName,
    branchId: req.user.branchId
  });

  broadcastEvent('leave:status_updated', updatedLeave);
  return ApiResponse.success(res, updatedLeave, `Leave request ${targetStatus.toLowerCase()} successfully`);
};

exports.approveLeave = async (req, res, next) => {
  try {
    return await processLeaveDecision(req, res, 'Approved');
  } catch (error) {
    next(error);
  }
};

exports.rejectLeave = async (req, res, next) => {
  try {
    const { rejectionReason } = req.body || {};
    return await processLeaveDecision(req, res, 'Rejected', rejectionReason);
  } catch (error) {
    next(error);
  }
};

exports.updateLeaveStatus = async (req, res, next) => {
  try {
    const targetStatus = req.body.status || 'Approved';
    if (targetStatus !== 'Approved' && targetStatus !== 'Rejected') {
      throw ApiError.badRequest('Invalid status. Must be Approved or Rejected.');
    }
    return await processLeaveDecision(req, res, targetStatus, req.body.rejectionReason);
  } catch (error) {
    next(error);
  }
};

exports.deleteLeave = async (req, res, next) => {
  try {
    const leave = await Leave.findById(req.params.id);
    if (!leave) throw ApiError.notFound('Leave request not found');

    if (req.user.role !== 'admin' && String(leave.branchId) !== String(req.user.branchId)) {
      throw ApiError.forbidden('Unauthorized deletion.');
    }

    await Leave.findByIdAndDelete(req.params.id);
    return ApiResponse.success(res, null, 'Leave record deleted');
  } catch (error) {
    next(error);
  }
};

exports.getAttendance = async (req, res, next) => {
  try {
    const branchId = req.user.role === 'admin' ? req.query.branchId : req.user.branchId;
    const { employeeId, date } = req.query;
    let filter = branchId ? { branchId } : {};

    if (date) filter.date = date;
    if (employeeId) {
      const { resolveEmployeeFilter } = require('../utils/attendanceCalculator');
      const resolved = await resolveEmployeeFilter(employeeId);
      if (resolved.filter && resolved.filter.$or) {
        filter = { ...filter, ...resolved.filter };
      } else {
        filter.employeeId = employeeId;
      }
    }

    const attendance = await Attendance.find(filter).sort({ date: -1, createdAt: -1 });
    return ApiResponse.success(res, attendance, 'Attendance records retrieved');
  } catch (error) {
    next(error);
  }
};

exports.getAttendanceReport = async (req, res, next) => {
  try {
    const branchId = req.user.role === 'admin' ? req.query.branchId : req.user.branchId;
    const filter = branchId ? { branchId } : {};
    
    const { month } = req.query;
    const { aggregateMonthlyAttendance, resolveEmployeeFilter } = require('../utils/attendanceCalculator');
    
    const employees = await Employee.find(filter).sort({ createdAt: 1 });
    const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    
    const report = await Promise.all(employees.map(async (emp, index) => {
      const resolved = await resolveEmployeeFilter(emp);
      const monthlyData = await aggregateMonthlyAttendance(resolved.primaryEmployeeId, month);
      const summary = monthlyData.summary;

      const todayLog = await Attendance.findOne({
        ...(resolved.filter && resolved.filter.$or ? resolved.filter : { employeeId: resolved.primaryEmployeeId }),
        date: todayStr
      });

      const totalOpenedDays = summary.fullDaysCount + summary.halfDaysCount + summary.absentDaysCount + summary.leaveDaysCount;
      const attendancePct = totalOpenedDays > 0 
        ? ((summary.attendanceEquivalent / totalOpenedDays) * 100).toFixed(1) + '%' 
        : '0.0%';

      return {
        employeeId: emp._id,
        empCode: emp.empCode || `EMP-${1000 + index + 1}`,
        name: emp.name,
        avatar: emp.avatar,
        specialties: emp.specialties,
        branchId: emp.branchId || null,
        salonOpenedDays: monthlyData.totalDaysInMonth,
        workedDays: summary.attendanceEquivalent,
        fullDays: summary.fullDaysCount,
        halfDays: summary.halfDaysCount,
        absentDays: summary.absentDaysCount,
        leaveDays: summary.leaveDaysCount,
        weeklyOffDays: summary.weeklyOffDaysCount,
        holidayDays: summary.holidayDaysCount,
        otHours: summary.totalOvertimeHoursFormatted || '0h',
        otTimes: summary.totalOvertimeTimes || 0,
        workingHours: summary.totalEffectiveWorkingHoursFormatted,
        breakHours: summary.totalBreakHoursFormatted,
        attendancePercentage: attendancePct,
        lastStatus: todayLog 
          ? (todayLog.clockOut 
              ? `Completed (${todayLog.clockIn} - ${todayLog.clockOut})`
              : todayLog.attendanceState === 'ON_BREAK'
              ? `On Break (${todayLog.clockIn})`
              : `Present (${todayLog.clockIn} - Working)`) 
          : 'Not Checked In',
        todayLog: todayLog || null
      };
    }));

    return ApiResponse.success(res, report, 'Employee attendance report cards generated');
  } catch (error) {
    next(error);
  }
};

exports.recordAttendance = async (req, res, next) => {
  try {
    const { employeeId, employeeName, branchId, date, clockInTime } = req.body;
    if (!employeeId && !employeeName) {
      throw ApiError.badRequest('Employee ID or Employee Name is required to mark attendance.');
    }

    const { resolveEmployeeFilter } = require('../utils/attendanceCalculator');
    const resolved = await resolveEmployeeFilter(employeeId || employeeName);

    if (!resolved.employeeDoc && !resolved.userDoc) {
      throw ApiError.notFound(`Employee record '${employeeId || employeeName}' not found in database.`);
    }

    const empStatus = (resolved.employeeDoc?.status || resolved.userDoc?.status || 'Active');
    if (empStatus === 'Inactive') {
      throw ApiError.badRequest('Cannot mark attendance for an inactive employee.');
    }

    const now = new Date();
    const todayStr = date ? String(date).trim() : now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    const formattedClockIn = clockInTime || now.toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true });

    // Check approved leave
    const approvedLeave = await Leave.findOne({
      ...(resolved.filter && resolved.filter.$or ? resolved.filter : { employeeId: resolved.primaryEmployeeId }),
      status: 'Approved',
      startDate: { $lte: todayStr },
      endDate: { $gte: todayStr }
    });

    if (approvedLeave) {
      throw ApiError.badRequest(`Attendance Blocked: ${resolved.employeeName} is on approved leave on ${todayStr} (${approvedLeave.startDate} to ${approvedLeave.endDate}).`);
    }

    // Prevent duplicate attendance
    const existingLog = await Attendance.findOne({
      ...(resolved.filter && resolved.filter.$or ? resolved.filter : { employeeId: resolved.primaryEmployeeId }),
      date: todayStr
    });

    if (existingLog) {
      throw ApiError.badRequest(`Attendance has already been recorded for ${resolved.employeeName} on ${todayStr} (${existingLog.clockIn || 'Logged'} - ${existingLog.attendanceState}).`);
    }

    const finalBranchId = branchId || resolved.branchId || req.user.branchId || null;
    const empObjectId = resolved.employeeDoc ? resolved.employeeDoc._id : (resolved.userDoc ? resolved.userDoc._id : null);

    try {
      const newLog = await Attendance.create({
        employee: empObjectId,
        employeeId: resolved.primaryEmployeeId,
        employeeName: resolved.employeeName,
        date: todayStr,
        clockIn: formattedClockIn,
        clockOut: null,
        clockInTimestamp: now,
        clockOutTimestamp: null,
        status: 'Present',
        attendanceState: 'CLOCKED_IN',
        attendanceType: 'NOT_FINALIZED',
        breaks: [],
        totalBreakDuration: 0,
        totalShiftDuration: 0,
        effectiveWorkingDuration: 0,
        branchId: finalBranchId
      });

      await ActivityLog.create({
        action: 'Admin Marked Attendance',
        details: `Admin ${req.user.name} recorded attendance for ${resolved.employeeName} on ${todayStr} at ${formattedClockIn}.`,
        user: req.user.name,
        branchId: finalBranchId
      });

      broadcastEvent('attendance:clock_in', { employeeName: resolved.employeeName, time: formattedClockIn, attendanceState: 'CLOCKED_IN' });
      return ApiResponse.created(res, newLog, `Attendance marked successfully for ${resolved.employeeName}`);
    } catch (createErr) {
      if (createErr.code === 11000) {
        throw ApiError.badRequest(`Attendance has already been recorded for ${resolved.employeeName} on ${todayStr}.`);
      }
      throw createErr;
    }
  } catch (error) {
    next(error);
  }
};

exports.updateAttendance = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { clockIn, clockOut, breaks, status } = req.body;
    const log = await Attendance.findById(id);
    if (!log) throw ApiError.notFound('Attendance record not found');

    if (clockIn !== undefined && clockIn !== null) {
      log.clockIn = clockIn;
    }
    if (clockOut !== undefined) {
      log.clockOut = clockOut || null;
    }
    if (Array.isArray(breaks)) {
      log.breaks = breaks.map(b => ({
        start: b.start,
        end: b.end || null,
        startTimestamp: b.startTimestamp ? new Date(b.startTimestamp) : new Date(),
        endTimestamp: b.endTimestamp ? new Date(b.endTimestamp) : null,
        duration: Number(b.duration) || 0
      }));
      log.totalBreakDuration = log.breaks.reduce((sum, b) => sum + (Number(b.duration) || 0), 0);
    }

    // Recalculate durations server-side
    const { classifyAttendanceType } = require('../utils/attendanceCalculator');
    if (log.clockIn && log.clockOut) {
      const parseTimeToMinutes = (tStr) => {
        if (!tStr) return 0;
        const [time, modifier] = String(tStr).trim().split(/\s+/);
        let [h, m] = time.split(':').map(Number);
        if (modifier === 'PM' && h < 12) h += 12;
        if (modifier === 'AM' && h === 12) h = 0;
        return h * 60 + (m || 0);
      };

      const inMins = parseTimeToMinutes(log.clockIn);
      const outMins = parseTimeToMinutes(log.clockOut);
      const totalShift = outMins >= inMins ? (outMins - inMins) : (1440 - inMins + outMins);

      const totalBreaks = log.breaks.reduce((sum, b) => sum + (Number(b.duration) || 0), 0);
      const effective = Math.max(0, totalShift - totalBreaks);

      log.totalShiftDuration = totalShift;
      log.totalBreakDuration = totalBreaks;
      log.effectiveWorkingDuration = effective;
      log.attendanceState = 'CLOCKED_OUT';
      log.attendanceType = classifyAttendanceType(effective);
      log.status = status || (log.attendanceType === 'FULL_DAY' ? 'Present' : 'Half Day');
    } else if (log.clockIn && !log.clockOut) {
      log.attendanceState = 'CLOCKED_IN';
      log.attendanceType = 'NOT_FINALIZED';
      log.status = status || 'Present';
    }

    await log.save();

    await ActivityLog.create({
      action: 'Admin Corrected Attendance',
      details: `Admin ${req.user.name} adjusted attendance for ${log.employeeName} on ${log.date}.`,
      user: req.user.name,
      branchId: log.branchId
    });

    broadcastEvent('attendance:updated', log);
    return ApiResponse.success(res, log, `Attendance record for ${log.employeeName} updated successfully`);
  } catch (error) {
    next(error);
  }
};

exports.adminClockOutAttendance = async (req, res, next) => {
  try {
    const { id } = req.params;
    const mongoose = require('mongoose');

    let log = null;
    if (mongoose.Types.ObjectId.isValid(id)) {
      log = await Attendance.findById(id);
    }
    if (!log) {
      const { resolveEmployeeFilter } = require('../utils/attendanceCalculator');
      const resolved = await resolveEmployeeFilter(id);
      const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
      log = await Attendance.findOne({
        ...(resolved.filter && resolved.filter.$or ? resolved.filter : { employeeId: id }),
        date: todayStr
      });
    }

    if (!log) throw ApiError.notFound('Active attendance record not found for clock-out.');
    if (log.attendanceState === 'CLOCKED_OUT') {
      throw ApiError.badRequest(`Shift for ${log.employeeName} has already been completed (${log.clockIn} - ${log.clockOut}).`);
    }

    const now = new Date();
    const clockOutTime = req.body.clockOutTime || now.toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true });

    // Close any active break
    if (log.breaks && log.breaks.length > 0) {
      log.breaks.forEach(b => {
        if (!b.end) {
          b.end = clockOutTime;
          b.endTimestamp = now;
          const startMs = b.startTimestamp ? new Date(b.startTimestamp).getTime() : now.getTime();
          b.duration = Math.max(1, Math.round((now.getTime() - startMs) / 60000));
        }
      });
    }

    log.clockOut = clockOutTime;
    log.clockOutTimestamp = now;

    const clockInMs = log.clockInTimestamp ? new Date(log.clockInTimestamp).getTime() : now.getTime();
    const totalShiftMins = Math.max(0, Math.round((now.getTime() - clockInMs) / 60000));
    const totalBreakMins = log.breaks.reduce((acc, b) => acc + (Number(b.duration) || 0), 0);
    const effectiveMins = Math.max(0, totalShiftMins - totalBreakMins);

    log.totalShiftDuration = totalShiftMins;
    log.totalBreakDuration = totalBreakMins;
    log.effectiveWorkingDuration = effectiveMins;
    log.attendanceState = 'CLOCKED_OUT';

    const { classifyAttendanceType } = require('../utils/attendanceCalculator');
    log.attendanceType = classifyAttendanceType(effectiveMins);
    log.status = log.attendanceType === 'FULL_DAY' ? 'Present' : 'Half Day';

    await log.save();

    await ActivityLog.create({
      action: 'Admin Clocked Out Staff',
      details: `Admin ${req.user.name} clocked out ${log.employeeName} at ${clockOutTime}. Effective work: ${effectiveMins} mins.`,
      user: req.user.name,
      branchId: log.branchId
    });

    broadcastEvent('attendance:clock_out', { employeeName: log.employeeName, time: clockOutTime, attendanceState: 'CLOCKED_OUT', attendanceType: log.attendanceType });
    return ApiResponse.success(res, log, `Successfully clocked out ${log.employeeName} at ${clockOutTime} (${log.attendanceType})`);
  } catch (error) {
    next(error);
  }
};

// ================= REVIEWS MODERATION =================
exports.getReviews = async (req, res, next) => {
  try {
    const reviews = await Review.find().sort({ createdAt: -1 });
    return ApiResponse.success(res, reviews, 'Reviews retrieved');
  } catch (error) {
    next(error);
  }
};

exports.deleteReview = async (req, res, next) => {
  try {
    await Review.findByIdAndDelete(req.params.id);
    return ApiResponse.success(res, null, 'Review comment removed');
  } catch (error) {
    next(error);
  }
};

// ================= PAYROLLS & SALARY SLIPS =================
exports.getPayrolls = async (req, res, next) => {
  try {
    const branchId = req.user.role === 'admin' ? req.query.branchId : req.user.branchId;
    const filter = branchId ? { branchId } : {};
    const slips = await Payroll.find(filter).sort({ createdAt: -1 });
    return ApiResponse.success(res, slips, 'Payroll slips retrieved');
  } catch (error) {
    next(error);
  }
};

exports.createPayroll = async (req, res, next) => {
  try {
    const branchId = req.user.role === 'admin' ? req.body.branchId : req.user.branchId;
    const base = Number(req.body.baseSalary || 0);
    const inc = Number(req.body.incentives || 0);
    const ded = Number(req.body.deductions || 0);
    const eligible = Number(req.body.eligibleAmount || 0);
    const commPct = Number(req.body.commissionPercentage || 20);
    const commAmt = Number(req.body.commissionAmount || Math.round(eligible * (commPct / 100)));
    
    // Net pay includes base salary + commission amount + additional incentives - deductions
    const net = Number(req.body.netPay) || (base + commAmt + inc - ded);

    let empId = req.body.employeeId;
    let empCode = req.body.empCode;
    let empName = req.body.employeeName;

    if ((!empId || !empCode) && empName) {
      const empDoc = await Employee.findOne({ name: new RegExp(`^${empName.trim()}$`, 'i') });
      if (empDoc) {
        empId = empId || empDoc._id.toString();
        empCode = empCode || empDoc.empCode || `EMP-1001`;
        empName = empDoc.name;
      }
    }

    const slip = await Payroll.create({
      slipId: `PAY-2026-07-${Math.floor(100 + Math.random() * 900)}`,
      employeeName: empName || 'Staff Specialist',
      employeeId: empId || 'emp1',
      empCode: empCode || 'EMP-1001',
      month: req.body.month || 'July 2026',
      baseSalary: base,
      eligibleAmount: eligible,
      commissionPercentage: commPct,
      commissionAmount: commAmt,
      incentives: inc,
      deductions: ded,
      netPay: net,
      paymentMethod: req.body.paymentMethod || 'Standard Disbursal',
      paymentDate: new Date().toISOString().split('T')[0],
      status: 'Paid',
      branchId
    });

    // Debit transaction in ledger
    await Transaction.create({
      txnId: `TXN-${Math.floor(100000 + Math.random() * 900000)}`,
      type: 'Debited',
      category: 'Staff Payroll Disbursal',
      description: `Monthly Salary Disbursal - ${slip.employeeName} (${slip.empCode})`,
      amount: net,
      paymentMethod: slip.paymentMethod || 'Standard Disbursal',
      status: 'Settled',
      date: new Date().toISOString(),
      branchId
    });

    await adminService.createActivityLog({
      action: 'Payroll Slip Issued',
      details: `Disbursed salary of ₹${net} to ${slip.employeeName}.`,
      user: req.user.name,
      branchId
    });

    return ApiResponse.created(res, slip, 'Salary slip generated and payroll transaction logged');
  } catch (error) {
    next(error);
  }
};

exports.updatePayrollStatus = async (req, res, next) => {
  try {
    const slip = await Payroll.findById(req.params.id);
    if (!slip) throw ApiError.notFound('Salary slip not found');

    if (req.user.role !== 'admin' && String(slip.branchId) !== String(req.user.branchId)) {
      throw ApiError.forbidden('Unauthorized access to payroll record.');
    }

    slip.status = req.body.status || 'Paid';
    await slip.save();

    return ApiResponse.success(res, slip, `Payroll slip status updated to ${slip.status}`);
  } catch (error) {
    next(error);
  }
};

exports.deletePayroll = async (req, res, next) => {
  try {
    const slip = await Payroll.findById(req.params.id);
    if (!slip) throw ApiError.notFound('Salary slip not found');

    if (req.user.role !== 'admin' && String(slip.branchId) !== String(req.user.branchId)) {
      throw ApiError.forbidden('Unauthorized access.');
    }

    await Payroll.findByIdAndDelete(req.params.id);
    return ApiResponse.success(res, null, 'Salary slip record deleted');
  } catch (error) {
    next(error);
  }
};

// ================= TRANSACTIONS LEDGER =================
exports.getTransactions = async (req, res, next) => {
  try {
    const filter = applyBranchFilter(req, req.query);
    const result = await adminService.getTransactions(filter);
    return ApiResponse.paginated(res, result.data, result.page, result.limit, result.total, 'Transactions ledger retrieved');
  } catch (error) {
    next(error);
  }
};

exports.createTransaction = async (req, res, next) => {
  try {
    const branchId = req.user.role === 'admin' ? req.body.branchId : req.user.branchId;
    const created = await adminService.createTransaction({ ...req.body, branchId });
    return ApiResponse.created(res, created, 'Transaction entry logged successfully');
  } catch (error) {
    next(error);
  }
};

exports.deleteTransaction = async (req, res, next) => {
  try {
    const txn = await Transaction.findById(req.params.id);
    if (!txn) throw ApiError.notFound('Transaction not found');
    if (req.user.role !== 'admin' && String(txn.branchId) !== String(req.user.branchId)) {
      throw ApiError.notFound('Transaction not found');
    }
    await adminService.deleteTransaction(req.params.id);
    return ApiResponse.success(res, null, 'Transaction deleted from database');
  } catch (error) {
    next(error);
  }
};

exports.exportData = async (req, res, next) => {
  try {
    const moduleName = req.params.module || 'analytics';
    const csvContent = `Module,ExportedAt,Status\n${moduleName},${new Date().toISOString()},Success\n`;
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename=spy_salon_${moduleName}_export.csv`);
    return res.status(200).send(csvContent);
  } catch (error) {
    next(error);
  }
};

// ================= ENQUIRY & LEADS CRM =================
exports.getEnquiries = async (req, res, next) => {
  try {
    const { status, q } = req.query;
    let query = {};
    
    if (status && status !== 'All') {
      query.status = status;
    }
    if (q && q.trim()) {
      const regex = new RegExp(q.trim(), 'i');
      query.$or = [
        { name: regex },
        { email: regex },
        { phone: regex },
        { enquiryId: regex },
        { message: regex }
      ];
    }
    const list = await Enquiry.find(query).sort({ createdAt: -1 });

    return ApiResponse.success(res, list, 'Enquiries list retrieved successfully');
  } catch (error) {
    next(error);
  }
};

exports.getEnquiryStats = async (req, res, next) => {
  try {
    const list = await Enquiry.find({});
    
    const stats = {
      total: list.length,
      new: list.filter(e => e.status === 'New').length,
      contacted: list.filter(e => e.status === 'Contacted').length,
      inProgress: list.filter(e => e.status === 'In Progress').length,
      resolved: list.filter(e => e.status === 'Resolved').length,
      closed: list.filter(e => e.status === 'Closed').length
    };

    return ApiResponse.success(res, stats, 'Enquiry statistics retrieved successfully');
  } catch (error) {
    next(error);
  }
};

exports.updateEnquiryStatus = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { status, adminNotes } = req.body;

    const query = mongoose.Types.ObjectId.isValid(id) ? { _id: id } : { enquiryId: id };
    const updatedRecord = await Enquiry.findOneAndUpdate(
      query,
      { 
        ...(status && { status }),
        ...(adminNotes !== undefined && { adminNotes })
      },
      { new: true }
    );

    if (!updatedRecord) {
      throw ApiError.notFound('Enquiry record not found');
    }

    // Auto-resolve / mark read any existing admin notifications for this enquiry
    try {
      const Notification = require('../models/Notification');
      await Notification.updateMany(
        {
          $or: [
            { enquiryId: updatedRecord.enquiryId },
            { enquiryId: updatedRecord._id.toString() },
            { link: { $regex: updatedRecord.enquiryId || '', $options: 'i' } }
          ]
        },
        { isRead: true }
      );
    } catch (nErr) {
      console.error('[AdminController] Error auto-marking enquiry notification as read:', nErr);
    }

    // Broadcast real-time Socket.io update
    const io = req.app.get('io');
    if (io) {
      io.emit('enquiry_updated', updatedRecord);
      io.emit('notification_updated', { enquiryId: updatedRecord.enquiryId, isRead: true });
    }

    // Non-blocking background resolutions
    setImmediate(() => {
      // Dispatch targeted customer notification (role: 'user', NOT role: 'all')
      if (updatedRecord.email || updatedRecord.customerId) {
        const notificationController = require('./notificationController');
        notificationController.dispatchNotification(req.app, {
          role: 'user',
          userId: updatedRecord.customerId ? String(updatedRecord.customerId) : null,
          email: updatedRecord.email ? String(updatedRecord.email).toLowerCase().trim() : null,
          title: `Inquiry #${updatedRecord.enquiryId} Status: ${updatedRecord.status}`,
          message: `Your inquiry ${updatedRecord.enquiryId} status has been updated to "${updatedRecord.status}".`,
          type: 'enquiry',
          enquiryId: updatedRecord.enquiryId
        }).catch(err => console.error('[NotificationController] Error dispatching enquiry notification:', err.message));
      }

      if (status === 'Closed' || status === 'Resolved') {
        sendEnquiryResolutionEmail({
          email: updatedRecord.email,
          name: updatedRecord.name,
          enquiryId: updatedRecord.enquiryId,
          status: updatedRecord.status,
          adminNotes: updatedRecord.adminNotes || adminNotes || '',
          message: updatedRecord.message || ''
        }).catch(err => console.error('[EmailService] Failed to send resolution thank-you email:', err.message));
      }
    });

    return ApiResponse.success(res, updatedRecord, 'Enquiry status updated successfully');
  } catch (error) {
    next(error);
  }
};

exports.markEnquiryViewed = async (req, res, next) => {
  try {
    const { id } = req.params;
    const query = mongoose.Types.ObjectId.isValid(id) ? { _id: id } : { enquiryId: id };
    const record = await Enquiry.findOne(query);
    if (!record) {
      throw ApiError.notFound('Enquiry record not found');
    }

    const Notification = require('../models/Notification');
    await Notification.updateMany(
      {
        $or: [
          { enquiryId: record.enquiryId },
          { enquiryId: record._id.toString() },
          { link: { $regex: record.enquiryId || '', $options: 'i' } }
        ]
      },
      { isRead: true }
    );

    const io = req.app.get('io');
    if (io) {
      io.emit('notification_updated', { enquiryId: record.enquiryId, isRead: true });
    }

    return ApiResponse.success(res, { enquiryId: record.enquiryId, isRead: true }, 'Enquiry notification marked as viewed');
  } catch (error) {
    next(error);
  }
};

exports.deleteEnquiry = async (req, res, next) => {
  try {
    const { id } = req.params;
    const query = mongoose.Types.ObjectId.isValid(id) ? { _id: id } : { enquiryId: id };
    
    await Enquiry.deleteOne(query);

    const io = req.app.get('io');
    if (io) {
      io.emit('enquiry_deleted', { id });
    }

    return ApiResponse.success(res, null, 'Enquiry record deleted successfully');
  } catch (error) {
    next(error);
  }
};

// ================= OFFERS & COUPONS MANAGEMENT =================
const DEFAULT_PROMO_OFFERS = [
  { _id: 'o1', title: 'WELCOME LUXURY 20', code: 'SPYFIRST20', discountPercentage: 20, description: 'Get flat 20% off on your first salon service booking.', validUntil: new Date('2026-12-31'), isActive: true },
  { _id: 'o2', title: 'GOLD FACIAL SPECIAL', code: 'GOLDFACIAL', discountPercentage: 25, description: 'Save 25% on all 24K Gold & Diamond Skin Care treatments.', validUntil: new Date('2026-12-31'), isActive: true },
  { _id: 'o3', title: 'SPA WEEKEND RELAX', code: 'SPAWEEKEND', discountPercentage: 15, description: 'Special 15% discount on Aromatherapy & Deep Tissue Massage packages.', validUntil: new Date('2026-12-31'), isActive: true }
];

exports.getAdminOffers = async (req, res, next) => {
  try {
    let offers = await Offer.find().sort({ createdAt: -1 });
    if (!offers || offers.length === 0) {
      // Seed initial default offers into DB if empty
      offers = await Offer.insertMany([
        { title: 'WELCOME LUXURY 20', code: 'SPYFIRST20', discountPercentage: 20, description: 'Get flat 20% off on your first salon service booking.', validUntil: new Date('2026-12-31'), isActive: true },
        { title: 'GOLD FACIAL SPECIAL', code: 'GOLDFACIAL', discountPercentage: 25, description: 'Save 25% on all 24K Gold & Diamond Skin Care treatments.', validUntil: new Date('2026-12-31'), isActive: true },
        { title: 'SPA WEEKEND RELAX', code: 'SPAWEEKEND', discountPercentage: 15, description: 'Special 15% discount on Aromatherapy & Deep Tissue Massage packages.', validUntil: new Date('2026-12-31'), isActive: true }
      ]);
    }
    return ApiResponse.success(res, offers, 'Offers & coupons retrieved successfully');
  } catch (error) {
    next(error);
  }
};

exports.createOffer = async (req, res, next) => {
  try {
    const { title, code, discountPercentage, description, validUntil, applicableServices, isActive } = req.body;
    if (!title || !code || discountPercentage === undefined) {
      throw ApiError.badRequest('Title, coupon code, and discount percentage are required');
    }

    const existingCode = await Offer.findOne({ code: code.toUpperCase() });
    if (existingCode) {
      throw ApiError.badRequest(`Coupon code "${code}" already exists`);
    }

    const offer = await Offer.create({
      title,
      code: code.toUpperCase(),
      discountPercentage: Number(discountPercentage),
      description: description || '',
      validUntil: validUntil ? new Date(validUntil) : new Date('2026-12-31'),
      applicableServices: applicableServices || [],
      isActive: isActive !== undefined ? Boolean(isActive) : true
    });

    const io = req.app.get('io');
    if (io) io.emit('offers_updated', offer);
    broadcastEvent('offers_updated', offer);

    return ApiResponse.success(res, offer, 'New offer promo code created successfully');
  } catch (error) {
    next(error);
  }
};

exports.updateOffer = async (req, res, next) => {
  try {
    const { id } = req.params;
    const updateData = { ...req.body };
    if (updateData.code) {
      updateData.code = updateData.code.toUpperCase();
    }
    if (updateData.validUntil) {
      updateData.validUntil = new Date(updateData.validUntil);
    }

    const offer = await Offer.findByIdAndUpdate(id, updateData, { new: true });
    if (!offer) {
      throw ApiError.notFound('Offer record not found');
    }

    const io = req.app.get('io');
    if (io) io.emit('offers_updated', offer);
    broadcastEvent('offers_updated', offer);

    return ApiResponse.success(res, offer, 'Offer promo code updated successfully');
  } catch (error) {
    next(error);
  }
};

exports.deleteOffer = async (req, res, next) => {
  try {
    const { id } = req.params;
    await Offer.findByIdAndDelete(id);

    const io = req.app.get('io');
    if (io) io.emit('offer_deleted', { id });

    return ApiResponse.success(res, null, 'Offer promo code deleted successfully');
  } catch (error) {
    next(error);
  }
};
