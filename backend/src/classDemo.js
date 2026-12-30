// Class demo mode (only when started with CLASS_DEMO=1 by class_demo.py).
// Classmates reach this server through a public tunnel, so it adds: a waiting line for heavy scans, limits per
// student and for the whole class, sign-in protection, and it serves the finished website itself.
const crypto = require('crypto');
const express = require('express');
const fs = require('fs');
const path = require('path');
const auth = require('./middlewares/auth');
const { uploadSingle } = require('./middlewares/upload');
const deepfake = require('./controllers/deepfakeController');
const voice = require('./controllers/voiceController');

const SITE = path.join(__dirname, '../../class-demo/site');
const PUBLIC = path.join(__dirname, '../../frontend/public');

// each = per student, total = whole class, both until the demo is restarted. Images and videos use the shared
// free Sightengine credits (a video about 20-36 of the daily ones).
const LIMITS = {
  video: { each: 2, total: 12, name: 'video' },
  image: { each: 5, total: 30, name: 'image' },
  audio: { each: 5, total: 100, name: 'voice' },
  convert: { each: 8, total: 100, name: 'file reading' },
  url: { each: 20, total: 600, name: 'link' },
  email: { each: 15, total: 400, name: 'email' },
};
const LANE = { video: 'video', image: 'light', audio: 'light' };
const SECONDS = { video: 45, light: 8 };   // rough time per scan, for the "about N minutes" text
const MAX_WAITING = 25;
const GONE_MS = 3 * 60 * 1000;             // left the line: their phone stopped asking
const KEEP_MS = 10 * 60 * 1000;            // finished results wait this long to be picked up

// ---------- limits ----------
const used = new Map();
const total = {};
const isAdmin = (user) => user.role === 'admin';

function take(kind, user) {
  if (isAdmin(user)) return null;
  const L = LIMITS[kind];
  const key = `${user.id}:${kind}`;
  if ((used.get(key) || 0) >= L.each) return `You have used your ${L.each} ${L.name} scans for this class demo.`;
  if ((total[kind] || 0) >= L.total) return `The class has used all ${L.total} ${L.name} scans for this demo.`;
  used.set(key, (used.get(key) || 0) + 1);
  total[kind] = (total[kind] || 0) + 1;
  return null;
}
function giveBack(kind, user) {
  if (isAdmin(user)) return;
  const key = `${user.id}:${kind}`;
  used.set(key, Math.max(0, (used.get(key) || 0) - 1));
  total[kind] = Math.max(0, (total[kind] || 0) - 1);
}

const limitOnly = (kind) => (req, res, next) => {
  const why = take(kind, req.user);
  if (why) return res.status(429).json({ message: why });
  res.on('finish', () => { if (res.statusCode >= 400) giveBack(kind, req.user); });
  next();
};

// ---------- waiting line ----------
const jobs = new Map();
const lanes = { video: { waiting: [], running: null }, light: { waiting: [], running: null } };
const busy = new Set();   // students with a scan uploading, waiting or running

function removeUpload(job) {
  const p = job.req.file?.path;
  if (p && fs.existsSync(p)) fs.unlink(p, () => {});
}

function finish(job, status, body) {
  if (job.state === 'done') return;
  Object.assign(job, { state: 'done', status, body, doneAt: Date.now() });
  busy.delete(job.userId);
  if (status >= 400) giveBack(job.kind, job.req.user);
  job.req = null;
}

// The normal scan code runs unchanged: it gets a stand-in "res" that stores the answer for the student's phone.
async function run(laneName) {
  const lane = lanes[laneName];
  if (lane.running || !lane.waiting.length) return;
  const job = lane.waiting.shift();
  lane.running = job;
  job.state = 'running';
  let status = 200;
  const res = {
    status(code) { status = code; return this; },
    json(body) { finish(job, status, body); return this; },
  };
  try {
    await job.handler(job.req, res);
    finish(job, 500, { message: 'The scan ended without a result. Please try again.' });
  } catch (err) {
    console.error('Class demo scan failed:', err.message);
    finish(job, 500, { message: 'The scan failed. Please try again.' });
  } finally {
    lane.running = null;
    setImmediate(run, laneName);
  }
}

function reserve(kind) {
  return (req, res, next) => {
    if (busy.has(req.user.id)) return res.status(429).json({ message: 'You already have a scan in the line. Wait for it to finish first.' });
    if (lanes[LANE[kind]].waiting.length >= MAX_WAITING) return res.status(429).json({ message: 'The line is full right now. Please try again in a few minutes.' });
    const why = take(kind, req.user);
    if (why) return res.status(429).json({ message: why });
    busy.add(req.user.id);
    res.on('close', () => {   // upload failed or was cancelled before joining the line
      if (!req.joined) { busy.delete(req.user.id); giveBack(kind, req.user); }
    });
    next();
  };
}

