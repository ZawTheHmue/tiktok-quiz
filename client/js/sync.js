(() => {
  const STORAGE_KEY = 'tiktok_quiz_sync_event_v1';
  const CHANNEL_NAME = 'tiktok_quiz_sync_channel_v1';

  class QuizSync {
    constructor(options = {}) {
      this.roomId = options.roomId || 'default-room';
      this.role = options.role || 'display'; // 'control' | 'display'
      this.dbRef = options.dbRef || null; // Optional Firebase Realtime Database ref
      this.listeners = new Set();
      this.channel =
        typeof BroadcastChannel !== 'undefined'
          ? new BroadcastChannel(CHANNEL_NAME)
          : null;

      this._bindLocalEvents();
      this._bindFirebaseEvents();
    }

    onEvent(callback) {
      this.listeners.add(callback);
      return () => this.listeners.delete(callback);
    }

    _emit(message) {
      if (!message || message.roomId !== this.roomId) return;
      for (const cb of this.listeners) {
        cb(message);
      }
    }

    publish(type, payload = {}) {
      const message = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        roomId: this.roomId,
        source: this.role,
        type,
        payload,
        timestamp: Date.now()
      };

      // 1. Same-origin tab / browser source sync
      if (this.channel) {
        this.channel.postMessage(message);
      }
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(message));
      } catch (_) {
        // Ignore storage quota or restricted context errors
      }

      // 2. Cross-device / cross-network / VPN-independent Firebase sync
      if (this.dbRef) {
        this.dbRef.child(`rooms/${this.roomId}/events`).push(message);
        this.dbRef.child(`rooms/${this.roomId}/latest`).set(message);
      }

      return message;
    }

    setState(patch = {}) {
      const stateUpdate = {
        ...patch,
        updatedAt: Date.now()
      };

      if (this.dbRef) {
        this.dbRef.child(`rooms/${this.roomId}/state`).update(stateUpdate);
      }

      this.publish('STATE_UPDATE', stateUpdate);
    }

    _bindLocalEvents() {
      if (this.channel) {
        this.channel.onmessage = (event) => {
          this._emit(event.data);
        };
      }

      window.addEventListener('storage', (event) => {
        if (event.key !== STORAGE_KEY || !event.newValue) return;
        try {
          const parsed = JSON.parse(event.newValue);
          this._emit(parsed);
        } catch (_) {
          // Ignore malformed storage payload
        }
      });
    }

    _bindFirebaseEvents() {
      if (!this.dbRef) return;
      const startTime = Date.now();
      const eventsRef = this.dbRef.child(`rooms/${this.roomId}/events`);

      eventsRef
        .orderByChild('timestamp')
        .startAt(startTime)
        .on('child_added', (snapshot) => {
          const val = snapshot.val();
          if (val) {
            this._emit(val);
          }
        });
    }
  }

  window.QuizSync = QuizSync;
})();
