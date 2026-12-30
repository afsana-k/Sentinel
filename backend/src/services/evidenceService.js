// Evidence storage: keeps the scanned file of each case so it can be viewed again from Case history.
// - Private folder (backend/evidence), never served as a public static folder.
// - Only the user who uploaded it can open it (GET /api/result/:id/file): not other users, not admins.
// - Files are deleted automatically after RETENTION_DAYS, and when the case is deleted.
// - Every file is encrypted on disk (AES-256-GCM), so a copy of the folder alone can't be opened.
//   Key: EVIDENCE_KEY (64 hex characters) if set, otherwise backend/secrets/evidence.key, made on first run.
//   If that key is lost, the kept files can no longer be opened (they are deleted after 30 days anyway).
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const File = require('../models/File');

const EVIDENCE_DIR = path.resolve(__dirname, '../../evidence');
const RETENTION_DAYS = 30;
const RETENTION_MS = RETENTION_DAYS * 24 * 60 * 60 * 1000;

if (!fs.existsSync(EVIDENCE_DIR)) fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

/* ---------- encryption at rest ---------- */
const SECRETS_DIR = path.resolve(__dirname, '../../secrets');
const KEY_FILE = path.join(SECRETS_DIR, 'evidence.key');
const MAGIC = Buffer.from('SNTLENC1');

function loadKey() {
  const env = process.env.EVIDENCE_KEY;
  if (env && /^[0-9a-fA-F]{64}$/.test(env.trim())) return Buffer.from(env.trim(), 'hex');
  if (!fs.existsSync(SECRETS_DIR)) fs.mkdirSync(SECRETS_DIR, { recursive: true });
  const ignore = path.join(SECRETS_DIR, '.gitignore');
  if (!fs.existsSync(ignore)) fs.writeFileSync(ignore, '# Secret keys: never commit them\n*\n!.gitignore\n');
  if (!fs.existsSync(KEY_FILE)) {
    fs.writeFileSync(KEY_FILE, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
    console.log('🔐 Created a new evidence encryption key in backend/secrets/evidence.key');
  }
  return Buffer.from(fs.readFileSync(KEY_FILE, 'utf8').trim(), 'hex');
}
const KEY = loadKey();

function encrypt(buf) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const body = Buffer.concat([c.update(buf), c.final()]);
  return Buffer.concat([MAGIC, iv, c.getAuthTag(), body]);
}

// returns the original bytes; throws if the file was changed or the key is wrong
function readDecrypted(p) {
  const buf = fs.readFileSync(p);
  if (!buf.subarray(0, MAGIC.length).equals(MAGIC)) return buf; // stored before encryption was added
  const iv = buf.subarray(MAGIC.length, MAGIC.length + 12);
  const tag = buf.subarray(MAGIC.length + 12, MAGIC.length + 28);
  const d = crypto.createDecipheriv('aes-256-gcm', KEY, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(buf.subarray(MAGIC.length + 28)), d.final()]);
}

const isEvidencePath = (p) => {
  if (!p || typeof p !== 'string') return false;
  const full = path.resolve(p);
  return full.startsWith(EVIDENCE_DIR + path.sep);
};

const safeExt = (name) => {
  const ext = path.extname(name || '').toLowerCase();
  return /^\.[a-z0-9]{1,6}$/.test(ext) ? ext : '';
};

// Move an uploaded temp file into evidence storage and point the case record at it.
function keepFile(tmpPath, record) {
  try {
    if (!tmpPath || !fs.existsSync(tmpPath)) return;
    const dest = path.join(EVIDENCE_DIR, `${record._id}${safeExt(record.originalName) || safeExt(tmpPath)}.enc`);
    fs.writeFileSync(dest, encrypt(fs.readFileSync(tmpPath)));
    fs.unlinkSync(tmpPath);
    record.path = dest;
    record.filename = path.basename(dest);
  } catch (err) {
    console.warn('⚠️ Could not keep the scanned file:', err.message);
    if (tmpPath && fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
  }
}

// Keep pasted text (e.g. an email) the same way.
function keepText(text, record) {
  try {
    const dest = path.join(EVIDENCE_DIR, `${record._id}.txt.enc`);
    fs.writeFileSync(dest, encrypt(Buffer.from(text, 'utf8')));
    record.path = dest;
    record.filename = path.basename(dest);
  } catch (err) {
    console.warn('⚠️ Could not keep the scanned text:', err.message);
  }
}

function removeFor(record) {
  if (isEvidencePath(record?.path) && fs.existsSync(record.path)) {
    try {
      fs.unlinkSync(record.path);
    } catch (err) {
      console.warn('⚠️ Could not delete evidence file:', err.message);
    }
  }
}

// Delete everything older than the retention period (by file age, so it also catches files
// whose case was never saved), then clear the path on the matching cases.
async function cleanup() {
  const cutoff = Date.now() - RETENTION_MS;
  const removed = [];
  for (const name of fs.readdirSync(EVIDENCE_DIR)) {
    if (name === '.gitignore') continue;
    const full = path.join(EVIDENCE_DIR, name);
    try {
      const st = fs.statSync(full);
      if (st.isFile() && st.mtimeMs < cutoff) {
        fs.unlinkSync(full);
        removed.push(full);
      }
    } catch { /* ignore */ }
  }
  if (removed.length) {
    try {
      await File.updateMany({ path: { $in: removed } }, { $set: { path: '' } });
    } catch (err) {
      console.warn('⚠️ Evidence clean-up could not update cases:', err.message);
    }
    console.log(`🧹 Evidence clean-up: removed ${removed.length} file(s) older than ${RETENTION_DAYS} days`);
  }
}

function startCleanup() {
  cleanup().catch(() => {});
  setInterval(() => cleanup().catch(() => {}), 6 * 60 * 60 * 1000).unref();
}

module.exports = { EVIDENCE_DIR, RETENTION_DAYS, isEvidencePath, keepFile, keepText, readDecrypted, removeFor, cleanup, startCleanup };
