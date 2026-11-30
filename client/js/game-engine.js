(() => {
  const DEFAULT_SOUNDS = {
    bg: "/bg.mp3",
    c: "/c.mp3",
    t: "/t.mp3",
    f: "/f.mp3"
  };

  const urlParams = new URLSearchParams(window.location.search);
  const roomId = (urlParams.get("room") || "default-room").trim() || "default-room";

  const sync = new window.QuizSync({
    roomId,
    role: "display",
    dbRef: window.FIREBASE_QUIZ_DB || null
  });

  let currentQuestion = null;
  let timerInterval = null;
  let remainingSeconds = 10;
  let bgEnabled = true;
  let soundMap = { ...DEFAULT_SOUNDS };

  // Track viewer eligibility & votes
  // Viewer record: { isFollower: boolean, hasLiked: boolean, voted: 'T' | 'F' | null }
  const viewers = new Map();
  let votesT = new Set();
  let votesF = new Set();

  // Audio elements for /bg.mp3, /c.mp3, /t.mp3, /f.mp3
  const audioPlayers = {
    bg: new Audio(DEFAULT_SOUNDS.bg),
    c: new Audio(DEFAULT_SOUNDS.c),
    t: new Audio(DEFAULT_SOUNDS.t),
    f: new Audio(DEFAULT_SOUNDS.f)
  };
  audioPlayers.bg.loop = true;

  const $ = (id) => document.getElementById(id);

  function playSound(key, customSrc = null, loop = false) {
    const player = audioPlayers[key];
    if (!player) return;

    if (key === "bg" && !bgEnabled) return;

    const src = customSrc || soundMap[key] || DEFAULT_SOUNDS[key];
    if (player.src && !player.src.endsWith(src) && src.startsWith("/")) {
      player.src = src;
    } else if (!src.startsWith("/")) {
      player.src = src;
    }

    player.loop = Boolean(loop);
    player.currentTime = 0;
    player.play().catch(() => {
      // Browser autoplay policy may block until interaction / user gesture in source
    });
  }

  function stopSound(key) {
    const player = audioPlayers[key];
    if (!player) return;
    player.pause();
    player.currentTime = 0;
  }

  function renderVotes() {
    if ($("countT")) $("countT").textContent = String(votesT.size);
    if ($("countF")) $("countF").textContent = String(votesF.size);
    if ($("listT")) $("listT").textContent = Array.from(votesT).slice(-12).join(", ");
    if ($("listF")) $("listF").textContent = Array.from(votesF).slice(-12).join(", ");
  }

  function canEnterContest(viewer) {
    if (!viewer) return false;
    if (viewer.isFollower) {
      return Boolean(viewer.hasLiked);
    }
    return Boolean(viewer.isFollower && viewer.hasLiked);
  }

  function handleLiveEvent(evt) {
    if (!evt || !evt.type) return;
    const username = evt.user || "Viewer";

    if (!viewers.has(username)) {
      viewers.set(username, {
        isFollower: Boolean(evt.isFollower),
        hasLiked: Boolean(evt.hasLiked),
        voted: null
      });
    }

    const v = viewers.get(username);
    if (evt.isFollower) v.isFollower = true;
    if (evt.hasLiked) v.hasLiked = true;

    if (evt.type === "FOLLOW") {
      v.isFollower = true;
      if ($("statusNotice")) {
        $("statusNotice").textContent = `${username} followed! Next: Like & Comment T/F.`;
      }
      return;
    }

    if (evt.type === "LIKE") {
      v.hasLiked = true;
      if ($("statusNotice")) {
        $("statusNotice").textContent = `${username} liked! Ready to comment T or F.`;
      }
      return;
    }

    if (evt.type === "GIFT" || evt.type === "TEST_GIFT") {
      if ($("giftAlert")) {
        $("giftAlert").textContent = `${username} sent ${evt.giftName || "Gift"} (${evt.coins || 1} coins)`;
      }
      return;
    }

    if (evt.type === "COMMENT" || evt.type === "TEST_VOTE") {
      const choice = String(evt.choice || evt.comment || "").trim().toUpperCase();
      if (choice !== "T" && choice !== "F") return;

      if (!canEnterContest(v)) {
        if ($("statusNotice")) {
          $("statusNotice").textContent = v.isFollower
            ? `${username}: Please LIKE first before entering!`
            : `${username}: New viewer must FOLLOW → LIKE → COMMENT!`;
        }
        return;
      }

      if (v.voted === "T") votesT.delete(username);
      if (v.voted === "F") votesF.delete(username);

      v.voted = choice;
      if (choice === "T") {
        votesT.add(username);
      } else {
        votesF.add(username);
      }

      renderVotes();
    }
  }

  function startCountdown(seconds = 10) {
    clearInterval(timerInterval);
    remainingSeconds = seconds;
    if ($("timerBadge")) $("timerBadge").textContent = `${remainingSeconds}s`;
    playSound("c", soundMap.c, false);

    timerInterval = setInterval(() => {
      remainingSeconds -= 1;
      if ($("timerBadge")) $("timerBadge").textContent = `${Math.max(0, remainingSeconds)}s`;

      if (remainingSeconds <= 0) {
        clearInterval(timerInterval);
        revealAnswer();
      }
    }, 1000);
  }

  function revealAnswer() {
    clearInterval(timerInterval);
    if (!currentQuestion || !$("answerBanner")) return;
    const ans = currentQuestion.answer === "F" ? "FALSE (F)" : "TRUE (T)";
    $("answerBanner").textContent = `Answer: ${ans}`;
    $("answerBanner").classList.remove("hidden");

    if (currentQuestion.answer === "T") {
      playSound("t", soundMap.t, false);
    } else {
      playSound("f", soundMap.f, false);
    }
  }

  function nextQuestion(question) {
    clearInterval(timerInterval);
    currentQuestion = question;
    votesT = new Set();
    votesF = new Set();
    for (const v of viewers.values()) {
      v.voted = null;
    }
    renderVotes();

    if ($("topicBadge")) $("topicBadge").textContent = question.topic || "GENERAL";
    if ($("questionText")) $("questionText").textContent = question.prompt;
    if ($("timerBadge")) $("timerBadge").textContent = "10s";
    if ($("answerBanner")) {
      $("answerBanner").textContent = "";
      $("answerBanner").classList.add("hidden");
    }
  }

  function resetGame() {
    clearInterval(timerInterval);
    currentQuestion = null;
    votesT.clear();
    votesF.clear();
    viewers.clear();
    renderVotes();
    if ($("topicBadge")) $("topicBadge").textContent = "TOPIC";
    if ($("questionText")) $("questionText").textContent = "Game reset. Waiting for next question...";
    if ($("timerBadge")) $("timerBadge").textContent = "10s";
    if ($("answerBanner")) {
      $("answerBanner").textContent = "";
      $("answerBanner").classList.add("hidden");
    }
  }

  async function loadMarquee() {
    try {
      const res = await fetch("/api/marquee", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (data && data.text && $("marqueeBanner")) {
        $("marqueeBanner").textContent = data.text;
      }
    } catch (_) {
      // Ignore if marquee.json is absent
    }
  }

  sync.onEvent((msg) => {
    if (!msg || !msg.type) return;
    const p = msg.payload || {};

    switch (msg.type) {
      case "NEXT_QUESTION":
        if (p.question) nextQuestion(p.question);
        break;
      case "START_TIMER":
        startCountdown(p.seconds || 10);
        break;
      case "REVEAL_ANSWER":
        revealAnswer();
        break;
      case "RESET_GAME":
        resetGame();
        break;
      case "SOUND_BG_TOGGLE":
        bgEnabled = Boolean(p.enabled);
        if (!bgEnabled) stopSound("bg");
        break;
      case "PLAY_SOUND":
        playSound(p.key, p.src, p.loop);
        break;
      case "STOP_SOUND":
        stopSound(p.key);
        break;
      case "SET_SOUND_OVERRIDE":
        if (p.sounds) {
          soundMap = { ...DEFAULT_SOUNDS, ...p.sounds };
        }
        break;
      case "TEST_GIFT":
      case "TEST_VOTE":
      case "FOLLOW":
      case "LIKE":
      case "COMMENT":
      case "GIFT":
        handleLiveEvent({ ...p, type: msg.type });
        break;
      default:
        break;
    }
  });

  window.addEventListener("DOMContentLoaded", () => {
    loadMarquee();
    renderVotes();
  });
})();
