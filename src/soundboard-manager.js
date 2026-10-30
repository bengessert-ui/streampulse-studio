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
  triggerSound(soundId, username = 'Streamer', isManual = false) {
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
      triggeredBy: username,
      isManual: !!isManual,
      timestamp: Date.now()
    };

    this.emit('playSound', payload);
    return { ok: true, sound: payload };
  }

  addCustomSound(soundData) {
    const s = this.getSettings();
    const list = Array.isArray(s.customSounds) ? [...s.customSounds] : [];
    const newSound = {
      id: 'custom_' + Date.now(),
      name: soundData.name || 'Neuer Sound',
      icon: soundData.icon || '⭐',
      category: 'custom',
      triggers: Array.isArray(soundData.triggers) ? soundData.triggers : [soundData.trigger || '!custom'],
      audioSrc: soundData.audioSrc || '',
      enabled: true
    };
    list.push(newSound);
    settingsManager.set({ customSounds: list });
    return newSound;
  }

  deleteCustomSound(id) {
    const s = this.getSettings();
    const list = Array.isArray(s.customSounds) ? s.customSounds.filter((x) => x.id !== id) : [];
    settingsManager.set({ customSounds: list });
    return true;
  }
}

module.exports = new SoundboardManager();
