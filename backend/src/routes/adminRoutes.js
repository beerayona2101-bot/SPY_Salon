const express = require('express');
const router = express.Router();
const adminController = require('../controllers/adminController');
const { protect, authorize } = require('../middlewares/authMiddleware');
const { scopeToBranch } = require('../middlewares/scopeMiddleware');
const { validateRequest } = require('../middlewares/validateRequest');
const { validate } = require('../middlewares/zodValidate');
const schemas = require('../middlewares/routeSchemas');

// Protect all administrative routes and enforce central branch scoping + zod query validation
router.use(protect);
router.use(authorize('admin', 'manager', 'receptionist'));
router.use(scopeToBranch);
router.use(validate({ query: schemas.branchQuery }));

const managerOrAdmin = authorize('admin', 'manager');

// Analytics & Reports (Admin & Manager only — Receptionist blocked)
router.get('/landing-settings', adminController.getAdminLandingSettings);
router.put('/landing-settings', managerOrAdmin, adminController.updateLandingSettings);
router.get('/analytics', managerOrAdmin, adminController.getAnalytics);
router.get('/activity-logs', managerOrAdmin, adminController.getActivityLogs);
router.post('/activity-logs', managerOrAdmin, adminController.createActivityLog);
router.get('/notifications', adminController.getNotifications);
router.put('/notifications/read', adminController.markNotificationRead);
router.get('/export/:module', managerOrAdmin, adminController.exportData);

// Offers & Coupons Routes (Admin & Manager only)
router.get('/offers', managerOrAdmin, adminController.getAdminOffers);
router.post('/offers', managerOrAdmin, validateRequest({ required: ['title', 'code'] }), adminController.createOffer);
router.put('/offers/:id', managerOrAdmin, adminController.updateOffer);
router.delete('/offers/:id', managerOrAdmin, adminController.deleteOffer);

// Employee Routes (Admin & Manager only)
router.get('/employees', managerOrAdmin, adminController.getEmployees);
router.get('/employees/:id', managerOrAdmin, adminController.getEmployeeById);
router.post('/employees', managerOrAdmin, validateRequest({ required: ['name'], email: ['email'], phone: ['phone'], name: ['name'] }), adminController.createEmployee);
router.put('/employees/:id', managerOrAdmin, validateRequest({ email: ['email'], phone: ['phone'] }), adminController.updateEmployee);
router.delete('/employees/:id', managerOrAdmin, adminController.deleteEmployee);

// Customer Routes (CRUD)
router.get('/customers', adminController.getCustomers);
router.post('/customers', validateRequest({ required: ['name'], email: ['email'], phone: ['phone'], name: ['name'] }), adminController.createCustomer);
router.put('/customers/:id', validateRequest({ email: ['email'], phone: ['phone'] }), adminController.updateCustomer);
router.delete('/customers/:id', managerOrAdmin, adminController.deleteCustomer);

// Service Routes (Receptionist can read; only Admin/Manager can change services/prices)
router.get('/services', adminController.getAdminServices);
router.post('/services', managerOrAdmin, validateRequest({ required: ['name'] }), adminController.createService);
router.put('/services/:id', managerOrAdmin, adminController.updateService);
router.delete('/services/:id', managerOrAdmin, adminController.deleteService);

// Membership Routes (Admin & Manager only for price/plan changes)
router.get('/memberships', adminController.getAdminMemberships);
router.post('/memberships', managerOrAdmin, validateRequest({ required: ['name'] }), adminController.createMembership);
router.put('/memberships/:id', managerOrAdmin, adminController.updateMembership);
router.delete('/memberships/:id', managerOrAdmin, adminController.deleteMembership);

// Appointment Routes (CRUD & Reschedule Workflow)
router.get('/appointments', adminController.getAdminAppointments);
router.post('/appointments', validateRequest({ required: ['customerName', 'customerPhone', 'service'] }), adminController.createAdminAppointment);
router.put('/appointments/:id/reschedule-respond', adminController.respondReschedule);
router.put('/appointments/:id/reschedule', adminController.rescheduleAppointment);
router.put('/appointments/:id', adminController.updateAppointmentStatus);
router.delete('/appointments/:id', adminController.deleteAppointment);

// Leave Routes
router.get('/leaves', adminController.getLeaves);
router.get('/leaves/:id', adminController.getLeaveById);
router.post('/leaves', adminController.createLeave);
router.patch('/leaves/:id/approve', adminController.approveLeave);
router.patch('/leaves/:id/reject', adminController.rejectLeave);
router.put('/leaves/:id/status', adminController.updateLeaveStatus);
router.put('/leaves/:id', adminController.updateLeaveStatus);
router.delete('/leaves/:id', adminController.deleteLeave);

// Attendance Routes
router.get('/attendance', adminController.getAttendance);
router.get('/attendance/report', adminController.getAttendanceReport);
router.post('/attendance', adminController.recordAttendance);
router.put('/attendance/:id', adminController.updateAttendance);
router.post('/attendance/:id/clock-out', adminController.adminClockOutAttendance);

// Reviews Moderation Routes
router.get('/reviews', adminController.getReviews);
router.delete('/reviews/:id', adminController.deleteReview);

// Payroll & Salary Slip Routes (Admin & Manager only)
router.get('/payrolls', managerOrAdmin, adminController.getPayrolls);
router.post('/payrolls', managerOrAdmin, validateRequest({ required: ['employeeName'], nonNegativeNumber: ['baseSalary'] }), adminController.createPayroll);
router.put('/payrolls/:id/status', managerOrAdmin, adminController.updatePayrollStatus);
router.delete('/payrolls/:id', managerOrAdmin, adminController.deletePayroll);

// Financial Ledger & Transactions Routes
router.get('/transactions', adminController.getTransactions);
router.post('/transactions', validateRequest({ required: ['type', 'category', 'amount'], nonNegativeNumber: ['amount'] }), adminController.createTransaction);
router.delete('/transactions/:id', adminController.deleteTransaction);

// Enquiry & Lead Management Routes
router.get('/enquiries', adminController.getEnquiries);
router.get('/enquiries/stats', adminController.getEnquiryStats);
router.patch('/enquiries/:id/view', adminController.markEnquiryViewed);
router.patch('/enquiries/:id/status', adminController.updateEnquiryStatus);
router.delete('/enquiries/:id', adminController.deleteEnquiry);

module.exports = router;
