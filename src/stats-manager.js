const EventEmitter = require('events');

class StatsManager extends EventEmitter {
  constructor() {
    super();
    this.reset();
  }

  reset() {
    this.sessionStartTime = Date.now();
    this.totalMessages = 0;
    this.chatters = new Map(); // username -> { displayName, color, count, badges: { isMod, isVip, isSub } }
    this.emotes = new Map(); // emoteCode -> { code, count, url }
    this.minuteBuckets = []; // { minuteTimestamp, count }
    this.lastMinute = Math.floor(Date.now() / 60000);
    this.currentMinuteCount = 0;
  }

  recordMessage(msg) {
    this.totalMessages++;
    const now = Date.now();
    const currentMin = Math.floor(now / 60000);

    if (currentMin === this.lastMinute) {
      this.currentMinuteCount++;
    } else {
      this.minuteBuckets.push({
        minute: this.lastMinute,
        count: this.currentMinuteCount
      });
      if (this.minuteBuckets.length > 30) {
        this.minuteBuckets.shift();
      }
      this.lastMinute = currentMin;
      this.currentMinuteCount = 1;
    }

    // Chatter stats
    const uKey = String(msg.username || 'anonymous').toLowerCase();
    const existing = this.chatters.get(uKey) || {
      username: msg.username,
      displayName: msg.displayName || msg.username,
      color: msg.color || '#9146ff',
      count: 0,
      badges: {
        isBroadcaster: !!msg.isBroadcaster,
        isMod: !!msg.isMod,
        isVip: !!msg.isVip,
        isSub: !!msg.isSub
      }
    };
    existing.count++;
    this.chatters.set(uKey, existing);

    // Track emote mentions (tokens or known emotes)
    if (Array.isArray(msg.emotesList)) {
      msg.emotesList.forEach((e) => {
        const code = e.code || e.name;
        if (!code) return;
        const cur = this.emotes.get(code) || { code, count: 0, url: e.url || null };
        cur.count++;
        this.emotes.set(code, cur);
      });
    }

    this.emit('statsUpdated', this.getStats());
  }

  getStats() {
    const now = Date.now();
    const elapsedSeconds = Math.max(1, Math.floor((now - this.sessionStartTime) / 1000));
    const mpm = Math.round((this.totalMessages / (elapsedSeconds / 60)) * 10) / 10;

    // Top 10 Chatters
    const topChatters = Array.from(this.chatters.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 15);

    // Top 10 Emotes
    const topEmotes = Array.from(this.emotes.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 15);

    return {
      sessionStartTime: this.sessionStartTime,
      uptimeSeconds: elapsedSeconds,
      totalMessages: this.totalMessages,
      uniqueChattersCount: this.chatters.size,
      messagesPerMinute: mpm,
      topChatters,
      topEmotes,
      minuteHistory: this.minuteBuckets.slice(-15)
    };
  }
}

module.exports = new StatsManager();
