/**
 * Profile Management REST API Routes
 */
const express = require('express');
const router = express.Router();
const profileController = require('../controllers/profileController');
const { protect } = require('../middlewares/authMiddleware');
const { validate } = require('../middlewares/zodValidate');
const schemas = require('../middlewares/routeSchemas');

// Protect all profile routes
router.use(protect);

// Avatar Upload & Delete
router.post('/avatar', validate({ params: schemas.emptyObj, query: schemas.emptyObj }), profileController.uploadAvatar);
router.delete('/avatar', validate({ params: schemas.emptyObj, query: schemas.emptyObj }), profileController.removeAvatar);

// Profile Details Update & Password Change
router.put('/details', validate({ params: schemas.emptyObj, query: schemas.emptyObj }), profileController.updateProfile);
router.put('/change-password', validate({ body: schemas.changePasswordBody, params: schemas.emptyObj, query: schemas.emptyObj }), profileController.changePassword);

// Service Packages Management
router.get('/packages', validate(schemas.strictEmptyGet), profileController.getUserPackages);
router.post('/packages/book', validate({ params: schemas.emptyObj, query: schemas.emptyObj }), profileController.bookPackageSession);

// Account Deletion
router.delete('/account', validate({ params: schemas.emptyObj, query: schemas.emptyObj }), profileController.deleteAccount);

module.exports = router;
