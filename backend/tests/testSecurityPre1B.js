const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const express = require('express');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.JWT_SECRET = 'test_jwt_secret_key_for_pre_1b_security_testing_64_bytes_minimum_length_123456';
process.env.JWT_REFRESH_SECRET = 'test_jwt_refresh_secret_key_for_pre_1b_security_testing_64_bytes_minimum_987654';
process.env.RAZORPAY_KEY_SECRET = 'test_razorpay_secret_key_pre1b';
process.env.PAYMENT_WEBHOOK_SECRET = 'test_webhook_secret_key_pre1b';
process.env.PUBLIC_BOOK_IP_LIMIT = '20';
process.env.PUBLIC_BOOK_PHONE_LIMIT = '4';
process.env.NODE_ENV = 'test';

const User = require('../src/models/User');
const Service = require('../src/models/Service');
const Branch = require('../src/models/Branch');
const Employee = require('../src/models/Employee');
const Offer = require('../src/models/Offer');
const Otp = require('../src/models/Otp');
const Appointment = require('../src/models/Appointment');
const MembershipPlan = require('../src/models/MembershipPlan');
const CustomerMembership = require('../src/models/CustomerMembership');
const WebhookEvent = require('../src/models/WebhookEvent');

const authService = require('../src/services/authService');
const errorHandler = require('../src/middlewares/errorHandler');
const membershipRoutes = require('../src/routes/membershipRoutes');
const publicRoutes = require('../src/routes/publicRoutes');

let mongoServer;
let app;
let customerA, tokenA;

const buildTestApp = () => {
  const testApp = express();
  testApp.use('/api/v1/membership/webhook', express.raw({ type: 'application/json', limit: '256kb' }));
  testApp.use('/api/v1/appointments/webhook', express.raw({ type: 'application/json', limit: '256kb' }));
  testApp.use(express.json({ limit: '1mb' }));
  testApp.use('/api/v1/membership', membershipRoutes);
  testApp.use('/api/v1', publicRoutes);
  testApp.use(errorHandler);
  return testApp;
};

test.before(async () => {
  mongoServer = await MongoMemoryServer.create({ instance: { launchTimeout: 30000 } });
  await mongoose.connect(mongoServer.getUri());
  await WebhookEvent.syncIndexes();
  app = buildTestApp();

  customerA = await User.create({
    name: 'Customer Pre1B',
    email: 'pre1b@spysalon.test',
    phone: '9876500001',
    password: 'Password123!',
    role: 'customer'
  });
  tokenA = authService.generateAccessToken(customerA);

  await Branch.create({ name: 'Jubilee Hills', code: 'JH', address: 'Road 36', city: 'Hyderabad', email: 'jh@spysalon.test', phone: '9990000010', isActive: true });
  await Service.create({ name: 'Royal Facial', slug: 'royal-facial', category: 'Facials', price: 2000, discountPrice: 2000, durationMinutes: 60, isActive: true });
  await Employee.create({ name: 'Asha', empCode: 'EMP-3001', email: 'asha@spysalon.test', phone: '9990000030', role: 'Stylist', status: 'Active' });
  await MembershipPlan.create({
    code: 'gold',
    name: 'Gold VIP Membership',
    badge: '👑 Gold Member',
    monthlyPrice: 4000,
    yearlyPrice: 40000,
    discountPercentage: 20,
    isActive: true
  });
});

test.after(async () => {
  await mongoose.disconnect();
  if (mongoServer) await mongoServer.stop();
});

