const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.JWT_SECRET = 'test_jwt_secret_key_for_phase_1b_security_testing_64_bytes_minimum_length_123456';
process.env.JWT_REFRESH_SECRET = 'test_jwt_refresh_secret_key_for_phase_1b_security_testing_64_bytes_minimum_987654';
process.env.PUBLIC_BOOK_IP_LIMIT = '50';
process.env.PUBLIC_BOOK_PHONE_LIMIT = '50';
process.env.NODE_ENV = 'test';

const User = require('../src/models/User');
const Service = require('../src/models/Service');
const Branch = require('../src/models/Branch');
const Employee = require('../src/models/Employee');
const Appointment = require('../src/models/Appointment');
const Transaction = require('../src/models/Transaction');

const authService = require('../src/services/authService');
const errorHandler = require('../src/middlewares/errorHandler');
const adminRoutes = require('../src/routes/adminRoutes');
const employeeRoutes = require('../src/routes/employeeRoutes');
const userRoutes = require('../src/routes/userRoutes');
const publicRoutes = require('../src/routes/publicRoutes');

let mongoServer;
let app;
let branchA, branchB;
let adminUser, managerA, receptionistA, managerNoBranch, employeeUser, customerUser;
let adminToken, managerAToken, receptionistAToken, managerNoBranchToken, employeeToken, customerToken;

const buildTestApp = () => {
  const testApp = express();
  testApp.use(express.json({ limit: '1mb' }));
  testApp.use('/api/v1/admin', adminRoutes);
  testApp.use('/api/v1/employee', employeeRoutes);
  testApp.use('/api/v1/user', userRoutes);
  testApp.use('/api/v1', publicRoutes);
  testApp.use(errorHandler);
  return testApp;
};

test.before(async () => {
  mongoServer = await MongoMemoryServer.create({ instance: { launchTimeout: 30000 } });
  await mongoose.connect(mongoServer.getUri());
  await Appointment.syncIndexes();
  app = buildTestApp();

  branchA = await Branch.create({ name: 'Jubilee Hills', code: 'JH', address: 'Road 36', city: 'Hyderabad', email: 'jh@spysalon.test', phone: '9990000010', isActive: true });
  branchB = await Branch.create({ name: 'Banjara Hills', code: 'BH', address: 'Road 12', city: 'Hyderabad', email: 'bh@spysalon.test', phone: '9990000011', isActive: true });

  await Service.create({ name: 'Signature Cut', slug: 'signature-cut', category: 'Hair', price: 1200, discountPrice: 1200, durationMinutes: 30, isActive: true });
  await Employee.create({ name: 'Meera', empCode: 'EMP-4001', email: 'meera@spysalon.test', phone: '9990000040', role: 'Stylist', branchId: branchA._id.toString(), status: 'Active' });

  adminUser = await User.create({ name: 'Admin', email: 'admin1b@test.com', phone: '9000000001', password: 'Password123!', role: 'admin' });
  managerA = await User.create({ name: 'Manager A', email: 'mgrA@test.com', phone: '9000000002', password: 'Password123!', role: 'manager', branchId: branchA._id.toString() });
  receptionistA = await User.create({ name: 'Receptionist A', email: 'recA@test.com', phone: '9000000003', password: 'Password123!', role: 'receptionist', branchId: branchA._id.toString() });
  managerNoBranch = await User.create({ name: 'Manager NoBranch', email: 'mgrNB@test.com', phone: '9000000004', password: 'Password123!', role: 'manager', branchId: null });
  employeeUser = await User.create({ name: 'Employee', email: 'emp1b@test.com', phone: '9000000005', password: 'Password123!', role: 'employee', branchId: branchA._id.toString() });
  customerUser = await User.create({ name: 'Customer', email: 'cust1b@test.com', phone: '9000000006', password: 'Password123!', role: 'customer' });

  adminToken = authService.generateAccessToken(adminUser);
  managerAToken = authService.generateAccessToken(managerA);
  receptionistAToken = authService.generateAccessToken(receptionistA);
  managerNoBranchToken = authService.generateAccessToken(managerNoBranch);
  employeeToken = authService.generateAccessToken(employeeUser);
  customerToken = authService.generateAccessToken(customerUser);
});

