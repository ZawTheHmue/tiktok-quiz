const path = require("path");
const express = require("express");
const { WebcastPushConnection } = require("tiktok-live-connector");

const app = express();
const PORT = process.env.PORT || 3000;

const FIREBASE_DB_URL =
  process.env.FIREBASE_DB_URL ||
  "https://tiktok-quiz-sync-default-rtdb.asia-southeast1.firebasedatabase.app";
const FB_NODE_URL = `${FIREBASE_DB_URL}/tiktok_quiz_sync.json`;

// Optional: Set TIKTOK_USERNAME in Render Environment Variables to enable auto chat/gift sync
const TIKTOK_USERNAME = (process.env.TIKTOK_USERNAME || "").replace(/^@/, "").trim();

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

app.get("/health", (req, res) => {
  res.json({ ok: true, tiktokConnected: Boolean(TIKTOK_USERNAME) });
});

async function pushToFirebase(patchData) {
  if (typeof fetch !== "function") return;
  try {
    await fetch(FB_NODE_URL, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...patchData,
        updatedAt: Date.now()
      })
    });
  } catch (err) {
    console.error("[Firebase PATCH error]:", err.message);
  }
}

function startTikTokConnector(username) {
  if (!username) {
    console.log("[Info] TIKTOK_USERNAME not set. Running pure web/Firebase mode.");
    return;
  }

  const connection = new WebcastPushConnection(username, {
    processInitialData: false,
    enableExtendedGiftInfo: true
  });

  function connectWithRetry() {
    connection
      .connect()
      .then((state) => {
        console.log(`[TikTokLive] Connected to @${username} (roomId: ${state.roomId})`);
      })
      .catch((err) => {
        console.error(`[TikTokLive] Connect failed for @${username}:`, err.message);
        setTimeout(connectWithRetry, 15000);
      });
  }

  connection.on("chat", async (msg) => {
    const text = (msg.comment || "").trim().toUpperCase();
    if (text === "T" || text === "F") {
      const userId = String(msg.userId || msg.uniqueId || "guest");
      const userName = String(msg.nickname || msg.uniqueId || "TikTok User");
      const avatarUrl =
        (msg.profilePictureUrl && typeof msg.profilePictureUrl === "string"
          ? msg.profilePictureUrl
          : "") || "";

      await pushToFirebase({
        command: {
          action: "LIVE_VOTE",
          ts: Date.now() + Math.floor(Math.random() * 1000),
          payload: {
            choice: text,
            userId,
            userName,
            avatarUrl
          }
        }
      });
    }
  });

  connection.on("gift", async (data) => {
    if (data.giftType === 1 && !data.repeatEnd) {
      return;
    }
    const usernameSender = String(data.nickname || data.uniqueId || "TikTok User");
    const giftName = String(data.giftName || "Gift");
    const count = Number(data.repeatCount || 1);
    const label = count > 1 ? `${giftName} x${count}` : giftName;

    await pushToFirebase({
      command: {
        action: "TEST_GIFT",
        ts: Date.now() + Math.floor(Math.random() * 1000),
        payload: {
          username: usernameSender,
          giftName: label
        }
      }
    });
  });

  connection.on("disconnected", () => {
    console.warn(`[TikTokLive] Disconnected from @${username}. Reconnecting in 10s...`);
    setTimeout(connectWithRetry, 10000);
  });

  connectWithRetry();
}

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
  startTikTokConnector(TIKTOK_USERNAME);
});
