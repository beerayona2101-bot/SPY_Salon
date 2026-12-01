/**
 * SPY Salon Enterprise PDF Invoice Routes
 */

const express = require('express');
const router = express.Router();
const invoiceController = require('../controllers/invoiceController');
const { protect } = require('../middlewares/authMiddleware');
const { validate } = require('../middlewares/zodValidate');
const schemas = require('../middlewares/routeSchemas');

// Protect and expose download invoice route
router.get('/:id', protect, validate({ params: schemas.idParam, query: schemas.emptyObj }), invoiceController.generateInvoicePDF);

module.exports = router;
