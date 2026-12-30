const express = require('express');
const router = express.Router();
const {
  register,
  login,
  logout,
  getMe,
  getLoginHistory,
  forgotPassword,
  resetPassword,
  changePassword,
} = require('../controllers/authController');
const auth = require('../middlewares/auth');

// Text only: objects such as {"$gt": ""} could be used to trick the database.
router.use((req, res, next) =>
  Object.values(req.body || {}).some((v) => typeof v !== 'string')
    ? res.status(400).json({ message: 'Invalid details' })
    : next()
);

router.post('/register', register);
router.post('/login', login);
router.post('/logout', auth, logout);
router.get('/me', auth, getMe);
router.get('/login-history', auth, getLoginHistory);
router.post('/forgot-password', forgotPassword);
router.post('/reset-password/:token', resetPassword);
router.post('/change-password', auth, changePassword);

module.exports = router;