test.after(async () => {
  await mongoose.disconnect();
  if (mongoServer) await mongoServer.stop();
});

test('1. Atomic slot booking: 5 concurrent requests for same specialist+slot -> exactly 1 succeeds (201), 4 fail (409)', async () => {
  const phones = ['9111100001', '9111100002', '9111100003', '9111100004', '9111100005'];
  const users = await Promise.all(
    phones.map((ph, i) => User.create({
      name: `Concurrent ${i}`,
      email: `conc${i}@test.com`,
      phone: ph,
      password: 'Password123!',
      role: 'customer'
    }))
  );
  const tokens = users.map(u => authService.generateAccessToken(u));

  const responses = await Promise.all(
    tokens.map((tok, i) =>
      request(app)
        .post('/api/v1/appointments/public-book')
        .set('Authorization', `Bearer ${tok}`)
        .send({
          customerName: `Concurrent ${i}`,
          customerPhone: phones[i],
          branch: 'Jubilee Hills',
          service: 'Signature Cut',
          specialistName: 'Meera',
          appointmentDate: '2099-12-30',
          appointmentTime: '11:00 AM'
        })
    )
  );

  const createdCount = responses.filter(r => r.status === 201).length;
  const conflictCount = responses.filter(r => r.status === 409).length;
  assert.equal(createdCount, 1);
  assert.equal(conflictCount, 4);

  const dbCount = await Appointment.countDocuments({
    appointmentDate: '2099-12-30',
    appointmentTime: '11:00 AM',
    status: { $ne: 'Cancelled' }
  });
  assert.equal(dbCount, 1);
});

test('2. Role x Branch isolation matrix: cross-branch returns 404, unassigned manager returns 403, customer/employee returns 403', async () => {
  const empB = await Employee.create({
    name: 'BranchB Stylist',
    empCode: 'EMP-B-1',
    email: 'empB@spysalon.test',
    phone: '9990000099',
    role: 'Stylist',
    branchId: branchB._id.toString(),
    status: 'Active'
  });

  const apptA = await Appointment.create({
    bookingId: 'SPY-BR-A',
    customerName: 'Client A',
    customerPhone: '9222200001',
    branch: 'Jubilee Hills',
    branchId: branchA._id.toString(),
    service: 'Signature Cut',
    appointmentDate: '2099-12-31',
    appointmentTime: '10:00 AM',
    status: 'Confirmed'
  });
  const apptB = await Appointment.create({
    bookingId: 'SPY-BR-B',
    customerName: 'Client B',
    customerPhone: '9222200002',
    branch: 'Banjara Hills',
    branchId: branchB._id.toString(),
    service: 'Signature Cut',
    appointmentDate: '2099-12-31',
    appointmentTime: '11:00 AM',
    status: 'Confirmed'
  });

  const txnB = await Transaction.create({
    txnId: 'TXN-BR-B',
    type: 'Credited',
    category: 'Service',
    description: 'Signature Cut',
    amount: 1200,
    paymentMethod: 'Cash',
    branchId: branchB._id.toString(),
    status: 'Completed'
  });

  // customer & employee blocked from /admin/* (403)
  assert.equal((await request(app).get('/api/v1/admin/appointments').set('Authorization', `Bearer ${customerToken}`)).status, 403);
  assert.equal((await request(app).get('/api/v1/admin/appointments').set('Authorization', `Bearer ${employeeToken}`)).status, 403);

  // manager without branchId fails closed (403)
  assert.equal((await request(app).get('/api/v1/admin/appointments').set('Authorization', `Bearer ${managerNoBranchToken}`)).status, 403);

  // managerA querying ?branchId=branchB is forced to branchA only
  const mgrList = await request(app)
    .get(`/api/v1/admin/appointments?branchId=${branchB._id}`)
    .set('Authorization', `Bearer ${managerAToken}`);
  assert.equal(mgrList.status, 200);
  const mgrIds = mgrList.body.data.map(a => a.bookingId);
  assert.ok(mgrIds.includes('SPY-BR-A'));
  assert.ok(!mgrIds.includes('SPY-BR-B'));

  // managerA & receptionistA cross-branch ID access -> 404
  assert.equal((await request(app).put(`/api/v1/admin/appointments/${apptB._id}`).set('Authorization', `Bearer ${managerAToken}`).send({ status: 'Completed' })).status, 404);
  assert.equal((await request(app).put(`/api/v1/admin/appointments/${apptB._id}`).set('Authorization', `Bearer ${receptionistAToken}`).send({ status: 'Completed' })).status, 404);
  assert.equal((await request(app).get(`/api/v1/admin/employees/${empB._id}`).set('Authorization', `Bearer ${managerAToken}`)).status, 404);
  assert.equal((await request(app).delete(`/api/v1/admin/transactions/${txnB._id}`).set('Authorization', `Bearer ${managerAToken}`)).status, 404);

  // managerA same-branch access -> 200
  assert.equal((await request(app).put(`/api/v1/admin/appointments/${apptA._id}`).set('Authorization', `Bearer ${managerAToken}`).send({ status: 'Completed' })).status, 200);

  // admin unrestricted across branches -> 200
  assert.equal((await request(app).get(`/api/v1/admin/employees/${empB._id}`).set('Authorization', `Bearer ${adminToken}`)).status, 200);
  assert.equal((await request(app).put(`/api/v1/admin/appointments/${apptB._id}`).set('Authorization', `Bearer ${adminToken}`).send({ status: 'Completed' })).status, 200);
});

