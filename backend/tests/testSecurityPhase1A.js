const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const express = require('express');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.JWT_SECRET = 'test_jwt_secret_key_for_phase_1a_security_testing_64_bytes_minimum_length_123456';
process.env.JWT_REFRESH_SECRET = 'test_jwt_refresh_secret_key_for_phase_1a_security_testing_64_bytes_minimum_987654';
process.env.RAZORPAY_KEY_SECRET = 'test_razorpay_secret_key_phase1a';
process.env.PAYMENT_WEBHOOK_SECRET = 'test_webhook_secret_key_phase1a';
process.env.NODE_ENV = 'test';

const User = require('../src/models/User');
const Service = require('../src/models/Service');
const Branch = require('../src/models/Branch');
const Employee = require('../src/models/Employee');
const Appointment = require('../src/models/Appointment');
const Notification = require('../src/models/Notification');
const DeviceToken = require('../src/models/DeviceToken');
const MembershipPlan = require('../src/models/MembershipPlan');
const CustomerMembership = require('../src/models/CustomerMembership');
const RefreshToken = require('../src/models/RefreshToken');
const Otp = require('../src/models/Otp');

const authService = require('../src/services/authService');
const errorHandler = require('../src/middlewares/errorHandler');

const authRoutes = require('../src/routes/authRoutes');
const userRoutes = require('../src/routes/userRoutes');
const profileRoutes = require('../src/routes/profileRoutes');
const uploadRoutes = require('../src/routes/uploadRoutes');
const notificationRoutes = require('../src/routes/notificationRoutes');
const membershipRoutes = require('../src/routes/membershipRoutes');
const enquiryTemplateRoutes = require('../src/routes/enquiryTemplateRoutes');
const publicRoutes = require('../src/routes/publicRoutes');

let mongoServer;
let app;

let adminUser, staffUser, customerA, customerB;
let adminToken, staffToken, tokenA, tokenB;

const buildTestApp = () => {
  const testApp = express();
  testApp.use('/api/v1/membership/webhook', express.raw({ type: 'application/json', limit: '256kb' }));
  testApp.use('/api/v1/appointments/webhook', express.raw({ type: 'application/json', limit: '256kb' }));
  testApp.use(express.json({ limit: '1mb' }));
  testApp.use('/api/v1/auth', authRoutes);
  testApp.use('/api/v1/user/profile', profileRoutes);
  testApp.use('/api/v1/user', userRoutes);
  testApp.use('/api/v1/upload', uploadRoutes);
  testApp.use('/api/v1/notifications', notificationRoutes);
  testApp.use('/api/v1/membership', membershipRoutes);
  testApp.use('/api/v1/enquiry-templates', enquiryTemplateRoutes);
  testApp.use('/api/v1', publicRoutes);
  testApp.use(errorHandler);
  return testApp;
};

test.before(async () => {
  mongoServer = await MongoMemoryServer.create({
    instance: { launchTimeout: 30000 }
  });
  await mongoose.connect(mongoServer.getUri());
  app = buildTestApp();

  adminUser = await User.create({
    name: 'Admin User',
    email: 'admin@spysalon.test',
    phone: '9990000001',
    password: 'Password123!',
    role: 'admin'
  });
  staffUser = await User.create({
    name: 'Staff Stylist',
    email: 'staff@spysalon.test',
    phone: '9990000002',
    password: 'Password123!',
    role: 'employee'
  });
  customerA = await User.create({
    name: 'Customer Alpha',
    email: 'alpha@spysalon.test',
    phone: '9990000003',
    password: 'Password123!',
    role: 'customer'
  });
  customerB = await User.create({
    name: 'Customer Beta',
    email: 'beta@spysalon.test',
    phone: '9990000004',
    password: 'Password123!',
    role: 'customer'
  });

  adminToken = authService.generateAccessToken(adminUser);
  staffToken = authService.generateAccessToken(staffUser);
  tokenA = authService.generateAccessToken(customerA);
  tokenB = authService.generateAccessToken(customerB);
});

test.after(async () => {
  await mongoose.disconnect();
  if (mongoServer) await mongoServer.stop();
});

