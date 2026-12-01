const { z, objectIdSchema } = require('./zodValidate');

const emptyObj = z.object({}).strict();
const idParam = z.object({ id: z.string().min(1).max(80) }).strict();
const objectIdParam = z.object({ id: objectIdSchema }).strict();
const branchQuery = z.object({
  branchId: z.string().max(80).optional(),
  page: z.string().max(10).optional(),
  limit: z.string().max(10).optional(),
  status: z.string().max(40).optional(),
  search: z.string().max(120).optional(),
  date: z.string().max(30).optional(),
  month: z.string().max(20).optional(),
  year: z.string().max(10).optional(),
  role: z.string().max(30).optional(),
  category: z.string().max(60).optional(),
  type: z.string().max(40).optional()
}).strict();

const strictEmptyGet = { query: branchQuery, params: emptyObj };

// Auth schemas
const sendOtpBody = z.object({
  identifier: z.string().min(1).max(120).optional(),
  email: z.string().max(120).optional(),
  phone: z.string().max(20).optional()
}).strict();

const verifyOtpBody = z.object({
  identifier: z.string().min(1).max(120).optional(),
  email: z.string().max(120).optional(),
  phone: z.string().max(20).optional(),
  otp: z.string().min(4).max(10)
}).strict();

const forgotPasswordBody = z.object({
  email: z.string().email().max(120)
}).strict();

const resetPasswordBody = z.object({
  email: z.string().email().max(120),
  otp: z.string().min(4).max(10),
  password: z.string().min(8).max(128)
}).strict();

const refreshBody = z.object({
  refreshToken: z.string().min(10).max(2048)
}).strict();

const logoutBody = z.object({
  refreshToken: z.string().max(2048).optional()
}).strict();

const deleteAccountBody = z.object({
  password: z.string().min(1).max(128).optional()
}).strict();

const totpCodeBody = z.object({
  code: z.string().regex(/^\d{6}$/, 'TOTP code must be 6 digits')
}).strict();

// Membership schemas
const createMembershipOrderBody = z.object({
  planCode: z.string().min(1).max(40),
  billingCycle: z.enum(['monthly', 'yearly']).optional(),
  paymentMethod: z.string().max(60).optional(),
  couponCode: z.string().max(40).optional()
}).strict();

const purchaseMembershipBody = z.object({
  orderId: z.string().min(1).max(80),
  paymentId: z.string().min(1).max(80),
  signature: z.string().min(1).max(256),
  paymentMethod: z.string().max(60).optional()
}).strict();

const cancelMembershipBody = z.object({
  membershipId: z.string().min(1).max(80)
}).strict();

// User booking schemas
const userRescheduleBody = z.object({
  newDate: z.string().max(30).optional(),
  newTime: z.string().max(30).optional(),
  reason: z.string().max(300).optional()
}).strict();

const userCancelBody = z.object({
  reason: z.string().max(300).optional()
}).strict();

// Profile schemas
const changePasswordBody = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8).max(128)
}).strict();

// Notification schemas
const deviceTokenBody = z.object({
  fcmToken: z.string().min(5).max(512),
  platform: z.string().max(30).optional(),
  deviceId: z.string().max(120).optional()
}).strict();

const unregisterDeviceTokenBody = z.object({
  fcmToken: z.string().min(5).max(512)
}).strict();

// Public booking schemas
const publicBookBody = z.object({
  customerName: z.string().min(1).max(120),
  customerPhone: z.string().min(7).max(20),
  customerEmail: z.string().max(120).optional(),
  customerId: z.string().max(80).optional(),
  branch: z.string().max(80).optional(),
  service: z.string().min(1).max(120),
  serviceId: z.string().max(80).optional(),
  services: z.array(z.any()).optional(),
  additionalServices: z.array(z.any()).optional(),
  staffPreference: z.string().max(80).optional(),
  specialistName: z.string().max(80).optional(),
  appointmentDate: z.string().min(4).max(30),
  appointmentTime: z.string().min(3).max(30),
  paymentMethod: z.string().max(40).optional(),
  paymentDetails: z.record(z.string(), z.any()).optional(),
  notes: z.string().max(500).optional(),
  packageTier: z.string().max(80).optional(),
  packageName: z.string().max(80).optional(),
  couponCode: z.string().max(40).optional(),
  phoneOtp: z.string().max(10).optional(),
  otp: z.string().max(10).optional(),
  price: z.any().optional() // Ignored by controller; accepted only for backwards-compat client payloads
}).strict();

const verifyBookingPaymentBody = z.object({
  bookingId: z.string().min(1).max(80),
  orderId: z.string().min(1).max(80),
  paymentId: z.string().min(1).max(80),
  signature: z.string().min(1).max(256),
  customerPhone: z.string().max(20).optional(),
  amount: z.number().nonnegative().optional()
}).strict();

// Enquiry template schemas
const enquiryTemplateCreateBody = z.object({
  name: z.string().min(1).max(100),
  icon: z.string().max(20).optional(),
  category: z.string().max(50).optional(),
  message: z.string().min(1).max(1000),
  displayOrder: z.number().int().nonnegative().optional()
}).strict();

const enquiryTemplateUpdateBody = z.object({
  name: z.string().min(1).max(100).optional(),
  icon: z.string().max(20).optional(),
  category: z.string().max(50).optional(),
  message: z.string().min(1).max(1000).optional(),
  displayOrder: z.number().int().nonnegative().optional(),
  status: z.enum(['Active', 'Inactive']).optional()
}).strict();

module.exports = {
  emptyObj,
  idParam,
  objectIdParam,
  branchQuery,
  strictEmptyGet,
  sendOtpBody,
  verifyOtpBody,
  forgotPasswordBody,
  resetPasswordBody,
  refreshBody,
  logoutBody,
  deleteAccountBody,
  totpCodeBody,
  createMembershipOrderBody,
  purchaseMembershipBody,
  cancelMembershipBody,
  userRescheduleBody,
  userCancelBody,
  changePasswordBody,
  deviceTokenBody,
  unregisterDeviceTokenBody,
  publicBookBody,
  verifyBookingPaymentBody,
  enquiryTemplateCreateBody,
  enquiryTemplateUpdateBody
};
