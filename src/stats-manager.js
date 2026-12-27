const EventEmitter = require('events');

class StatsManager extends EventEmitter {
  constructor() {
    super();
    this.reset();
  }

  reset(channel = '') {
    this.channel = String(channel || '').replace(/^#/, '').trim().toLowerCase();
    this.sessionStartTime = Date.now();
    this.totalMessages = 0;
    this.chatters = new Map(); // username -> { displayName, color, count, badges: { isMod, isVip, isSub } }
    this.emotes = new Map(); // emoteCode -> { code, count, url }
    this.minuteBuckets = []; // { minuteTimestamp, count }
    this.lastMinute = Math.floor(Date.now() / 60000);
    this.currentMinuteCount = 0;
    this.recentEvents = []; // sliding 12s window for live Hype-Meter!
    this.hypeScore = 0;
    this.hypeTier = 0;
  }

  recordHypePulse(weight = 1) {
    const now = Date.now();
    this.recentEvents.push({ ts: now, weight: Math.max(1, Number(weight) || 1) });
    const cutoff = now - 12000;
    while (this.recentEvents.length && this.recentEvents[0].ts < cutoff) {
      this.recentEvents.shift();
    }
    let sum = 0;
    for (let i = 0; i < this.recentEvents.length; i++) sum += this.recentEvents[i].weight;
    // Scale 0..100 (18 weighted events in 12s = 100% Overdrive Hype!)
    this.hypeScore = Math.min(100, Math.round((sum / 18) * 100));
    this.hypeTier = this.hypeScore >= 85 ? 3 : this.hypeScore >= 55 ? 2 : this.hypeScore >= 25 ? 1 : 0;
    const hypePayload = { channel: this.channel || '', score: this.hypeScore, tier: this.hypeTier, events12s: this.recentEvents.length, ts: now };
    this.emit('hypeUpdated', hypePayload);
    return hypePayload;
  }

  recordMessage(msg) {
    if (msg && msg.channel && !this.channel) {
      this.channel = String(msg.channel).replace(/^#/, '').trim().toLowerCase();
    }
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

    // Track emote mentions (from explicit emotesList OR parsed 7TV/BTTV/FFZ/Twitch <img> tags in messageHtml)
    if (Array.isArray(msg.emotesList) && msg.emotesList.length > 0) {
      msg.emotesList.forEach((e) => {
        const code = e.code || e.name;
        if (!code) return;
        const cur = this.emotes.get(code) || { code, count: 0, url: e.url || null };
        cur.count++;
        this.emotes.set(code, cur);
      });
    } else if (typeof msg.messageHtml === 'string' && msg.messageHtml.includes('<img')) {
      const imgRe = /<img\b[^>]*>/gi;
      let m;
      while ((m = imgRe.exec(msg.messageHtml)) !== null) {
        const tag = m[0];
        if (!/emote/i.test(tag)) continue;
        const altM = tag.match(/\b(?:alt|title)="([^"]+)"/i);
        const srcM = tag.match(/\bsrc="([^"]+)"/i);
        const code = altM ? altM[1].trim() : '';
        if (!code) continue;
        const cur = this.emotes.get(code) || { code, count: 0, url: srcM ? srcM[1] : null };
        cur.count++;
        if (!cur.url && srcM) cur.url = srcM[1];
        this.emotes.set(code, cur);
      }
    }

    // Record live Hype-Meter pulse (emotes & subs/bits add extra hype!)
    const hasEmotes = (Array.isArray(msg.emotesList) && msg.emotesList.length > 0) || (typeof msg.messageHtml === 'string' && msg.messageHtml.includes('<img'));
    this.recordHypePulse(hasEmotes ? 1.6 : 1.0);

    this.emit('statsUpdated', this.getStats());
  }

  getStats() {
    const now = Date.now();
    const elapsedSeconds = Math.max(1, Math.floor((now - this.sessionStartTime) / 1000));
    const mpm = Math.round((this.totalMessages / (elapsedSeconds / 60)) * 10) / 10;

    // Top 15 Chatters
    const topChatters = Array.from(this.chatters.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 15);

    // Top 15 Emotes
    const topEmotes = Array.from(this.emotes.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 15);

    return {
      channel: this.channel || '',
      sessionStartTime: this.sessionStartTime,
      uptimeSeconds: elapsedSeconds,
      totalMessages: this.totalMessages,
      uniqueChattersCount: this.chatters.size,
      messagesPerMinute: mpm,
      topChatters,
      topEmotes,
      hypeScore: this.hypeScore || 0,
      hypeTier: this.hypeTier || 0,
      minuteHistory: this.minuteBuckets.slice(-15)
    };
  }
}

module.exports = new StatsManager();