test('1. Enquiry templates admin routes require auth + admin/manager role', async () => {
  const unauth = await request(app).get('/api/v1/enquiry-templates/admin');
  assert.equal(unauth.status, 401);

  const custRes = await request(app)
    .post('/api/v1/enquiry-templates/admin')
    .set('Authorization', `Bearer ${tokenA}`)
    .send({ name: 'Hack', message: 'Test' });
  assert.equal(custRes.status, 403);

  const adminCreate = await request(app)
    .post('/api/v1/enquiry-templates/admin')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ name: 'Bridal', message: 'Bridal package enquiry' });
  assert.equal(adminCreate.status, 200);
  const id = adminCreate.body.data._id;

  const strictReject = await request(app)
    .put(`/api/v1/enquiry-templates/admin/${id}`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ name: 'Bridal Updated', templateId: 'tampered-id' });
  assert.equal(strictReject.status, 400);

  const adminUpdate = await request(app)
    .put(`/api/v1/enquiry-templates/admin/${id}`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ name: 'Bridal Updated' });
  assert.equal(adminUpdate.status, 200);
  assert.equal(adminUpdate.body.data.name, 'Bridal Updated');
});

test('2. Notifications & device tokens are protected and user-scoped', async () => {
  const unauth = await request(app)
    .post('/api/v1/notifications/device-token')
    .send({ fcmToken: 'tok1' });
  assert.equal(unauth.status, 401);

  const strictTokenReject = await request(app)
    .post('/api/v1/notifications/device-token')
    .set('Authorization', `Bearer ${tokenA}`)
    .send({ fcmToken: 'fcm-alpha-1', userId: customerB._id.toString(), role: 'admin' });
  assert.equal(strictTokenReject.status, 400);

  const regRes = await request(app)
    .post('/api/v1/notifications/device-token')
    .set('Authorization', `Bearer ${tokenA}`)
    .send({ fcmToken: 'fcm-alpha-1' });
  assert.equal(regRes.status, 200);

  const savedToken = await DeviceToken.findOne({ fcmToken: 'fcm-alpha-1' });
  assert.equal(savedToken.userId, customerA._id.toString());
  assert.equal(savedToken.role, 'customer');

  const notifA = await Notification.create({
    notificationId: 'NOTIF-A-1',
    userId: customerA._id.toString(),
    email: customerA.email,
    role: 'user',
    title: 'Private A',
    message: 'Secret A'
  });

  const bRead = await request(app)
    .patch(`/api/v1/notifications/read/${notifA._id}`)
    .set('Authorization', `Bearer ${tokenB}`);
  assert.equal(bRead.status, 404);

  const bDelete = await request(app)
    .delete(`/api/v1/notifications/${notifA._id}`)
    .set('Authorization', `Bearer ${tokenB}`);
  assert.equal(bDelete.status, 404);

  const aRead = await request(app)
    .patch(`/api/v1/notifications/read/${notifA._id}`)
    .set('Authorization', `Bearer ${tokenA}`);
  assert.equal(aRead.status, 200);
});

test('3. Uploads require staff/admin auth, reject SVG/bad magic bytes, and re-encode valid PNG', async () => {
  const unauth = await request(app).post('/api/v1/upload/single');
  assert.equal(unauth.status, 401);

  const cust = await request(app)
    .post('/api/v1/upload/single')
    .set('Authorization', `Bearer ${tokenA}`);
  assert.equal(cust.status, 403);

  const svgRes = await request(app)
    .post('/api/v1/upload/single')
    .set('Authorization', `Bearer ${staffToken}`)
    .attach('image', Buffer.from('<svg onload="alert(1)"></svg>'), {
      filename: 'xss.svg',
      contentType: 'image/svg+xml'
    });
  assert.equal(svgRes.status, 400);

  const spoofedRes = await request(app)
    .post('/api/v1/upload/single')
    .set('Authorization', `Bearer ${staffToken}`)
    .attach('image', Buffer.from('not-actually-a-png-file-content'), {
      filename: 'fake.png',
      contentType: 'image/png'
    });
  assert.equal(spoofedRes.status, 400);

  // Valid 1x1 transparent PNG
  const validPng = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
    'base64'
  );
  const okRes = await request(app)
    .post('/api/v1/upload/single')
    .set('Authorization', `Bearer ${staffToken}`)
    .field('folder', '../../etc')
    .attach('image', validPng, {
      filename: 'avatar.png',
      contentType: 'image/png'
    });
  assert.equal(okRes.status, 200);
  assert.match(okRes.body.data.url, /^\/api\/v1\/upload\/file\/img_[a-f0-9]+\.webp$/);

  const fetchImg = await request(app).get(okRes.body.data.url);
  assert.equal(fetchImg.status, 200);
  assert.equal(fetchImg.headers['content-type'], 'image/webp');
  assert.equal(fetchImg.headers['x-content-type-options'], 'nosniff');
});

