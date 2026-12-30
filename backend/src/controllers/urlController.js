const crypto = require('crypto');
const urlService = require('../services/urlService');
const File = require('../models/File');

function hashUrl(url) {
  try {
    return crypto.createHash('sha256').update(url).digest('hex');
  } catch (err) {
    console.error('URL hash computation failed:', err.message);
    return null;
  }
}

exports.scanUrl = async (req, res) => {
  try {
    const { url } = req.body;
    if (!url) return res.status(400).json({ message: 'URL is required' });

    const fileHash = hashUrl(url);
    const result = await urlService.scanUrl(url);

    let verdict;
    if (result.verdict === 'safe') verdict = 'safe';
    else if (result.verdict === 'malicious') verdict = 'malicious';
    else if (result.verdict === 'suspicious') verdict = 'suspicious';
    else if (result.verdict === 'invalid') verdict = 'suspicious';
    else verdict = 'inconclusive';

    const record = await File.create({
      userId: req.user.id,
      filename: url,
      originalName: url,
      fileType: 'document',
      fileHash,
      scanType: 'url',
      verdict,
      confidence: result.confidence,
      details: result.details,
    });

    await req.user.updateOne({ $inc: { 'usage.scans': 1, 'usage.monthlyScans': 1 } });

    res.json({
      success: true,
      verdict: result.verdict,
      confidence: result.confidence,
      details: result.details,
      fileId: record._id,
      caseId: record.caseId,
      fileHash,
    });
  } catch (error) {
    console.error('URL controller error:', error);
    // Changed this line to show the actual error instead of just "URL scan failed"
    res.status(500).json({ message: error.message || 'URL scan failed' });
  }
};