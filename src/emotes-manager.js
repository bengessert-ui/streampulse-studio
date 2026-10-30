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

  parseTextToHtml(rawText, channel = '', twitchEmotes = null) {
    if (!rawText) return '';

    // If Twitch native emotes exist in tmi tags
    // e.g. { "25": ["0-4"], "1902": ["6-10"] }
    const twitchEmoteRanges = [];
    if (twitchEmotes && typeof twitchEmotes === 'object') {
      for (const [id, ranges] of Object.entries(twitchEmotes)) {
        if (Array.isArray(ranges)) {
          for (const r of ranges) {
            const [startStr, endStr] = r.split('-');
            const start = parseInt(startStr, 10);
            const end = parseInt(endStr, 10);
            if (!isNaN(start) && !isNaN(end)) {
              twitchEmoteRanges.push({
                start,
                end: end + 1,
                id,
                url: `https://static-cdn.jtvnw.net/emoticons/v2/${id}/default/dark/1.0`
              });
            }
          }
        }
      }
    }

    // Sort ranges descending so replacements don't offset index
    twitchEmoteRanges.sort((a, b) => b.start - a.start);

    let html = rawText;
    for (const em of twitchEmoteRanges) {
      const code = rawText.slice(em.start, em.end);
      const img = `<img class="chat-emote" src="${em.url}" alt="${code}" title="${code}" loading="lazy">`;
      html = html.slice(0, em.start) + img + html.slice(em.end);
    }

    // Now parse words for 7TV, BTTV, FFZ
    const tokens = html.split(/(\s+|<[^>]+>)/);
    const parsedTokens = tokens.map((t) => {
      if (!t || t.startsWith('<') || /^\s+$/.test(t)) return t;
      const emote = this.getEmote(t, channel);
      if (emote) {
        return `<img class="chat-emote" src="${emote.url}" alt="${t}" title="${t} (${emote.provider})" loading="lazy">`;
      }
      return escapeHtml(t);
    });

    return parsedTokens.join('');
  }

  isOnlyEmotes(text, channel = '') {
    if (!text) return false;
    const words = text.trim().split(/\s+/);
    if (words.length === 0) return false;
    return words.every((w) => Boolean(this.getEmote(w, channel)));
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
