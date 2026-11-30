(() => {
  const DEFAULT_SOUNDS = {
    bg: "/bg.mp3",
    c: "/c.mp3",
    t: "/t.mp3",
    f: "/f.mp3"
  };

  let roomId = "default-room";
  let sync = null;
  let bgEnabled = true;
  let questions = [];
  let usedQuestionIds = new Set();
  let lastAnswer = null; // 'T' | 'F' | null
  let streakCount = 0;

  const $ = (id) => document.getElementById(id);

  function initSync() {
    roomId = ($("roomIdInput")?.value || "default-room").trim() || "default-room";
    sync = new window.QuizSync({
      roomId,
      role: "control",
      dbRef: window.FIREBASE_QUIZ_DB || null
    });
    if ($("syncStatus")) {
      $("syncStatus").textContent = window.FIREBASE_QUIZ_DB
        ? `Connected (Firebase + Local): ${roomId}`
        : `Connected (Local Sync): ${roomId}`;
    }
  }

  function parseQuestions(rawText) {
    return rawText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("#"))
      .map((line, index) => {
        const parts = line.split("|").map((p) => p.trim());
        const topic = parts[0] || "General";
        const prompt = parts[1] || "";
        const ansRaw = (parts[2] || "T").toUpperCase();
        const answer = ansRaw === "F" ? "F" : "T";
        return { id: `q_${index + 1}`, topic, prompt, answer };
      })
      .filter((q) => q.prompt.length > 0);
  }

  async function loadQuestions() {
    try {
      const res = await fetch("/api/questions", { cache: "no-store" });
      const text = await res.text();
      questions = parseQuestions(text);
      usedQuestionIds.clear();
      lastAnswer = null;
      streakCount = 0;

      const topicSelect = $("topicSelect");
      if (topicSelect) {
        const topics = Array.from(new Set(questions.map((q) => q.topic)));
        topicSelect.innerHTML = `<option value="ALL">All Topics</option>`;
        for (const t of topics) {
          const opt = document.createElement("option");
          opt.value = t;
          opt.textContent = t;
          topicSelect.appendChild(opt);
        }
      }
    } catch (err) {
      console.error("Failed to load questions.txt:", err);
    }
  }

  // Prevents long one-sided streaks of T or F in both random and topic selection
  function pickBalancedQuestion() {
    if (!questions.length) return null;

    const selectedTopic = $("topicSelect")?.value || "ALL";
    let pool = questions.filter((q) => !usedQuestionIds.has(q.id));
    if (!pool.length) {
      usedQuestionIds.clear();
      pool = [...questions];
    }

    if (selectedTopic !== "ALL") {
      const topicPool = pool.filter((q) => q.topic === selectedTopic);
      if (topicPool.length) {
        pool = topicPool;
      }
    }

    // If the same answer appeared 2+ times in a row, prefer the opposite answer first
    if (lastAnswer && streakCount >= 2) {
      const opposite = lastAnswer === "T" ? "F" : "T";
      const oppPool = pool.filter((q) => q.answer === opposite);
      if (oppPool.length) {
        pool = oppPool;
      }
    }

    const chosen = pool[Math.floor(Math.random() * pool.length)];
    usedQuestionIds.add(chosen.id);

    if (chosen.answer === lastAnswer) {
      streakCount += 1;
    } else {
      lastAnswer = chosen.answer;
      streakCount = 1;
    }

    return chosen;
  }

  function getSoundOverrides() {
    return {
      bg: ($("overrideBgInput")?.value || "").trim() || DEFAULT_SOUNDS.bg,
      c: ($("overrideCInput")?.value || "").trim() || DEFAULT_SOUNDS.c,
      t: ($("overrideTInput")?.value || "").trim() || DEFAULT_SOUNDS.t,
      f: ($("overrideFInput")?.value || "").trim() || DEFAULT_SOUNDS.f
    };
  }

  function bindEvents() {
    $("connectBtn")?.addEventListener("click", () => {
      initSync();
      sync.publish("PING", { from: "setting.html" });
    });

    $("loadQuestionsBtn")?.addEventListener("click", loadQuestions);

    $("nextQuestionBtn")?.addEventListener("click", () => {
      const q = pickBalancedQuestion();
      if (!q) return;
      sync.publish("NEXT_QUESTION", { question: q });
    });

    $("startTimerBtn")?.addEventListener("click", () => {
      sync.publish("START_TIMER", { seconds: 10 });
    });

    $("revealAnswerBtn")?.addEventListener("click", () => {
      sync.publish("REVEAL_ANSWER", {});
    });

    $("resetGameBtn")?.addEventListener("click", () => {
      usedQuestionIds.clear();
      lastAnswer = null;
      streakCount = 0;
      sync.publish("RESET_GAME", {});
    });

    // Sound BG On/Off + Play + Stop
    $("bgToggleBtn")?.addEventListener("click", () => {
      bgEnabled = !bgEnabled;
      $("bgToggleBtn").textContent = bgEnabled ? "BG: ON" : "BG: OFF";
      sync.publish("SOUND_BG_TOGGLE", { enabled: bgEnabled });
    });

    $("playBgBtn")?.addEventListener("click", () => {
      if (!bgEnabled) return;
      sync.publish("PLAY_SOUND", { key: "bg", src: getSoundOverrides().bg, loop: true });
    });

    $("stopBgBtn")?.addEventListener("click", () => {
      sync.publish("STOP_SOUND", { key: "bg" });
    });

    // Sound C, T, F
    $("playCBtn")?.addEventListener("click", () => {
      sync.publish("PLAY_SOUND", { key: "c", src: getSoundOverrides().c, loop: false });
    });

    $("playTBtn")?.addEventListener("click", () => {
      sync.publish("PLAY_SOUND", { key: "t", src: getSoundOverrides().t, loop: false });
    });

    $("playFBtn")?.addEventListener("click", () => {
      sync.publish("PLAY_SOUND", { key: "f", src: getSoundOverrides().f, loop: false });
    });

    // Custom MP3 Override
    $("applyOverrideBtn")?.addEventListener("click", () => {
      sync.publish("SET_SOUND_OVERRIDE", { sounds: getSoundOverrides() });
    });

    $("clearOverrideBtn")?.addEventListener("click", () => {
      if ($("overrideBgInput")) $("overrideBgInput").value = "";
      if ($("overrideCInput")) $("overrideCInput").value = "";
      if ($("overrideTInput")) $("overrideTInput").value = "";
      if ($("overrideFInput")) $("overrideFInput").value = "";
      sync.publish("SET_SOUND_OVERRIDE", { sounds: { ...DEFAULT_SOUNDS } });
    });

    // Test Triggers
    $("testGiftBtn")?.addEventListener("click", () => {
      sync.publish("TEST_GIFT", {
        user: "TestViewer",
        giftName: "Rose",
        coins: 10
      });
    });

    $("testVoteTBtn")?.addEventListener("click", () => {
      sync.publish("TEST_VOTE", {
        user: "TestViewerT",
        choice: "T",
        isFollower: true,
        hasLiked: true
      });
    });

    $("testVoteFBtn")?.addEventListener("click", () => {
      sync.publish("TEST_VOTE", {
        user: "TestViewerF",
        choice: "F",
        isFollower: true,
        hasLiked: true
      });
    });
  }

  window.addEventListener("DOMContentLoaded", async () => {
    initSync();
    bindEvents();
    await loadQuestions();
  });
})();
