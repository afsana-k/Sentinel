const mongoose = require('mongoose');
const User = require('../models/User');
const LoginHistory = require('../models/LoginHistory');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const mailService = require('../services/mailService');

function getClientInfo(req) {
  const ip =
    req.headers['x-forwarded-for']?.split(',')[0].trim() ||
    req.socket?.remoteAddress ||
    req.connection?.remoteAddress ||
    'unknown';
  const userAgent = req.headers['user-agent'] || 'unknown';

  let device = 'Unknown device';
  if (/windows/i.test(userAgent)) device = 'Windows';
  else if (/macintosh|mac os x/i.test(userAgent)) device = 'macOS';
  else if (/linux/i.test(userAgent)) device = 'Linux';
  else if (/android/i.test(userAgent)) device = 'Android';
  else if (/iphone|ipad|ipod/i.test(userAgent)) device = 'iOS';

  if (/chrome/i.test(userAgent) && !/edge/i.test(userAgent)) device += ' · Chrome';
  else if (/firefox/i.test(userAgent)) device += ' · Firefox';
  else if (/safari/i.test(userAgent) && !/chrome/i.test(userAgent)) device += ' · Safari';
  else if (/edge/i.test(userAgent)) device += ' · Edge';

  return { ip, userAgent, device };
}

exports.register = async (req, res) => {
  try {
    const { name, email, password, organization } = req.body;
    let user = await User.findOne({ email });
    if (user) return res.status(400).json({ message: 'User already exists' });

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);
    const { ip, userAgent, device } = getClientInfo(req);

    user = new User({
      name,
      email,
      password: hashedPassword,
      organization: organization || '',
      currentLogin: new Date(),
      currentLoginIp: ip,
      lastLoginDevice: device,
      isOnline: true,
      lastSeenAt: new Date(),
    });
    await user.save();

    try {
      await LoginHistory.create({
        userId: user._id,
        email: user.email,
        action: 'register',
        status: 'success',
        ip,
        device,
        userAgent,
      });
    } catch (e) {
      console.warn('Register log failed:', e.message);
    }

    const token = jwt.sign(
      { id: user._id, email: user.email, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: '7d' }
    );

    res.status(201).json({
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        organization: user.organization,
        createdAt: user.createdAt,
      },
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error' });
  }
};

