const crypto = require('crypto');
const File = require('../models/File');
const deepfakeService = require('../services/deepfakeService');
const fs = require('fs');
const evidence = require('../services/evidenceService');

function computeFileHash(filePath) {
  try {
    const buffer = fs.readFileSync(filePath);
    return crypto.createHash('sha256').update(buffer).digest('hex');
  } catch (err) {
    console.error('Hash computation failed:', err.message);
    return null;
  }
}

// When the model server could not analyse the file, report an error instead of
// saving an empty "Uncertain 0%" result (and don't count it as a scan).
function failedAnalysis(result, req, res) {
  const err = result?.details?.error;
  if (!err) return false;
  if (req.file?.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
  const offline = /ECONNREFUSED|ECONNRESET|ENOTFOUND|socket hang up/i.test(err);
  res.status(503).json({
    message: offline
      ? 'The detection service is not running right now. Please start the model server and try again.'
      : `The analysis could not be completed (${err}). Please try again.`,
  });
  return true;
}

exports.detectImageDeepfake = async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ message: 'No file uploaded' });
    const fileHash = computeFileHash(req.file.path);

    const fileRecord = new File({
      userId: req.user.id,
      filename: req.file.filename,
      originalName: req.file.originalname,
      fileType: 'image',
      fileSize: req.file.size,
      mimeType: req.file.mimetype,
      path: req.file.path,
      fileHash,
      scanType: 'deepfake',
      verdict: 'pending',
    });

    const result = await deepfakeService.detectImageDeepfake(req.file.path);
    if (failedAnalysis(result, req, res)) return;

    fileRecord.verdict = result.verdict;
    fileRecord.confidence = result.confidence;
    fileRecord.details = result.details || {};
    evidence.keepFile(req.file.path, fileRecord); // kept privately for Case history (30 days)
    await fileRecord.save();

    await req.user.updateOne({ $inc: { 'usage.scans': 1, 'usage.monthlyScans': 1 } });

    res.json({
      success: true,
      verdict: result.verdict,
      confidence: result.confidence,
      details: result.details,
      fileId: fileRecord._id,
      caseId: fileRecord.caseId,
      fileHash,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Error processing image' });
  }
};

exports.detectVideoDeepfake = async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ message: 'No file uploaded' });
    const fileHash = computeFileHash(req.file.path);

    const fileRecord = new File({
      userId: req.user.id,
      filename: req.file.filename,
      originalName: req.file.originalname,
      fileType: 'video',
      fileSize: req.file.size,
      mimeType: req.file.mimetype,
      path: req.file.path,
      fileHash,
      scanType: 'deepfake',
      verdict: 'pending',
    });

    const result = await deepfakeService.detectVideoDeepfake(req.file.path);
    if (failedAnalysis(result, req, res)) return;

    fileRecord.verdict = result.verdict;
    fileRecord.confidence = result.confidence;
    // Face close-ups are shown once on the result page but not saved in the database
    // (the video itself is kept encrypted for 30 days and can be viewed from Case history).
    const saved = { ...(result.details || {}) };
    if (saved.behaviour) {
      const { closeups, ...rest } = saved.behaviour;
      saved.behaviour = { ...rest, closeupsShown: Array.isArray(closeups) ? closeups.length : 0 };
    }
    fileRecord.details = saved;
    evidence.keepFile(req.file.path, fileRecord); // kept privately for Case history (30 days)
    await fileRecord.save();

    await req.user.updateOne({ $inc: { 'usage.scans': 1, 'usage.monthlyScans': 1 } });

    res.json({
      success: true,
      verdict: result.verdict,
      confidence: result.confidence,
      details: result.details,
      fileId: fileRecord._id,
      caseId: fileRecord.caseId,
      fileHash,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Error processing video' });
  }
};

// NEW: Voice Clone Controller
exports.detectVoiceDeepfake = async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ message: 'No file uploaded' });
    const fileHash = computeFileHash(req.file.path);

    const fileRecord = new File({
      userId: req.user.id,
      filename: req.file.filename,
      originalName: req.file.originalname,
      fileType: 'audio',
      fileSize: req.file.size,
      mimeType: req.file.mimetype,
      path: req.file.path,
      fileHash,
      scanType: 'voice',
      verdict: 'pending',
    });

    const result = await deepfakeService.detectVoiceDeepfake(req.file.path);

    fileRecord.verdict = result.verdict;
    fileRecord.confidence = result.confidence;
    fileRecord.details = result.details || {};
    evidence.keepFile(req.file.path, fileRecord); // kept privately for Case history (30 days)
    await fileRecord.save();

    await req.user.updateOne({ $inc: { 'usage.scans': 1, 'usage.monthlyScans': 1 } });

    res.json({
      success: true,
      verdict: result.verdict,
      confidence: result.confidence,
      details: result.details,
      fileId: fileRecord._id,
      caseId: fileRecord.caseId,
      fileHash,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Error processing audio' });
  }
};

