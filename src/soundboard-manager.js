const EventEmitter = require('events');
const { BUILTIN_SOUNDS } = require('./sound-library');
const settingsManager = require('./settings-manager');

class SoundboardManager extends EventEmitter {
  constructor() {
    super();
    this.lastGlobalPlayTime = 0;
    this.userCooldowns = new Map(); // username -> timestamp
  }

  getSettings() {
    return settingsManager.get();
  }

  getAllSounds() {
    const s = this.getSettings();
    const customSounds = Array.isArray(s.customSounds) ? s.customSounds : [];
    return [...BUILTIN_SOUNDS, ...customSounds];
  }

  getSoundById(id) {
    return this.getAllSounds().find((s) => s.id === id);
  }

  /**
   * Check if user has permission to trigger soundboard
   */
  hasPermission(userObj) {
    const s = this.getSettings();
    const roleReq = s.soundboardRole || 'all';
    if (roleReq === 'all') return true;

    if (!userObj) return false;
    const isMod = userObj.isMod || userObj.isBroadcaster;
    const isVip = userObj.isVip;
    const isSub = userObj.isSub;

    if (roleReq === 'mods_only') {
      return !!isMod;
    }
    if (roleReq === 'subs_vips_mods') {
      return !!(isMod || isVip || isSub);
    }
    return true;
  }

  /**
   * Check if chat message triggers a soundboard sound
   */
  checkChatForTrigger(messageText, userObj = {}) {
    const s = this.getSettings();
    if (!s.soundboardEnabled || !s.soundboardChatTriggersEnabled) {
      return null;
    }

    if (!this.hasPermission(userObj)) {
      return null;
    }

    const text = String(messageText || '').trim().toLowerCase();
    const words = text.split(/\s+/);
    const sounds = this.getAllSounds();

    // Look for exact trigger matches
    for (const sound of sounds) {
      if (sound.enabled === false) continue;
      const triggers = Array.isArray(sound.triggers) ? sound.triggers : [];
      for (const t of triggers) {
        const cleanT = t.toLowerCase().trim();
        // Match either whole message or single word token
        if (text === cleanT || words.includes(cleanT)) {
          return this.triggerSound(sound.id, userObj.username || 'Chat', false);
        }
      }
    }

    return null;
  }

  /**
   * Trigger sound with cooldown and volume checks
   */
  triggerSound(soundId, username = 'Streamer', isManual = false, triggerId = '') {
    const sound = this.getSoundById(soundId);
    if (!sound) return { ok: false, error: 'Sound nicht gefunden' };

    const s = this.getSettings();
    const now = Date.now();

    // Check cooldowns only for automated chat triggers, not manual clicks
    if (!isManual) {
      const globalCooldown = (Number(s.soundboardCooldown) || 4) * 1000;
      if (now - this.lastGlobalPlayTime < globalCooldown) {
        return { ok: false, error: 'Globaler Soundboard-Cooldown aktiv' };
      }

      const userCooldown = (Number(s.soundboardUserCooldown) || 8) * 1000;
      const cleanUser = String(username).toLowerCase();
      const lastUserTime = this.userCooldowns.get(cleanUser) || 0;
      if (now - lastUserTime < userCooldown) {
        return { ok: false, error: `User-Cooldown aktiv für @${username}` };
      }

      this.lastGlobalPlayTime = now;
      this.userCooldowns.set(cleanUser, now);
    }

    const payload = {
      soundId: sound.id,
      name: sound.name,
      icon: sound.icon || '🔊',
      category: sound.category || 'custom',
      synthType: sound.synthType || null,
      audioSrc: sound.audioSrc || null,
      volume: (Number(s.soundboardVolume) || 80) / 100,
      volumeBoost: sound.volumeBoost !== undefined ? Number(sound.volumeBoost) : 1,
      startSec: Number(sound.startSec) || 0,
      endSec: Number(sound.endSec) || 0,
      triggeredBy: username,
      isManual: !!isManual,
      triggerId: triggerId ? String(triggerId) : '',
      timestamp: Date.now()
    };

    this.emit('playSound', payload);
    return { ok: true, sound: payload };
  }