exports.login = async (req, res) => {
  try {
    const { email, password } = req.body;
    const { ip, userAgent, device } = getClientInfo(req);

    const user = await User.findOne({ email });
    if (!user) {
      try {
        await LoginHistory.create({
          userId: new mongoose.Types.ObjectId(),
          email,
          action: 'failed_login',
          status: 'failed',
          ip,
          device,
          userAgent,
          errorMessage: 'User not found',
        });
      } catch {}
      return res.status(400).json({ message: 'Invalid credentials' });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      try {
        await LoginHistory.create({
          userId: user._id,
          email: user.email,
          action: 'failed_login',
          status: 'failed',
          ip,
          device,
          userAgent,
          errorMessage: 'Wrong password',
        });
      } catch {}
      return res.status(400).json({ message: 'Invalid credentials' });
    }

    if (user.isOnline || user.currentLogin) {
      user.lastLogin = user.currentLogin || user.lastLogin;
      user.lastLoginIp = user.currentLoginIp || user.lastLoginIp;
    }

    user.currentLogin = new Date();
    user.currentLoginIp = ip;
    user.lastLoginDevice = device;
    user.isOnline = true;
    user.lastSeenAt = new Date();
    await user.save();

    try {
      await LoginHistory.create({
        userId: user._id,
        email: user.email,
        action: 'login',
        status: 'success',
        ip,
        device,
        userAgent,
      });
    } catch {}

    const token = jwt.sign(
      { id: user._id, email: user.email, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: '7d' }
    );

    res.json({
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        organization: user.organization,
        createdAt: user.createdAt,
      },
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error' });
  }
};

exports.logout = async (req, res) => {
  try {
    const { ip, userAgent, device } = getClientInfo(req);

    await User.findByIdAndUpdate(req.user.id, {
      isOnline: false,
      lastSeenAt: new Date(),
    });

    try {
      await LoginHistory.create({
        userId: req.user.id,
        email: req.user.email,
        action: 'logout',
        status: 'success',
        ip,
        device,
        userAgent,
      });
    } catch {}

    res.json({ message: 'Logged out' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error' });
  }
};

exports.getMe = async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select('-password');
    res.json(user);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error' });
  }
};

exports.getLoginHistory = async (req, res) => {
  try {
    const history = await LoginHistory.find({ userId: req.user.id })
      .sort({ timestamp: -1 })
      .limit(50);
    res.json(history);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error' });
  }
};

// At most 3 reset emails per address every 15 minutes, and 30 an hour in total (Gmail limits how many can be sent).
const resetRequests = new Map();
function tooManyResets(key, max, minutes) {
  const since = Date.now() - minutes * 60 * 1000;
  const recent = (resetRequests.get(key) || []).filter((t) => t > since);
  if (recent.length >= max) return true;
  recent.push(Date.now());
  resetRequests.set(key, recent);
  if (resetRequests.size > 5000) resetRequests.clear();
  return false;
}

exports.forgotPassword = async (req, res) => {
  try {
    const email = (req.body.email || '').trim();
    if (!email) return res.status(400).json({ message: 'Please enter your email address.' });

    if (!mailService.isReady()) {
      console.warn('⚠️ Password reset email is not set up: add EMAIL_USER and EMAIL_PASS to backend/.env');
      return res.status(503).json({ message: 'Password reset emails are not set up on this site yet. Please contact the administrator.' });
    }
    if (tooManyResets(email.toLowerCase(), 3, 15) || tooManyResets('*everyone*', 30, 60)) {
      return res.status(429).json({ message: 'Too many reset requests. Please wait 15 minutes and try again.' });
    }

    // Same answer whether or not the account exists, so nobody can use this page to find out who has an account.
    res.json({ message: 'If that email has an account, a reset link is on its way. Check your spam folder too.' });

    const user = await User.findOne({ email }).collation({ locale: 'en', strength: 2 }); // ignores capital letters
    if (!user) return;

    const resetToken = crypto.randomBytes(32).toString('hex');
    user.resetPasswordToken = crypto.createHash('sha256').update(resetToken).digest('hex');
    user.resetPasswordExpires = Date.now() + 60 * 60 * 1000;
    await user.save();

    const frontendUrl = (/^https?:\/\/[^/]/i.test(process.env.FRONTEND_URL || '') ? process.env.FRONTEND_URL.trim() : 'http://localhost:5173').replace(/\/+$/, '');
    await mailService.sendResetLink(user, `${frontendUrl}/reset-password/${resetToken}`);
    console.log('✉️ Password reset email sent');
  } catch (error) {
    console.error('Forgot password error:', error.code || '', error.message);
    if (!res.headersSent) res.status(500).json({ message: 'Server error' });
  }
};

exports.resetPassword = async (req, res) => {
  try {
    const { token } = req.params;
    const { password } = req.body;

    if (!password || password.length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters' });
    }

    const hashedToken = crypto.createHash('sha256').update(token).digest('hex');
    const user = await User.findOne({
      resetPasswordToken: hashedToken,
      resetPasswordExpires: { $gt: Date.now() },
    });

    if (!user) {
      return res.status(400).json({ message: 'Invalid or expired reset token' });
    }

    const salt = await bcrypt.genSalt(10);
    user.password = await bcrypt.hash(password, salt);
    user.resetPasswordToken = null;
    user.resetPasswordExpires = null;
    user.sessionsValidFrom = new Date(); // signs out every device that was using the old password
    await user.save();
    if (mailService.isReady()) {
      mailService.sendPasswordChanged(user).catch((e) => console.warn('Password-changed email failed:', e.message));
    }

    const { ip, userAgent, device } = getClientInfo(req);
    try {
      await LoginHistory.create({
        userId: user._id,
        email: user.email,
        action: 'password_reset',
        status: 'success',
        ip,
        device,
        userAgent,
      });
    } catch {}

    res.json({ message: 'Password reset successful. You can now log in.' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error' });
  }
};

exports.changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!newPassword || newPassword.length < 6) {
      return res.status(400).json({ message: 'New password must be at least 6 characters' });
    }

    const user = await User.findById(req.user.id);
    const isMatch = await bcrypt.compare(currentPassword, user.password);
    if (!isMatch) {
      return res.status(400).json({ message: 'Current password is incorrect' });
    }

    const salt = await bcrypt.genSalt(10);
    user.password = await bcrypt.hash(newPassword, salt);
    await user.save();

    const { ip, userAgent, device } = getClientInfo(req);
    try {
      await LoginHistory.create({
        userId: user._id,
        email: user.email,
        action: 'password_change',
        status: 'success',
        ip,
        device,
        userAgent,
      });
    } catch {}

    res.json({ message: 'Password changed successfully' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error' });
  }
};