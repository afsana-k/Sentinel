const mongoose = require('mongoose');

const FileSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    caseId: { type: String, unique: true, sparse: true, index: true },
    filename: { type: String, required: true },
    originalName: { type: String, required: true },
    fileType: {
      type: String,
      enum: ['image', 'video', 'audio', 'document'],
      required: true,
    },
    fileSize: { type: Number, default: 0 },
    mimeType: { type: String, default: '' },
    fileHash: { type: String, default: null, index: true }, // SHA-256
    path: { type: String, default: '' },

    scanType: {
      type: String,
      enum: ['deepfake', 'voice', 'voice_clone', 'phishing', 'url', 'file_scan'],
      required: true,
    },
    verdict: {
      type: String,
      enum: [
        'real',
        'fake',
        'malicious',
        'safe',
        'suspicious',
        'pending',
        'inconclusive',
      ],
      default: 'pending',
    },
    confidence: { type: Number, min: 0, max: 100, default: 0 },
    details: { type: mongoose.Schema.Types.Mixed, default: {} },

    tags: { type: [String], default: [] },
    notes: { type: String, default: '' },
    reportGenerated: { type: Boolean, default: false },
    reportedToAuthority: { type: Boolean, default: false },

    createdAt: { type: Date, default: Date.now, index: true },
    updatedAt: { type: Date, default: Date.now },
    completedAt: { type: Date },
  },
  { toJSON: { virtuals: true }, toObject: { virtuals: true } }
);

// true when the scanned file is still kept (for the View button in Case history)
FileSchema.virtual('hasFile').get(function () {
  const p = this.path || '';
  return /[\\/]evidence[\\/][^\\/]+$/.test(p);
});
FileSchema.set('toJSON', {
  virtuals: true,
  transform: (doc, ret) => {
    delete ret.path; // never expose server folders
    return ret;
  },
});

FileSchema.index({ userId: 1, createdAt: -1 });
FileSchema.index({ verdict: 1, scanType: 1 });

FileSchema.pre('save', async function () {
  this.updatedAt = new Date();

  if (!this.caseId && this.verdict !== 'pending') {
    const prefix = this.scanType.substring(0, 3).toUpperCase();
    const timestamp = Date.now().toString(36).toUpperCase();
    const random = Math.random().toString(36).substring(2, 6).toUpperCase();
    this.caseId = `${prefix}-${timestamp}-${random}`;
  }

  if (this.verdict !== 'pending' && !this.completedAt) {
    this.completedAt = new Date();
  }
});

module.exports = mongoose.model('File', FileSchema);