test('1. Raw-body webhooks: valid raw signature accepted, modified payload returns 401, duplicate event deduplicated', async () => {
  const orderRes = await request(app)
    .post('/api/v1/membership/create-order')
    .set('Authorization', `Bearer ${tokenA}`)
    .send({ planCode: 'gold', billingCycle: 'monthly' });
  assert.equal(orderRes.status, 201);
  const { orderId } = orderRes.body.data;

  const rawPayload = JSON.stringify({
    orderId,
    paymentId: 'pay_raw_1',
    status: 'captured'
  });

  const sig = crypto.createHmac('sha256', process.env.PAYMENT_WEBHOOK_SECRET).update(rawPayload).digest('hex');

  // Modified payload with original signature -> 401
  const tamperedPayload = JSON.stringify({
    orderId,
    paymentId: 'pay_raw_1',
    status: 'captured',
    tampered: true
  });
  const badRes = await request(app)
    .post('/api/v1/membership/webhook')
    .set('Content-Type', 'application/json')
    .set('x-payment-signature', sig)
    .send(tamperedPayload);
  assert.equal(badRes.status, 401);

  // Valid raw payload -> 200
  const okRes = await request(app)
    .post('/api/v1/membership/webhook')
    .set('Content-Type', 'application/json')
    .set('x-payment-signature', sig)
    .set('x-webhook-event-id', 'evt_raw_1')
    .send(rawPayload);
  assert.equal(okRes.status, 200);
  const active = await CustomerMembership.findOne({ userId: customerA._id, status: 'Active' });
  assert.ok(active);

  // Duplicate event -> deduplicated
  const dupRes = await request(app)
    .post('/api/v1/membership/webhook')
    .set('Content-Type', 'application/json')
    .set('x-payment-signature', sig)
    .set('x-webhook-event-id', 'evt_raw_1')
    .send(rawPayload);
  assert.equal(dupRes.status, 200);
  assert.equal(dupRes.body.data.deduplicated, true);
});

test('2. Paid public-book create-order, verify-payment, and replay on another booking = 409', async () => {
  const o1 = await request(app)
    .post('/api/v1/appointments/create-order')
    .set('Authorization', `Bearer ${tokenA}`)
    .send({
      customerName: customerA.name,
      customerPhone: '9876500001',
      service: 'Royal Facial',
      appointmentDate: '2099-12-26',
      appointmentTime: '11:00 AM',
      price: 1
    });
  assert.equal(o1.status, 201);
  assert.equal(o1.body.data.amount, 2000);

  const sig1 = crypto
    .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
    .update(`${o1.body.data.orderId}|pay_apt_1`)
    .digest('hex');

  // Wrong amount rejected
  const badAmt = await request(app)
    .post('/api/v1/appointments/verify-payment')
    .set('Authorization', `Bearer ${tokenA}`)
    .send({ bookingId: o1.body.data.bookingId, orderId: o1.body.data.orderId, paymentId: 'pay_apt_1', signature: sig1, amount: 1 });
  assert.equal(badAmt.status, 400);

  // Valid verify succeeds
  const okPay = await request(app)
    .post('/api/v1/appointments/verify-payment')
    .set('Authorization', `Bearer ${tokenA}`)
    .send({ bookingId: o1.body.data.bookingId, orderId: o1.body.data.orderId, paymentId: 'pay_apt_1', signature: sig1, customerPhone: '9876500001', amount: 2000 });
  assert.equal(okPay.status, 200);
  assert.equal(okPay.body.data.paymentStatus, 'Paid');

  // Second booking trying to replay pay_apt_1 -> 409
  const o2 = await request(app)
    .post('/api/v1/appointments/create-order')
    .set('Authorization', `Bearer ${tokenA}`)
    .send({
      customerName: customerA.name,
      customerPhone: '9876500001',
      service: 'Royal Facial',
      appointmentDate: '2099-12-27',
      appointmentTime: '12:00 PM'
    });
  assert.equal(o2.status, 201);

  const sig2 = crypto
    .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
    .update(`${o2.body.data.orderId}|pay_apt_1`)
    .digest('hex');
  const replay = await request(app)
    .post('/api/v1/appointments/verify-payment')
    .set('Authorization', `Bearer ${tokenA}`)
    .send({ bookingId: o2.body.data.bookingId, orderId: o2.body.data.orderId, paymentId: 'pay_apt_1', signature: sig2 });
  assert.equal(replay.status, 409);
});

