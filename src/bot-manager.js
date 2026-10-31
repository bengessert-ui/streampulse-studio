const EventEmitter = require('events');
const settingsManager = require('./settings-manager');
const twitchClient = require('./twitch-client');

const DEFAULT_COMMANDS = [
  {
    id: 'cmd_discord',
    trigger: '!discord',
    response: 'Tritt gerne unserem offiziellen Discord-Server bei: https://discord.gg/deinserver',
    cooldown: 10,
    enabled: true
  },
  {
    id: 'cmd_socials',
    trigger: '!socials',
    response: 'Folgt mir auf Instagram, YouTube & TikTok: @deinkanal',
    cooldown: 10,
    enabled: true
  },
  {
    id: 'cmd_lurk',
    trigger: '!lurk',
    response: '{user} schaut nun gemütlich aus dem Lurk zu. Viel Spaß und vielen Dank für deinen Support! ❤️',
    cooldown: 5,
    enabled: true
  },
  {
    id: 'cmd_specs',
    trigger: '!specs',
    response: 'Gaming & Stream Setup: AMD Ryzen 7 7800X3D | RTX 4080 Super | 32GB DDR5 RAM | Shure SM7B',
    cooldown: 15,
    enabled: true
  },
  {
    id: 'cmd_uptime',
    trigger: '!uptime',
    response: 'Der Stream läuft seit {uptime}! Danke, dass ihr mit am Start seid!',
    cooldown: 10,
    enabled: true
  },
  {
    id: 'cmd_game',
    trigger: '!game',
    response: 'Wir spielen aktuell: {game} | Streamtitel: {title}',
    cooldown: 10,
    enabled: true
  },
  {
    id: 'cmd_tts',
    trigger: '!tts',
    response: 'Twitch Chat TTS ist aktiv! Schreib einfach im Chat und deine Nachricht wird vorgelesen.',
    cooldown: 10,
    enabled: true
  }
];

const DEFAULT_TIMERS = [
  {
    id: 'timer_discord',
    name: 'Discord Reminder',
    message: '🎮 Kommt auf unseren Discord-Server für Stream-Ankündigungen und Community-Games: https://discord.gg/deinserver',
    intervalMinutes: 20,
    minChatLines: 4,
    enabled: false
  },
  {
    id: 'timer_socials',
    name: 'Social Media Reminder',
    message: '📸 Verpasst keine Clips und Highlights auf Instagram & TikTok: @deinkanal',
    intervalMinutes: 30,
    minChatLines: 5,
    enabled: false
  }
];

class BotManager extends EventEmitter {
  constructor() {
    super();
    this.commandCooldowns = new Map(); // cmdId -> timestamp
    this.timerIntervals = new Map(); // timerId -> intervalId
    this.recentChatCount = 0;
    this.startTime = Date.now();
  }

  init() {
    this.startTimers();
  }

  getSettings() {
    return settingsManager.get();
  }

  getCommands() {
    const s = this.getSettings();
    if (Array.isArray(s.botCommands) && s.botCommands.length > 0) {
      return s.botCommands;
    }
    return DEFAULT_COMMANDS;
  }

  getTimers() {
    const s = this.getSettings();
    if (Array.isArray(s.botTimers) && s.botTimers.length > 0) {
      return s.botTimers;
    }
    return DEFAULT_TIMERS;
  }

  getUptimeString() {
    const diff = Math.floor((Date.now() - this.startTime) / 1000);
    const hrs = Math.floor(diff / 3600);
    const mins = Math.floor((diff % 3600) / 60);
    const secs = diff % 60;
    if (hrs > 0) {
      return `${hrs} Std. ${mins} Min.`;
    }
    return `${mins} Min. ${secs} Sek.`;
  }

  formatResponse(template, userObj = {}) {
    const s = this.getSettings();
    const st = twitchClient.getStatus();
    const channelName = s.channel || 'Streamer';
    const username = userObj.displayName || userObj.username || 'Zuschauer';

    return template
      .replace(/{user}/gi, `@${username}`)
      .replace(/{channel}/gi, channelName)
      .replace(/{uptime}/gi, this.getUptimeString())
      .replace(/{game}/gi, st.gameName || 'Twitch Stream')
      .replace(/{title}/gi, st.streamTitle || 'Live Stream');
  }

  checkMessage(messageText, userObj = {}) {
    this.recentChatCount++;
    const s = this.getSettings();
    if (s.botEnabled === false) return null;

    const text = String(messageText || '').trim();
    if (!text.startsWith('!')) return null;

    const parts = text.split(/\s+/);
    const triggerWord = parts[0].toLowerCase();
    const commands = this.getCommands();

    const cmd = commands.find((c) => c.enabled !== false && c.trigger.toLowerCase() === triggerWord);
    if (!cmd) return null;

    // Check Cooldown
    const now = Date.now();
    const cdMs = (Number(cmd.cooldown) || 5) * 1000;
    const lastRun = this.commandCooldowns.get(cmd.id) || 0;
    if (now - lastRun < cdMs) {
      return null; // Silent cooldown
    }

    this.commandCooldowns.set(cmd.id, now);
    const formattedReply = this.formatResponse(cmd.response, userObj);

    // Send reply to Twitch chat if client is connected and authenticated
    if (twitchClient.client && twitchClient.status === 'connected' && twitchClient.isAuthenticated && twitchClient.currentChannel) {
      twitchClient.client.say(twitchClient.currentChannel, formattedReply).catch((err) => {
        console.warn('[Bot] Failed to send chat message:', err.message);
      });
    }

    this.emit('botReply', {
      trigger: cmd.trigger,
      reply: formattedReply,
      targetUser: userObj.username || 'Chat',
      timestamp: Date.now()
    });

    return formattedReply;
  }

  startTimers() {
    this.stopTimers();
    const s = this.getSettings();
    if (s.botEnabled === false) return;

    const timers = this.getTimers();
    timers.forEach((t) => {
      if (!t.enabled) return;
      const intervalMs = Math.max(1, Number(t.intervalMinutes) || 15) * 60 * 1000;
      const id = setInterval(() => {
        const minLines = Number(t.minChatLines) || 3;
        if (this.recentChatCount >= minLines) {
          this.recentChatCount = 0;
          const formatted = this.formatResponse(t.message);
          if (twitchClient.client && twitchClient.status === 'connected' && twitchClient.isAuthenticated && twitchClient.currentChannel) {
            twitchClient.client.say(twitchClient.currentChannel, formatted).catch(() => {});
          }
          this.emit('timerFired', { timerId: t.id, message: formatted, timestamp: Date.now() });
        }
      }, intervalMs);
      this.timerIntervals.set(t.id, id);
    });
  }

  stopTimers() {
    for (const [id, intervalId] of this.timerIntervals.entries()) {
      clearInterval(intervalId);
    }
    this.timerIntervals.clear();
  }

  saveCommands(commands) {
    settingsManager.save({ botCommands: commands });
    return commands;
  }

  saveTimers(timers) {
    settingsManager.save({ botTimers: timers });
    this.startTimers();
    return timers;
  }
}

module.exports = new BotManager();
