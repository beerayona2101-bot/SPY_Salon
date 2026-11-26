/**
 * Comprehensive Automated Verification Suite: Gender Field Update & Persistence
 * Tests all 10 mandatory scenarios against backend controllers and MongoDB Atlas.
 */
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const path = require('path');
const bcrypt = require('bcryptjs');

dotenv.config({ path: path.join(__dirname, '../.env'), override: true });

const User = require('../src/models/User');
const profileController = require('../src/controllers/profileController');

const results = [];

function recordResult(testName, passed, details = '') {
  results.push({ testName, status: passed ? 'PASS' : 'FAIL', details });
  console.log(`[${passed ? 'PASS' : 'FAIL'}] ${testName} ${details ? '- ' + details : ''}`);
}

// Mock Express req/res
function createMockReqRes(user, body = {}) {
  const req = {
    user,
    body,
    headers: {},
    app: {
      get: (k) => null // mock io
    }
  };
  let responseData = null;
  let statusCode = 200;
  let nextError = null;

  const res = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(payload) {
      responseData = payload;
      return this;
    }
  };

  const next = (err) => {
    nextError = err;
  };

  return { req, res, next, getResponse: () => responseData, getCode: () => statusCode, getError: () => nextError };
}

async function runTestSuite() {
  console.log('===============================================================');
  console.log('SPY SALON: GENDER UPDATE & PERSISTENCE VERIFICATION SUITE');
  console.log('===============================================================\n');

  const mongoUri = process.env.MONGO_URI;
  if (!mongoUri) {
    console.error('MONGO_URI is not defined in backend/.env');
    process.exit(1);
  }

  await mongoose.connect(mongoUri);
  console.log('[Setup] Connected to MongoDB Atlas successfully.');

  const testEmail = `test_gender_${Date.now()}@spysalon.test`;
  const otherEmail = `test_other_${Date.now()}@spysalon.test`;
  let testUser = null;
  let otherUser = null;

  try {
    // 0. Setup test customer
    testUser = await User.create({
      name: 'Gender Test Customer',
      email: testEmail,
      phone: '+91 99999 00001',
      password: 'password@123',
      gender: 'Female',
      role: 'customer',
      isVerified: true
    });

    otherUser = await User.create({
      name: 'Other Customer',
      email: otherEmail,
      phone: '+91 99999 00002',
      password: 'password@123',
      gender: 'Female',
      role: 'customer',
      isVerified: true
    });

    console.log(`[Setup] Created test users: ${testEmail}, ${otherEmail}\n`);

    // TEST 1: Female -> Male -> Save -> Refresh
    {
      const { req, res, next, getResponse } = createMockReqRes(testUser, { gender: 'Male' });
      await profileController.updateProfile(req, res, next);
      const resp = getResponse();
      const dbUser = await User.findById(testUser._id);
      const passed = resp?.success && dbUser.gender === 'Male';
      recordResult('Test 1: Female -> Male -> Save -> Refresh', passed, `DB gender: ${dbUser.gender}`);
    }

    // TEST 2: Male -> Female -> Save -> Refresh
    {
      const { req, res, next, getResponse } = createMockReqRes(testUser, { gender: 'Female' });
      await profileController.updateProfile(req, res, next);
      const resp = getResponse();
      const dbUser = await User.findById(testUser._id);
      const passed = resp?.success && dbUser.gender === 'Female';
      recordResult('Test 2: Male -> Female -> Save -> Refresh', passed, `DB gender: ${dbUser.gender}`);
    }

    // TEST 3: Select Other -> Save -> Refresh
    {
      const { req, res, next, getResponse } = createMockReqRes(testUser, { gender: 'Other' });
      await profileController.updateProfile(req, res, next);
      const resp = getResponse();
      const dbUser = await User.findById(testUser._id);
      const passed = resp?.success && dbUser.gender === 'Other';
      recordResult('Test 3: Select Other -> Save -> Refresh', passed, `DB gender: ${dbUser.gender}`);
    }

    // TEST 4: Select Non-Binary -> Save -> Refresh
    {
      const { req, res, next, getResponse } = createMockReqRes(testUser, { gender: 'Non-Binary' });
      await profileController.updateProfile(req, res, next);
      const resp = getResponse();
      const dbUser = await User.findById(testUser._id);
      const passed = resp?.success && dbUser.gender === 'Non-Binary';
      recordResult('Test 4: Select Non-Binary -> Save -> Refresh', passed, `DB gender: ${dbUser.gender}`);
    }

    // TEST 5: Select Prefer Not to Say -> Save -> Refresh
    {
      const { req, res, next, getResponse } = createMockReqRes(testUser, { gender: 'Prefer Not to Say' });
      await profileController.updateProfile(req, res, next);
      const resp = getResponse();
      const dbUser = await User.findById(testUser._id);
      const passed = resp?.success && dbUser.gender === 'Prefer Not to Say';
      recordResult('Test 5: Select Prefer Not to Say -> Save -> Refresh', passed, `DB gender: ${dbUser.gender}`);
    }

    // TEST 6: Change gender multiple times and verify persistence
    {
      const sequence = ['Male', 'Female', 'Non-Binary', 'Other'];
      let allPassed = true;
      for (const target of sequence) {
        const { req, res, next, getResponse } = createMockReqRes(testUser, { gender: target });
        await profileController.updateProfile(req, res, next);
        const dbUser = await User.findById(testUser._id);
        if (dbUser.gender !== target) allPassed = false;
      }
      const finalDb = await User.findById(testUser._id);
      const passed = allPassed && finalDb.gender === 'Other';
      recordResult('Test 6: Change gender multiple times and verify persistence', passed, `Final persisted: ${finalDb.gender}`);
    }

    // TEST 7: Verify updated gender after logout and login (re-query document via auth flow)
    {
      // Emulate login by finding user with matching credentials
      const queriedUser = await User.findOne({ email: testEmail }).select('+password');
      const passwordMatch = await queriedUser.matchPassword('password@123');
      const passed = passwordMatch && queriedUser.gender === 'Other';
      recordResult('Test 7: Verify updated gender after logout and login', passed, `Queried on login: ${queriedUser.gender}`);
    }

    // TEST 8: Verify invalid gender values are rejected appropriately
    {
      const { req, res, next, getError } = createMockReqRes(testUser, { gender: 'AlienRobot123' });
      await profileController.updateProfile(req, res, next);
      const err = getError();
      const passed = !!err && (err.statusCode === 400 || err.status === 400);
      recordResult('Test 8: Verify invalid gender values are rejected appropriately', passed, `Rejection error: ${err?.message}`);
    }

    // TEST 9: Verify unauthorized users cannot modify another customer's profile
    {
      // testUser sends update with body containing otherUser's ID or trying to impersonate
      const { req, res, next, getResponse } = createMockReqRes(testUser, { _id: otherUser._id, userId: otherUser._id, gender: 'Male' });
      await profileController.updateProfile(req, res, next);
      // otherUser's gender must still be 'Female'
      const otherDb = await User.findById(otherUser._id);
      const testDb = await User.findById(testUser._id);
      const passed = otherDb.gender === 'Female' && testDb.gender === 'Male';
      recordResult('Test 9: Verify unauthorized users cannot modify another customer profile', passed, `Target user untouched: ${otherDb.gender}`);
    }

    // TEST 10: Verify all other profile fields continue to save correctly
    {
      const fullUpdate = {
        name: 'Updated Name VIP',
        phone: '+91 99999 00099',
        gender: 'Female',
        dob: '1992-08-20',
        anniversary: '2020-11-15',
        address: 'Banjara Hills Road 12',
        emergencyContact: '+91 98888 77777',
        preferredLanguage: 'Telugu',
        preferredCommunication: 'SMS',
        notificationPreferences: { emailAlerts: true, smsAlerts: false }
      };
      const { req, res, next, getResponse } = createMockReqRes(testUser, fullUpdate);
      await profileController.updateProfile(req, res, next);
      const dbUser = await User.findById(testUser._id);
      const passed = dbUser.name === fullUpdate.name &&
                     dbUser.gender === 'Female' &&
                     dbUser.dob === fullUpdate.dob &&
                     dbUser.address === fullUpdate.address &&
                     dbUser.preferredLanguage === 'Telugu' &&
                     dbUser.preferredCommunication === 'SMS' &&
                     dbUser.notificationPreferences.smsAlerts === false;
      recordResult('Test 10: Verify all other profile fields continue to save correctly', passed, `Completeness: ${dbUser.profileCompleteness}%`);
    }

  } finally {
    // Cleanup test users
    if (testUser) await User.deleteOne({ _id: testUser._id });
    if (otherUser) await User.deleteOne({ _id: otherUser._id });
    console.log('\n[Teardown] Test users cleaned up from database.');
    await mongoose.disconnect();
    console.log('[Teardown] Disconnected from MongoDB.\n');
  }

  console.log('===============================================================');
  console.log('FINAL TEST SUMMARY:');
  const allPassed = results.every(r => r.status === 'PASS');
  console.log(`TOTAL: ${results.length} | PASSED: ${results.filter(r => r.status === 'PASS').length} | FAILED: ${results.filter(r => r.status === 'FAIL').length}`);
  console.log(`RESULT: ${allPassed ? 'ALL TESTS PASSED' : 'SOME TESTS FAILED'}`);
  console.log('===============================================================');

  if (!allPassed) process.exit(1);
}

runTestSuite().catch(err => {
  console.error('Test suite uncaught error:', err);
  process.exit(1);
});
