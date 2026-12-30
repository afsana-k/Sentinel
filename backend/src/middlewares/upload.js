const multer = require('multer');
const path = require('path');
const fs = require('fs');

const uploadDir = path.join(__dirname, '../../uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    cb(null, uniqueSuffix + path.extname(file.originalname));
  },
});

const fileFilter = (req, file, cb) => {
  const allowed = [
    'image/jpeg',
    'image/png',
    'image/webp',
    'video/mp4',
    'video/avi',
    'video/mov',
    'video/quicktime',
    'video/webm',
    'audio/mpeg',
    'audio/wav',
    'audio/mp3',
    'audio/mp4',
    'audio/x-m4a',
    'audio/ogg',
    'audio/webm',
    // more voice formats: WhatsApp exports (.mpeg = MP3 that Windows labels as video),
    // voice notes (.opus/.ogg), phone recordings (.amr/.3gp/.aac) and .flac
    'video/mpeg',
    'audio/x-wav',
    'audio/wave',
    'audio/opus',
    'audio/aac',
    'audio/x-aac',
    'audio/amr',
    'audio/3gpp',
    'audio/flac',
    'audio/x-flac',
  ];
  // Some voice formats arrive with a generic type; allow them by file extension.
  const voiceExts = ['.mpeg', '.mpga', '.opus', '.oga', '.aac', '.amr', '.3gp', '.flac'];
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (allowed.includes(file.mimetype) || voiceExts.includes(ext)) cb(null, true);
  else cb(new Error('File type not allowed'), false);
};

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 100 * 1024 * 1024 },
});

module.exports = {
  upload,
  uploadSingle: (fieldName = 'file') => upload.single(fieldName),
};