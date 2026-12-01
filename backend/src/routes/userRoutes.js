const express = require('express');
const router = express.Router();
const userController = require('../controllers/userController');
const { protect } = require('../middlewares/authMiddleware');
const { validate } = require('../middlewares/zodValidate');
const schemas = require('../middlewares/routeSchemas');

// Protect all user routes — identity is always resolved from verified JWT
router.use(protect);

router.get('/appointments', validate(schemas.strictEmptyGet), userController.getUserAppointments);
router.get('/history', validate(schemas.strictEmptyGet), userController.getUserHistory);
router.post('/appointments/:id/reschedule', validate({ params: schemas.idParam, body: schemas.userRescheduleBody, query: schemas.emptyObj }), userController.requestReschedule);
router.post('/appointments/:id/cancel', validate({ params: schemas.idParam, body: schemas.userCancelBody, query: schemas.emptyObj }), userController.cancelAppointment);
router.get('/membership', validate(schemas.strictEmptyGet), userController.getUserMembership);
router.get('/notifications', validate(schemas.strictEmptyGet), userController.getUserNotifications);
router.put('/notifications/read', validate({ params: schemas.emptyObj, query: schemas.emptyObj }), userController.markNotificationRead);
router.put('/notifications/clear', validate({ params: schemas.emptyObj, query: schemas.emptyObj }), userController.clearUserNotifications);

module.exports = router;