test('4. Appointment & history IDOR is blocked and cross-user cancel returns 404', async () => {
  const unauth = await request(app).get('/api/v1/user/appointments');
  assert.equal(unauth.status, 401);

  const apptA = await Appointment.create({
    bookingId: 'SPY-IDOR-A',
    customerId: customerA._id.toString(),
    customerName: customerA.name,
    customerEmail: customerA.email,
    customerPhone: customerA.phone,
    branch: 'Jubilee Hills',
    branchId: 'branch-1',
    service: 'Haircut',
    specialistName: 'Staff Stylist',
    appointmentDate: '2099-12-20',
    appointmentTime: '11:00 AM',
    price: 500,
    status: 'Confirmed'
  });

  const bQueryStrict = await request(app)
    .get(`/api/v1/user/appointments?userId=${customerA._id}&email=${customerA.email}`)
    .set('Authorization', `Bearer ${tokenB}`);
  assert.equal(bQueryStrict.status, 400);

  const bClean = await request(app)
    .get('/api/v1/user/appointments')
    .set('Authorization', `Bearer ${tokenB}`);
  assert.equal(bClean.status, 200);
  assert.equal(bClean.body.data.length, 0);

  const bHistoryStrict = await request(app)
    .get(`/api/v1/user/history?userId=${customerA._id}`)
    .set('Authorization', `Bearer ${tokenB}`);
  assert.equal(bHistoryStrict.status, 400);

  const bHistoryClean = await request(app)
    .get('/api/v1/user/history')
    .set('Authorization', `Bearer ${tokenB}`);
  assert.equal(bHistoryClean.status, 200);
  assert.equal(bHistoryClean.body.data.length, 0);

  const bCancel = await request(app)
    .post(`/api/v1/user/appointments/${apptA._id}/cancel`)
    .set('Authorization', `Bearer ${tokenB}`)
    .send({ reason: 'Malicious cancel' });
  assert.equal(bCancel.status, 404);
});

test('5. public-book ignores client price and computes from DB Service', async () => {
  await Branch.create({ name: 'Jubilee Hills', code: 'JH', address: 'Road 36', city: 'Hyderabad', email: 'jh@spysalon.test', phone: '9990000010', isActive: true });
  await Service.create({ name: 'Keratin Spa', slug: 'keratin-spa', category: 'Hair', price: 2500, discountPrice: 1999, durationMinutes: 60, isActive: true });
  await Employee.create({ name: 'Riya', empCode: 'EMP-2001', email: 'riya@spysalon.test', phone: '9990000020', role: 'Stylist', status: 'Active' });

  const guestOtp = '654321';
  await Otp.create({
    identifier: '9888888888',
    hashedOtp: crypto.createHash('sha256').update(guestOtp).digest('hex'),
    expiresAt: new Date(Date.now() + 5 * 60 * 1000),
    purpose: 'verification'
  });

  const res = await request(app)
    .post('/api/v1/appointments/public-book')
    .send({
      customerName: 'Guest Client',
      customerPhone: '9888888888',
      customerEmail: 'guest@spysalon.test',
      branch: 'Jubilee Hills',
      service: 'Keratin Spa',
      specialistName: 'Riya',
      appointmentDate: '2099-12-25',
      appointmentTime: '02:00 PM',
      phoneOtp: guestOtp,
      price: 1
    });
  assert.equal(res.status, 201);
  assert.equal(res.body.data.price, 1999);
});