// NEW: Phishing Email Controller
exports.detectEmailPhishing = async (req, res) => {
  try {
    const { text } = req.body;
    if (!text || text.trim().length < 10) {
      return res.status(400).json({ message: 'Email text is too short or missing' });
    }

    const textHash = crypto.createHash('sha256').update(text).digest('hex');

    const fileRecord = new File({
      userId: req.user.id,
      filename: 'email_scan.txt',
      originalName: 'Pasted Email Text',
      fileType: 'email',
      fileSize: Buffer.byteLength(text, 'utf8'),
      mimeType: 'text/plain',
      path: 'N/A',
      fileHash: textHash,
      scanType: 'phishing',
      verdict: 'pending',
    });

    const result = await deepfakeService.detectEmailPhishing(text);

    fileRecord.verdict = result.verdict;
    fileRecord.confidence = result.confidence;
    fileRecord.details = result.details || {};
    await fileRecord.save();

    await req.user.updateOne({ $inc: { 'usage.scans': 1, 'usage.monthlyScans': 1 } });

    res.json({
      success: true,
      verdict: result.verdict,
      confidence: result.confidence,
      details: result.details,
      fileId: fileRecord._id,
      caseId: fileRecord.caseId,
      fileHash: textHash,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Error processing email' });
  }
};

exports.getHistory = async (req, res) => {
  try {
    const files = await File.find({ userId: req.user.id })
      .sort({ createdAt: -1 })
      .limit(100);
    res.json(files);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error' });
  }
};

exports.getScanResult = async (req, res) => {
  try {
    const file = await File.findOne({ _id: req.params.id, userId: req.user.id });
    if (!file) return res.status(404).json({ message: 'Scan not found' });
    res.json(file);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error' });
  }
};

exports.deleteScan = async (req, res) => {
  try {
    const file = await File.findById(req.params.id);
    if (!file) return res.status(404).json({ message: 'Scan not found' });

    const isOwner = file.userId.toString() === req.user.id.toString();
    const isAdmin = req.user.role === 'admin';
    if (!isOwner && !isAdmin) {
      return res.status(403).json({ message: 'You can only delete your own scans' });
    }

    await File.findByIdAndDelete(req.params.id);
    evidence.removeFor(file);
    res.json({ message: 'Scan deleted', id: req.params.id });
  } catch (error) {
    console.error('Delete scan error:', error);
    res.status(500).json({ message: 'Failed to delete scan' });
  }
};

// The scanned file of a case, for the View button in Case history.
// ONLY the user who uploaded it can open it: not other users, not admins.
const VIEW_TYPES = /^(image\/(jpeg|png|webp|gif)|video\/(mp4|webm|quicktime|mpeg|x-msvideo|avi|mov)|audio\/[\w.+-]+|text\/plain)$/;
exports.viewFile = async (req, res) => {
  try {
    const file = await File.findById(req.params.id);
    if (!file) return res.status(404).json({ message: 'Scan not found' });
    if (file.userId.toString() !== req.user.id.toString()) {
      return res.status(404).json({ message: 'Scan not found' }); // don't even confirm it exists
    }
    if (!evidence.isEvidencePath(file.path) || !fs.existsSync(file.path)) {
      return res.status(410).json({
        message: file.createdAt < Date.now() - evidence.RETENTION_DAYS * 864e5
          ? `This file was deleted automatically after ${evidence.RETENTION_DAYS} days.`
          : 'The file for this case was not kept (it was scanned before file storage was turned on).',
      });
    }
    let data;
    try {
      data = evidence.readDecrypted(file.path);
    } catch {
      return res.status(410).json({ message: 'This file could not be opened (it was changed on disk or the storage key was replaced).' });
    }
    const type = /\.txt(\.enc)?$/.test(file.path) ? 'text/plain; charset=utf-8'
      : VIEW_TYPES.test(file.mimeType || '') ? file.mimeType : 'application/octet-stream';
    res.set({
      'Content-Type': type,
      'Content-Disposition': 'inline',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cache-Control': 'private, no-store',
    });
    res.send(data);
  } catch (error) {
    console.error('View file error:', error);
    res.status(500).json({ message: 'Failed to open the file' });
  }
};

exports.downloadReport = async (req, res) => {
  try {
    const reportService = require('../services/reportService');
    const file = await File.findById(req.params.id);
    if (!file) return res.status(404).json({ message: 'Scan not found' });
    if (file.userId.toString() !== req.user.id.toString()) {
      return res.status(403).json({ message: 'Only the scan owner can download reports.' });
    }

    const buffer = await reportService.generateReport(file, req.user);

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="sentinel-report-${file.caseId || file._id}.docx"`
    );
    res.send(buffer);
  } catch (error) {
    console.error('Report generation error:', error);
    res.status(500).json({ message: 'Failed to generate report' });
  }
};