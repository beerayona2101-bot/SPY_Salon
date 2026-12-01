const express = require('express');
const router = express.Router();
const notificationController = require('../controllers/notificationController');
const { protect, authorize } = require('../middlewares/authMiddleware');
const { validate } = require('../middlewares/zodValidate');
const schemas = require('../middlewares/routeSchemas');

// Authenticated user notifications — identity resolved from JWT
router.use(protect);

router.get('/', validate(schemas.strictEmptyGet), notificationController.getNotifications);
router.get('/unread', validate(schemas.strictEmptyGet), notificationController.getUnreadCount);
router.post('/', authorize('admin', 'manager', 'receptionist', 'employee'), validate({ params: schemas.emptyObj, query: schemas.emptyObj }), notificationController.createNotification);
router.post('/device-token', validate({ body: schemas.deviceTokenBody, params: schemas.emptyObj, query: schemas.emptyObj }), notificationController.registerDeviceToken);
router.delete('/device-token', validate({ body: schemas.unregisterDeviceTokenBody, params: schemas.emptyObj, query: schemas.emptyObj }), notificationController.unregisterDeviceToken);
router.patch('/read-all', validate({ params: schemas.emptyObj, query: schemas.emptyObj }), notificationController.markAllAsRead);
router.patch('/read/:id', validate({ params: schemas.idParam, query: schemas.emptyObj }), notificationController.markAsRead);
router.delete('/clear-all', validate({ params: schemas.emptyObj, query: schemas.emptyObj }), notificationController.clearAllNotifications);
router.delete('/:id', validate({ params: schemas.idParam, query: schemas.emptyObj }), notificationController.deleteNotification);

module.exports = router;