test('3. Cancelled appointment slot can be rebooked by another customer', async () => {
  const c1 = await User.create({ name: 'Rebook 1', email: 'rb1@test.com', phone: '9333300001', password: 'Password123!', role: 'customer' });
  const c2 = await User.create({ name: 'Rebook 2', email: 'rb2@test.com', phone: '9333300002', password: 'Password123!', role: 'customer' });
  const t1 = authService.generateAccessToken(c1);
  const t2 = authService.generateAccessToken(c2);

  const b1 = await request(app)
    .post('/api/v1/appointments/public-book')
    .set('Authorization', `Bearer ${t1}`)
    .send({
      customerName: 'Rebook 1',
      customerPhone: '9333300001',
      branch: 'Jubilee Hills',
      service: 'Signature Cut',
      specialistName: 'Meera',
      appointmentDate: '2099-12-29',
      appointmentTime: '02:00 PM'
    });
  assert.equal(b1.status, 201);

  // Cancel via user or admin
  await Appointment.findByIdAndUpdate(b1.body.data._id, { status: 'Cancelled', slotKeys: [] });

  // Second customer can now book the exact same slot
  const b2 = await request(app)
    .post('/api/v1/appointments/public-book')
    .set('Authorization', `Bearer ${t2}`)
    .send({
      customerName: 'Rebook 2',
      customerPhone: '9333300002',
      branch: 'Jubilee Hills',
      service: 'Signature Cut',
      specialistName: 'Meera',
      appointmentDate: '2099-12-29',
      appointmentTime: '02:00 PM'
    });
  assert.equal(b2.status, 201);
});

