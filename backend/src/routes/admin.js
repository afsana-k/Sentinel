const express = require('express');
const router = express.Router();
const auth = require('../middlewares/auth');
const role = require('../middlewares/role');
const adminController = require('../controllers/adminController');

router.use(auth);
router.use(role('admin'));

router.get('/users', adminController.listUsers);
router.get('/users/:id', adminController.getUserDetail);
router.patch('/users/:id/role', adminController.updateUserRole);
router.patch('/users/:id/status', adminController.updateUserStatus);
router.get('/login-activity', adminController.getAllLoginActivity);
router.get('/stats', adminController.getPlatformStats);

module.exports = router;