test('6. Membership purchase requires auth + verified payment signature & webhook', async () => {
  await MembershipPlan.create({
    code: 'gold',
    name: 'Gold VIP Membership',
    badge: '👑 Gold Member',
    monthlyPrice: 4999,
    yearlyPrice: 49999,
    discountPercentage: 20,
    isActive: true
  });

  const unauth = await request(app).post('/api/v1/membership/purchase').send({ planCode: 'gold' });
  assert.equal(unauth.status, 401);

  const noSig = await request(app)
    .post('/api/v1/membership/purchase')
    .set('Authorization', `Bearer ${tokenA}`)
    .send({ planCode: 'gold' });
  assert.equal(noSig.status, 400);

  const orderRes = await request(app)
    .post('/api/v1/membership/create-order')
    .set('Authorization', `Bearer ${tokenA}`)
    .send({ planCode: 'gold', billingCycle: 'monthly' });
  assert.equal(orderRes.status, 201);
  const { orderId, amount } = orderRes.body.data;
  assert.equal(amount, 4999);

  const badSig = await request(app)
    .post('/api/v1/membership/purchase')
    .set('Authorization', `Bearer ${tokenA}`)
    .send({ orderId, paymentId: 'pay_test_1', signature: 'bad_sig' });
  assert.equal(badSig.status, 400);

  const validSig = crypto
    .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
    .update(`${orderId}|pay_test_1`)
    .digest('hex');

  const okPurchase = await request(app)
    .post('/api/v1/membership/purchase')
    .set('Authorization', `Bearer ${tokenA}`)
    .send({ orderId, paymentId: 'pay_test_1', signature: validSig });
  assert.equal(okPurchase.status, 200);
  assert.equal(okPurchase.body.data.membership.status, 'Active');

  // Idempotent replay by same owner
  const replaySame = await request(app)
    .post('/api/v1/membership/purchase')
    .set('Authorization', `Bearer ${tokenA}`)
    .send({ orderId, paymentId: 'pay_test_1', signature: validSig });
  assert.equal(replaySame.status, 200);
  assert.equal(replaySame.body.data.idempotent, true);

  // Webhook rejects invalid signature and accepts valid signature
  const order2 = await request(app)
    .post('/api/v1/membership/create-order')
    .set('Authorization', `Bearer ${tokenB}`)
    .send({ planCode: 'gold', billingCycle: 'monthly' });
  const webhookPayload = JSON.stringify({
    orderId: order2.body.data.orderId,
    paymentId: 'pay_webhook_2',
    status: 'captured'
  });
  const badWebhook = await request(app)
    .post('/api/v1/membership/webhook')
    .set('Content-Type', 'application/json')
    .set('x-payment-signature', 'wrong')
    .send(webhookPayload);
  assert.equal(badWebhook.status, 401);

  const goodWebhookSig = crypto
    .createHmac('sha256', process.env.PAYMENT_WEBHOOK_SECRET)
    .update(webhookPayload)
    .digest('hex');
  const goodWebhook = await request(app)
    .post('/api/v1/membership/webhook')
    .set('Content-Type', 'application/json')
    .set('x-payment-signature', goodWebhookSig)
    .send(webhookPayload);
  assert.equal(goodWebhook.status, 200);
  const membB = await CustomerMembership.findOne({ userId: customerB._id, status: 'Active' });
  assert.ok(membB);

  // Customer A cannot cancel Customer B's membership
  const crossCancel = await request(app)
    .post('/api/v1/membership/cancel')
    .set('Authorization', `Bearer ${tokenA}`)
    .send({ membershipId: membB.membershipId });
  assert.equal(crossCancel.status, 404);
});

test('7. OTP attempt limit, generic forgot-password, and change-password currentPassword + session revocation', async () => {
  // Generic forgot-password response for unknown email (no enumeration)
  const unknownForgot = await request(app)
    .post('/api/v1/auth/forgot-password')
    .send({ email: 'nobody@spysalon.test' });
  assert.equal(unknownForgot.status, 200);

  const knownForgot = await request(app)
    .post('/api/v1/auth/forgot-password')
    .send({ email: customerA.email });
  assert.equal(knownForgot.status, 200);
  assert.equal(unknownForgot.body.message, knownForgot.body.message);

  // 5 invalid OTP attempts lock out / delete OTP
  for (let i = 0; i < 4; i++) {
    const attempt = await request(app)
      .post('/api/v1/auth/reset-password')
      .send({ email: customerA.email, otp: '000000', password: 'NewPassword123!' });
    assert.equal(attempt.status, 400);
  }
  const fifthAttempt = await request(app)
    .post('/api/v1/auth/reset-password')
    .send({ email: customerA.email, otp: '000000', password: 'NewPassword123!' });
  assert.equal(fifthAttempt.status, 400);
  assert.match(fifthAttempt.body.message, /Too many invalid OTP attempts/i);
  const remainingOtp = await Otp.findOne({ identifier: customerA.email, purpose: 'reset-password' });
  assert.equal(remainingOtp, null);

  // Create a refresh token session for customerA
  const rt = authService.generateRefreshToken(customerA);
  await authService.createSessionRecord(customerA, rt);

  // change-password without currentPassword fails
  const noCurr = await request(app)
    .put('/api/v1/user/profile/change-password')
    .set('Authorization', `Bearer ${tokenA}`)
    .send({ newPassword: 'NewPassword123!' });
  assert.equal(noCurr.status, 400);

  // change-password with wrong currentPassword fails
  const wrongCurr = await request(app)
    .post('/api/v1/auth/change-password')
    .set('Authorization', `Bearer ${tokenA}`)
    .send({ currentPassword: 'WrongPassword', newPassword: 'NewPassword123!' });
  assert.equal(wrongCurr.status, 401);

  // change-password with valid currentPassword succeeds & revokes refresh tokens
  const okChange = await request(app)
    .put('/api/v1/user/profile/change-password')
    .set('Authorization', `Bearer ${tokenA}`)
    .send({ currentPassword: 'Password123!', newPassword: 'NewPassword123!' });
  assert.equal(okChange.status, 200);

  const activeTokens = await RefreshToken.countDocuments({ user: customerA._id, isRevoked: false });
  assert.equal(activeTokens, 0);
});
