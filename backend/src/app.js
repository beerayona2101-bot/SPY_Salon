const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const hpp = require('hpp');
const compression = require('compression');
const rateLimit = require('express-rate-limit');
const { httpLogger } = require('./utils/logger');
const { validate } = require('./middlewares/zodValidate');
const schemas = require('./middlewares/routeSchemas');
const ApiError = require('./utils/apiError');
const errorHandler = require('./middlewares/errorHandler');

const publicRoutes = require('./routes/publicRoutes');
const authRoutes = require('./routes/authRoutes');
const adminRoutes = require('./routes/adminRoutes');
const userRoutes = require('./routes/userRoutes');
const employeeRoutes = require('./routes/employeeRoutes');
const uploadRoutes = require('./routes/uploadRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const whatsappRoutes = require('./routes/whatsappRoutes');
const membershipRoutes = require('./routes/membershipRoutes');
const profileRoutes = require('./routes/profileRoutes');
const enquiryTemplateRoutes = require('./routes/enquiryTemplateRoutes');
const invoiceRoutes = require('./routes/invoiceRoutes');

const createApp = () => {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(compression());
  app.use(httpLogger);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          objectSrc: ["'none'"],
          upgradeInsecureRequests: process.env.NODE_ENV === 'production' ? [] : null
        }
      }
    })
  );

  const corsOrigins = (process.env.CORS_ORIGIN || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        if (corsOrigins.includes(origin)) return callback(null, true);
        if (process.env.NODE_ENV !== 'production' && corsOrigins.includes('*')) {
          return callback(null, true);
        }
        return callback(new Error(`Origin ${origin} not allowed by CORS`), false);
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept', 'Origin']
    })
  );

  // Raw body parser for payment webhooks (mounted BEFORE express.json)
  app.use('/api/v1/membership/webhook', express.raw({ type: 'application/json', limit: '256kb' }));
  app.use('/api/v1/appointments/webhook', express.raw({ type: 'application/json', limit: '256kb' }));

  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ limit: '100kb', extended: true }));
  app.use(hpp());

  const globalLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: Number(process.env.GLOBAL_RATE_LIMIT || 300),
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Too many requests, please try again later.' }
  });
  app.use('/api', globalLimiter);

  app.use('/uploads', express.static(path.join(__dirname, '../uploads')));

  app.get(['/health', '/api/v1/health', '/api/health'], validate(schemas.strictEmptyGet), (req, res) => {
    res.status(200).json({
      success: true,
      statusCode: 200,
      status: 'UP',
      service: 'SPY Salon Enterprise REST API',
      timestamp: new Date()
    });
  });

  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/admin', adminRoutes);
  app.use('/api/v1/user/profile', profileRoutes);
  app.use('/api/v1/user', userRoutes);
  app.use('/api/v1/employee', employeeRoutes);
  app.use('/api/v1/upload', uploadRoutes);
  app.use('/api/v1/notifications', notificationRoutes);
  app.use('/api/v1/whatsapp', whatsappRoutes);
  app.use('/api/v1/membership', membershipRoutes);
  app.use('/api/v1/enquiry-templates', enquiryTemplateRoutes);
  app.use('/api/v1/invoices', invoiceRoutes);
  app.use('/api/v1', publicRoutes);

  app.use((req, res, next) => {
    next(ApiError.notFound(`The requested endpoint '${req.originalUrl}' does not exist on this server.`));
  });

  app.use(errorHandler);
  return app;
};

module.exports = createApp;
