const express = require('express');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.use('/client', express.static(path.join(__dirname, 'client')));
app.use('/config', express.static(path.join(__dirname, 'config')));

// Serve questions.txt safely
app.get('/api/questions', (req, res) => {
  const questionsPath = path.join(__dirname, 'data', 'questions.txt');
  fs.readFile(questionsPath, 'utf8', (err, data) => {
    if (err) {
      return res.status(500).json({ error: 'Unable to read questions.txt' });
    }
    res.type('text/plain').send(data);
  });
});

// Serve marquee.json if present in project root
app.get('/api/marquee', (req, res) => {
  const marqueePath = path.join(__dirname, 'marquee.json');
  if (!fs.existsSync(marqueePath)) {
    return res.json({});
  }
  fs.readFile(marqueePath, 'utf8', (err, data) => {
    if (err) {
      return res.status(500).json({ error: 'Unable to read marquee.json' });
    }
    try {
      res.json(JSON.parse(data));
    } catch (parseErr) {
      res.status(500).json({ error: 'Invalid JSON in marquee.json' });
    }
  });
});

// Optional endpoint for external bridge / TikTok live events to forward payloads
app.post('/api/event', (req, res) => {
  const payload = req.body || {};
  res.json({ ok: true, receivedAt: Date.now(), event: payload.type || 'unknown' });
});

app.get('/health', (req, res) => {
  res.json({ status: 'ok', uptime: process.uptime() });
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