test('4. Permission matrix: receptionist restrictions, employee isolation/no-revenue/no-customers, customer 2h cancel cutoff', async () => {
  // Receptionist cannot change prices/services, offers, staff, or view reports (403)
  assert.equal((await request(app).post('/api/v1/admin/services').set('Authorization', `Bearer ${receptionistAToken}`).send({ name: 'Hack' })).status, 403);
  assert.equal((await request(app).get('/api/v1/admin/offers').set('Authorization', `Bearer ${receptionistAToken}`)).status, 403);
  assert.equal((await request(app).get('/api/v1/admin/employees').set('Authorization', `Bearer ${receptionistAToken}`)).status, 403);
  assert.equal((await request(app).get('/api/v1/admin/analytics').set('Authorization', `Bearer ${receptionistAToken}`)).status, 403);
  assert.equal((await request(app).get('/api/v1/admin/export/appointments').set('Authorization', `Bearer ${receptionistAToken}`)).status, 403);
  // Receptionist CAN take payments / view transactions in own branch
  assert.equal((await request(app).get('/api/v1/admin/transactions').set('Authorization', `Bearer ${receptionistAToken}`)).status, 200);

  // Employee cannot access customer lists (403)
  assert.equal((await request(app).get('/api/v1/employee/customers').set('Authorization', `Bearer ${employeeToken}`)).status, 403);

  // Employee only sees own assigned appointments (without revenue fields) & gets 404 for other staff bookings
  await Appointment.create({
    bookingId: 'SPY-EMP-OWN',
    customerName: 'Own Client',
    customerPhone: '9444400001',
    branch: 'Jubilee Hills',
    branchId: branchA._id.toString(),
    service: 'Signature Cut',
    specialistName: 'Employee',
    specialistId: employeeUser._id.toString(),
    price: 1200,
    finalAmount: 1200,
    appointmentDate: '2099-12-28',
    appointmentTime: '11:00 AM',
    status: 'Confirmed'
  });
  const otherStaffAppt = await Appointment.create({
    bookingId: 'SPY-EMP-OTHER',
    customerName: 'Other Client',
    customerPhone: '9444400002',
    branch: 'Jubilee Hills',
    branchId: branchA._id.toString(),
    service: 'Signature Cut',
    specialistName: 'Meera',
    price: 1200,
    finalAmount: 1200,
    appointmentDate: '2099-12-28',
    appointmentTime: '12:00 PM',
    status: 'Confirmed'
  });

  const empList = await request(app).get('/api/v1/employee/appointments').set('Authorization', `Bearer ${employeeToken}`);
  assert.equal(empList.status, 200);
  const empIds = empList.body.data.map(a => a.bookingId);
  assert.ok(empIds.includes('SPY-EMP-OWN'));
  assert.ok(!empIds.includes('SPY-EMP-OTHER'));
  const ownRec = empList.body.data.find(a => a.bookingId === 'SPY-EMP-OWN');
  assert.equal(ownRec.price, undefined);
  assert.equal(ownRec.finalAmount, undefined);

  const otherUpdate = await request(app)
    .put(`/api/v1/employee/appointments/${otherStaffAppt._id}/status`)
    .set('Authorization', `Bearer ${employeeToken}`)
    .send({ status: 'Completed' });
  assert.equal(otherUpdate.status, 404);

  // Customer cannot cancel own booking within 2 hours of start
  const soonDate = new Date(Date.now() + 30 * 60 * 1000); // 30 minutes from now
  const kolkataDate = soonDate.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const kolkataTime = soonDate.toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true });
  const soonAppt = await Appointment.create({
    bookingId: 'SPY-SOON-1',
    customerId: customerUser._id.toString(),
    customerName: customerUser.name,
    customerPhone: customerUser.phone,
    branch: 'Jubilee Hills',
    branchId: branchA._id.toString(),
    service: 'Signature Cut',
    appointmentDate: kolkataDate,
    appointmentTime: kolkataTime,
    status: 'Confirmed'
  });

  const lateCancel = await request(app)
    .post(`/api/v1/user/appointments/${soonAppt._id}/cancel`)
    .set('Authorization', `Bearer ${customerToken}`)
    .send({ reason: 'Too late' });
  assert.equal(lateCancel.status, 400);
});
