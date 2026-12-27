const EventEmitter = require('events');
const settingsManager = require('./settings-manager');
const twitchClient = require('./twitch-client');

const DEFAULT_COMMANDS = [
  {
    id: 'cmd_discord',
    trigger: '!discord',
    response: 'Tritt gerne unserem offiziellen Discord-Server bei: https://discord.gg/deinserver',
    cooldown: 10,
    role: 'everyone',
    enabled: true
  },
  {
    id: 'cmd_socials',
    trigger: '!socials',
    response: 'Folgt mir auf Instagram, YouTube & TikTok: @deinkanal',
    cooldown: 10,
    role: 'everyone',
    enabled: true
  },
  {
    id: 'cmd_lurk',
    trigger: '!lurk',
    response: '{user} schaut nun gemütlich aus dem Lurk zu. Viel Spaß und vielen Dank für deinen Support! ❤️',
    cooldown: 5,
    role: 'everyone',
    enabled: true
  },
  {
    id: 'cmd_specs',
    trigger: '!specs',
    response: 'Gaming & Stream Setup: AMD Ryzen 7 7800X3D | RTX 4080 Super | 32GB DDR5 RAM | Shure SM7B',
    cooldown: 15,
    role: 'everyone',
    enabled: true
  },
  {
    id: 'cmd_uptime',
    trigger: '!uptime',
    response: 'Der Stream läuft seit {uptime}! Danke, dass ihr mit am Start seid!',
    cooldown: 10,
    role: 'everyone',
    enabled: true
  },
  {
    id: 'cmd_game',
    trigger: '!game',
    response: 'Wir spielen aktuell: {game} | Streamtitel: {title}',
    cooldown: 10,
    role: 'everyone',
    enabled: true
  },
  {
    id: 'cmd_tts',
    trigger: '!tts',
    response: 'Twitch Chat TTS ist aktiv! Schreib einfach im Chat und deine Nachricht wird vorgelesen.',
    cooldown: 10,
    role: 'everyone',
    enabled: true
  }
];

