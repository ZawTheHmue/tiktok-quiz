JavaScript

const express = require('express');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;

const PUBLIC_DIR = path.join(__dirname, 'public');
const CLIENT_DIR = path.join(__dirname, 'client');
const CONFIG_DIR = path.join(__dirname, 'config');
const QUESTIONS_FILE = path.join(PUBLIC_DIR, 'questions.txt');
const MARQUEE_FILE = path.join(__dirname, 'marquee.json');

app.use(express.json({ limit: '1mb' }));

// Static files
app.use(express.static(PUBLIC_DIR));
app.use('/client', express.static(CLIENT_DIR));
app.use('/config', express.static(CONFIG_DIR));

// Questions API
app.get('/api/questions', (req, res) => {
  fs.readFile(QUESTIONS_FILE, 'utf8', (err, data) => {
    if (err) {
      console.error('Questions file error:', err.message);

      return res.status(500).json({
        ok: false,
        error: 'Unable to read public/questions.txt'
      });
    }

    res.setHeader('Cache-Control', 'no-store');
    res.type('text/plain; charset=utf-8').send(data);
  });
});

// Marquee API
app.get('/api/marquee', (req, res) => {
  fs.readFile(MARQUEE_FILE, 'utf8', (err, data) => {
    if (err) {
      if (err.code === 'ENOENT') {
        return res.json({});
      }

      console.error('Marquee file error:', err.message);

      return res.status(500).json({
        ok: false,
        error: 'Unable to read marquee.json'
      });
    }

    try {
      res.json(JSON.parse(data));
    } catch (error) {
      res.status(500).json({
        ok: false,
        error: 'Invalid JSON in marquee.json'
      });
    }
  });
});

// Receive external events
app.post('/api/event', (req, res) => {
  const payload = req.body || {};

  if (!payload.type) {
    return res.status(400).json({
      ok: false,
      error: 'Event type is required'
    });
  }

  res.json({
    ok: true,
    receivedAt: Date.now(),
    event: payload.type
  });
});

// Health check
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    uptime: process.uptime()
  });
});

// Start server
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
