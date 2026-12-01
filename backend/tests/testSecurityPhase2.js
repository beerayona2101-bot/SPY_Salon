const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.JWT_SECRET = 'test_jwt_secret_key_for_phase_2_security_testing_64_bytes_minimum_length_123456';
process.env.JWT_REFRESH_SECRET = 'test_jwt_refresh_secret_key_for_phase_2_security_testing_64_bytes_minimum_987654';
process.env.CORS_ORIGIN = 'https://hairsalon.speshway.site';
process.env.NODE_ENV = 'test';

const createApp = require('../src/app');
const User = require('../src/models/User');
const ActivityLog = require('../src/models/ActivityLog');
const authService = require('../src/services/authService');
const { generateHotp } = require('../src/utils/totp');

let mongoServer;
let app;

const checkAllRoutesHaveZod = (stack, prefix = '', routerHasZod = false) => {
  const missing = [];
  let currentRouterHasZod = routerHasZod;

  for (const layer of stack) {
    if (layer.handle && layer.handle._isZodValidate) {
      currentRouterHasZod = true;
    }
    if (layer.route && layer.route.path) {
      const routeHasZod = layer.route.stack.some((s) => s.handle && s.handle._isZodValidate);
      if (!currentRouterHasZod && !routeHasZod) {
        const paths = Array.isArray(layer.route.path) ? layer.route.path : [layer.route.path];
        const methods = Object.keys(layer.route.methods).filter((m) => layer.route.methods[m]);
        for (const p of paths) {
          for (const m of methods) {
            const full = `${prefix}${p === '/' ? '' : p}`;
            if (full.startsWith('/api/v1')) {
              missing.push(`${m.toUpperCase()} ${full}`);
            }
          }
        }
      }
    } else if (layer.name === 'router' && layer.handle && layer.handle.stack) {
      const match = layer.regexp.source
        .replace('\\/?(?=\\/|$)', '')
        .replace(/\\\//g, '/')
        .replace(/^\^/, '')
        .replace(/\$$/, '');
      const subPrefix = match && !match.includes('(') ? `${prefix}${match}` : prefix;
      missing.push(...checkAllRoutesHaveZod(layer.handle.stack, subPrefix, currentRouterHasZod));
    }
  }
  return missing;
};

test.before(async () => {
  mongoServer = await MongoMemoryServer.create({ instance: { launchTimeout: 30000 } });
  await mongoose.connect(mongoServer.getUri());
  app = createApp();
});

test.after(async () => {
  await mongoose.disconnect();
  if (mongoServer) await mongoServer.stop();
});

test('1. Every /api/v1 route has zod .strict() validation attached', () => {
  const missing = checkAllRoutesHaveZod(app._router.stack);
  assert.deepEqual(missing, [], `Routes missing zod validation:\n${missing.join('\n')}`);
});

test('2. Access token lifetime is exactly 15 minutes (900 seconds)', async () => {
  const user = await User.create({
    name: 'TTL User',
    email: 'ttl@test.com',
    phone: '9666600001',
    password: 'Password123!',
    role: 'customer'
  });
  const token = authService.generateAccessToken(user);
  const decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
  assert.equal(decoded.exp - decoded.iat, 900);
});

test('3. Admin & Manager TOTP 2FA: encrypted secret, setup/verify, login enforcement, and replay protection', async () => {
  const admin = await User.create({
    name: '2FA Admin',
    email: '2faadmin@test.com',
    phone: '9666600002',
    password: 'Password123!',
    role: 'admin'
  });
  const token = authService.generateAccessToken(admin);

  const setupRes = await request(app)
    .post('/api/v1/auth/2fa/setup')
    .set('Authorization', `Bearer ${token}`)
    .send({});
  assert.equal(setupRes.status, 200);
  const secret = setupRes.body.data.secret;
  assert.ok(secret);

  // Stored secret in DB must be encrypted, not plaintext
  const dbAdmin = await User.findById(admin._id).select('+totpSecretEncrypted');
  assert.ok(dbAdmin.totpSecretEncrypted);
  assert.notEqual(dbAdmin.totpSecretEncrypted, secret);
  assert.ok(dbAdmin.totpSecretEncrypted.includes(':'));

  const step = Math.floor(Date.now() / 30000);
  const code1 = generateHotp(secret, step - 1);
  const verifyRes = await request(app)
    .post('/api/v1/auth/2fa/verify')
    .set('Authorization', `Bearer ${token}`)
    .send({ code: code1 });
  assert.equal(verifyRes.status, 200);

  // Login without TOTP -> 401
  const noTotp = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: '2faadmin@test.com', password: 'Password123!' });
  assert.equal(noTotp.status, 401);

  // Login with replayed code1 -> 401
  const replayTotp = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: '2faadmin@test.com', password: 'Password123!', totpCode: code1 });
  assert.equal(replayTotp.status, 401);

  // Login with fresh current-step code -> 200
  const code2 = generateHotp(secret, step);
  const okLogin = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: '2faadmin@test.com', password: 'Password123!', totpCode: code2 });
  assert.equal(okLogin.status, 200);
});

test('4. ActivityLog is strictly append-only (updates and deletes rejected)', async () => {
  const log = await ActivityLog.create({
    action: 'Price Updated',
    details: 'Updated Haircut price',
    user: 'Admin'
  });

  await assert.rejects(
    () => ActivityLog.updateOne({ _id: log._id }, { $set: { details: 'Tampered' } }),
    /append-only/
  );
  await assert.rejects(
    () => ActivityLog.deleteOne({ _id: log._id }),
    /append-only/
  );
  await assert.rejects(
    () => ActivityLog.findOneAndDelete({ _id: log._id }),
    /append-only/
  );
});

test('5. Nodemailer 10.x + mock jsonTransport sends password reset OTP email', async () => {
  const emailService = require('../src/services/emailService');
  const info = await emailService.sendPasswordResetOtpEmail({
    email: 'otpcheck@test.com',
    name: 'OTP Tester',
    otp: '482910'
  });
  assert.equal(info.success, true);
  assert.ok(info.messageId);
});
