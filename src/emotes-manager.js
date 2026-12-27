/**
 * FrankerFaceZ (FFZ), BetterTTV (BTTV) & 7TV Emote Manager
 * Loads global & channel-specific emotes and formats them into HTML <img> tags
 */

class EmotesManager {
  constructor() {
    this.globalEmotes = new Map(); // code -> { url, provider }
    this.channelEmotes = new Map(); // channel -> Map(code -> { url, provider })
    this.loadedChannels = new Set();
    this.initGlobalEmotes();
  }

  async initGlobalEmotes() {
    try {
      await Promise.allSettled([
        this.fetch7TVGlobal(),
        this.fetchBTTVGlobal(),
        this.fetchFFZGlobal()
      ]);
    } catch (e) {
      console.warn('[Emotes] Error loading global emotes:', e.message);
    }
  }

  async fetch7TVGlobal() {
    try {
      const res = await fetch('https://7tv.io/v3/emote-sets/global');
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.emotes)) {
        for (const item of data.emotes) {
          if (item && item.name && item.data && item.data.id) {
            const url = `https://cdn.7tv.app/emote/${item.data.id}/1x.webp`;
            this.globalEmotes.set(item.name, { url, provider: '7TV' });
          }
        }
      }
    } catch (e) {}
  }

  async fetchBTTVGlobal() {
    try {
      const res = await fetch('https://api.betterttv.net/3/cached/emotes/global');
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data)) {
        for (const item of data) {
          if (item && item.code && item.id) {
            const url = `https://cdn.betterttv.net/emote/${item.id}/1x`;
            this.globalEmotes.set(item.code, { url, provider: 'BTTV' });
          }
        }
      }
    } catch (e) {}
  }

  async fetchFFZGlobal() {
    try {
      const res = await fetch('https://api.frankerfacez.com/v1/set/global');
      if (!res.ok) return;
      const data = await res.json();
      if (data.sets && data.default_sets) {
        for (const setId of data.default_sets) {
          const set = data.sets[setId];
          if (set && Array.isArray(set.emoticons)) {
            for (const item of set.emoticons) {
              if (item && item.name && item.urls) {
                const url = item.urls['1'] || Object.values(item.urls)[0];
                this.globalEmotes.set(item.name, { url: url.startsWith('//') ? 'https:' + url : url, provider: 'FFZ' });
              }
            }
          }
        }
      }
    } catch (e) {}
  }

  async loadChannelEmotes(channelName, channelId = null) {
    if (!channelName) return;
    const clean = channelName.toLowerCase();
    if (this.loadedChannels.has(clean)) return;
    this.loadedChannels.add(clean);

    const map = new Map();
    this.channelEmotes.set(clean, map);

    // 1. FrankerFaceZ Channel
    try {
      const ffzRes = await fetch(`https://api.frankerfacez.com/v1/room/${clean}`);
      if (ffzRes.ok) {
        const ffzData = await ffzRes.json();
        if (ffzData.sets && ffzData.room && ffzData.room.set) {
          const set = ffzData.sets[ffzData.room.set];
          if (set && Array.isArray(set.emoticons)) {
            for (const item of set.emoticons) {
              if (item && item.name && item.urls) {
                const url = item.urls['1'] || Object.values(item.urls)[0];
                map.set(item.name, { url: url.startsWith('//') ? 'https:' + url : url, provider: 'FFZ' });
              }
            }
          }
        }
      }
    } catch (e) {}

    // 2. 7TV & BTTV Channel (if channelId available)
    if (channelId) {
      try {
        const tv7Res = await fetch(`https://7tv.io/v3/users/twitch/${channelId}`);
        if (tv7Res.ok) {
          const tv7Data = await tv7Res.json();
          if (tv7Data.emote_set && Array.isArray(tv7Data.emote_set.emotes)) {
            for (const item of tv7Data.emote_set.emotes) {
              if (item && item.name && item.data && item.data.id) {
                const url = `https://cdn.7tv.app/emote/${item.data.id}/1x.webp`;
                map.set(item.name, { url, provider: '7TV' });
              }
            }
          }
        }
      } catch (e) {}

      try {
        const bttvRes = await fetch(`https://api.betterttv.net/3/cached/users/twitch/${channelId}`);
        if (bttvRes.ok) {
          const bttvData = await bttvRes.json();
          const list = [...(bttvData.channelEmotes || []), ...(bttvData.sharedEmotes || [])];
          for (const item of list) {
            if (item && item.code && item.id) {
              const url = `https://cdn.betterttv.net/emote/${item.id}/1x`;
              map.set(item.code, { url, provider: 'BTTV' });
            }
          }
        }
      } catch (e) {}
    }
  }

  getEmote(code, channel = '') {
    if (channel) {
      const clean = channel.toLowerCase();
      const chMap = this.channelEmotes.get(clean);
      if (chMap && chMap.has(code)) return chMap.get(code);
    }
    return this.globalEmotes.get(code) || null;
  }

  getAllEmotesForClient(channel = '') {
    const result = {};
    for (const [k, v] of this.globalEmotes.entries()) {
      result[k] = v;
    }
    if (channel) {
      const chMap = this.channelEmotes.get(channel.toLowerCase());
      if (chMap) {
        for (const [k, v] of chMap.entries()) {
          result[k] = v;
        }
      }
    }
    return result;
  }

  extractEmotes(rawText, channel = '', twitchEmotes = null, includeThirdParty = true) {
    const str = String(rawText || '');
    if (!str) {
      return { textForTranslate: '', textWithoutEmotes: '', emoteMap: {}, emotes: [], hasEmotes: false, isOnlyEmotes: false };
    }

    const spans = [];
    if (twitchEmotes && typeof twitchEmotes === 'object') {
      for (const [id, ranges] of Object.entries(twitchEmotes)) {
        if (!Array.isArray(ranges)) continue;
        const safeId = String(id).replace(/[^a-zA-Z0-9_-]/g, '');
        if (!safeId) continue;
        const url = `https://static-cdn.jtvnw.net/emoticons/v2/${safeId}/default/dark/2.0`;
        for (const r of ranges) {
          const [startStr, endStr] = String(r).split('-');
          const start = parseInt(startStr, 10);
          const end = parseInt(endStr, 10);
          if (!isNaN(start) && !isNaN(end) && start >= 0 && end >= start && end < str.length) {
            spans.push({ start, end: end + 1, code: str.slice(start, end + 1), url, provider: 'Twitch' });
          }
        }
      }
    }

    // Sort ascending & deduplicate overlapping spans
    spans.sort((a, b) => a.start - b.start);
    const cleanSpans = [];
    for (const sp of spans) {
      if (!cleanSpans.length || sp.start >= cleanSpans[cleanSpans.length - 1].end) {
        cleanSpans.push(sp);
      }
    }

    // Build chunks of plain text + emote spans, then scan plain chunks for 7TV/BTTV/FFZ if enabled
    const parts = [];
    let cursor = 0;
    for (const sp of cleanSpans) {
      if (sp.start > cursor) parts.push({ type: 'text', value: str.slice(cursor, sp.start) });
      parts.push({ type: 'emote', code: sp.code, url: sp.url, provider: sp.provider });
      cursor = sp.end;
    }
    if (cursor < str.length) parts.push({ type: 'text', value: str.slice(cursor) });

    const finalParts = [];
    for (const p of parts) {
      if (p.type === 'emote' || !includeThirdParty) {
        finalParts.push(p);
        continue;
      }
      const words = p.value.split(/(\s+)/);
      for (const w of words) {
        if (!w) continue;
        if (/^\s+$/.test(w)) {
          finalParts.push({ type: 'text', value: w });
          continue;
        }
        const em = this.getEmote(w, channel);
        if (em && em.url) {
          finalParts.push({ type: 'emote', code: w, url: em.url, provider: em.provider || 'Emote' });
        } else {
          finalParts.push({ type: 'text', value: w });
        }
      }
    }

    const emoteMap = {};
    const seenCodes = new Map();
    let idx = 0;
    let hasEmotes = false;
    let hasNonEmptyText = false;
    const forTranslate = [];
    const withoutEmotes = [];

    for (const p of finalParts) {
      if (p.type === 'emote') {
        hasEmotes = true;
        const token = `EMOTE${idx++}X`;
        emoteMap[token] = { code: p.code, url: p.url, provider: p.provider };
        if (!seenCodes.has(p.code)) seenCodes.set(p.code, { code: p.code, url: p.url, provider: p.provider });
        forTranslate.push(token);
      } else {
        if (p.value.trim().length > 0) hasNonEmptyText = true;
        forTranslate.push(p.value);
        withoutEmotes.push(p.value);
      }
    }

    return {
      textForTranslate: hasEmotes ? forTranslate.join('') : str,
      textWithoutEmotes: withoutEmotes.join('').replace(/\s{2,}/g, ' ').trim(),
      emoteMap,
      emotes: Array.from(seenCodes.values()),
      hasEmotes,
      isOnlyEmotes: hasEmotes && !hasNonEmptyText
    };
  }

  restoreEmotes(text, emoteMap = {}) {
    const str = String(text || '');
    const keys = Object.keys(emoteMap || {});
    if (!keys.length) {
      return {
        plainText: str,
        html: escapeHtml(str),
        spokenText: str.trim()
      };
    }

    // Match placeholder tokens case-insensitively (some translators change casing like "emote0x")
    const re = /\b(EMOTE\d+X)\b/gi;
    let plainText = '';
    let html = '';
    let spoken = '';
    let last = 0;
    let match;
    while ((match = re.exec(str)) !== null) {
      const before = str.slice(last, match.index);
      plainText += before;
      html += escapeHtml(before);
      spoken += before;
      const key = match[1].toUpperCase();
      const em = emoteMap[key];
      if (em) {
        plainText += em.code;
        html += `<img class="chat-emote" src="${escapeHtml(em.url)}" alt="${escapeHtml(em.code)}" title="${escapeHtml(em.code)}" loading="lazy">`;
      } else {
        plainText += match[0];
        html += escapeHtml(match[0]);
        spoken += match[0];
      }
      last = match.index + match[0].length;
    }
    const tail = str.slice(last);
    plainText += tail;
    html += escapeHtml(tail);
    spoken += tail;

    return {
      plainText,
      html,
      spokenText: spoken.replace(/\s{2,}/g, ' ').trim()
    };
  }

  parseTextToHtml(rawText, channel = '', twitchEmotes = null, includeThirdParty = true) {
    if (!rawText) return '';
    const info = this.extractEmotes(rawText, channel, twitchEmotes, includeThirdParty);
    if (!info.hasEmotes) return escapeHtml(rawText);
    return this.restoreEmotes(info.textForTranslate, info.emoteMap).html;
  }

  isOnlyEmotes(text, channel = '', twitchEmotes = null) {
    if (!text) return false;
    return this.extractEmotes(text, channel, twitchEmotes, true).isOnlyEmotes;
  }
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const emotesManager = new EmotesManager();
module.exports = emotesManager;
