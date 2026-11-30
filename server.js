const path = require("path");
const express = require("express");
const tiktokConnector = require("tiktok-live-connector");

const TikTokLiveConnection =
  tiktokConnector.TikTokLiveConnection || tiktokConnector.WebcastPushConnection;
const WebcastEvent = tiktokConnector.WebcastEvent || {};

const app = express();
const PORT = process.env.PORT || 3000;

const FIREBASE_DB_URL = (
  process.env.FIREBASE_DB_URL ||
  "https://tiktok-quiz-sync-default-rtdb.asia-southeast1.firebasedatabase.app"
).replace(/\/+$/, "");
const FB_NODE_URL = `${FIREBASE_DB_URL}/tiktok_quiz_sync.json`;

const TIKTOK_USERNAME = (process.env.TIKTOK_USERNAME || "")
  .replace(/^@/, "")
  .trim();

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

// /settings.html လို့ မှားရိုက်မိရင်လည်း မူလ Setting.html ဆီ ပွင့်စေရန်
app.get("/settings.html", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "Setting.html"));
});

// UptimeRobot / Render Health Check
app.get("/health", (req, res) => {
  res.status(200).json({
    ok: true,
    tiktokEnabled: Boolean(TIKTOK_USERNAME),
    timestamp: Date.now()
  });
});

async function pushCommandToFirebase(commandObj) {
  if (typeof fetch !== "function") return;
  try {
    await fetch(FB_NODE_URL, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        command: commandObj,
        updatedAt: Date.now()
      })
    });
  } catch (err) {
    console.error("[Firebase PATCH error]:", err.message);
  }
}

function startTikTokConnector(username) {
  if (!username) {
    console.log("[Info] TIKTOK_USERNAME not set. Running Web + Firebase mode only.");
    return;
  }

  if (!TikTokLiveConnection) {
    console.error("[TikTokLive] Could not load TikTokLiveConnection.");
    return;
  }

  const connection = new TikTokLiveConnection(username, {
    processInitialData: false,
    enableExtendedGiftInfo: true
  });

  const chatEventName = WebcastEvent.CHAT || "chat";
  const giftEventName = WebcastEvent.GIFT || "gift";
  const disconnectEventName = WebcastEvent.DISCONNECT || "disconnected";

  function connectWithRetry() {
    connection
      .connect()
      .then((state) => {
        const roomId = state && state.roomId ? state.roomId : "unknown";
        console.log(`[TikTokLive] Connected to @${username} (roomId: ${roomId})`);
      })
      .catch((err) => {
        console.error(
          `[TikTokLive] Connect failed for @${username}:`,
          err && err.message ? err.message : err
        );
        setTimeout(connectWithRetry, 15000);
      });
  }

  connection.on(chatEventName, async (msg) => {
    const rawComment =
      (msg && (msg.comment || (msg.common && msg.common.comment))) || "";
    const text = String(rawComment).trim().toUpperCase();

    if (text === "T" || text === "F") {
      const user = (msg && (msg.user || msg)) || {};
      const userId = String(user.userId || user.uniqueId || "guest");
      const userName = String(user.nickname || user.uniqueId || "TikTok User");
      const avatarUrl =
        typeof msg.profilePictureUrl === "string" ? msg.profilePictureUrl : "";

      await pushCommandToFirebase({
        action: "LIVE_VOTE",
        ts: Date.now() + Math.floor(Math.random() * 1000),
        payload: {
          choice: text,
          userId,
          userName,
          avatarUrl
        }
      });
    }
  });

  connection.on(giftEventName, async (data) => {
    if (data && data.giftType === 1 && !data.repeatEnd) {
      return;
    }
    const user = (data && (data.user || data)) || {};
    const usernameSender = String(user.nickname || user.uniqueId || "TikTok User");
    const giftDetails = (data && data.giftDetails) || {};
    const giftName = String(
      (data && data.giftName) || giftDetails.giftName || "Gift"
    );
    const count = Number((data && data.repeatCount) || 1);
    const label = count > 1 ? `${giftName} x${count}` : giftName;

    await pushCommandToFirebase({
      action: "TEST_GIFT",
      ts: Date.now() + Math.floor(Math.random() * 1000),
      payload: {
        username: usernameSender,
        giftName: label
      }
    });
  });

  connection.on(disconnectEventName, () => {
    console.warn(`[TikTokLive] Disconnected from @${username}. Reconnecting in 10s...`);
    setTimeout(connectWithRetry, 10000);
  });

  connectWithRetry();
}

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
  startTikTokConnector(TIKTOK_USERNAME);
});
