const mongoose = require('mongoose');

const UserSchema = new mongoose.Schema({
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  password: { type: String, required: true },
  role: {
    type: String,
    enum: ['admin', 'analyst', 'viewer'],
    default: 'analyst',
  },
  organization: { type: String, default: '' },

  // ===== LOGIN TRACKING =====
  lastLogin: { type: Date, default: null },
  lastLoginIp: { type: String, default: '' },
  lastLoginDevice: { type: String, default: '' },
  currentLogin: { type: Date, default: null },
  currentLoginIp: { type: String, default: '' },

  // ===== SESSION STATE =====
  isOnline: { type: Boolean, default: false },
  lastSeenAt: { type: Date, default: null },

  // ===== PASSWORD RESET =====
  resetPasswordToken: { type: String, default: null },
  resetPasswordExpires: { type: Date, default: null },
  sessionsValidFrom: { type: Date, default: null }, // logins older than this are refused (set by a password reset)

  // ===== USAGE =====
  usage: {
    scans: { type: Number, default: 0 },
    monthlyScans: { type: Number, default: 0 },
    lastReset: { type: Date, default: Date.now },
  },

  // ===== ACCOUNT =====
  status: {
    type: String,
    enum: ['active', 'suspended', 'deleted'],
    default: 'active',
  },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

UserSchema.pre('save', async function () {
  this.updatedAt = new Date();
});

module.exports = mongoose.model('User', UserSchema);