  addCustomSound(soundData) {
    const s = this.getSettings();
    const list = Array.isArray(s.customSounds) ? [...s.customSounds] : [];
    const cleanTrigger = (t) => {
      const str = String(t || '').trim().toLowerCase();
      if (!str) return '';
      return str.startsWith('!') ? str : `!${str}`;
    };
    const rawTriggers = Array.isArray(soundData.triggers)
      ? soundData.triggers.map(cleanTrigger).filter(Boolean)
      : [cleanTrigger(soundData.trigger || '!custom')].filter(Boolean);
    const triggers = rawTriggers.length > 0 ? Array.from(new Set(rawTriggers)) : ['!sound'];
    const startSec = Math.max(0, Number(soundData.startSec) || 0);
    const endSec = Math.max(0, Number(soundData.endSec) || 0);
    const volumeBoost = Math.max(0.1, Math.min(1.5, Number(soundData.volumeBoost ?? 1) || 1));

    const newSound = {
      id: 'custom_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      name: String(soundData.name || 'Neuer Sound').trim().slice(0, 60),
      icon: String(soundData.icon || '⭐').slice(0, 8),
      color: /^#[\da-f]{6}$/i.test(String(soundData.color || '')) ? soundData.color : '#9146ff',
      category: 'custom',
      isCustom: true,
      sourceType: soundData.sourceType || 'url',
      fileName: soundData.fileName || '',
      youtubeId: soundData.youtubeId || '',
      triggers,
      audioSrc: String(soundData.audioSrc || ''),
      startSec,
      endSec: endSec > startSec ? endSec : 0,
      volumeBoost,
      enabled: true,
      createdAt: Date.now()
    };
    list.unshift(newSound);
    settingsManager.set({ customSounds: list });
    return newSound;
  }

  updateCustomSound(id, patch = {}) {
    const s = this.getSettings();
    const list = Array.isArray(s.customSounds) ? [...s.customSounds] : [];
    const idx = list.findIndex((x) => x.id === id);
    if (idx === -1) return null;
    const prev = list[idx];
    const next = { ...prev };
    if (patch.name !== undefined) next.name = String(patch.name || prev.name).trim().slice(0, 60);
    if (patch.icon !== undefined) next.icon = String(patch.icon || '⭐').slice(0, 8);
    if (patch.color !== undefined && /^#[\da-f]{6}$/i.test(String(patch.color))) next.color = patch.color;
    if (patch.trigger !== undefined || Array.isArray(patch.triggers)) {
      const arr = Array.isArray(patch.triggers) ? patch.triggers : [patch.trigger];
      const cleaned = arr.map((t) => {
        const str = String(t || '').trim().toLowerCase();
        return str ? (str.startsWith('!') ? str : `!${str}`) : '';
      }).filter(Boolean);
      if (cleaned.length) next.triggers = Array.from(new Set(cleaned));
    }
    if (patch.startSec !== undefined) next.startSec = Math.max(0, Number(patch.startSec) || 0);
    if (patch.endSec !== undefined) {
      const e = Math.max(0, Number(patch.endSec) || 0);
      next.endSec = e > (next.startSec || 0) ? e : 0;
    }
    if (patch.volumeBoost !== undefined) {
      next.volumeBoost = Math.max(0.1, Math.min(1.5, Number(patch.volumeBoost) || 1));
    }
    list[idx] = next;
    settingsManager.set({ customSounds: list });
    return next;
  }

  deleteCustomSound(id) {
    const s = this.getSettings();
    const existing = Array.isArray(s.customSounds) ? s.customSounds : [];
    const removed = existing.find((x) => x.id === id) || null;
    const list = existing.filter((x) => x.id !== id);
    settingsManager.set({ customSounds: list });
    return removed || true;
  }
}

module.exports = new SoundboardManager();
