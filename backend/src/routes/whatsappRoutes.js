/**
 * SPY Salon Enterprise WhatsApp Routes
 */

const express = require('express');
const router = express.Router();
const whatsappController = require('../controllers/whatsappController');
const { z, validate } = require('../middlewares/zodValidate');
const schemas = require('../middlewares/routeSchemas');

// Status & Logs
router.get('/status/:enquiryId', validate({ params: z.object({ enquiryId: z.string().min(1).max(80) }).strict(), query: schemas.emptyObj }), whatsappController.getWhatsAppStatus);
router.get('/logs', validate(schemas.strictEmptyGet), whatsappController.getWhatsAppLogs);

// Webhook endpoints (Meta Cloud API / Webhook Callbacks)
router.get('/webhook', validate({ params: schemas.emptyObj }), whatsappController.verifyWebhook);
router.post('/webhook', validate({ params: schemas.emptyObj, query: schemas.emptyObj }), whatsappController.handleWebhook);

// Test endpoint
router.post('/send-test', validate({ params: schemas.emptyObj, query: schemas.emptyObj }), whatsappController.sendTestMessage);

module.exports = router;
