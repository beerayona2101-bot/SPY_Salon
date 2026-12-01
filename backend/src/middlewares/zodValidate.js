const { z } = require('zod');
const mongoose = require('mongoose');
const ApiError = require('../utils/apiError');

const objectIdSchema = z.string().refine((val) => mongoose.Types.ObjectId.isValid(val), {
  message: 'Invalid ObjectId format'
});

const validate = (schemas = {}) => {
  const middleware = (req, res, next) => {
    try {
      if (schemas.params) {
        req.params = schemas.params.parse(req.params);
      }
      if (schemas.query) {
        req.query = schemas.query.parse(req.query);
      }
      if (schemas.body && !Buffer.isBuffer(req.body)) {
        req.body = schemas.body.parse(req.body);
      }
      next();
    } catch (err) {
      if (err instanceof z.ZodError) {
        const issues = err.issues || err.errors || [];
        const messages = issues.map((e) => `${(e.path || []).join('.') || 'input'}: ${e.message}`);
        return next(ApiError.badRequest(messages[0] || 'Invalid input', messages));
      }
      next(err);
    }
  };
  middleware._isZodValidate = true;
  return middleware;
};

module.exports = { z, objectIdSchema, validate };
