const crypto = require('crypto');
const File = require('../models/File');
const voiceService = require('../services/voiceService');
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

// RENAMED to detectVoiceClone to match your route
exports.detectVoiceClone = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: 'No audio file uploaded' });
    }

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

    const result = await voiceService.detectVoiceDeepfake(req.file.path);

    // Analysis failed: show an error instead of saving an empty "Uncertain 0%" result.
    if (result.details?.error) {
      if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
      const offline = /ECONNREFUSED|ECONNRESET|ENOTFOUND|socket hang up/i.test(result.details.error);
      return res.status(offline ? 503 : 422).json({
        message: offline
          ? 'The detection service is not running right now. Please start the model server and try again.'
          : result.details.userMessage || 'The audio could not be analysed. Please try another file.',
      });
    }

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
    console.error('Voice controller error:', error);
    res.status(500).json({ message: 'Error processing audio file' });
  }
};