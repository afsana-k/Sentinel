const jwt = require('jsonwebtoken');
const User = require('../models/User');

module.exports = async (req, res, next) => {
  try {
    const authHeader = req.header('Authorization');
    const token = authHeader?.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : authHeader?.trim();

    if (!token) {
      return res.status(401).json({ message: 'No token, authorization denied' });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(decoded.id);
    if (!user) {
      return res.status(401).json({ message: 'User not found' });
    }
    // login times are stored in whole seconds, so compare whole seconds
    if (user.sessionsValidFrom && decoded.iat < Math.floor(user.sessionsValidFrom.getTime() / 1000)) {
      return res.status(401).json({ message: 'Your password was changed. Please log in again.' });
    }

    // Atomic heartbeat update (once per minute) to avoid ParallelSaveError
    const oneMinuteAgo = new Date(Date.now() - 60 * 1000);
    if (!user.lastSeenAt || user.lastSeenAt < oneMinuteAgo) {
      const now = new Date();
      await User.findByIdAndUpdate(user._id, {
        $set: { lastSeenAt: now, isOnline: true },
      });
      user.lastSeenAt = now;
      user.isOnline = true;
    }

    req.user = user;
    next();
  } catch (error) {
    console.error(error);
    res.status(401).json({ message: 'Token is not valid' });
  }
};