const DEFAULT_TIMERS = [
  {
    id: 'timer_discord',
    name: 'Discord Community',
    message: '🎮 Kommt auf unseren Community-Discord für Stream-Ankündigungen, News & Mitspielen: https://discord.gg/deinserver',
    intervalMinutes: 15,
    minChatLines: 2,
    enabled: true
  },
  {
    id: 'timer_socials',
    name: 'Social Media Reminder',
    message: '📸 Verpasst keine Clips und Highlights auf Instagram & TikTok: @deinkanal',
    intervalMinutes: 25,
    minChatLines: 3,
    enabled: true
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

    return String(template || '')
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

    // STRICT ISOLATION: Bot-Befehle werden NUR im EIGENEN Stream-Chat ausgeführt!
    const ownChannel = String(s.channel || '').replace(/^#/, '').trim().toLowerCase();
    const msgChan = String(userObj.channel || '').replace(/^#/, '').trim().toLowerCase();
    if (ownChannel && msgChan && msgChan !== ownChannel) {
      return null; // Befehle in fremden Tabs/Chats vollständig ignorieren!
    }

    const text = String(messageText || '').trim();
    if (!text.startsWith('!')) return null;

    const parts = text.split(/\s+/);
    const triggerWord = parts[0].toLowerCase();
    const commands = this.getCommands();

    const cmd = commands.find((c) => c.enabled !== false && String(c.trigger).toLowerCase() === triggerWord);
    if (!cmd) return null;

    // Enforce configured role gate (everyone | subscriber | moderator | broadcaster)
    const reqRole = String(cmd.role || 'everyone').toLowerCase();
    const isBroadcaster = Boolean(userObj.isBroadcaster);
    const isMod = isBroadcaster || Boolean(userObj.isMod);
    const isSubOrVip = isMod || Boolean(userObj.isSub || userObj.isVip);
    if (reqRole === 'broadcaster' && !isBroadcaster) return null;
    if (reqRole === 'moderator' && !isMod) return null;
    if (reqRole === 'subscriber' && !isSubOrVip) return null;

    // Check Cooldown
    const now = Date.now();
    const cdMs = (Number(cmd.cooldown) || 5) * 1000;
    const lastRun = this.commandCooldowns.get(cmd.id) || 0;
    if (now - lastRun < cdMs) {
      return null; // Silent cooldown
    }

    this.commandCooldowns.set(cmd.id, now);
    const formattedReply = this.formatResponse(cmd.response, userObj);
    const targetChannel = ownChannel || String(twitchClient.currentChannel || '').replace(/^#/, '').toLowerCase();

    // Send reply to Twitch chat if client is connected and authenticated
    if (twitchClient.client && twitchClient.status === 'connected' && twitchClient.isAuthenticated && targetChannel) {
      twitchClient.client.say(targetChannel, formattedReply).catch((err) => {
        console.warn('[Bot] Failed to send chat message:', err.message);
      });
    }

    this.emit('botReply', {
      trigger: cmd.trigger,
      reply: formattedReply,
      targetUser: userObj.username || 'Chat',
      channel: targetChannel,
      timestamp: Date.now()
    });

    return formattedReply;
  }

  testCommand(commandId, userObj = {}) {
    const commands = this.getCommands();
    const cmd = commands.find((c) => c.id === commandId || c.trigger === commandId);
    if (!cmd) throw new Error(`Befehl mit ID oder Trigger "${commandId}" nicht gefunden.`);

    const s = this.getSettings();
    const formattedReply = this.formatResponse(cmd.response, {
      username: userObj.username || 'Streamer',
      displayName: userObj.displayName || 'Streamer'
    });
    const ownChannel = String(s.channel || '').replace(/^#/, '').trim().toLowerCase();
    const targetChannel = ownChannel || String(twitchClient.currentChannel || '').replace(/^#/, '').toLowerCase();

    if (twitchClient.client && twitchClient.status === 'connected' && twitchClient.isAuthenticated && targetChannel) {
      twitchClient.client.say(targetChannel, formattedReply).catch(() => {});
    }

    const payload = {
      trigger: cmd.trigger,
      reply: formattedReply,
      targetUser: userObj.username || 'Streamer (Test)',
      channel: targetChannel,
      isTest: true,
      timestamp: Date.now()
    };
    this.emit('botReply', payload);
    return payload;
  }

  toggleCommand(commandId, enabled) {
    const commands = this.getCommands().slice();
    const idx = commands.findIndex((c) => c.id === commandId);
    if (idx === -1) throw new Error(`Befehl nicht gefunden.`);
    commands[idx].enabled = Boolean(enabled);
    return this.saveCommands(commands);
  }

  saveCommand(cmdData) {
    const commands = this.getCommands().slice();
    const trigger = String(cmdData.trigger || '').trim();
    if (!trigger) throw new Error('Trigger darf nicht leer sein.');
    const formattedTrigger = trigger.startsWith('!') ? trigger : `!${trigger}`;

    const id = cmdData.id || `cmd_${Date.now()}`;
    const newCmd = {
      id,
      trigger: formattedTrigger,
      response: String(cmdData.response || '').trim(),
      cooldown: Math.max(1, Number(cmdData.cooldown) || 5),
      role: cmdData.role || 'everyone',
      enabled: cmdData.enabled !== false
    };

    const existingIdx = commands.findIndex((c) => c.id === id);
    if (existingIdx >= 0) {
      commands[existingIdx] = newCmd;
    } else {
      commands.push(newCmd);
    }
    return this.saveCommands(commands);
  }

  deleteCommand(commandId) {
    let commands = this.getCommands().slice();
    commands = commands.filter((c) => c.id !== commandId);
    return this.saveCommands(commands);
  }

  testTimer(timerId) {
    const timers = this.getTimers();
    const t = timers.find((item) => item.id === timerId);
    if (!t) throw new Error(`Timer mit ID "${timerId}" nicht gefunden.`);

    const s = this.getSettings();
    const formatted = this.formatResponse(t.message);
    const ownChannel = String(s.channel || '').replace(/^#/, '').trim().toLowerCase();
    const targetChannel = ownChannel || String(twitchClient.currentChannel || '').replace(/^#/, '').toLowerCase();

    if (twitchClient.client && twitchClient.status === 'connected' && twitchClient.isAuthenticated && targetChannel) {
      twitchClient.client.say(targetChannel, formatted).catch(() => {});
    }

    const payload = {
      timerId: t.id,
      name: t.name,
      message: formatted,
      channel: targetChannel,
      isTest: true,
      timestamp: Date.now()
    };
    this.emit('timerFired', payload);
    return payload;
  }

  toggleTimer(timerId, enabled) {
    const timers = this.getTimers().slice();
    const idx = timers.findIndex((t) => t.id === timerId);
    if (idx === -1) throw new Error(`Timer nicht gefunden.`);
    timers[idx].enabled = Boolean(enabled);
    return this.saveTimers(timers);
  }

  saveTimer(timerData) {
    const timers = this.getTimers().slice();
    const name = String(timerData.name || '').trim();
    if (!name) throw new Error('Timer-Name darf nicht leer sein.');

    const id = timerData.id || `timer_${Date.now()}`;
    const newTimer = {
      id,
      name,
      message: String(timerData.message || '').trim(),
      intervalMinutes: Math.max(1, Number(timerData.intervalMinutes) || 15),
      minChatLines: Math.max(0, Number(timerData.minChatLines) || 2),
      enabled: timerData.enabled !== false
    };

    const existingIdx = timers.findIndex((t) => t.id === id);
    if (existingIdx >= 0) {
      timers[existingIdx] = newTimer;
    } else {
      timers.push(newTimer);
    }
    return this.saveTimers(timers);
  }

  deleteTimer(timerId) {
    let timers = this.getTimers().slice();
    timers = timers.filter((t) => t.id !== timerId);
    return this.saveTimers(timers);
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
        const minLines = Number(t.minChatLines) || 0;
        if (this.recentChatCount >= minLines) {
          this.recentChatCount = 0;
          const formatted = this.formatResponse(t.message);
          const ownChannel = String(s.channel || '').replace(/^#/, '').trim().toLowerCase();
          const targetChannel = ownChannel || String(twitchClient.currentChannel || '').replace(/^#/, '').toLowerCase();
          if (twitchClient.client && twitchClient.status === 'connected' && twitchClient.isAuthenticated && targetChannel) {
            twitchClient.client.say(targetChannel, formatted).catch(() => {});
          }
          this.emit('timerFired', {
            timerId: t.id,
            name: t.name,
            message: formatted,
            channel: targetChannel,
            timestamp: Date.now()
          });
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
