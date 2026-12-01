/**
 * Centralized Error Handler Middleware for SPY Salon REST API
 */
const crypto = require('crypto');
const ApiResponse = require('../utils/apiResponse');
const ApiError = require('../utils/apiError');
const { logger } = require('../utils/logger');

const errorHandler = (err, req, res, next) => {
  const requestId = req.id || req.headers['x-request-id'] || crypto.randomUUID();
  let error = err;

  if (!(error instanceof ApiError)) {
    const statusCode = error.statusCode || error.status || 500;
    const isProd = process.env.NODE_ENV === 'production';
    const message = (isProd && statusCode >= 500) ? 'Internal Server Error' : (error.message || 'Internal Server Error');
    error = new ApiError(message, statusCode, isProd ? [] : (error.errors || [message]));
  }

  // Handle Mongoose Duplicate Key Error
  if (err.code === 11000) {
    const field = Object.keys(err.keyValue || {})[0] || 'Record';
    error = ApiError.conflict(`Duplicate entry for ${field}. A record with this value already exists.`);
  }

  // Handle Mongoose Validation Error
  if (err.name === 'ValidationError') {
    const errors = Object.values(err.errors).map(el => el.message);
    error = ApiError.badRequest('Validation failed', errors);
  }

  // Handle JWT Error
  if (err.name === 'JsonWebTokenError') {
    error = ApiError.unauthorized('Invalid authorization token');
  }

  if (err.name === 'TokenExpiredError') {
    error = ApiError.unauthorized('Authorization token has expired. Please refresh session.');
  }

  if (error.statusCode >= 500 || process.env.NODE_ENV === 'development') {
    logger.error({ requestId, method: req.method, url: req.originalUrl, err: err.message }, 'API Error');
  }

  if (process.env.NODE_ENV === 'production') {
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message,
      requestId
    });
  }

  return res.status(error.statusCode || 500).json({
    success: false,
    statusCode: error.statusCode || 500,
    message: error.message,
    requestId,
    errors: error.errors
  });
};

module.exports = errorHandler;
