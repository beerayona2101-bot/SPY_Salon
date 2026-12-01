const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.JWT_SECRET = 'test_jwt_secret_key_for_phase_1c_security_testing_64_bytes_minimum_length_123456';
process.env.JWT_REFRESH_SECRET = 'test_jwt_refresh_secret_key_for_phase_1c_security_testing_64_bytes_minimum_987654';
process.env.CORS_ORIGIN = 'https://hairsalon.speshway.site';
process.env.NODE_ENV = 'test';

const { validateEnv } = require('../src/config/env');
const createApp = require('../src/app');
const User = require('../src/models/User');
const RefreshToken = require('../src/models/RefreshToken');
const authService = require('../src/services/authService');

let mongoServer;
let app;

const PUBLIC_ALLOWLIST = new Set([
  'GET /health',
  'GET /api/v1/health',
  'GET /api/health',
  'POST /api/v1/auth/register',
  'POST /api/v1/auth/login',
  'POST /api/v1/auth/send-otp',
  'POST /api/v1/auth/verify-otp',
  'POST /api/v1/auth/forgot-password',
  'POST /api/v1/auth/reset-password',
  'POST /api/v1/auth/refresh',
  'POST /api/v1/auth/logout',
  'GET /api/v1/landing-settings',
  'GET /api/v1/public/landing-settings',
  'GET /api/v1/services',
  'GET /api/v1/services/:id',
  'GET /api/v1/specialists',
  'GET /api/v1/reviews',
  'POST /api/v1/reviews',
  'GET /api/v1/branches',
  'GET /api/v1/offers',
  'GET /api/v1/appointments/booked-slots',
  'POST /api/v1/appointments/public-book',
  'POST /api/v1/appointments/create-order',
  'POST /api/v1/appointments/verify-payment',
  'POST /api/v1/appointments/webhook',
  'POST /api/v1/contact',
  'GET /api/v1/membership/plans',
  'GET /api/v1/membership/plan/:tier',
  'POST /api/v1/membership/webhook',
  'GET /api/v1/enquiry-templates/',
  'GET /api/v1/enquiry-templates',
  'GET /api/v1/whatsapp/webhook',
  'POST /api/v1/whatsapp/webhook',
  'GET /api/v1/whatsapp/status/:enquiryId',
  'GET /api/v1/whatsapp/logs',
  'POST /api/v1/whatsapp/send-test',
  'GET /api/v1/upload/file/:imageId'
]);

