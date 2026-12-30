const mongoose = require('mongoose');

const LoginHistorySchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  },
  email: { type: String, required: true, index: true },
  action: {
    type: String,
    enum: [
      'login',
      'logout',
      'failed_login',
      'register',
      'password_change',
      'password_reset',
    ],
    required: true,
  },
  status: {
    type: String,
    enum: ['success', 'failed'],
    default: 'success',
  },
  ip: { type: String, default: '' },
  device: { type: String, default: '' },
  userAgent: { type: String, default: '' },
  timestamp: { type: Date, default: Date.now, index: true },
  errorMessage: { type: String, default: '' },
});

// Auto-delete after 1 year
LoginHistorySchema.index({ timestamp: 1 }, { expireAfterSeconds: 31536000 });

module.exports = mongoose.model('LoginHistory', LoginHistorySchema);