const join = (kind, handler) => (req, res) => {
  if (!req.file) return res.status(400).json({ message: 'No file uploaded' });
  const job = { id: crypto.randomUUID(), kind, userId: req.user.id, req, handler, state: 'waiting', seenAt: Date.now() };
  req.joined = true;
  jobs.set(job.id, job);
  lanes[LANE[kind]].waiting.push(job);
  res.status(202).json({ jobId: job.id });
  run(LANE[kind]);
};

function jobStatus(req, res) {
  const job = jobs.get(req.params.id);
  if (!job || job.userId !== req.user.id) return res.status(404).json({ message: 'This scan is no longer in the line. Please start it again.' });
  job.seenAt = Date.now();
  if (job.state === 'done') return res.json({ state: 'done', status: job.status, body: job.body });
  const lane = lanes[LANE[job.kind]];
  const position = job.state === 'waiting' ? lane.waiting.indexOf(job) + 1 : 0;
  res.json({ state: job.state, position, seconds: position * SECONDS[LANE[job.kind]] });
}

setInterval(() => {
  const now = Date.now();
  for (const job of jobs.values()) {
    if (job.state === 'waiting' && now - job.seenAt > GONE_MS) {
      const w = lanes[LANE[job.kind]].waiting;
      w.splice(w.indexOf(job), 1);
      removeUpload(job);
      finish(job, 410, { message: 'You left the line, so this scan was cancelled.' });
    }
    if (job.state === 'done' && now - job.doneAt > KEEP_MS) jobs.delete(job.id);
  }
}, 15000).unref();

// one file conversion at a time
let converting = Promise.resolve();
const oneAtATime = (req, res, next) => {
  const before = converting;
  converting = new Promise((done) => res.on('close', done));
  before.then(() => (res.destroyed ? null : next()));
};

// ---------- sign-in protection ----------
const tries = new Map();
function tooMany(key, max, minutes) {
  const now = Date.now();
  const list = (tries.get(key) || []).filter((t) => now - t < minutes * 60000);
  list.push(now);
  tries.set(key, list);
  return list.length > max;
}
// Cloudflare sets this header on every visitor; requests from this laptop itself don't have it.
const visitorIp = (req) => req.headers['cf-connecting-ip'];

function guard(app) {
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin' });
    next();
  });
  app.use(express.json({ limit: '1mb' }));
  app.use('/api/auth', (req, res, next) => {
    // text only: objects such as {"$gt": ""} could be used to trick the database
    if (Object.values(req.body || {}).some((v) => typeof v !== 'string')) return res.status(400).json({ message: 'Invalid details' });
    if (req.path === '/forgot-password' || req.path.startsWith('/reset-password')) {
      return res.status(403).json({ message: 'Password reset is switched off during the class demo.' });
    }
    if (req.method === 'POST' && req.path === '/login'
        && tooMany(`login:${visitorIp(req) || 'laptop'}:${(req.body.email || '').toLowerCase()}`, 10, 15)) {
      return res.status(429).json({ message: 'Too many tries. Please wait 15 minutes.' });
    }
    if (req.method === 'POST' && req.path === '/register' && tooMany('register', 80, 60)) {
      return res.status(429).json({ message: 'Too many new accounts right now. Please try again later.' });
    }
    next();
  });
  // the admin panel (names, emails, sign-in records) opens only on this laptop, never through the public address
  app.use('/api/admin', (req, res, next) => (visitorIp(req)
    ? res.status(403).json({ message: 'The admin panel is only available on the presenter\'s laptop during the class demo.' }) : next()));

  app.get('/api/class/job/:id', auth, jobStatus);
  app.post('/api/detect/video', auth, reserve('video'), uploadSingle('file'), join('video', deepfake.detectVideoDeepfake));
  app.post('/api/detect/image', auth, reserve('image'), uploadSingle('file'), join('image', deepfake.detectImageDeepfake));
  app.post('/api/detect/audio', auth, reserve('audio'), uploadSingle('file'), join('audio', voice.detectVoiceClone));
  app.post('/api/detect/url', auth, limitOnly('url'));
  app.post('/api/detect/email', auth, limitOnly('email'));
  app.post('/api/convert/url', auth, (req, res) => res.status(403).json({ message: 'Fetching from a link is switched off during the class demo.' }));
  app.post('/api/convert', auth, limitOnly('convert'), oneAtATime);
}

// ---------- the finished website ----------
function site(app) {
  app.use('/api', (req, res) => res.status(404).json({ message: 'Not found' }));
  app.use('/videos', (req, res) => res.status(404).end());   // background videos (8-71 MB) would swamp the connection
  app.use(express.static(SITE, { index: false, setHeaders: (res, f) => { if (/[\\/]assets[\\/]/.test(f)) res.set('Cache-Control', 'public, max-age=86400, immutable'); } }));
  app.get('/favicon.svg', (req, res) => res.sendFile(path.join(PUBLIC, 'favicon.svg')));
  app.get('*', (req, res) => (path.extname(req.path) ? res.status(404).end()
    : res.set('Cache-Control', 'no-store').sendFile(path.join(SITE, 'index.html'))));
}

module.exports = { guard, site, LIMITS };