const collectRoutes = (stack, prefix = '') => {
  const routes = [];
  for (const layer of stack) {
    if (layer.route && layer.route.path) {
      const paths = Array.isArray(layer.route.path) ? layer.route.path : [layer.route.path];
      const methods = Object.keys(layer.route.methods).filter((m) => layer.route.methods[m]);
      for (const p of paths) {
        const fullPath = `${prefix}${p === '/' ? '' : p}` || '/';
        for (const method of methods) {
          routes.push({ method: method.toUpperCase(), path: fullPath });
        }
      }
    } else if (layer.name === 'router' && layer.handle && layer.handle.stack) {
      const match = layer.regexp.source
        .replace('\\/?(?=\\/|$)', '')
        .replace(/\\\//g, '/')
        .replace(/^\^/, '')
        .replace(/\$$/, '');
      const subPrefix = match && !match.includes('(') ? `${prefix}${match}` : prefix;
      routes.push(...collectRoutes(layer.handle.stack, subPrefix));
    }
  }
  return routes;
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

test('1. env.js rejects missing, placeholder, identical, and <64-byte secrets', () => {
  assert.throws(() => validateEnv({}), /Missing required/);
  assert.throws(() => validateEnv({
    MONGO_URI: 'mongodb://localhost/test',
    JWT_SECRET: 'placeholder_' + 'a'.repeat(60),
    JWT_REFRESH_SECRET: 'b'.repeat(70),
    CORS_ORIGIN: 'https://example.com'
  }), /placeholder/);
  assert.throws(() => validateEnv({
    MONGO_URI: 'mongodb://localhost/test',
    JWT_SECRET: 'a'.repeat(70),
    JWT_REFRESH_SECRET: 'a'.repeat(70),
    CORS_ORIGIN: 'https://example.com'
  }), /distinct/);
  assert.throws(() => validateEnv({
    MONGO_URI: 'mongodb://localhost/test',
    JWT_SECRET: 'short',
    JWT_REFRESH_SECRET: 'b'.repeat(70),
    CORS_ORIGIN: 'https://example.com'
  }), /64 bytes/);

  assert.equal(validateEnv({
    MONGO_URI: 'mongodb://localhost/test',
    JWT_SECRET: 'x'.repeat(64),
    JWT_REFRESH_SECRET: 'y'.repeat(64),
    CORS_ORIGIN: 'https://hairsalon.speshway.site'
  }), true);
});

test('2. Express hardening: x-powered-by off, CSP header set, >100kb JSON rejected, zod .strict() rejects extra fields', async () => {
  const health = await request(app).get('/health');
  assert.equal(health.status, 200);
  assert.equal(health.headers['x-powered-by'], undefined);
  assert.ok(health.headers['content-security-policy']);

  const huge = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'a@b.com', password: 'x'.repeat(120 * 1024) });
  assert.equal(huge.status, 413);

  const strictReject = await request(app)
    .post('/api/v1/auth/register')
    .send({
      name: 'Strict Test',
      email: 'strict@test.com',
      phone: '9555500001',
      password: 'Password123!',
      role: 'admin'
    });
  assert.equal(strictReject.status, 400);
});

test('3. RefreshToken stores only hash, rotates, detects reuse, and bumps tokenVersion', async () => {
  const user = await User.create({
    name: 'Refresh User',
    email: 'refresh1c@test.com',
    phone: '9555500002',
    password: 'Password123!',
    role: 'customer'
  });

  const loginRes = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'refresh1c@test.com', password: 'Password123!' });
  assert.equal(loginRes.status, 200);
  const { token: access1, refreshToken: rt1 } = loginRes.body.data;

  // Stored RefreshToken must NOT contain plaintext token
  const stored = await RefreshToken.findOne({ user: user._id });
  assert.equal(stored.token, undefined);
  assert.ok(stored.tokenHash);

  // Rotate rt1 -> rt2
  const rotRes = await request(app)
    .post('/api/v1/auth/refresh')
    .send({ refreshToken: rt1 });
  assert.equal(rotRes.status, 200);
  const rt2 = rotRes.body.data.refreshToken;
  assert.notEqual(rt2, rt1);

  // Reuse rt1 -> revokes all sessions & bumps tokenVersion -> access1 immediately invalid
  const reuseRes = await request(app)
    .post('/api/v1/auth/refresh')
    .send({ refreshToken: rt1 });
  assert.equal(reuseRes.status, 401);

  const meRes = await request(app)
    .get('/api/v1/auth/me')
    .set('Authorization', `Bearer ${access1}`);
  assert.equal(meRes.status, 401);
});

test('4. Auto-route inventory: every non-public route returns 401 without a token', async () => {
  const allRoutes = collectRoutes(app._router.stack);
  assert.ok(allRoutes.length > 40, `Expected >40 routes, found ${allRoutes.length}`);

  const failures = [];
  for (const r of allRoutes) {
    const key = `${r.method} ${r.path}`;
    if (PUBLIC_ALLOWLIST.has(key)) continue;

    const concretePath = r.path.replace(/:([a-zA-Z0-9_]+)/g, '507f1f77bcf86cd799439011');
    const res = await request(app)[r.method.toLowerCase()](concretePath);
    if (res.status !== 401) {
      failures.push(`${key} -> ${res.status}`);
    }
  }

  assert.deepEqual(failures, [], `Unprotected routes found:\n${failures.join('\n')}`);
});
