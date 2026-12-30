const express = require('express');
const router = express.Router();
const auth = require('../middlewares/auth');
const { uploadSingle } = require('../middlewares/upload');
const deepfakeController = require('../controllers/deepfakeController');
const urlController = require('../controllers/urlController');
const voiceController = require('../controllers/voiceController');
const phishingController = require('../controllers/phishingController'); // NEW IMPORT
const convertController = require('../controllers/convertController');

// Core Detection Routes
router.post('/detect/image', auth, uploadSingle('file'), deepfakeController.detectImageDeepfake);
router.post('/detect/video', auth, uploadSingle('file'), deepfakeController.detectVideoDeepfake);
router.post('/detect/audio', auth, uploadSingle('file'), voiceController.detectVoiceClone); // Matches your route
router.post('/detect/url', auth, urlController.scanUrl);

// Updated Email Route (Now uses the controller so it saves to DB)
router.post('/detect/email', auth, phishingController.detectEmailPhishing);

// File Converter: any file -> a format Sentinel can scan (nothing is saved)
router.post('/convert', auth, convertController.upload, convertController.convertFile);
router.post('/convert/url', auth, convertController.convertUrl);

// History & Report Routes
router.get('/history', auth, deepfakeController.getHistory);
router.get('/result/:id', auth, deepfakeController.getScanResult);
router.delete('/result/:id', auth, deepfakeController.deleteScan);
router.get('/result/:id/report', auth, deepfakeController.downloadReport);
router.get('/result/:id/file', auth, deepfakeController.viewFile); // the case's own file (uploader only)

module.exports = router;