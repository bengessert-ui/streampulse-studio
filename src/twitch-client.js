const tmi = require('tmi.js');
const EventEmitter = require('events');
const { translateToGerman } = require('./translator');
const settingsManager = require('./settings-manager');
const emotesManager = require('./emotes-manager');

const TWITCH_DEVICE_CLIENT_ID = 'ue6666qo983tsx6so1t0vnawi233wa';
const TWITCH_SCOPES = [
  'chat:read',
  'chat:edit',
  'channel:manage:broadcast',
  'channel:read:subscriptions',
  'channel:edit:commercial',
  'channel:manage:raids',
  'clips:edit',
  'moderator:manage:banned_users',
  'moderator:manage:chat_messages',
  'moderator:manage:chat_settings',
  'moderator:manage:announcements',
  'moderator:manage:shoutouts',
  'moderator:read:followers',
  'user:read:follows',
  'user:read:broadcast'
].join(' ');

function extractChannelName(input) {
  if (!input) return '';
  let str = String(input).trim().toLowerCase();
  str = str.replace(/^(https?:\/\/)?(www\.)?twitch\.tv\//i, '');
  str = str.replace(/^[#/@]+/, '');
  str = str.split('?')[0].split('/')[0].trim();
  return str;
}

function cleanOAuthToken(rawToken) {
  if (!rawToken) return '';
  return String(rawToken).trim().replace(/^oauth:/i, '').replace(/^bearer\s+/i, '').trim();
}

class TwitchManager extends EventEmitter {
  constructor() {
    super();
    this.client = null;
    this.currentChannel = null;
    this.channels = new Set();
    this.currentRoomId = null;
    this.status = 'disconnected';
    this.errorMsg = null;
    this.isAuthenticated = false;
    this.authInfo = null;
    this.userModState = { isBroadcaster: false, isMod: false, isVip: false };
    this.userCooldowns = new Map();
    this.userIdCache = new Map();
    this.devicePollTimer = null;
  }

  getStatus() {
    const settings = settingsManager.get();
    return {
      status: this.status,
      connected: this.status === 'connected',
      connecting: this.status === 'connecting',
      channel: this.currentChannel || settings.channel || '',
      joinedChannels: Array.from(this.channels.size > 0 ? this.channels : [this.currentChannel || settings.channel || 'crew_sun79']),
      roomId: this.currentRoomId,
      error: this.errorMsg,
      isAuthenticated: this.isAuthenticated,
      authUsername: this.authInfo ? this.authInfo.login : (settings.authUsername || ''),
      authDisplayName: this.authInfo ? this.authInfo.displayName : (settings.authDisplayName || settings.authUsername || ''),
      authAvatarUrl: this.authInfo ? this.authInfo.avatarUrl : (settings.authAvatarUrl || ''),
      authUserId: this.authInfo ? this.authInfo.userId : (settings.authUserId || ''),
      authBroadcasterType: this.authInfo ? this.authInfo.broadcasterType : (settings.authBroadcasterType || ''),
      authDescription: this.authInfo ? this.authInfo.description : (settings.authDescription || ''),
      authViewCount: this.authInfo ? this.authInfo.viewCount : (settings.authViewCount || 0),
      authFollowerCount: this.authInfo ? this.authInfo.followerCount : (settings.authFollowerCount || 0),
      scopes: this.authInfo ? this.authInfo.scopes : [],
      userModState: this.userModState
    };
  }

  async joinChannel(channelName) {
    const clean = extractChannelName(channelName);
    if (!clean) return;
    this.channels.add(clean);
    if (this.client && this.status === 'connected') {
      try {
        await this.client.join(clean);
        console.log(`[Twitch] Weiterem Kanal beigetreten: #${clean}`);
        emotesManager.loadChannelEmotes(clean).catch(() => {});
      } catch (e) {}
    }
    this.emit('status', this.getStatus());
  }

  async partChannel(channelName) {
    const clean = extractChannelName(channelName);
    if (!clean) return;
    this.channels.delete(clean);
    if (this.client && this.status === 'connected') {
      try {
        await this.client.part(clean);
        console.log(`[Twitch] Kanal verlassen: #${clean}`);
      } catch (e) {}
    }
    this.emit('status', this.getStatus());
  }

  async startDeviceAuth() {
    this.stopDevicePolling();

    const params = new URLSearchParams({
      client_id: TWITCH_DEVICE_CLIENT_ID,
      scopes: TWITCH_SCOPES
    });

    const res = await fetch('https://id.twitch.tv/oauth2/device', {
      method: 'POST',
      body: params
    });

    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`Twitch Device-Login Fehler: ${txt}`);
    }

    const data = await res.json();
    const deviceCode = data.device_code;
    const userCode = data.user_code;
    const activateUrl = `https://www.twitch.tv/activate?device-code=${encodeURIComponent(userCode)}&public=true`;

    this.devicePollTimer = setInterval(async () => {
      try {
        const tokenRes = await fetch('https://id.twitch.tv/oauth2/token', {
          method: 'POST',
          body: new URLSearchParams({
            client_id: TWITCH_DEVICE_CLIENT_ID,
            scopes: TWITCH_SCOPES,
            device_code: deviceCode,
            grant_type: 'urn:ietf:params:oauth:grant-type:device_code'
          })
        });

        if (tokenRes.ok) {
          const tokenData = await tokenRes.json();
          if (tokenData && tokenData.access_token) {
            this.stopDevicePolling();
            const valResult = await this.validateToken(tokenData.access_token);
            if (valResult.valid) {
              this.emit('authSuccess', valResult);
              if (this.currentChannel) {
                await this.connect(this.currentChannel, true).catch(() => {});
              }
            }
          }
        }
      } catch (e) {}
    }, 2500);

    return {
      userCode,
      activateUrl,
      expiresIn: data.expires_in || 1800
    };
  }

  stopDevicePolling() {
    if (this.devicePollTimer) {
      clearInterval(this.devicePollTimer);
      this.devicePollTimer = null;
    }
  }

  async validateToken(rawToken) {
    const token = cleanOAuthToken(rawToken);
    if (!token) {
      this.isAuthenticated = false;
      this.authInfo = null;
      return { valid: false, error: 'Kein Token angegeben' };
    }

    try {
      const res = await fetch('https://id.twitch.tv/oauth2/validate', {
        headers: { 'Authorization': `OAuth ${token}` }
      });

      if (!res.ok) {
        this.isAuthenticated = false;
        this.authInfo = null;
        return { valid: false, error: 'Token ungültig oder abgelaufen' };
      }

      const data = await res.json();
      let displayName = data.login;
      let avatarUrl = '';
      let broadcasterType = '';
      let description = '';
      let viewCount = 0;
      let followerCount = 0;

      try {
        const userRes = await fetch(`https://api.twitch.tv/helix/users?id=${encodeURIComponent(data.user_id)}`, {
          headers: {
            'Authorization': `Bearer ${token}`,
            'Client-Id': data.client_id
          }
        });
        if (userRes.ok) {
          const userData = await userRes.json();
          if (userData && userData.data && userData.data[0]) {
            const u = userData.data[0];
            displayName = u.display_name || data.login;
            avatarUrl = u.profile_image_url || '';
            broadcasterType = u.broadcaster_type || 'Streamer';
            description = u.description || '';
            viewCount = u.view_count || 0;
          }
        }

        const folRes = await fetch(`https://api.twitch.tv/helix/channels/followers?broadcaster_id=${encodeURIComponent(data.user_id)}`, {
          headers: {
            'Authorization': `Bearer ${token}`,
            'Client-Id': data.client_id
          }
        });
        if (folRes.ok) {
          const folData = await folRes.json();
          followerCount = (folData && folData.total) || 0;
        }

        // Fallback via Twitch Public GQL & DecAPI wenn Helix keine Follower/Profildaten liefert
        if (!followerCount || !avatarUrl) {
          const gqlMap = await this.fetchGqlUsers([data.login]);
          const gqlUser = gqlMap.get(String(data.login).toLowerCase());
          if (gqlUser) {
            if (!displayName || displayName === data.login) displayName = gqlUser.displayName || displayName;
            if (!avatarUrl) avatarUrl = gqlUser.avatarUrl || '';
            if (!description) description = gqlUser.description || '';
            if (!broadcasterType) broadcasterType = gqlUser.broadcasterType || 'Streamer';
            if (!followerCount && gqlUser.followerCount) followerCount = gqlUser.followerCount;
          }
        }

        if (!followerCount || followerCount === 0) {
          try {
            const decRes = await fetch(`https://decapi.me/twitch/followcount/${encodeURIComponent(data.login)}`);
            if (decRes.ok) {
              const countTxt = (await decRes.text()).trim();
              const parsed = parseInt(countTxt, 10);
              if (!isNaN(parsed) && parsed >= 0) {
                followerCount = parsed;
              }
            }
          } catch (decErr) {}
        }
      } catch (e) {}

      this.authInfo = {
        login: data.login,
        displayName,
        avatarUrl,
        userId: data.user_id,
        clientId: data.client_id,
        broadcasterType,
        description,
        viewCount,
        followerCount,
        scopes: data.scopes || []
      };
      this.isAuthenticated = true;

      settingsManager.save({
        authUsername: data.login,
        authDisplayName: displayName,
        authAvatarUrl: avatarUrl,
        authOAuthToken: token,
        authClientId: data.client_id,
        authUserId: data.user_id,
        authBroadcasterType: broadcasterType,
        authDescription: description,
        authViewCount: viewCount,
        authFollowerCount: followerCount
      });

      this.emit('status', this.getStatus());
      return {
        valid: true,
        login: data.login,
        displayName,
        avatarUrl,
        userId: data.user_id,
        clientId: data.client_id,
        broadcasterType,
        description,
        viewCount,
        followerCount,
        scopes: data.scopes || []
      };
    } catch (err) {
      return { valid: false, error: err.message };
    }
  }

  async logout() {
    this.stopDevicePolling();
    this.isAuthenticated = false;
    this.authInfo = null;
    this.userModState = { isBroadcaster: false, isMod: false, isVip: false };
    settingsManager.save({
      authUsername: '',
      authDisplayName: '',
      authAvatarUrl: '',
      authOAuthToken: '',
      authClientId: '',
      authUserId: ''
    });
    if (this.currentChannel) {
      await this.connect(this.currentChannel, true).catch(() => {});
    } else {
      this.emit('status', this.getStatus());
    }
  }

  async connect(channelName, forceReconnect = false) {
    if (!channelName) {
      throw new Error('Kanalname darf nicht leer sein.');
    }

    const cleanChannel = extractChannelName(channelName);
    if (!cleanChannel) {
      throw new Error('Ungültiger Kanalname.');
    }

    if (!forceReconnect && this.client && (this.status === 'connected' || this.status === 'connecting') && this.currentChannel === cleanChannel) {
      this.emit('status', this.getStatus());
      return;
    }

    await this.disconnect();

    const settings = settingsManager.get();

    this.currentChannel = cleanChannel;
    this.channels.clear();
    this.channels.add(cleanChannel);
    if (Array.isArray(settings.joinedChannels)) {
      settings.joinedChannels.forEach((c) => {
        const cl = extractChannelName(c);
        if (cl) this.channels.add(cl);
      });
    }

    this.currentRoomId = null;
    this.status = 'connecting';
    this.errorMsg = null;

    const token = cleanOAuthToken(settings.authOAuthToken);

    if (token && !this.authInfo) {
      await this.validateToken(token).catch(() => {});
    }

    const loginName = (this.authInfo && this.authInfo.login) || settings.authUsername || '';
    const isBroadcaster = loginName && loginName.toLowerCase() === cleanChannel.toLowerCase();
    this.userModState = {
      isBroadcaster: Boolean(isBroadcaster),
      isMod: Boolean(isBroadcaster),
      isVip: false
    };

    this.emit('status', this.getStatus());

    try {
      const allChannels = Array.from(this.channels);
      const tmiConfig = {
        options: { debug: false },
        connection: {
          reconnect: true,
          secure: true
        },
        channels: allChannels.length > 0 ? allChannels : [cleanChannel]
      };

      if (token && loginName) {
        tmiConfig.identity = {
          username: loginName,
          password: `oauth:${token}`
        };
        this.isAuthenticated = true;
      } else {
        this.isAuthenticated = false;
      }

      this.client = new tmi.Client(tmiConfig);

      this.client.on('connected', () => {
        this.status = 'connected';
        this.errorMsg = null;
        console.log(`[Twitch] Verbunden mit Kanal: #${cleanChannel} (${this.isAuthenticated ? 'Angemeldet als ' + loginName : 'Anonym'})`);
        this.emit('status', this.getStatus());
      });

      this.client.on('roomstate', (channel, state) => {
        const cleanChan = (channel || '').replace(/^#/, '').toLowerCase();
        if (state && state['room-id']) {
          if (cleanChan === this.currentChannel.toLowerCase()) {
            this.currentRoomId = state['room-id'];
          }
          emotesManager.loadChannelEmotes(cleanChan, state['room-id']).catch(() => {});
          this.emit('status', this.getStatus());
        }
      });

      this.client.on('userstate', (channel, state) => {
        if (state) {
          const isMod = Boolean(state.mod) || (state.badges && Boolean(state.badges.broadcaster || state.badges.moderator));
          const isBroad = (state.badges && Boolean(state.badges.broadcaster)) || (loginName && loginName.toLowerCase() === cleanChannel.toLowerCase());
          const isVip = state.badges && Boolean(state.badges.vip);
          this.userModState = { isBroadcaster: isBroad, isMod: isMod || isBroad, isVip: Boolean(isVip) };
          this.emit('status', this.getStatus());
        }
      });

      this.client.on('disconnected', (reason) => {
        this.status = 'disconnected';
        this.errorMsg = reason || null;
        this.emit('status', this.getStatus());
      });

      this.client.on('reconnect', () => {
        this.status = 'connecting';
        this.emit('status', this.getStatus());
      });

      this.client.on('messagedeleted', (channel, username, deletedMessage, userstate) => {
        const targetId = userstate && userstate['target-msg-id'];
        this.emit('messageDeleted', { id: targetId, messageId: targetId, username });
      });

      this.client.on('clearchat', () => {
        this.emit('chatCleared', { channel: cleanChannel });
      });

      this.client.on('subscription', (channel, username, method, message, userstate) => {
        const u = username || (userstate && userstate.username) || 'Zuschauer';
        const dName = (userstate && userstate['display-name']) || u;
        const tier = (method && method.plan === 'Prime') ? 'Prime' : (method && method.plan === '2000' ? 'Tier 2' : (method && method.plan === '3000' ? 'Tier 3' : 'Tier 1'));
        this.emit('activity', {
          type: 'sub',
          username: u,
          displayName: dName,
          tier,
          message: message || '',
          channel: (channel || '').replace(/^#/, '').toLowerCase()
        });
      });

      this.client.on('resub', (channel, username, months, message, userstate, methods) => {
        const u = username || (userstate && userstate.username) || 'Zuschauer';
        const dName = (userstate && userstate['display-name']) || u;
        const tier = (methods && methods.plan === 'Prime') ? 'Prime' : (methods && methods.plan === '2000' ? 'Tier 2' : (methods && methods.plan === '3000' ? 'Tier 3' : 'Tier 1'));
        this.emit('activity', {
          type: 'resub',
          username: u,
          displayName: dName,
          months: months || 1,
          tier,
          message: message || '',
          channel: (channel || '').replace(/^#/, '').toLowerCase()
        });
      });

      this.client.on('subgift', (channel, username, streakMonths, recipient, methods, userstate) => {
        const u = username || (userstate && userstate.username) || 'Zuschauer';
        const dName = (userstate && userstate['display-name']) || u;
        this.emit('activity', {
          type: 'gift',
          username: u,
          displayName: dName,
          recipient: recipient || 'Zuschauer',
          channel: (channel || '').replace(/^#/, '').toLowerCase()
        });
      });

      this.client.on('submysterygift', (channel, username, numbOfSubs, methods, userstate) => {
        const u = username || (userstate && userstate.username) || 'Zuschauer';
        const dName = (userstate && userstate['display-name']) || u;
        this.emit('activity', {
          type: 'massgift',
          username: u,
          displayName: dName,
          count: numbOfSubs || 5,
          channel: (channel || '').replace(/^#/, '').toLowerCase()
        });
      });

      this.client.on('raided', (channel, username, viewers) => {
        this.emit('activity', {
          type: 'raid',
          username: username || 'Streamer',
          displayName: username || 'Streamer',
          viewers: viewers || 0,
          channel: (channel || '').replace(/^#/, '').toLowerCase()
        });
      });

      this.client.on('cheer', (channel, userstate, message) => {
        const u = (userstate && userstate.username) || 'Zuschauer';
        const dName = (userstate && userstate['display-name']) || u;
        const bits = (userstate && Number(userstate.bits)) || 100;
        this.emit('activity', {
          type: 'cheer',
          username: u,
          displayName: dName,
          bits,
          message: message || '',
          channel: (channel || '').replace(/^#/, '').toLowerCase()
        });
      });

      this.client.on('message', async (channel, tags, message, self) => {
        if (self) return;
        const msgChan = (channel || '').replace(/^#/, '').toLowerCase();
        if (tags && tags['room-id'] && !this.currentRoomId && msgChan === this.currentChannel.toLowerCase()) {
          this.currentRoomId = tags['room-id'];
        }
        await this.handleIncomingMessage(msgChan, tags, message);
      });

      await this.client.connect();
      this.status = 'connected';
      this.errorMsg = null;
      this.emit('status', this.getStatus());
    } catch (err) {
      console.warn('[Twitch] Verbindungsfehler:', err.message);

      // If authenticated login failed because token is expired or invalid, fallback to anonymous connection!
      if (this.isAuthenticated) {
        console.warn('[Twitch] Auth-Login fehlgeschlagen, verbinde anonym...');
        try {
          this.isAuthenticated = false;
          const allChannels = Array.from(this.channels);
          this.client = new tmi.Client({
            options: { debug: false },
            connection: { reconnect: true, secure: true },
            channels: allChannels.length > 0 ? allChannels : [cleanChannel]
          });
          this.client.on('connected', () => {
            this.status = 'connected';
            this.errorMsg = null;
            this.emit('status', this.getStatus());
          });
          this.client.on('message', async (channel, tags, message, self) => {
            if (self) return;
            const msgChan = (channel || '').replace(/^#/, '').toLowerCase();
            await this.handleIncomingMessage(msgChan, tags, message);
          });
          this.client.on('subscription', (channel, username, method, message, userstate) => {
            this.emit('activity', { type: 'sub', username: username || 'Zuschauer', displayName: (userstate && userstate['display-name']) || username || 'Zuschauer', tier: 'Tier 1', message: message || '', channel });
          });
          this.client.on('raided', (channel, username, viewers) => {
            this.emit('activity', { type: 'raid', username, displayName: username, viewers, channel });
          });
          this.client.on('cheer', (channel, userstate, message) => {
            this.emit('activity', { type: 'cheer', username: userstate && userstate.username, displayName: (userstate && userstate['display-name']) || (userstate && userstate.username), bits: Number((userstate && userstate.bits) || 100), message, channel });
          });
          await this.client.connect();
          this.status = 'connected';
          this.errorMsg = null;
          this.emit('status', this.getStatus());
          return;
        } catch (anonErr) {
          console.error('[Twitch] Auch anonyme Verbindung fehlgeschlagen:', anonErr.message);
        }
      }

      this.status = 'error';
      this.errorMsg = err.message || 'Verbindungsfehler';
      this.emit('status', this.getStatus());
      throw err;
    }
  }

  async disconnect() {
    const oldClient = this.client;
    this.client = null;
    this.status = 'disconnected';
    if (oldClient) {
      try {
        oldClient.removeAllListeners();
        await Promise.race([
          oldClient.disconnect().catch(() => {}),
          new Promise((resolve) => setTimeout(resolve, 350))
        ]);
      } catch (err) {}
    }
    this.emit('status', this.getStatus());
  }

  async handleIncomingMessage(channel, tags, rawText) {
    const settings = settingsManager.get();
    const username = tags['display-name'] || tags.username || 'Zuschauer';
    const lowerUser = (tags.username || username).toLowerCase();
    const userId = tags['user-id'] || '';

    if (userId && lowerUser) {
      this.userIdCache.set(lowerUser, userId);
    }

    const badges = [];
    let isBroadcaster = false;
    let isMod = false;
    let isVip = false;
    let isSub = Boolean(tags.subscriber);

    if (tags.badges) {
      if (tags.badges.broadcaster) { badges.push('BROADCASTER'); isBroadcaster = true; }
      if (tags.badges.moderator) { badges.push('MOD'); isMod = true; }
      if (tags.badges.vip) { badges.push('VIP'); isVip = true; }
      if (tags.badges.subscriber || tags.badges.founder) { badges.push('SUB'); isSub = true; }
    }
    if (tags.mod && !badges.includes('MOD')) {
      badges.push('MOD');
      isMod = true;
    }

    let translatedText = rawText;
    let isTranslated = false;
    let sourceLang = 'de';
    const targetLang = settings.targetLanguage || 'de';

    if (settings.translateEnabled !== false) {
      try {
        const translation = await translateToGerman(rawText, targetLang);
        translatedText = translation.translated;
        isTranslated = translation.isTranslated;
        sourceLang = translation.sourceLang;

        if (Array.isArray(settings.ignoredLanguages) && settings.ignoredLanguages.includes(sourceLang)) {
          translatedText = rawText;
          isTranslated = false;
        }
      } catch (e) {}
    }

    const cleanChan = (channel || '').replace(/^#/, '').toLowerCase();
    const userColor = tags.color || this.generateUserColor(username);

    let messageHtml = rawText;
    let isOnlyEmotes = false;
    try {
      messageHtml = emotesManager.parseTextToHtml(rawText, cleanChan, tags.emotes);
      isOnlyEmotes = emotesManager.isOnlyEmotes(rawText, cleanChan);
    } catch (e) {}

    const payload = {
      id: tags.id || `msg-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
      channel: cleanChan,
      username,
      login: lowerUser,
      userId,
      color: userColor,
      badges,
      isBroadcaster,
      isMod,
      isVip,
      isSub,
      message: rawText,
      originalText: rawText,
      rawMessage: rawText,
      messageHtml,
      isOnlyEmotes,
      translatedText,
      translatedMessage: translatedText,
      wasTranslated: isTranslated,
      isTranslated,
      detectedLang: sourceLang,
      sourceLang,
      targetLang,
      timestamp: new Date().toISOString()
    };

    this.emit('chatMessage', payload);
    return payload;
  }

  async getHelixHeaders() {
    const settings = settingsManager.get();
    const token = cleanOAuthToken(settings.authOAuthToken);
    if (!token) {
      throw new Error('Bitte zuerst im Menü "🔑 Login & Moderation" mit Twitch anmelden.');
    }
    if (!this.authInfo) {
      await this.validateToken(token);
    }
    const clientId = (this.authInfo && this.authInfo.clientId) || settings.authClientId || TWITCH_DEVICE_CLIENT_ID;
    const moderatorId = (this.authInfo && this.authInfo.userId) || settings.authUserId;
    if (!clientId || !moderatorId) {
      throw new Error('Twitch Token-Validierung fehlgeschlagen. Bitte neu anmelden.');
    }
    return {
      token,
      clientId,
      moderatorId,
      headers: {
        'Authorization': `Bearer ${token}`,
        'Client-Id': clientId,
        'Content-Type': 'application/json'
      }
    };
  }

  async resolveBroadcasterId() {
    if (this.currentRoomId) return this.currentRoomId;
    if (!this.currentChannel) throw new Error('Mit keinem Kanal verbunden.');
    const { headers } = await this.getHelixHeaders();
    const res = await fetch(`https://api.twitch.tv/helix/users?login=${encodeURIComponent(this.currentChannel)}`, { headers });
    const data = await res.json();
    if (data && data.data && data.data[0]) {
      this.currentRoomId = data.data[0].id;
      return this.currentRoomId;
    }
    throw new Error('Konnte Kanal-ID (Broadcaster ID) nicht ermitteln.');
  }

  async resolveUserId(username) {
    const clean = String(username).trim().toLowerCase().replace(/^@/, '');
    if (this.userIdCache.has(clean)) {
      return this.userIdCache.get(clean);
    }
    const { headers } = await this.getHelixHeaders();
    const res = await fetch(`https://api.twitch.tv/helix/users?login=${encodeURIComponent(clean)}`, { headers });
    const data = await res.json();
    if (data && data.data && data.data[0]) {
      this.userIdCache.set(clean, data.data[0].id);
      return data.data[0].id;
    }
    throw new Error(`Twitch-Nutzer "${clean}" nicht gefunden.`);
  }

  async sendChatMessage(text) {
    if (!this.client || this.status !== 'connected') {
      throw new Error('Nicht mit einem Twitch-Chat verbunden.');
    }
    const msg = String(text || '').trim();
    if (!msg) return;

    const settings = settingsManager.get();
    const emitLocalChatMessage = (fallbackUser) => {
      const username = fallbackUser || (this.authInfo && this.authInfo.displayName) || settings.authDisplayName || settings.authUsername || 'Ich';
      const badges = [];
      if (this.userModState.isBroadcaster) badges.push('BROADCASTER');
      else if (this.userModState.isMod) badges.push('MOD');
      else badges.push('VIP');

      const payload = {
        id: `self-${Date.now()}`,
        channel: (this.currentChannel || settings.channel || '').toLowerCase(),
        username,
        login: username.toLowerCase(),
        userId: (this.authInfo && this.authInfo.userId) || 'local-user',
        color: '#00f5d4',
        badges,
        isBroadcaster: Boolean(this.userModState.isBroadcaster || !this.isAuthenticated),
        isMod: Boolean(this.userModState.isMod || !this.isAuthenticated),
        message: msg,
        originalText: msg,
        rawMessage: msg,
        translatedText: msg,
        translatedMessage: msg,
        wasTranslated: false,
        isTranslated: false,
        detectedLang: 'de',
        sourceLang: 'de',
        timestamp: new Date().toISOString()
      };
      this.emit('chatMessage', payload);
    };

    // Erlaube Befehle (z.B. !airhorn, !bruh, !discord etc.) auch im Gast-Modus zur lokalen Ausführung & Test
    if (!this.isAuthenticated) {
      if (msg.startsWith('!')) {
        emitLocalChatMessage('Gast (Du)');
        return;
      }
      throw new Error('Bitte melde dich zuerst unter "🔑 Twitch-Profil" an, um öffentliche Nachrichten auf Twitch zu schreiben. Chat-Befehle mit ! funktionieren auch ohne Login.');
    }

    try {
      await this.client.say(this.currentChannel, msg);
    } catch (err) {
      if (msg.startsWith('!')) {
        emitLocalChatMessage();
        return;
      }
      throw err;
    }

    emitLocalChatMessage();
  }

  async deleteChatMessage(messageId) {
    if (!messageId) throw new Error('Keine Nachrichten-ID angegeben.');
    try {
      const { headers, moderatorId } = await this.getHelixHeaders();
      const broadcasterId = await this.resolveBroadcasterId();
      const url = `https://api.twitch.tv/helix/moderation/chat?broadcaster_id=${broadcasterId}&moderator_id=${moderatorId}&message_id=${encodeURIComponent(messageId)}`;
      const res = await fetch(url, { method: 'DELETE', headers });
      if (!res.ok && this.client) {
        await this.client.deletemessage(this.currentChannel, messageId);
      }
    } catch (err) {
      if (this.client && this.isAuthenticated) {
        await this.client.deletemessage(this.currentChannel, messageId);
      } else {
        throw err;
      }
    }
    this.emit('messageDeleted', { id: messageId, messageId });
  }

  async timeoutUser(username, durationSeconds = 600, reason = 'Timeout via Twitch TTS Mod') {
    const targetUserId = await this.resolveUserId(username);
    const { headers, moderatorId } = await this.getHelixHeaders();
    const broadcasterId = await this.resolveBroadcasterId();

    const url = `https://api.twitch.tv/helix/moderation/bans?broadcaster_id=${broadcasterId}&moderator_id=${moderatorId}`;
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        data: {
          user_id: targetUserId,
          duration: Number(durationSeconds),
          reason
        }
      })
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.message || `Timeout fehlgeschlagen (HTTP ${res.status})`);
    }
    return true;
  }

  async banUser(username, reason = 'Ban via Twitch TTS Mod') {
    const targetUserId = await this.resolveUserId(username);
    const { headers, moderatorId } = await this.getHelixHeaders();
    const broadcasterId = await this.resolveBroadcasterId();

    const url = `https://api.twitch.tv/helix/moderation/bans?broadcaster_id=${broadcasterId}&moderator_id=${moderatorId}`;
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        data: {
          user_id: targetUserId,
          reason
        }
      })
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.message || `Bann fehlgeschlagen (HTTP ${res.status})`);
    }
    return true;
  }

  async unbanUser(username) {
    const targetUserId = await this.resolveUserId(username);
    const { headers, moderatorId } = await this.getHelixHeaders();
    const broadcasterId = await this.resolveBroadcasterId();

    const url = `https://api.twitch.tv/helix/moderation/bans?broadcaster_id=${broadcasterId}&moderator_id=${moderatorId}&user_id=${targetUserId}`;
    const res = await fetch(url, { method: 'DELETE', headers });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.message || `Entbannen fehlgeschlagen (HTTP ${res.status})`);
    }
    return true;
  }

  async clearChat() {
    const { headers, moderatorId } = await this.getHelixHeaders();
    const broadcasterId = await this.resolveBroadcasterId();

    const url = `https://api.twitch.tv/helix/moderation/chat?broadcaster_id=${broadcasterId}&moderator_id=${moderatorId}`;
    const res = await fetch(url, { method: 'DELETE', headers });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.message || `Chat leeren fehlgeschlagen (HTTP ${res.status})`);
    }
    this.emit('chatCleared', { channel: this.currentChannel });
    return true;
  }

  async updateChatSettings(patchBody) {
    const { headers, moderatorId } = await this.getHelixHeaders();
    const broadcasterId = await this.resolveBroadcasterId();

    const url = `https://api.twitch.tv/helix/chat/settings?broadcaster_id=${broadcasterId}&moderator_id=${moderatorId}`;
    const res = await fetch(url, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(patchBody)
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.message || `Chat-Einstellung fehlgeschlagen (HTTP ${res.status})`);
    }
    return await res.json();
  }

  async sendAnnouncement(message, color = 'purple') {
    const { headers, moderatorId } = await this.getHelixHeaders();
    const broadcasterId = await this.resolveBroadcasterId();

    const url = `https://api.twitch.tv/helix/chat/announcements?broadcaster_id=${broadcasterId}&moderator_id=${moderatorId}`;
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ message: String(message).trim(), color })
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.message || `Ankündigung fehlgeschlagen (HTTP ${res.status})`);
    }
    return true;
  }

  async shoutoutUser(username) {
    const toBroadcasterId = await this.resolveUserId(username);
    const { headers, moderatorId } = await this.getHelixHeaders();
    const fromBroadcasterId = await this.resolveBroadcasterId();

    const url = `https://api.twitch.tv/helix/chat/shoutouts?from_broadcaster_id=${fromBroadcasterId}&to_broadcaster_id=${toBroadcasterId}&moderator_id=${moderatorId}`;
    const res = await fetch(url, { method: 'POST', headers });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.message || `Shoutout fehlgeschlagen (HTTP ${res.status})`);
    }
    return true;
  }

  // PUBLIC TWITCH GQL HELPER (Funktioniert auch ohne OAuth-Token für Live-Status, Follower, Titel & Avatare)
  async fetchGqlUsers(logins = []) {
    const cleanLogins = Array.from(new Set(
      logins.map((l) => extractChannelName(l)).filter(Boolean)
    ));
    const resultMap = new Map();
    if (cleanLogins.length === 0) return resultMap;

    for (let i = 0; i < cleanLogins.length; i += 35) {
      const slice = cleanLogins.slice(i, i + 35);
      const query = `query { users(logins: ${JSON.stringify(slice)}) { id login displayName profileImageURL(width: 300) description roles { isAffiliate isPartner } followers { totalCount } broadcastSettings { title game { id displayName } } stream { id title viewersCount createdAt game { id displayName } } } }`;
      try {
        const res = await fetch('https://gql.twitch.tv/gql', {
          method: 'POST',
          headers: {
            'Client-ID': 'kimne78kx3ncx6brgo4mv6wki5h1ko',
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ query })
        });
        if (!res.ok) continue;
        const json = await res.json();
        const users = json && json.data && Array.isArray(json.data.users) ? json.data.users : [];
        users.forEach((u) => {
          if (!u || !u.login) return;
          const loginLower = u.login.toLowerCase();
          const isPartner = Boolean(u.roles && u.roles.isPartner);
          const isAffiliate = Boolean(u.roles && u.roles.isAffiliate);
          const bs = u.broadcastSettings || {};
          const st = u.stream || null;
          resultMap.set(loginLower, {
            id: u.id,
            login: loginLower,
            displayName: u.displayName || u.login,
            avatarUrl: u.profileImageURL || '',
            description: u.description || '',
            broadcasterType: isPartner ? 'Partner' : (isAffiliate ? 'Affiliate' : 'Streamer'),
            followerCount: (u.followers && Number(u.followers.totalCount)) || 0,
            title: (st && st.title) || bs.title || '',
            gameName: (st && st.game && st.game.displayName) || (bs.game && bs.game.displayName) || 'Just Chatting',
            gameId: (st && st.game && st.game.id) || (bs.game && bs.game.id) || '',
            isLive: Boolean(st && st.id),
            viewerCount: st ? (Number(st.viewersCount) || 0) : 0,
            startedAt: st ? st.createdAt : null,
            thumbnailUrl: st ? `https://static-cdn.jtvnw.net/previews-ttv/live_user_${loginLower}-440x248.jpg` : ''
          });
        });
      } catch (err) {
        console.warn('[Twitch GQL] Fehler beim Abrufen der Kanal-Metadaten:', err.message);
      }
    }
    return resultMap;
  }

  // STREAMER DASHBOARD & CHANNEL MANAGEMENT
  async getChannelInformation(broadcasterId) {
    try {
      const { headers } = await this.getHelixHeaders();
      const bid = broadcasterId || (this.authInfo && this.authInfo.userId);
      if (bid) {
        const res = await fetch(`https://api.twitch.tv/helix/channels?broadcaster_id=${encodeURIComponent(bid)}`, { headers });
        if (res.ok) {
          const data = await res.json();
          if (data && data.data && data.data[0]) {
            const info = data.data[0];
            // Ergänze öffentliche Follower-Zahl via GQL falls gewünscht
            const gqlMap = await this.fetchGqlUsers([info.broadcaster_login || this.currentChannel]);
            const gUser = gqlMap.get(String(info.broadcaster_login || this.currentChannel || '').toLowerCase());
            if (gUser) {
              info.follower_count = gUser.followerCount;
              info.followerCount = gUser.followerCount;
              info.avatar_url = gUser.avatarUrl;
            }
            return info;
          }
        }
      }
    } catch (e) {}

    // Fallback via Twitch GQL (funktioniert immer für den verbundenen oder angemeldeten Kanal)
    const settings = settingsManager.get();
    const targetLogin = extractChannelName(this.currentChannel || (this.authInfo && this.authInfo.login) || settings.channel || settings.authUsername || '');
    if (!targetLogin) return null;
    const gqlMap = await this.fetchGqlUsers([targetLogin]);
    const u = gqlMap.get(targetLogin.toLowerCase());
    if (!u) return null;
    return {
      broadcaster_id: u.id,
      broadcaster_login: u.login,
      broadcaster_name: u.displayName,
      title: u.title || '',
      game_name: u.gameName || 'Just Chatting',
      game_id: u.gameId || '',
      tags: ['Deutsch', 'Stream'],
      follower_count: u.followerCount || 0,
      followerCount: u.followerCount || 0,
      avatar_url: u.avatarUrl || ''
    };
  }

  async modifyChannelInformation(broadcasterId, patch = {}) {
    const { headers } = await this.getHelixHeaders();
    const bid = broadcasterId || (this.authInfo && this.authInfo.userId);
    if (!bid) throw new Error('Nicht angemeldet oder keine Broadcaster-ID vorhanden');

    const body = {};
    if (patch.title !== undefined) body.title = String(patch.title).trim();
    if (patch.gameId !== undefined) body.game_id = String(patch.gameId).trim();
    if (patch.tags !== undefined) body.tags = Array.isArray(patch.tags) ? patch.tags : [];
    if (patch.broadcasterLanguage !== undefined) body.broadcaster_language = String(patch.broadcasterLanguage).trim();

    const res = await fetch(`https://api.twitch.tv/helix/channels?broadcaster_id=${encodeURIComponent(bid)}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(body)
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || 'Stream-Informationen konnten nicht aktualisiert werden (Benötigt Streamer-Rechte)');
    }
    return true;
  }

  async searchCategories(query) {
    const { headers } = await this.getHelixHeaders();
    const q = encodeURIComponent(String(query || '').trim());
    if (!q) return [];
    const res = await fetch(`https://api.twitch.tv/helix/search/categories?query=${q}`, { headers });
    if (!res.ok) return [];
    const data = await res.json();
    return (data && data.data) ? data.data : [];
  }

  async getLiveStreamInfo(broadcasterId) {
    try {
      const { headers } = await this.getHelixHeaders();
      const bid = broadcasterId || (this.authInfo && this.authInfo.userId);
      if (bid) {
        const res = await fetch(`https://api.twitch.tv/helix/streams?user_id=${encodeURIComponent(bid)}`, { headers });
        if (res.ok) {
          const data = await res.json();
          if (data && data.data && data.data[0]) {
            const streamObj = data.data[0];
            streamObj.is_live = true;
            return streamObj;
          }
        }
      }
    } catch (e) {}

    // Fallback via Twitch GQL (prüft Live-Status für den aktuell verbundenen Kanal oder eigenen Kanal)
    const settings = settingsManager.get();
    const targetLogin = extractChannelName(this.currentChannel || (this.authInfo && this.authInfo.login) || settings.channel || settings.authUsername || '');
    if (!targetLogin) return null;
    const gqlMap = await this.fetchGqlUsers([targetLogin]);
    const u = gqlMap.get(targetLogin.toLowerCase());
    if (!u || !u.isLive) return null;
    return {
      is_live: true,
      user_id: u.id,
      user_login: u.login,
      user_name: u.displayName,
      game_name: u.gameName || 'Just Chatting',
      game_id: u.gameId || '',
      type: 'live',
      title: u.title || '',
      viewer_count: u.viewerCount || 0,
      started_at: u.startedAt,
      thumbnail_url: u.thumbnailUrl,
      follower_count: u.followerCount || 0
    };
  }

  async createClip(broadcasterId) {
    const { headers } = await this.getHelixHeaders();
    const bid = broadcasterId || (this.authInfo && this.authInfo.userId);
    if (!bid) throw new Error('Bitte zuerst im Menü "🔑 Login & Moderation" anmelden');
    const res = await fetch(`https://api.twitch.tv/helix/clips?broadcaster_id=${encodeURIComponent(bid)}`, {
      method: 'POST',
      headers
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || 'Clip konnte nicht erstellt werden (Nur möglich, wenn der Stream live ist)');
    }
    const data = await res.json();
    return data && data.data && data.data[0] ? data.data[0] : null;
  }

  async createStreamMarker(broadcasterId, description = '') {
    const { headers } = await this.getHelixHeaders();
    const bid = broadcasterId || (this.authInfo && this.authInfo.userId);
    if (!bid) throw new Error('Bitte zuerst im Menü "🔑 Login & Moderation" anmelden');
    const res = await fetch('https://api.twitch.tv/helix/streams/markers', {
      method: 'POST',
      headers,
      body: JSON.stringify({ user_id: bid, description: description || 'Highlight-Marker' })
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || 'Marker konnte nicht gesetzt werden (Ist der Stream aktuell live?)');
    }
    const data = await res.json();
    return data && data.data && data.data[0] ? data.data[0] : null;
  }

  async startCommercial(broadcasterId, length = 30) {
    const { headers } = await this.getHelixHeaders();
    const bid = broadcasterId || (this.authInfo && this.authInfo.userId);
    if (!bid) throw new Error('Bitte zuerst im Menü "🔑 Login & Moderation" anmelden');
    const res = await fetch('https://api.twitch.tv/helix/channels/commercial', {
      method: 'POST',
      headers,
      body: JSON.stringify({ broadcaster_id: bid, length: Number(length) || 30 })
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || 'Werbung konnte nicht ausgelöst werden (Nur für Affiliates & Partner im Live-Stream)');
    }
    const data = await res.json();
    return data && data.data && data.data[0] ? data.data[0] : null;
  }

  async startRaid(targetUsername) {
    const { headers } = await this.getHelixHeaders();
    const fromId = (this.authInfo && this.authInfo.userId);
    if (!fromId) throw new Error('Bitte zuerst im Menü "🔑 Login & Moderation" anmelden');
    const cleanTarget = extractChannelName(targetUsername);
    if (!cleanTarget) throw new Error('Bitte einen gültigen Ziel-Kanal für den Raid eingeben');

    const uRes = await fetch(`https://api.twitch.tv/helix/users?login=${encodeURIComponent(cleanTarget)}`, { headers });
    if (!uRes.ok) throw new Error('Ziel-Kanal nicht auf Twitch gefunden');
    const uData = await uRes.json();
    if (!uData || !uData.data || !uData.data[0]) throw new Error('Ziel-Kanal existiert nicht');
    const toId = uData.data[0].id;

    const res = await fetch(`https://api.twitch.tv/helix/raids?from_broadcaster_id=${fromId}&to_broadcaster_id=${toId}`, {
      method: 'POST',
      headers
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || 'Raid konnte nicht gestartet werden');
    }
    const data = await res.json();
    return data && data.data && data.data[0] ? data.data[0] : null;
  }

  async cancelRaid() {
    const { headers } = await this.getHelixHeaders();
    const fromId = (this.authInfo && this.authInfo.userId);
    if (!fromId) throw new Error('Bitte zuerst im Menü "🔑 Login & Moderation" anmelden');
    const res = await fetch(`https://api.twitch.tv/helix/raids?broadcaster_id=${fromId}`, {
      method: 'DELETE',
      headers
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || 'Raid konnte nicht abgebrochen werden');
    }
    return true;
  }

  async getFollowedChannels() {
    const settings = settingsManager.get();
    let channels = [];
    const favorites = Array.isArray(settings.favoriteChannels) ? settings.favoriteChannels.map((c) => String(c).toLowerCase()) : [];

    // 1. If logged in with Twitch token, fetch official followed channels from Helix (mit Pagination)
    if (this.isAuthenticated && this.authInfo && this.authInfo.userId) {
      try {
        const { headers } = await this.getHelixHeaders();
        let cursor = '';
        let pages = 0;
        do {
          const url = `https://api.twitch.tv/helix/channels/followed?user_id=${encodeURIComponent(this.authInfo.userId)}&first=100${cursor ? `&after=${encodeURIComponent(cursor)}` : ''}`;
          const res = await fetch(url, { headers });
          if (!res.ok) break;
          const data = await res.json();
          if (data && Array.isArray(data.data)) {
            data.data.forEach((item) => {
              channels.push({
                id: item.broadcaster_id,
                login: item.broadcaster_login.toLowerCase(),
                displayName: item.broadcaster_name,
                followedAt: item.followed_at,
                isFavorite: favorites.includes(item.broadcaster_login.toLowerCase())
              });
            });
          }
          cursor = (data && data.pagination && data.pagination.cursor) || '';
          pages++;
        } while (cursor && pages < 5); // Bis zu 500 gefolgte Kanäle laden
      } catch (err) {
        console.warn('[Twitch] Gefolgte Kanäle via Helix abrufen fehlgeschlagen:', err.message);
      }
    }

    // 2. If no channels from Helix (guest mode or unauthenticated), populate with favorites + default channels
    if (channels.length === 0) {
      const defaultList = [
        'crew_sun79',
        'realgodwalk',
        'papaplatte',
        'montanablack88',
        'trymacs',
        'eliasn97',
        'rewinside',
        'gronkh',
        'amar',
        'rezo',
        'stegi',
        'letshugotv',
        'rohat',
        'filow',
        'knossi',
        'bastighg',
        'viktorsharp',
        'hugo',
        'xqc',
        'ibai',
        'hasanabi',
        'tarik',
        'shroud',
        'pokimane',
        'sodapoppin',
        'kaicenat',
        'jasonthorhall',
        'theprimeagen'
      ];
      const combined = Array.from(new Set([
        ...favorites.map((c) => c.toLowerCase() === 'montanablack' ? 'montanablack88' : c.toLowerCase()),
        ...defaultList.map((c) => c.toLowerCase())
      ]));
      channels = combined.map((ch) => ({
        id: null,
        login: ch.toLowerCase(),
        displayName: ch,
        isFavorite: favorites.includes(ch.toLowerCase())
      }));
    }

    // 3. Ensure active channel is always represented
    if (settings.channel && !channels.some((c) => c.login === settings.channel.toLowerCase())) {
      channels.unshift({
        id: null,
        login: settings.channel.toLowerCase(),
        displayName: settings.channel,
        isFavorite: true
      });
    }

    // 4. Enrich live status, avatars, follower counts & stream titles via Twitch GQL (works with or without Helix token!)
    try {
      const logins = channels.map((c) => c.login);
      const gqlMap = await this.fetchGqlUsers(logins);
      channels.forEach((ch) => {
        const g = gqlMap.get(ch.login.toLowerCase());
        if (g) {
          ch.id = ch.id || g.id;
          ch.displayName = g.displayName || ch.displayName;
          ch.avatarUrl = g.avatarUrl || '';
          ch.followerCount = g.followerCount || 0;
          ch.isLive = Boolean(g.isLive);
          ch.viewerCount = g.viewerCount || 0;
          ch.gameName = g.gameName || 'Just Chatting';
          ch.title = g.title || '';
          ch.startedAt = g.startedAt || null;
          if (g.isLive) {
            ch.thumbnailUrl = g.thumbnailUrl || `https://static-cdn.jtvnw.net/previews-ttv/live_user_${ch.login}-440x248.jpg`;
          }
        } else if (ch.isLive === undefined) {
          ch.isLive = false;
          ch.viewerCount = 0;
        }
      });
    } catch (err) {
      console.warn('[Twitch] GQL Live-Status abrufen fehlgeschlagen:', err.message);
    }

    // Sort: Live channels first (by viewer count descending), then favorites, then alphabetical
    channels.sort((a, b) => {
      if (a.isLive && !b.isLive) return -1;
      if (!a.isLive && b.isLive) return 1;
      if (a.isLive && b.isLive) return (b.viewerCount || 0) - (a.viewerCount || 0);
      if (a.isFavorite && !b.isFavorite) return -1;
      if (!a.isFavorite && b.isFavorite) return 1;
      return a.displayName.localeCompare(b.displayName);
    });

    return channels;
  }

  generateUserColor(username) {
    const colors = [
      '#FF4500', '#2E8B57', '#00CED1', '#FF69B4', '#1E90FF',
      '#9370DB', '#00FF7F', '#FFD700', '#FF1493', '#00BFFF'
    ];
    let hash = 0;
    for (let i = 0; i < username.length; i++) {
      hash = username.charCodeAt(i) + ((hash << 5) - hash);
    }
    return colors[Math.abs(hash) % colors.length];
  }
}

const twitchManager = new TwitchManager();
twitchManager.extractChannelName = extractChannelName;

module.exports = twitchManager;
