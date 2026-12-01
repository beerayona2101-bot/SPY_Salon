/**
 * Quick Enquiry Templates REST API Routes
 */
const express = require('express');
const router = express.Router();
const templateController = require('../controllers/enquiryTemplateController');

const { cacheMiddleware } = require('../middlewares/cacheMiddleware');
const { protect, authorize } = require('../middlewares/authMiddleware');
const { validate } = require('../middlewares/zodValidate');
const schemas = require('../middlewares/routeSchemas');

// Public REST Route
router.get('/', cacheMiddleware(300), validate(schemas.strictEmptyGet), templateController.getPublicTemplates);

// Admin Management REST Routes
router.get('/admin', protect, authorize('admin', 'manager'), validate(schemas.strictEmptyGet), templateController.adminGetTemplates);
router.post('/admin', protect, authorize('admin', 'manager'), validate({ body: schemas.enquiryTemplateCreateBody, params: schemas.emptyObj, query: schemas.emptyObj }), templateController.adminCreateTemplate);
router.put('/admin/:id', protect, authorize('admin', 'manager'), validate({ body: schemas.enquiryTemplateUpdateBody, params: schemas.idParam, query: schemas.emptyObj }), templateController.adminUpdateTemplate);
router.delete('/admin/:id', protect, authorize('admin', 'manager'), validate({ params: schemas.idParam, query: schemas.emptyObj }), templateController.adminDeleteTemplate);

module.exports = router;
