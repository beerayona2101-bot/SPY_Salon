const express = require('express');
const router = express.Router();
const notificationController = require('../controllers/notificationController');
const { protect, authorize } = require('../middlewares/authMiddleware');

// Authenticated user notifications — identity resolved from JWT
router.use(protect);

router.get('/', notificationController.getNotifications);
router.get('/unread', notificationController.getUnreadCount);
router.post('/', authorize('admin', 'manager', 'receptionist', 'employee'), notificationController.createNotification);
router.post('/device-token', notificationController.registerDeviceToken);
router.delete('/device-token', notificationController.unregisterDeviceToken);
router.patch('/read-all', notificationController.markAllAsRead);
router.patch('/read/:id', notificationController.markAsRead);
router.delete('/clear-all', notificationController.clearAllNotifications);
router.delete('/:id', notificationController.deleteNotification);

module.exports = router;

