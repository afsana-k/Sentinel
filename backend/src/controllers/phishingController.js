const crypto = require('crypto');
const File = require('../models/File');
const phishingService = require('../services/phishingService');
const evidence = require('../services/evidenceService');

exports.detectEmailPhishing = async (req, res) => {
  try {
    const { emailText, text } = req.body;
    const content = emailText || text;
    // an uploaded email's hidden sender lines (base64); used for the sender check only, never stored
    const senderHeaders = typeof req.body.senderHeaders === 'string' ? Buffer.from(req.body.senderHeaders.slice(0, 16000), 'base64').toString('utf8') : '';

    if (!content || content.trim().length < 10) {
      return res.status(400).json({ message: 'Email text is too short or missing' });
    }

    const textHash = crypto.createHash('sha256').update(content).digest('hex');

    // 1. Create the record
    const fileRecord = new File({
      userId: req.user.id,
      filename: 'email_scan.txt',
      originalName: 'Pasted Email Text',
      fileType: 'document',
      fileSize: Buffer.byteLength(content, 'utf8'),
      mimeType: 'text/plain',
      path: 'N/A',
      fileHash: textHash,
      scanType: 'phishing',
      verdict: 'pending',
    });

    // 2. Call Python
    const result = await phishingService.scanEmail(content, senderHeaders);

    // 3. Update and save (Wrapped in its own try/catch in case DB schema fails)
    try {
      fileRecord.verdict = result.verdict;
      fileRecord.confidence = result.confidence;
      fileRecord.details = result.details || {};
      evidence.keepText(content, fileRecord); // kept privately for Case history (30 days)
      await fileRecord.save();
      await req.user.updateOne({ $inc: { 'usage.scans': 1, 'usage.monthlyScans': 1 } });
    } catch (dbError) {
      console.warn('⚠️ Failed to save to DB, but returning result to UI:', dbError.message);
    }

    // 4. Always return the result to the UI
    res.json({
      success: true,
      verdict: result.verdict,
      confidence: result.confidence,
      details: result.details || {}, // Ensure details is always an object
      fileId: fileRecord._id,
      caseId: fileRecord.caseId || 'PHI-TEMP-ID',
      fileHash: textHash,
    });
  } catch (error) {
    console.error('❌ Phishing controller fatal error:', error);
    res.status(500).json({ message: 'Error analyzing email text' });
  }
};