const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const dotenv = require('dotenv');
const path = require('path');

dotenv.config();

const app = express();

// Class demo mode: see classDemo.js (off unless started by class_demo.py)
const classDemo = process.env.CLASS_DEMO === '1' ? require('./classDemo') : null;

// Allowed origins: localhost, LAN IPs (phone testing), and Cloudflare tunnels
const ALLOWED_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://10.255.240.122:5173',      // your current LAN IP
  /^http:\/\/192\.168\.\d+\.\d+:5173$/,   // any 192.168.x.x
  /^http:\/\/10\.\d+\.\d+\.\d+:5173$/,    // any 10.x.x.x
  /\.trycloudflare\.com$/,
];

if (classDemo) ALLOWED_ORIGINS.push(`http://localhost:${process.env.PORT}`, `http://127.0.0.1:${process.env.PORT}`);

app.use(cors({
  origin: (origin, callback) => {
    // Allow requests with no origin (curl, mobile apps, same-origin)
    if (!origin) return callback(null, true);

    const allowed = ALLOWED_ORIGINS.some((pattern) => {
      if (typeof pattern === 'string') return pattern === origin;
      return pattern.test(origin);
    });

    if (allowed) return callback(null, true);
    console.log(`🚫 CORS blocked: ${origin}`);
    return callback(new Error('Not allowed by CORS'));
  },
  credentials: true,
}));

if (classDemo) classDemo.guard(app);
app.use(express.json({ limit: '100mb' }));
app.use(express.urlencoded({ extended: true }));
// (the uploads folder is NOT served publicly: scanned files are private to the user who uploaded them)



// Routes
app.use('/api/auth', require('./routes/auth'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api', require('./routes/api'));

app.get('/health', (req, res) => {
  res.json({ status: 'OK', timestamp: new Date() });
});

if (classDemo) classDemo.site(app);

app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ message: err.message || 'Something went wrong!' });
});

mongoose
  .connect(process.env.MONGODB_URI)
  .then(() => {
    console.log('✅ Connected to MongoDB');
    const PORT = process.env.PORT || 5000;
    require('./services/evidenceService').startCleanup(); // delete kept case files after 30 days
    app.listen(PORT, classDemo ? '127.0.0.1' : undefined, () => {
      console.log(`🚀 Server running on port ${PORT}`);
    });
  })
  .catch((err) => {
    console.error('❌ MongoDB connection error:', err);
    process.exit(1);
  });