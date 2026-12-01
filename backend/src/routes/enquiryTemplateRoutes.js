/**
 * Quick Enquiry Templates REST API Routes
 */
const express = require('express');
const router = express.Router();
const templateController = require('../controllers/enquiryTemplateController');

const { cacheMiddleware } = require('../middlewares/cacheMiddleware');
const { protect, authorize } = require('../middlewares/authMiddleware');

// Public REST Route
router.get('/', cacheMiddleware(300), templateController.getPublicTemplates);

// Admin Management REST Routes
router.get('/admin', protect, authorize('admin', 'manager'), templateController.adminGetTemplates);
router.post('/admin', protect, authorize('admin', 'manager'), templateController.adminCreateTemplate);
router.put('/admin/:id', protect, authorize('admin', 'manager'), templateController.adminUpdateTemplate);
router.delete('/admin/:id', protect, authorize('admin', 'manager'), templateController.adminDeleteTemplate);

module.exports = router;