test('3. Coupons validated server-side (expiry, usageLimit, perUserLimit)', async () => {
  await Offer.create({
    title: 'Expired',
    code: 'EXPIRED10',
    discountPercentage: 10,
    description: 'Old',
    validUntil: new Date(Date.now() - 86400000),
    isActive: true
  });
  await Offer.create({
    title: 'VIP25',
    code: 'VIP25',
    discountPercentage: 25,
    description: '25% off',
    validUntil: new Date(Date.now() + 86400000),
    usageLimit: 5,
    perUserLimit: 1,
    isActive: true
  });

  const expRes = await request(app)
    .post('/api/v1/membership/create-order')
    .set('Authorization', `Bearer ${tokenA}`)
    .send({ planCode: 'gold', billingCycle: 'monthly', couponCode: 'EXPIRED10' });
  assert.equal(expRes.status, 400);

  const validRes = await request(app)
    .post('/api/v1/membership/create-order')
    .set('Authorization', `Bearer ${tokenA}`)
    .send({ planCode: 'gold', billingCycle: 'monthly', couponCode: 'VIP25' });
  assert.equal(validRes.status, 201);
  assert.equal(validRes.body.data.discountAmount, 1000);
  assert.equal(validRes.body.data.amount, 3000);

  // Per-user limit = 1 -> second attempt rejected
  const secondUse = await request(app)
    .post('/api/v1/membership/create-order')
    .set('Authorization', `Bearer ${tokenA}`)
    .send({ planCode: 'gold', billingCycle: 'monthly', couponCode: 'VIP25' });
  assert.equal(secondUse.status, 400);
});

test('4. public-book abuse: guest requires phone OTP, pending unpaid cap (429), and phone rate limit (429)', async () => {
  const noOtp = await request(app)
    .post('/api/v1/appointments/public-book')
    .send({
      customerName: 'Guest One',
      customerPhone: '9777700001',
      branch: 'Jubilee Hills',
      service: 'Royal Facial',
      specialistName: 'Asha',
      appointmentDate: '2099-12-28',
      appointmentTime: '10:00 AM'
    });
  assert.equal(noOtp.status, 401);

  // Seed 2 pending unpaid bookings for 9777700002 -> 3rd returns 429
  for (let i = 0; i < 2; i++) {
    await Appointment.create({
      bookingId: `SPY-PEND-${i}`,
      customerName: 'Guest Two',
      customerPhone: '9777700002',
      branch: 'Jubilee Hills',
      service: 'Royal Facial',
      appointmentDate: '2099-12-28',
      appointmentTime: `${10 + i}:00 AM`,
      status: 'Pending',
      paymentStatus: 'Pending'
    });
  }
  await Otp.create({
    identifier: '9777700002',
    hashedOtp: crypto.createHash('sha256').update('112233').digest('hex'),
    expiresAt: new Date(Date.now() + 5 * 60 * 1000),
    purpose: 'verification'
  });
  const capRes = await request(app)
    .post('/api/v1/appointments/public-book')
    .send({
      customerName: 'Guest Two',
      customerPhone: '9777700002',
      branch: 'Jubilee Hills',
      service: 'Royal Facial',
      specialistName: 'Asha',
      appointmentDate: '2099-12-28',
      appointmentTime: '03:00 PM',
      phoneOtp: '112233'
    });
  assert.equal(capRes.status, 429);

  // Per-phone rate limiter (PUBLIC_BOOK_PHONE_LIMIT = 4) -> 5th request returns 429
  for (let i = 0; i < 4; i++) {
    await request(app)
      .post('/api/v1/appointments/public-book')
      .send({
        customerName: 'Rate Limit',
        customerPhone: '9777700009',
        branch: 'Jubilee Hills',
        service: 'Royal Facial',
        appointmentDate: '2099-12-29',
        appointmentTime: '04:00 PM'
      });
  }
  const rateLimited = await request(app)
    .post('/api/v1/appointments/public-book')
    .send({
      customerName: 'Rate Limit',
      customerPhone: '9777700009',
      branch: 'Jubilee Hills',
      service: 'Royal Facial',
      appointmentDate: '2099-12-29',
      appointmentTime: '04:00 PM'
    });
  assert.equal(rateLimited.status, 429);
});
