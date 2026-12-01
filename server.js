JavaScript

import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { TikTokLiveConnection } from 'tiktok-live-connector';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

const PUBLIC_DIR = path.join(__dirname, 'public');
const CLIENT_DIR = path.join(__dirname, 'client');
const CONFIG_DIR = path.join(__dirname, 'config');
const QUESTIONS_FILE = path.join(PUBLIC_DIR, 'questions.txt');
const MARQUEE_FILE = path.join(__dirname, 'marquee.json');

app.use(express.json({ limit: '1mb' }));

// =====================================
// Static files
// =====================================
app.use(express.static(PUBLIC_DIR));
app.use('/client', express.static(CLIENT_DIR));
app.use('/config', express.static(CONFIG_DIR));

// =====================================
// Event Queue
// =====================================
const eventQueue = [];
const MAX_EVENT_QUEUE = 500;

let tiktokConnection = null;
let tiktokStatus = 'not_configured';
let reconnectTimer = null;

function addEvent(payload) {
  const event = {
    ...payload,
    type: String(payload.type || '').toUpperCase(),
    receivedAt: Date.now()
  };

  if (!event.type) return;

  eventQueue.push(event);

  if (eventQueue.length > MAX_EVENT_QUEUE) {
    eventQueue.shift();
  }
}

// =====================================
// Questions API - Read
// =====================================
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

// =====================================
// Questions API - Save
// =====================================
app.post('/api/questions', (req, res) => {
  const writeToken = process.env.QUESTIONS_WRITE_TOKEN;
  const suppliedToken = req.get('x-questions-token');

  if (!writeToken) {
    return res.status(503).json({
      ok: false,
      error: 'Question upload is not configured on the server'
    });
  }

  if (suppliedToken !== writeToken) {
    return res.status(403).json({
      ok: false,
      error: 'Invalid upload authorization'
    });
  }

  const questionText = req.body && req.body.text;

  if (typeof questionText !== 'string') {
    return res.status(400).json({
      ok: false,
      error: 'Question text must be a string'
    });
  }

  fs.writeFile(QUESTIONS_FILE, questionText, 'utf8', (err) => {
    if (err) {
      console.error('Questions save error:', err.message);

      return res.status(500).json({
        ok: false,
        error: 'Unable to save public/questions.txt'
      });
    }

    res.setHeader('Cache-Control', 'no-store');

    return res.json({
      ok: true,
      message: 'Questions saved successfully',
      characters: questionText.length
    });
  });
});

// =====================================
// Marquee API
// =====================================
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

// =====================================
// Receive external events
// =====================================
app.post('/api/event', (req, res) => {
  const payload = req.body || {};

  if (!payload.type || typeof payload.type !== 'string') {
    return res.status(400).json({
      ok: false,
      error: 'Event type is required'
    });
  }

  addEvent(payload);

  res.json({
    ok: true,
    event: payload.type.toUpperCase(),
    queueLength: eventQueue.length
  });
});

// =====================================
// Send queued events to live screen
// =====================================
app.get('/api/events', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');

  const events = eventQueue.splice(0, eventQueue.length);

  res.json({
    ok: true,
    events
  });
});

// =====================================
// TikTok LIVE Connector
// =====================================
function startTikTokConnection() {
  const username = (process.env.TIKTOK_USERNAME || '')
    .trim()
    .replace(/^@/, '');

  if (!username) {
    tiktokStatus = 'not_configured';
    console.log('TikTok username not configured.');
    return;
  }

  if (tiktokConnection?.isConnected || tiktokConnection?.isConnecting) {
    return;
  }

  try {
    tiktokStatus = 'connecting';

    if (!tiktokConnection) {
      tiktokConnection = new TikTokLiveConnection(username, {
        enableExtendedGiftInfo: true
      });

      // Connection status
      tiktokConnection.on('connected', (state) => {
        tiktokStatus = 'connected';
        console.log('TikTok LIVE connected:', state?.roomId || '');
      });

      tiktokConnection.on('disconnected', (info) => {
        tiktokStatus = 'disconnected';
        console.log('TikTok LIVE disconnected:', info || '');
      });

      tiktokConnection.on('error', (error) => {
        console.error('TikTok LIVE error:', error?.message || error);
      });

      // Chat comments
      tiktokConnection.on('chat', (data) => {
        const user = data?.user || {};

        addEvent({
          type: 'COMMENT',
          userId: String(user.userId || user.id || user.uniqueId || ''),
          userName: user.nickname || user.uniqueId || 'TikTok User',
          avatarUrl:
            user.avatarThumb?.urlList?.[0] ||
            user.avatarMedium?.urlList?.[0] ||
            '',
          comment:
            data.comment ??
            data.content ??
            data.text ??
            '',
          commentTime: Date.now()
        });
      });

      // Gifts
      tiktokConnection.on('gift', (data) => {
        const user = data?.user || {};

        // Gift streak မှာ နောက်ဆုံး event ကိုသာ အသုံးပြုမည်။
        if (data.repeatEnd === 0 || data.repeatEnd === false) {
          return;
        }

        addEvent({
          type: 'GIFT',
          userId: String(user.userId || user.uniqueId || ''),
          username: user.nickname || user.uniqueId || 'TikTok User',
          giftName:
            data.extendedGiftInfo?.name ||
            data.giftName ||
            data.name ||
            `Gift x${data.repeatCount || 1}`
        });
      });

      // Likes - နောက်ပိုင်း live screen မှာ အသုံးပြုနိုင်ရန်
      tiktokConnection.on('like', (data) => {
        const user = data?.user || {};

        addEvent({
          type: 'LIKE',
          userId: String(user.userId || user.uniqueId || ''),
          userName: user.nickname || user.uniqueId || 'TikTok User',
          likeCount: data.likeCount || 0,
          totalLikeCount: data.totalLikeCount || 0
        });
      });

      // Follow / Share social events
      tiktokConnection.on('social', (data) => {
        const user = data?.user || {};
        const displayType = String(
          data.displayText?.displayType ||
          data.label ||
          ''
        ).toLowerCase();

        if (displayType.includes('follow')) {
          addEvent({
            type: 'FOLLOW',
            userId: String(user.userId || user.uniqueId || ''),
            userName: user.nickname || user.uniqueId || 'TikTok User'
          });
        }
      });
    }

    tiktokConnection.connect()
      .then((state) => {
        tiktokStatus = 'connected';
        console.log(
          'TikTok LIVE connection ready. Room:',
          state?.roomId || ''
        );
      })
      .catch((error) => {
        tiktokStatus = 'disconnected';
        console.error(
          'TikTok LIVE connection failed:',
          error?.message || error
        );
      });

  } catch (error) {
    tiktokStatus = 'error';
    console.error('TikTok connector setup error:', error);
  }
}

// =====================================
// Retry TikTok connection when needed
// =====================================
function startTikTokRetry() {
  if (reconnectTimer) {
    clearInterval(reconnectTimer);
  }

  reconnectTimer = setInterval(() => {
    if (
      tiktokConnection &&
      !tiktokConnection.isConnected &&
      !tiktokConnection.isConnecting
    ) {
      startTikTokConnection();
    }
  }, 30000);
}

// =====================================
// Health Check
// =====================================
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    uptime: process.uptime(),
    queuedEvents: eventQueue.length,
    tiktok: tiktokStatus
  });
});

// =====================================
// Start Server
// =====================================
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);

  startTikTokConnection();
  startTikTokRetry();
});
