JavaScript

import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createWebSocketUrl } from '@eulerstream/euler-websocket-sdk';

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

let eulerSocket = null;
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
// Euler Event Helpers
// =====================================
function getUser(data = {}) {
  return data.user || data.common?.user || {};
}

function getUserId(user = {}) {
  return String(
    user.userId ||
    user.id ||
    user.displayId ||
    user.secUid ||
    ''
  );
}

function getUserName(user = {}) {
  return (
    user.nickname ||
    user.displayId ||
    user.uniqueId ||
    'TikTok User'
  );
}

function getAvatar(user = {}) {
  return (
    user.avatarThumb?.urlList?.[0] ||
    user.avatarMedium?.urlList?.[0] ||
    user.avatarLarge?.urlList?.[0] ||
    user.avatarThumb?.url_list?.[0] ||
    ''
  );
}

// =====================================
// Convert Euler messages to game events
// =====================================
function handleEulerMessage(message) {
  if (!message || typeof message !== 'object') return;

  const type = String(message.type || '');
  const data = message.data || {};

  // Connection status
  if (type === 'room.status') {
    const state = String(data.state || '').toLowerCase();

    if (state === 'connected') {
      tiktokStatus = 'connected';
      console.log('Euler: TikTok LIVE connected.');
    } else if (state === 'offline' || state === 'ended') {
      tiktokStatus = 'disconnected';
      console.log('Euler: TikTok LIVE ended or offline.');
    } else if (state === 'connecting' || state === 'reconnecting') {
      tiktokStatus = 'connecting';
    } else if (state === 'error') {
      tiktokStatus = 'error';
      console.error('Euler room error:', data.message || '');
    }

    return;
  }

  if (type === 'tiktok.connect') {
    tiktokStatus = 'connected';
    console.log('Euler TikTok connection established.');
    return;
  }

  if (type === 'tiktok.disconnect') {
    tiktokStatus = 'disconnected';
    console.log('Euler TikTok connection disconnected.');
    return;
  }

  const eventName = type.toLowerCase();
  const user = getUser(data);

  // Chat comments
  if (eventName.includes('chatmessage')) {
    addEvent({
      type: 'COMMENT',
      userId: getUserId(user),
      userName: getUserName(user),
      avatarUrl: getAvatar(user),
      comment:
        data.content ??
        data.comment ??
        data.text ??
        '',
      commentTime: Date.now()
    });

    return;
  }

  // Gifts
  if (eventName.includes('giftmessage')) {
    const repeatEnd = data.repeatEnd ?? data.repeat_end;

    if (repeatEnd === 0 || repeatEnd === false) {
      return;
    }

    const giftDetails = data.giftDetails || data.gift || {};

    addEvent({
      type: 'GIFT',
      userId: getUserId(user),
      username: getUserName(user),
      giftName:
        giftDetails.name ||
        giftDetails.giftName ||
        data.giftName ||
        data.name ||
        (data.giftId ? `Gift #${data.giftId}` : 'TikTok Gift')
    });

    return;
  }

  // Likes
  if (eventName.includes('likemessage')) {
    addEvent({
      type: 'LIKE',
      userId: getUserId(user),
      userName: getUserName(user),
      likeCount: Number(data.count ?? data.likeCount ?? 0),
      totalLikeCount: Number(
        data.total ??
        data.totalLikeCount ??
        0
      )
    });

    return;
  }

  // Follow / Share social events
  if (
    eventName.includes('socialmessage') ||
    eventName.includes('followmessage')
  ) {
    const displayText = String(
      data.displayText?.displayType ||
      data.displayText ||
      data.label ||
      data.actionDescription ||
      ''
    ).toLowerCase();

    if (
      eventName.includes('followmessage') ||
      displayText.includes('follow')
    ) {
      addEvent({
        type: 'FOLLOW',
        userId: getUserId(user),
        userName: getUserName(user)
      });
    }
  }
}

// =====================================
// Process incoming Euler WebSocket data
// =====================================
function processEulerPayload(rawData) {
  let parsed;

  try {
    if (typeof rawData === 'string') {
      parsed = JSON.parse(rawData);
    } else {
      console.warn('Euler returned a non-text message.');
      return;
    }
  } catch (error) {
    console.error('Euler message JSON error:', error.message);
    return;
  }

  // Bundled messages
  if (Array.isArray(parsed.messages)) {
    for (const message of parsed.messages) {
      handleEulerMessage(message);
    }

    return;
  }

  // Single message
  if (Array.isArray(parsed)) {
    for (const message of parsed) {
      handleEulerMessage(message);
    }

    return;
  }

  handleEulerMessage(parsed);
}

// =====================================
// Euler WebSocket Connection
// =====================================
function startTikTokConnection() {
  const username = (process.env.TIKTOK_USERNAME || '')
    .trim()
    .replace(/^@/, '');

  const apiKey = (process.env.EULER_API_KEY || '').trim();

  if (!username || !apiKey) {
    tiktokStatus = 'not_configured';

    console.log(
      'Euler connection needs TIKTOK_USERNAME and EULER_API_KEY.'
    );

    return;
  }

  if (
    eulerSocket &&
    (
      eulerSocket.readyState === WebSocket.CONNECTING ||
      eulerSocket.readyState === WebSocket.OPEN
    )
  ) {
    return;
  }

  try {
    tiktokStatus = 'connecting';

    const wsUrl = createWebSocketUrl({
      uniqueId: username,
      apiKey,
      features: {
        bundleEvents: true,
        rawMessages: false,
        normalizeUniqueId: true,
        schemaVersion: 'v2'
      }
    });

    const socket = new WebSocket(wsUrl);
    eulerSocket = socket;

    socket.addEventListener('open', () => {
      tiktokStatus = 'connected';
      console.log('Euler WebSocket connected.');
    });

    socket.addEventListener('message', async (event) => {
      try {
        let messageData = event.data;

        if (typeof messageData !== 'string') {
          if (messageData && typeof messageData.text === 'function') {
            messageData = await messageData.text();
          } else {
            return;
          }
        }

        processEulerPayload(messageData);
      } catch (error) {
        console.error('Euler message handling error:', error.message);
      }
    });

    socket.addEventListener('error', () => {
      tiktokStatus = 'error';
      console.error('Euler WebSocket connection error.');
    });

    socket.addEventListener('close', (event) => {
      if (eulerSocket === socket) {
        eulerSocket = null;
      }

      tiktokStatus = 'disconnected';

      console.log(
        'Euler WebSocket closed:',
        event.code,
        event.reason || ''
      );
    });

  } catch (error) {
    tiktokStatus = 'error';
    eulerSocket = null;

    console.error(
      'Euler connection setup error:',
      error?.message || error
    );
  }
}

// =====================================
// Retry Euler connection when needed
// =====================================
function startTikTokRetry() {
  if (reconnectTimer) {
    clearInterval(reconnectTimer);
  }

  reconnectTimer = setInterval(() => {
    if (
      !eulerSocket ||
      (
        eulerSocket.readyState !== WebSocket.CONNECTING &&
        eulerSocket.readyState !== WebSocket.OPEN
      )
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
