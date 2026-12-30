// File Converter: passes the user's file to the model server's /convert and sends the
// converted file straight back. Nothing is stored; the temporary upload is deleted.
const axios = require('axios');
const FormData = require('form-data');
const fs = require('fs');
const os = require('os');
const multer = require('multer');

const MODEL_URL = process.env.MODEL_API_URL || 'http://127.0.0.1:5001';
const TARGETS = ['image', 'video', 'audio', 'text'];

// any file type is allowed here: converting unusual formats is the whole point
exports.upload = multer({ dest: os.tmpdir(), limits: { fileSize: 100 * 1024 * 1024 } }).single('file');

exports.convertFile = async (req, res) => {
  const tmp = req.file?.path;
  const cleanup = () => tmp && fs.unlink(tmp, () => {});
  try {
    if (!req.file) return res.status(400).json({ message: 'Please choose a file to convert.' });
    const target = String(req.body.target || '').toLowerCase();
    if (!TARGETS.includes(target)) return res.status(400).json({ message: 'Choose what to convert to.' });

    const fd = new FormData();
    fd.append('file', fs.createReadStream(tmp), { filename: req.file.originalname, contentType: req.file.mimetype });
    fd.append('target', target);
    const r = await axios.post(`${MODEL_URL}/convert`, fd, {
      headers: fd.getHeaders(),
      responseType: 'arraybuffer',
      timeout: 15 * 60 * 1000,
      maxContentLength: Infinity,
      maxBodyLength: Infinity,
    });
    res.set('Content-Type', r.headers['content-type'] || 'application/octet-stream');
    if (r.headers['x-sender-headers']) { // an email's hidden sender lines, for the phishing scanner
      res.set('X-Sender-Headers', r.headers['x-sender-headers']);
      res.set('Access-Control-Expose-Headers', 'X-Sender-Headers');
    }
    res.send(Buffer.from(r.data));
  } catch (error) {
    if (['ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND'].includes(error.code)) {
      return res.status(503).json({ message: 'The conversion service is not running right now. Please start Sentinel and try again.' });
    }
    let message = 'The conversion failed. Please try another file.';
    try {
      const body = JSON.parse(Buffer.from(error.response?.data || '').toString('utf8'));
      if (body.error) message = body.error;
    } catch { /* not JSON */ }
    res.status(error.response?.status && error.response.status < 500 ? error.response.status : 500).json({ message });
  } finally {
    cleanup();
  }
};

// A link to a public video (YouTube, Instagram, TikTok...): the model server fetches it and converts it.
exports.convertUrl = async (req, res) => {
  try {
    const url = String(req.body?.url || '').trim();
    const target = String(req.body?.target || '').toLowerCase();
    if (!url) return res.status(400).json({ message: 'Paste a link to a video.' });
    if (!['video', 'audio'].includes(target)) return res.status(400).json({ message: 'A link can be turned into a video or an audio file.' });

    const r = await axios.post(`${MODEL_URL}/convert/url`, { url, target }, {
      responseType: 'arraybuffer',
      timeout: 15 * 60 * 1000,
      maxContentLength: Infinity,
      maxBodyLength: Infinity,
    });
    res.set('Content-Type', r.headers['content-type'] || 'application/octet-stream');
    if (r.headers['x-source-title']) res.set('X-Source-Title', r.headers['x-source-title']);
    res.set('Access-Control-Expose-Headers', 'X-Source-Title');
    res.send(Buffer.from(r.data));
  } catch (error) {
    if (['ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND'].includes(error.code)) {
      return res.status(503).json({ message: 'The conversion service is not running right now. Please start Sentinel and try again.' });
    }
    let message = 'The video could not be fetched from this link.';
    try {
      const body = JSON.parse(Buffer.from(error.response?.data || '').toString('utf8'));
      if (body.error) message = body.error;
    } catch { /* not JSON */ }
    res.status(error.response?.status && error.response.status < 500 ? error.response.status : 500).json({ message });
  }
};
