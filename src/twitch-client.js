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
    this.activeClients = new Set();
    this.connectSeq = 0;
    this.messageEpoch = 0;
    this.deletedMessageIds = new Set();
    this.seenMessageIds = new Set();
    this.recentMessageSignatures = new Map();
    this.currentChannel = null;
    this.channels = new Set();
    this.currentRoomId = null;
    this.status = 'disconnected';
    this.errorMsg = null;
    this.isAuthenticated = false;
    this.authInfo = null;
    this.userModState = { isBroadcaster: false, isMod: false, isVip: false };
    this.channelModStates = new Map(); // channel -> { isBroadcaster, isMod, isVip }
    this.userCooldowns = new Map();
    this.userIdCache = new Map();
    this.devicePollTimer = null;
    this.ownStreamLiveCache = { isLive: false, checkedAt: 0 };
  }

  /**
   * Prüft gecached (max alle 25s), ob der eigene angemeldete Twitch-Kanal aktuell LIVE ist.
   */
  async isOwnChannelLive() {
    const settings = settingsManager.get();
    const ownLogin = extractChannelName((this.authInfo && this.authInfo.login) || settings.authUsername || '');
    const hasToken = Boolean(this.isAuthenticated || settings.authOAuthToken);
    if (!ownLogin || !hasToken) return false;

    const now = Date.now();
    if (now - this.ownStreamLiveCache.checkedAt < 25000) {
      return Boolean(this.ownStreamLiveCache.isLive);
    }
    try {
      const info = await this.getLiveStreamInfo();
      const live = Boolean(info && info.is_live);
      this.ownStreamLiveCache = { isLive: live, checkedAt: now };
      return live;
    } catch (e) {
      return Boolean(this.ownStreamLiveCache.isLive);
    }
  }

  /**
   * Stellt sicher, dass Events (Sub, Resub, Gift, Raid, Bits) NUR vom eigenen Kanal kommen,
   * wenn man im Programm mit Twitch angemeldet ist (und optional live ist).
   */
  async emitOwnChannelActivity(eventObj) {
    if (settingsManager.get().liteMode) return;
    if (!eventObj) return;
    if (eventObj.isTest) {
      this.emit('activity', eventObj);
      return;
    }
    const settings = settingsManager.get();
    const ownLogin = extractChannelName((this.authInfo && this.authInfo.login) || settings.authUsername || '');
    const hasAuth = Boolean((this.isAuthenticated || settings.authOAuthToken) && ownLogin);

    // 1. Muss mit Twitch angemeldet sein
    if (!hasAuth) return;

    // 2. Event muss aus dem eigenen Kanal stammen (nicht aus fremden beobachteten Streams!)
    const evChan = extractChannelName(eventObj.channel || '');
    if (!evChan || evChan !== ownLogin.toLowerCase()) return;

    // 3. Wenn "Nur wenn eigener Kanal live ist" aktiv ist (Standard: true), Live-Status prüfen
    if (settings.activityOnlyWhenLive !== false) {
      const isLive = await this.isOwnChannelLive();
      if (!isLive) return;
    }

    this.emit('activity', eventObj);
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
      gameName: this.lastStreamGame || '',
      streamTitle: this.lastStreamTitle || '',
      authBroadcasterType: this.authInfo ? this.authInfo.broadcasterType : (settings.authBroadcasterType || ''),
      authDescription: this.authInfo ? this.authInfo.description : (settings.authDescription || ''),
      authViewCount: this.authInfo ? this.authInfo.viewCount : (settings.authViewCount || 0),
      authFollowerCount: this.authInfo ? this.authInfo.followerCount : (settings.authFollowerCount || 0),
      scopes: this.authInfo ? this.authInfo.scopes : [],
      hasFollowsScope: Boolean(this.hasFollowsScope || (this.authInfo && this.authInfo.hasFollowsScope)),
      userModState: this.userModState
    };
  }

  async joinChannel(channelName) {
    const clean = extractChannelName(channelName);
    if (!clean) return;
    this.channels.add(clean);
    if (this.client && this.status === 'connected') {
      try {
        const joinedNow = typeof this.client.getChannels === 'function'
          ? this.client.getChannels().map((c) => String(c).replace(/^#/, '').toLowerCase())
          : [];
        if (!joinedNow.includes(clean)) {
          await this.client.join(clean);
          console.log(`[Twitch] Weiterem Kanal beigetreten: #${clean}`);
        }
        emotesManager.loadChannelEmotes(clean).catch(() => {});
      } catch (e) {}
    }
    this.emit('status', this.getStatus());
  }

  async partChannel(channelName) {
    const clean = extractChannelName(channelName);
    if (!clean) return;
    this.channels.delete(clean);
    const remaining = Array.from(this.channels);
    if (this.currentChannel === clean || !this.channels.has(this.currentChannel)) {
      this.currentChannel = remaining.length > 0 ? remaining[0] : (settingsManager.get().channel || '');
    }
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

      const isFirstPartyWeb = data.client_id === 'kimne78kx3ncx6brgo4mv6wki5h1ko';
      const hasFollows = isFirstPartyWeb || (Array.isArray(data.scopes) && data.scopes.includes('user:read:follows'));
      if (isFirstPartyWeb) {
        this.sessionToken = token;
      }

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
        scopes: data.scopes || [],
        hasFollowsScope: hasFollows
      };
      this.isAuthenticated = true;
      this.hasFollowsScope = Boolean(hasFollows);

      const savePayload = {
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
      };
      if (isFirstPartyWeb) {
        savePayload.authSessionToken = token;
      }
      settingsManager.save(savePayload);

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
        scopes: data.scopes || [],
        hasFollowsScope: hasFollows
      };
    } catch (err) {
      return { valid: false, error: err.message };
    }
  }

  async logout() {
    this.stopDevicePolling();
    this.isAuthenticated = false;
    this.authInfo = null;
    this.sessionToken = null;
    this.userModState = { isBroadcaster: false, isMod: false, isVip: false };
    settingsManager.save({
      authUsername: '',
      authDisplayName: '',
      authAvatarUrl: '',
      authOAuthToken: '',
      authSessionToken: '',
      authClientId: '',
      authUserId: ''
    });
    if (this.currentChannel) {
      await this.connect(this.currentChannel, true).catch(() => {});
    } else {
      this.emit('status', this.getStatus());
    }
  }

  async _destroyAllClients() {
    const clientsToKill = new Set(this.activeClients);
    if (this.client) clientsToKill.add(this.client);
    this.activeClients.clear();
    this.client = null;
    for (const c of clientsToKill) {
      if (!c) continue;
      try {
        c.removeAllListeners();
        await Promise.race([
          c.disconnect().catch(() => {}),
          new Promise((resolve) => setTimeout(resolve, 250))
        ]);
      } catch (e) {}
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
      await this.joinChannel(cleanChannel);
      this.emit('status', this.getStatus());
      return;
    }

    const mySeq = ++this.connectSeq;
    await this._destroyAllClients();
    if (mySeq !== this.connectSeq) return;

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

    if (token && token !== 'manual_user' && !this.authInfo) {
      await this.validateToken(token).catch(() => {});
      if (mySeq !== this.connectSeq) return;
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

      if (token && token !== 'manual_user' && loginName) {
        tmiConfig.identity = {
          username: loginName,
          password: `oauth:${token}`
        };
        this.isAuthenticated = true;
      } else {
        this.isAuthenticated = Boolean(settings.authUsername && token === 'manual_user');
      }

      const client = new tmi.Client(tmiConfig);
      this.client = client;
      this.activeClients.add(client);

      client.on('connected', () => {
        if (this.client !== client) return;
        this.status = 'connected';
        this.errorMsg = null;
        console.log(`[Twitch] Verbunden mit Kanal: #${cleanChannel} (${this.isAuthenticated ? 'Angemeldet als ' + loginName : 'Anonym'})`);
        this.emit('status', this.getStatus());
      });

      client.on('roomstate', (channel, state) => {
        if (this.client !== client) return;
        const cleanChan = (channel || '').replace(/^#/, '').toLowerCase();
        if (state && state['room-id']) {
          if (cleanChan === this.currentChannel.toLowerCase()) {
            this.currentRoomId = state['room-id'];
          }
          if (!settingsManager.get().liteMode) emotesManager.loadChannelEmotes(cleanChan, state['room-id']).catch(() => {});
          this.emit('status', this.getStatus());
        }
      });

      client.on('userstate', (channel, state) => {
        if (this.client !== client) return;
        if (state) {
          const chName = extractChannelName(channel || cleanChannel);
          const isMod = Boolean(state.mod) || (state.badges && Boolean(state.badges.broadcaster || state.badges.moderator));
          const isBroad = (state.badges && Boolean(state.badges.broadcaster)) || (loginName && chName && loginName.toLowerCase() === chName);
          const isVip = state.badges && Boolean(state.badges.vip);
          const chState = { isBroadcaster: isBroad, isMod: isMod || isBroad, isVip: Boolean(isVip) };
          if (chName) this.channelModStates.set(chName, chState);
          if (!chName || chName === extractChannelName(this.currentChannel || cleanChannel)) {
            this.userModState = chState;
          }
          this.emit('status', this.getStatus());
        }
      });

      client.on('disconnected', (reason) => {
        if (this.client !== client) return;
        this.status = 'disconnected';
        this.errorMsg = reason || null;
        this.emit('status', this.getStatus());
      });

      client.on('reconnect', () => {
        if (this.client !== client) return;
        this.status = 'connecting';
        this.emit('status', this.getStatus());
      });

      client.on('messagedeleted', (channel, username, deletedMessage, userstate) => {
        if (this.client !== client) return;
        const targetId = userstate && userstate['target-msg-id'];
        if (targetId) {
          this.deletedMessageIds.add(targetId);
          if (this.deletedMessageIds.size > 2000) this.deletedMessageIds.delete(this.deletedMessageIds.values().next().value);
        }
        this.emit('messageDeleted', { id: targetId, messageId: targetId, username });
      });

      client.on('clearchat', () => {
        if (this.client !== client) return;
        this.messageEpoch++;
        this.emit('chatCleared', { channel: cleanChannel });
      });

      client.on('subscription', (channel, username, method, message, userstate) => {
        if (this.client !== client) return;
        const u = username || (userstate && userstate.username) || 'Zuschauer';
        const dName = (userstate && userstate['display-name']) || u;
        const tier = (method && method.plan === 'Prime') ? 'Prime' : (method && method.plan === '2000' ? 'Tier 2' : (method && method.plan === '3000' ? 'Tier 3' : 'Tier 1'));
        this.emitOwnChannelActivity({
          type: 'sub',
          username: u,
          displayName: dName,
          tier,
          message: message || '',
          channel: (channel || '').replace(/^#/, '').toLowerCase()
        });
      });

      client.on('resub', (channel, username, months, message, userstate, methods) => {
        if (this.client !== client) return;
        const u = username || (userstate && userstate.username) || 'Zuschauer';
        const dName = (userstate && userstate['display-name']) || u;
        const tier = (methods && methods.plan === 'Prime') ? 'Prime' : (methods && methods.plan === '2000' ? 'Tier 2' : (methods && methods.plan === '3000' ? 'Tier 3' : 'Tier 1'));
        this.emitOwnChannelActivity({
          type: 'resub',
          username: u,
          displayName: dName,
          months: months || 1,
          tier,
          message: message || '',
          channel: (channel || '').replace(/^#/, '').toLowerCase()
        });
      });

      client.on('subgift', (channel, username, streakMonths, recipient, methods, userstate) => {
        if (this.client !== client) return;
        const u = username || (userstate && userstate.username) || 'Zuschauer';
        const dName = (userstate && userstate['display-name']) || u;
        this.emitOwnChannelActivity({
          type: 'gift',
          username: u,
          displayName: dName,
          recipient: recipient || 'Zuschauer',
          channel: (channel || '').replace(/^#/, '').toLowerCase()
        });
      });

      client.on('submysterygift', (channel, username, numbOfSubs, methods, userstate) => {
        if (this.client !== client) return;
        const u = username || (userstate && userstate.username) || 'Zuschauer';
        const dName = (userstate && userstate['display-name']) || u;
        this.emitOwnChannelActivity({
          type: 'massgift',
          username: u,
          displayName: dName,
          count: numbOfSubs || 5,
          channel: (channel || '').replace(/^#/, '').toLowerCase()
        });
      });

      client.on('raided', (channel, username, viewers) => {
        if (this.client !== client) return;
        this.emitOwnChannelActivity({
          type: 'raid',
          username: username || 'Streamer',
          displayName: username || 'Streamer',
          viewers: viewers || 0,
          channel: (channel || '').replace(/^#/, '').toLowerCase()
        });
      });

      client.on('cheer', (channel, userstate, message) => {
        if (this.client !== client) return;
        const u = (userstate && userstate.username) || 'Zuschauer';
        const dName = (userstate && userstate['display-name']) || u;
        const bits = (userstate && Number(userstate.bits)) || 100;
        this.emitOwnChannelActivity({
          type: 'cheer',
          username: u,
          displayName: dName,
          bits,
          message: message || '',
          channel: (channel || '').replace(/^#/, '').toLowerCase()
        });
      });

      client.on('message', async (channel, tags, message, self) => {
        if (this.client !== client) return;
        const msgChan = (channel || '').replace(/^#/, '').toLowerCase();
        if (tags && tags['room-id'] && !this.currentRoomId && msgChan === this.currentChannel.toLowerCase()) {
          this.currentRoomId = tags['room-id'];
        }
        await this.handleIncomingMessage(msgChan, tags, message, Boolean(self));
      });

      await client.connect();
      if (mySeq !== this.connectSeq || this.client !== client) {
        try {
          client.removeAllListeners();
          await client.disconnect().catch(() => {});
        } catch (e) {}
        this.activeClients.delete(client);
        return;
      }
      this.status = 'connected';
      this.errorMsg = null;
      this.emit('status', this.getStatus());
    } catch (err) {
      if (mySeq !== this.connectSeq) return;
      console.warn('[Twitch] Verbindungsfehler:', err.message);

      // If authenticated login failed because token is expired or invalid, fallback to anonymous connection!
      if (this.isAuthenticated) {
        console.warn('[Twitch] Auth-Login fehlgeschlagen, verbinde anonym...');
        try {
          await this._destroyAllClients();
          if (mySeq !== this.connectSeq) return;
          this.isAuthenticated = false;
          const allChannels = Array.from(this.channels);
          const anonClient = new tmi.Client({
            options: { debug: false },
            connection: { reconnect: true, secure: true },
            channels: allChannels.length > 0 ? allChannels : [cleanChannel]
          });
          this.client = anonClient;
          this.activeClients.add(anonClient);
          anonClient.on('connected', () => {
            if (this.client !== anonClient) return;
            this.status = 'connected';
            this.errorMsg = null;
            this.emit('status', this.getStatus());
          });
          anonClient.on('message', async (channel, tags, message, self) => {
            if (this.client !== anonClient) return;
            const msgChan = (channel || '').replace(/^#/, '').toLowerCase();
            await this.handleIncomingMessage(msgChan, tags, message, Boolean(self));
          });
          await anonClient.connect();
          if (mySeq !== this.connectSeq || this.client !== anonClient) {
            try {
              anonClient.removeAllListeners();
              await anonClient.disconnect().catch(() => {});
            } catch (e) {}
            this.activeClients.delete(anonClient);
            return;
          }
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
    this.connectSeq++;
    this.status = 'disconnected';
    await this._destroyAllClients();
    this.emit('status', this.getStatus());
  }

  async handleIncomingMessage(channel, tags, rawText, isSelf = false) {
    const arrivalSeq = this.connectSeq;
    const arrivalEpoch = this.messageEpoch;
    const arrivalMode = Boolean(settingsManager.get().liteMode);
    const arrivalTime = new Date().toISOString();
    const cleanChan = (channel || '').replace(/^#/, '').toLowerCase();
    if (arrivalMode && cleanChan !== settingsManager.get().channel) return null;
    const username = (tags && (tags['display-name'] || tags.username)) || 'Zuschauer';
    const lowerUser = ((tags && tags.username) || username).toLowerCase();

    // 1. Strikte Deduplizierung über eindeutige Twitch-Message-ID
    if (tags && tags.id) {
      if (this.seenMessageIds.has(tags.id)) {
        return null;
      }
      this.seenMessageIds.add(tags.id);
      if (this.seenMessageIds.size > 2000) {
        const firstKey = this.seenMessageIds.values().next().value;
        this.seenMessageIds.delete(firstKey);
      }
    }

    // 2. Zusätzliche Signatur-Deduplizierung (verhindert Mehrfach-Ausgabe derselben Nachricht innerhalb von 750ms)
    const nowMs = Date.now();
    const sigKey = `${cleanChan}:${lowerUser}:${String(rawText || '').trim()}`;
    const prevTime = this.recentMessageSignatures.get(sigKey) || 0;
    if (nowMs - prevTime < 750) {
      return null;
    }
    this.recentMessageSignatures.set(sigKey, nowMs);
    if (this.recentMessageSignatures.size > 600) {
      for (const [k, t] of this.recentMessageSignatures.entries()) {
        if (nowMs - t > 5000) this.recentMessageSignatures.delete(k);
      }
    }

    const settings = settingsManager.get();
    const userId = (tags && tags['user-id']) || '';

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
      if (tags.badges.premium) { badges.push('PRIME'); }
      if (tags.badges.turbo) { badges.push('TURBO'); }
    }
    if (tags.mod && !badges.includes('MOD')) {
      badges.push('MOD');
      isMod = true;
    }

    const escapePlain = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    let emoteInfo = { textForTranslate: rawText, textWithoutEmotes: rawText, emoteMap: {}, emotes: [], hasEmotes: false, isOnlyEmotes: false };
    try {
      if (typeof emotesManager.extractEmotes === 'function') {
        // In Lite mode (arrivalMode=true), use ONLY native Twitch tags.emotes (0 extra network calls!), in Studio also 7TV/BTTV/FFZ!
        emoteInfo = emotesManager.extractEmotes(rawText, cleanChan, tags.emotes, !arrivalMode);
      }
    } catch (_) {}

    let translatedText = rawText;
    let isTranslated = false;
    let sourceLang = 'de';
    const targetLang = settings.targetLanguage || 'de';

    let translatedWithTokens = emoteInfo.textForTranslate;
    if (settings.translateEnabled !== false && !emoteInfo.isOnlyEmotes) {
      try {
        const translation = await translateToGerman(emoteInfo.textForTranslate, targetLang, { detectRemotely: arrivalMode });
        sourceLang = translation.sourceLang || 'de';
        isTranslated = Boolean(translation.isTranslated && sourceLang !== 'de');
        // If German or translation not triggered, preserve rawText 100%
        translatedWithTokens = isTranslated ? (translation.translated || emoteInfo.textForTranslate) : emoteInfo.textForTranslate;

        if (Array.isArray(settings.ignoredLanguages) && settings.ignoredLanguages.includes(sourceLang)) {
          translatedWithTokens = emoteInfo.textForTranslate;
          isTranslated = false;
        }
      } catch (e) {
        translatedWithTokens = emoteInfo.textForTranslate;
        isTranslated = false;
        sourceLang = 'de';
      }
    } else {
      translatedWithTokens = emoteInfo.textForTranslate;
      isTranslated = false;
      sourceLang = 'de';
    }

    const userColor = tags.color || this.generateUserColor(username);

    let messageHtml = escapePlain(rawText);
    let translatedHtml = escapePlain(translatedText);
    let spokenText = translatedText;
    let isOnlyEmotes = Boolean(emoteInfo.isOnlyEmotes);

    try {
      if (emoteInfo.hasEmotes && typeof emotesManager.restoreEmotes === 'function') {
        const origRestored = emotesManager.restoreEmotes(emoteInfo.textForTranslate, emoteInfo.emoteMap);
        const transRestored = emotesManager.restoreEmotes(translatedWithTokens, emoteInfo.emoteMap);
        messageHtml = origRestored.html;
        translatedText = isTranslated ? transRestored.plainText : rawText;
        translatedHtml = isTranslated ? transRestored.html : origRestored.html;
        spokenText = isTranslated ? transRestored.spokenText : origRestored.spokenText;
      } else {
        translatedText = isTranslated ? translatedWithTokens : rawText;
        if (!arrivalMode && typeof emotesManager.parseTextToHtml === 'function') {
          messageHtml = emotesManager.parseTextToHtml(rawText, cleanChan, tags.emotes, true);
          isOnlyEmotes = typeof emotesManager.isOnlyEmotes === 'function' ? emotesManager.isOnlyEmotes(rawText, cleanChan, tags.emotes) : false;
        }
        translatedHtml = isTranslated ? escapePlain(translatedText) : messageHtml;
        spokenText = translatedText;
      }
    } catch (e) {
      translatedText = isTranslated ? translatedWithTokens : rawText;
      translatedHtml = escapePlain(translatedText);
      spokenText = translatedText;
    }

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
      translatedHtml,
      spokenText,
      emotes: emoteInfo.emotes || [],
      isOnlyEmotes,
      translatedText,
      translatedMessage: translatedText,
      wasTranslated: isTranslated,
      isTranslated,
      detectedLang: sourceLang,
      sourceLang,
      targetLang,
      rewardId: (tags && tags['custom-reward-id']) || '',
      bits: Number((tags && tags.bits) || 0),
      isSelf: Boolean(isSelf),
      timestamp: arrivalTime
    };

    if (arrivalSeq !== this.connectSeq || arrivalMode !== Boolean(settingsManager.get().liteMode)) return null;
    if (arrivalMode && (arrivalEpoch !== this.messageEpoch || this.deletedMessageIds.has(payload.id))) return null;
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

  async resolveBroadcasterId(targetChannel = '') {
    const cleanTarget = extractChannelName(targetChannel);
    const activeClean = extractChannelName(this.currentChannel || '');
    if (!cleanTarget || cleanTarget === activeClean) {
      if (this.currentRoomId) return this.currentRoomId;
    }
    const lookupLogin = cleanTarget || activeClean;
    if (!lookupLogin) throw new Error('Mit keinem Kanal verbunden.');
    if (this.userIdCache.has(lookupLogin)) {
      return this.userIdCache.get(lookupLogin);
    }
    const { headers } = await this.getHelixHeaders();
    const res = await fetch(`https://api.twitch.tv/helix/users?login=${encodeURIComponent(lookupLogin)}`, { headers });
    const data = await res.json();
    if (data && data.data && data.data[0]) {
      const id = data.data[0].id;
      this.userIdCache.set(lookupLogin, id);
      if (lookupLogin === activeClean) this.currentRoomId = id;
      return id;
    }
    throw new Error(`Konnte Kanal-ID für #${lookupLogin} nicht ermitteln.`);
  }

  getModeratedChannelsInfo() {
    const s = settingsManager.get();
    const ownChannel = extractChannelName((this.authInfo && this.authInfo.login) || s.authUsername || '');
    const joined = Array.from(this.channels || []);
    const allNames = Array.from(new Set([...joined, ...(s.joinedChannels || []), s.activeChatTab, ownChannel].map(extractChannelName).filter(Boolean)));
    return allNames.map((ch) => {
      const st = this.channelModStates.get(ch) || {};
      const isOwn = Boolean(ownChannel && ch === ownChannel);
      return {
        channel: ch,
        isOwnChannel: isOwn,
        isBroadcaster: Boolean(st.isBroadcaster || isOwn),
        isMod: Boolean(st.isMod || st.isBroadcaster || isOwn),
        isJoined: this.channels.has(ch)
      };
    });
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

  async sendChatMessage(text, targetChannel = '') {
    if (!this.client || this.status !== 'connected') {
      throw new Error('Nicht mit einem Twitch-Chat verbunden.');
    }
    const msg = String(text || '').trim();
    if (!msg) return;

    const settings = settingsManager.get();
    const sendToChannel = extractChannelName(targetChannel) || extractChannelName(this.currentChannel || settings.channel || '');
    const emitLocalChatMessage = (fallbackUser) => {
      const username = fallbackUser || (this.authInfo && this.authInfo.displayName) || settings.authDisplayName || settings.authUsername || 'Ich';
      const chMod = this.channelModStates.get(sendToChannel) || this.userModState;
      const badges = [];
      if (chMod.isBroadcaster) badges.push('BROADCASTER');
      else if (chMod.isMod) badges.push('MOD');
      else badges.push('VIP');

      const payload = {
        id: `self-${Date.now()}`,
        channel: sendToChannel,
        username,
        login: username.toLowerCase(),
        userId: (this.authInfo && this.authInfo.userId) || 'local-user',
        color: '#00f5d4',
        badges,
        isBroadcaster: Boolean(chMod.isBroadcaster || !this.isAuthenticated),
        isMod: Boolean(chMod.isMod || !this.isAuthenticated),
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
      await this.client.say(sendToChannel || this.currentChannel, msg);
    } catch (err) {
      if (msg.startsWith('!')) {
        emitLocalChatMessage();
        return;
      }
      throw err;
    }

    // Note: tmi.js already emits its own 'message' event (self=true) on client.say() with real
    // Twitch color, badges & message ID. Calling emitLocalChatMessage() here caused every own
    // chat message to appear twice (cyan fake + real Twitch echo).
  }

  async deleteChatMessage(messageId, targetChannel = '') {
    if (!messageId) throw new Error('Keine Nachrichten-ID angegeben.');
    const ch = extractChannelName(targetChannel) || this.currentChannel;
    try {
      const { headers, moderatorId } = await this.getHelixHeaders();
      const broadcasterId = await this.resolveBroadcasterId(ch);
      const url = `https://api.twitch.tv/helix/moderation/chat?broadcaster_id=${broadcasterId}&moderator_id=${moderatorId}&message_id=${encodeURIComponent(messageId)}`;
      const res = await fetch(url, { method: 'DELETE', headers });
      if (!res.ok && this.client) {
        await this.client.deletemessage(ch, messageId);
      }
    } catch (err) {
      if (this.client && this.isAuthenticated) {
        await this.client.deletemessage(ch, messageId);
      } else {
        throw err;
      }
    }
    this.emit('messageDeleted', { id: messageId, messageId, channel: ch });
  }

  async timeoutUser(username, durationSeconds = 600, reason = 'Timeout via StreamPulse Mod', targetChannel = '') {
    const targetUserId = await this.resolveUserId(username);
    const { headers, moderatorId } = await this.getHelixHeaders();
    const broadcasterId = await this.resolveBroadcasterId(targetChannel);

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

  async banUser(username, reason = 'Ban via StreamPulse Mod', targetChannel = '') {
    const targetUserId = await this.resolveUserId(username);
    const { headers, moderatorId } = await this.getHelixHeaders();
    const broadcasterId = await this.resolveBroadcasterId(targetChannel);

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

  async unbanUser(username, targetChannel = '') {
    const targetUserId = await this.resolveUserId(username);
    const { headers, moderatorId } = await this.getHelixHeaders();
    const broadcasterId = await this.resolveBroadcasterId(targetChannel);

    const url = `https://api.twitch.tv/helix/moderation/bans?broadcaster_id=${broadcasterId}&moderator_id=${moderatorId}&user_id=${targetUserId}`;
    const res = await fetch(url, { method: 'DELETE', headers });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.message || `Entbannen fehlgeschlagen (HTTP ${res.status})`);
    }
    return true;
  }

  async clearChat(targetChannel = '') {
    const { headers, moderatorId } = await this.getHelixHeaders();
    const ch = extractChannelName(targetChannel) || this.currentChannel;
    const broadcasterId = await this.resolveBroadcasterId(ch);

    const url = `https://api.twitch.tv/helix/moderation/chat?broadcaster_id=${broadcasterId}&moderator_id=${moderatorId}`;
    const res = await fetch(url, { method: 'DELETE', headers });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.message || `Chat leeren fehlgeschlagen (HTTP ${res.status})`);
    }
    this.emit('chatCleared', { channel: ch });
    return true;
  }

  async updateChatSettings(patchBody, targetChannel = '') {
    const { headers, moderatorId } = await this.getHelixHeaders();
    const broadcasterId = await this.resolveBroadcasterId(targetChannel);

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

  async sendAnnouncement(message, color = 'purple', targetChannel = '') {
    const { headers, moderatorId } = await this.getHelixHeaders();
    const broadcasterId = await this.resolveBroadcasterId(targetChannel);

    const url = `https://api.twitch.tv/helix/chat/announcements?broadcaster_id=${broadcasterId}&moderator_id=${moderatorId}`;
    const cleanColor = ['blue', 'green', 'orange', 'purple', 'primary'].includes(String(color || '').toLowerCase())
      ? String(color).toLowerCase()
      : 'purple';
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ message: String(message).trim(), color: cleanColor })
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.message || `Ankündigung fehlgeschlagen (HTTP ${res.status})`);
    }
    return true;
  }

  async shoutoutUser(username, targetChannel = '') {
    const toBroadcasterId = await this.resolveUserId(username);
    const { headers, moderatorId } = await this.getHelixHeaders();
    const fromBroadcasterId = await this.resolveBroadcasterId(targetChannel);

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

  setSessionToken(token) {
    this.sessionToken = cleanOAuthToken(token);
  }

  // FETCH CURRENT USER'S FOLLOWED CHANNELS VIA TWITCH GQL (Same API that powers twitch.tv sidebar!)
  async fetchGqlFollowed(token) {
    if (!token) return [];
    try {
      const cleanToken = cleanOAuthToken(token);
      const query = `query SideNav_CurrentUser {
        currentUser {
          id
          login
          displayName
          followedLiveUsers {
            nodes {
              id
              login
              displayName
              profileImageURL(width: 150)
              stream {
                id
                title
                viewersCount
                createdAt
                game {
                  id
                  displayName
                }
              }
            }
          }
          follows(first: 100) {
            edges {
              node {
                id
                login
                displayName
                profileImageURL(width: 150)
              }
            }
          }
        }
      }`;
      const res = await fetch('https://gql.twitch.tv/gql', {
        method: 'POST',
        headers: {
          'Client-ID': 'kimne78kx3ncx6brgo4mv6wki5h1ko',
          'Authorization': `OAuth ${cleanToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ query })
      });
      if (!res.ok) return [];
      const json = await res.json();
      const cu = json && json.data && json.data.currentUser;
      if (!cu) return [];

      const list = [];
      const liveNodes = (cu.followedLiveUsers && Array.isArray(cu.followedLiveUsers.nodes)) ? cu.followedLiveUsers.nodes : [];
      liveNodes.forEach((node) => {
        if (!node || !node.login) return;
        const st = node.stream;
        list.push({
          id: node.id,
          login: node.login.toLowerCase(),
          displayName: node.displayName || node.login,
          avatarUrl: node.profileImageURL || '',
          isLive: true,
          viewerCount: st ? (Number(st.viewersCount) || 0) : 0,
          title: st ? (st.title || '') : '',
          gameName: (st && st.game && st.game.displayName) || 'Just Chatting',
          startedAt: st ? st.createdAt : null,
          thumbnailUrl: `https://static-cdn.jtvnw.net/previews-ttv/live_user_${node.login.toLowerCase()}-440x248.jpg`
        });
      });

      const offlineEdges = (cu.follows && Array.isArray(cu.follows.edges)) ? cu.follows.edges : [];
      offlineEdges.forEach((edge) => {
        const node = edge && edge.node;
        if (!node || !node.login) return;
        const logLow = node.login.toLowerCase();
        if (!list.some((r) => r.login === logLow)) {
          list.push({
            id: node.id,
            login: logLow,
            displayName: node.displayName || node.login,
            avatarUrl: node.profileImageURL || '',
            isLive: false,
            viewerCount: 0,
            title: '',
            gameName: 'Offline',
            startedAt: null
          });
        }
      });
      return list;
    } catch (err) {
      console.warn('[Twitch GQL Followed] Fehler beim Laden:', err.message);
      return [];
    }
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

  classifyCategoryGenre(name, tags = []) {
    const n = String(name || '').toLowerCase();
    const t = Array.isArray(tags) ? tags.map((x) => String(x).toLowerCase()) : [];
    if (n === 'just chatting' || n.includes('talk') || n.includes('podcast') || n.includes('special events') || n.includes('irl') || t.includes('irl')) return 'chat';
    if (n.includes('fortnite') || n.includes('valorant') || n.includes('counter-strike') || n.includes('apex') || n.includes('warzone') || n.includes('call of duty') || n.includes('rainbow six') || n.includes('tarkov') || n.includes('overwatch') || n.includes('shooter') || n.includes('battlefield') || n.includes('pubg') || t.includes('shooter') || t.includes('fps')) return 'shooter';
    if (n.includes('world of warcraft') || n.includes('league of legends') || n.includes('dota') || n.includes('genshin') || n.includes('path of exile') || n.includes('diablo') || n.includes('final fantasy') || n.includes('elden') || n.includes('baldur') || n.includes('moba') || n.includes('rpg') || n.includes('mmo') || t.includes('rpg') || t.includes('mmo') || t.includes('moba')) return 'rpg';
    if (n.includes('fc 25') || n.includes('fifa') || n.includes('rocket league') || n.includes('nba') || n.includes('f1') || n.includes('madden') || n.includes('sport') || n.includes('racing') || n.includes('wwe') || t.includes('sport') || t.includes('simulation') || t.includes('racing')) return 'sport';
    if (n.includes('music') || n.includes('art') || n.includes('science') || n.includes('retro') || n.includes('creative') || n.includes('software') || n.includes('makers & crafting') || t.includes('music') || t.includes('art')) return 'music';
    return 'gaming';
  }

  async searchCategories(query) {
    const q = String(query || '').trim();
    if (!q) return this.getTopCategories(100);
    try {
      const { headers } = await this.getHelixHeaders();
      const encoded = encodeURIComponent(q);
      const res = await fetch(`https://api.twitch.tv/helix/search/categories?query=${encoded}`, { headers });
      if (res.ok) {
        const data = await res.json();
        if (data && Array.isArray(data.data) && data.data.length > 0) {
          return data.data.map((c) => ({
            id: c.id,
            name: c.name,
            box_art_url: c.box_art_url,
            genre: this.classifyCategoryGenre(c.name),
            viewers: 'Beliebt',
            tags: [this.classifyCategoryGenre(c.name).toUpperCase(), 'Twitch Live']
          }));
        }
      }
    } catch (e) {}

    // Fallback: Filter local & GQL top categories
    const all = await this.getTopCategories(100);
    const low = q.toLowerCase();
    return all.filter((c) => (c.name || '').toLowerCase().includes(low));
  }

  async getTopCategories(first = 100) {
    // 1. Try Helix API
    try {
      const { headers } = await this.getHelixHeaders();
      const res = await fetch(`https://api.twitch.tv/helix/games/top?first=${Math.min(100, Math.max(10, first))}`, { headers });
      if (res.ok) {
        const data = await res.json();
        if (data && Array.isArray(data.data) && data.data.length > 0) {
          return data.data.map((g) => ({
            id: g.id,
            name: g.name,
            box_art_url: g.box_art_url,
            genre: this.classifyCategoryGenre(g.name),
            viewers: 'Live',
            tags: [this.classifyCategoryGenre(g.name).toUpperCase(), 'Twitch Top']
          }));
        }
      }
    } catch (e) {}

    // 2. Try Twitch Public GQL (Fast & works reliably with live viewer counts)
    try {
      const query = `query {
        games(first: ${Math.min(100, Math.max(10, first))}) {
          edges {
            node {
              id
              name
              boxArtURL(width: 285, height: 380)
              viewersCount
            }
          }
        }
      }`;
      const res = await fetch('https://gql.twitch.tv/gql', {
        method: 'POST',
        headers: {
          'Client-ID': 'kimne78kx3ncx6brgo4mv6wki5h1ko',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ query })
      });
      if (res.ok) {
        const json = await res.json();
        const edges = json && json.data && json.data.games && json.data.games.edges;
        if (Array.isArray(edges) && edges.length > 0) {
          return edges.map((e) => {
            const g = e.node || {};
            const vCount = Number(g.viewersCount || 0);
            return {
              id: g.id,
              name: g.name,
              box_art_url: g.boxArtURL || `https://static-cdn.jtvnw.net/ttv-boxart/${g.id}-{width}x{height}.jpg`,
              genre: this.classifyCategoryGenre(g.name),
              viewerCount: vCount,
              viewers: vCount > 0 ? vCount.toLocaleString('de-DE') : 'Live',
              tags: [this.classifyCategoryGenre(g.name).toUpperCase(), 'Twitch Top']
            };
          });
        }
      }
    } catch (e) {}

    // 3. Fallback: Curated top Twitch categories with official CDN box arts
    const curated = [
      { id: '509658', name: 'Just Chatting', box_art_url: 'https://static-cdn.jtvnw.net/ttv-boxart/509658-{width}x{height}.jpg', genre: 'chat', viewers: '320.000', tags: ['IRL', 'Talkshow', 'Community'] },
      { id: '27471', name: 'Minecraft', box_art_url: 'https://static-cdn.jtvnw.net/ttv-boxart/27471_IGDB-{width}x{height}.jpg', genre: 'gaming', viewers: '185.000', tags: ['Survival', 'Sandbox', 'Adventure'] },
      { id: '32982', name: 'Grand Theft Auto V', box_art_url: 'https://static-cdn.jtvnw.net/ttv-boxart/32982_IGDB-{width}x{height}.jpg', genre: 'gaming', viewers: '160.000', tags: ['GTA RP', 'Open World', 'Action'] },
      { id: '33214', name: 'Fortnite', box_art_url: 'https://static-cdn.jtvnw.net/ttv-boxart/33214-{width}x{height}.jpg', genre: 'shooter', viewers: '142.000', tags: ['Battle Royale', 'Shooter', 'PvP'] },
      { id: '516575', name: 'VALORANT', box_art_url: 'https://static-cdn.jtvnw.net/ttv-boxart/516575-{width}x{height}.jpg', genre: 'shooter', viewers: '128.000', tags: ['Tactical Shooter', 'FPS', 'Esports'] },
      { id: '21779', name: 'League of Legends', box_art_url: 'https://static-cdn.jtvnw.net/ttv-boxart/21779-{width}x{height}.jpg', genre: 'rpg', viewers: '115.000', tags: ['MOBA', 'Strategy', 'Esports'] },
      { id: '32399', name: 'Counter-Strike 2', box_art_url: 'https://static-cdn.jtvnw.net/ttv-boxart/32399_IGDB-{width}x{height}.jpg', genre: 'shooter', viewers: '95.000', tags: ['FPS', 'Tactical', 'Competitive'] },
      { id: '18122', name: 'World of Warcraft', box_art_url: 'https://static-cdn.jtvnw.net/ttv-boxart/18122-{width}x{height}.jpg', genre: 'rpg', viewers: '74.000', tags: ['MMORPG', 'Fantasy', 'PvE'] },
      { id: '1745202732', name: 'EA Sports FC 25', box_art_url: 'https://static-cdn.jtvnw.net/ttv-boxart/1745202732_IGDB-{width}x{height}.jpg', genre: 'sport', viewers: '68.000', tags: ['Fußball', 'Simulation', 'Ultimate Team'] },
      { id: '511224', name: 'Apex Legends', box_art_url: 'https://static-cdn.jtvnw.net/ttv-boxart/511224-{width}x{height}.jpg', genre: 'shooter', viewers: '55.000', tags: ['Battle Royale', 'Hero Shooter', 'FPS'] },
      { id: '263490', name: 'Rust', box_art_url: 'https://static-cdn.jtvnw.net/ttv-boxart/263490_IGDB-{width}x{height}.jpg', genre: 'gaming', viewers: '48.000', tags: ['Survival', 'PvP', 'Crafting'] },
      { id: '491487', name: 'Dead by Daylight', box_art_url: 'https://static-cdn.jtvnw.net/ttv-boxart/491487-{width}x{height}.jpg', genre: 'gaming', viewers: '42.000', tags: ['Horror', 'Asymmetric', 'Multiplayer'] },
      { id: '512710', name: 'Call of Duty: Warzone', box_art_url: 'https://static-cdn.jtvnw.net/ttv-boxart/512710-{width}x{height}.jpg', genre: 'shooter', viewers: '39.000', tags: ['Battle Royale', 'Warzone', 'FPS'] },
      { id: '460630', name: "Tom Clancy's Rainbow Six Siege", box_art_url: 'https://static-cdn.jtvnw.net/ttv-boxart/460630_IGDB-{width}x{height}.jpg', genre: 'shooter', viewers: '35.000', tags: ['FPS', 'Tactical', 'Competitive'] },
      { id: '490100', name: 'Escape from Tarkov', box_art_url: 'https://static-cdn.jtvnw.net/ttv-boxart/490100-{width}x{height}.jpg', genre: 'shooter', viewers: '32.000', tags: ['Hardcore FPS', 'Loot', 'Survival'] },
      { id: '515025', name: 'Overwatch 2', box_art_url: 'https://static-cdn.jtvnw.net/ttv-boxart/515025-{width}x{height}.jpg', genre: 'shooter', viewers: '28.000', tags: ['Hero Shooter', 'FPS', 'Action'] },
      { id: '30921', name: 'Rocket League', box_art_url: 'https://static-cdn.jtvnw.net/ttv-boxart/30921-{width}x{height}.jpg', genre: 'sport', viewers: '24.000', tags: ['Fußball mit Autos', 'Sport', 'Arcade'] },
      { id: '29595', name: 'Dota 2', box_art_url: 'https://static-cdn.jtvnw.net/ttv-boxart/29595-{width}x{height}.jpg', genre: 'rpg', viewers: '22.000', tags: ['MOBA', 'Strategy', 'Esports'] },
      { id: '513143', name: 'Teamfight Tactics', box_art_url: 'https://static-cdn.jtvnw.net/ttv-boxart/513143-{width}x{height}.jpg', genre: 'rpg', viewers: '20.000', tags: ['Auto Battler', 'Strategie', 'PvP'] },
      { id: '26936', name: 'Music', box_art_url: 'https://static-cdn.jtvnw.net/ttv-boxart/26936-{width}x{height}.jpg', genre: 'music', viewers: '18.000', tags: ['Musik', 'Live Gesang', 'DJ Sets'] },
      { id: '509670', name: 'Science & Technology', box_art_url: 'https://static-cdn.jtvnw.net/ttv-boxart/509670-{width}x{height}.jpg', genre: 'music', viewers: '16.000', tags: ['Coding', 'Tech', 'Hardware'] },
      { id: '509660', name: 'Art', box_art_url: 'https://static-cdn.jtvnw.net/ttv-boxart/509660-{width}x{height}.jpg', genre: 'music', viewers: '14.000', tags: ['Digitale Kunst', 'Zeichnen', 'Design'] },
      { id: '509673', name: 'Retro', box_art_url: 'https://static-cdn.jtvnw.net/ttv-boxart/509673-{width}x{height}.jpg', genre: 'music', viewers: '12.000', tags: ['Klassiker', 'Nostalgie', 'Speedruns'] },
      { id: '743', name: 'Chess', box_art_url: 'https://static-cdn.jtvnw.net/ttv-boxart/743-285x380.jpg', genre: 'gaming', viewers: '11.000', tags: ['Schach', 'Denksport', 'Taktik'] }
    ];
    return curated.map((c) => ({
      ...c,
      genre: this.classifyCategoryGenre(c.name, c.tags)
    }));
  }

  async getCategoryStreams(gameId, limit = 100) {
    const fetchLimit = Math.min(100, Math.max(1, limit));
    const gid = String(gameId || '').trim();

    // 1. Try Helix API
    try {
      const { headers } = await this.getHelixHeaders();
      const res = await fetch(`https://api.twitch.tv/helix/streams?game_id=${encodeURIComponent(gid)}&first=${fetchLimit}`, { headers });
      if (res.ok) {
        const data = await res.json();
        if (data && Array.isArray(data.data) && data.data.length > 0) {
          return data.data.map((s) => ({
            id: s.id,
            login: s.user_login,
            displayName: s.user_name,
            title: s.title,
            viewerCount: s.viewer_count,
            gameId: s.game_id,
            gameName: s.game_name,
            language: s.language || 'en',
            thumbnailUrl: (s.thumbnail_url || '').replace('{width}', '440').replace('{height}', '248'),
            isLive: true
          }));
        }
      }
    } catch (e) {}

    // 2. Try Twitch Public GQL (reliably fetches up to 100 live streams for any game id)
    try {
      const query = `query {
        game(id: "${gid}") {
          id
          name
          streams(first: ${fetchLimit}) {
            edges {
              node {
                id
                title
                viewersCount
                previewImageURL(width: 440, height: 248)
                broadcaster {
                  id
                  login
                  displayName
                  profileImageURL(width: 70)
                }
              }
            }
          }
        }
      }`;
      const res = await fetch('https://gql.twitch.tv/gql', {
        method: 'POST',
        headers: {
          'Client-ID': 'kimne78kx3ncx6brgo4mv6wki5h1ko',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ query })
      });
      if (res.ok) {
        const json = await res.json();
        const streamEdges = json && json.data && json.data.game && json.data.game.streams && json.data.game.streams.edges;
        if (Array.isArray(streamEdges) && streamEdges.length > 0) {
          const gameName = (json.data.game && json.data.game.name) || 'Twitch Live';
          return streamEdges.map((e) => {
            const st = e.node || {};
            const b = st.broadcaster || {};
            const titleLow = (st.title || '').toLowerCase();
            let lang = 'en';
            if (/[äöüß]|deutsch|\bger\b|\bde\b/i.test(titleLow) || (b.login && ['papaplatte', 'letshugotv', 'eliasn97', 'filow', 'bastighg', 'montanablack88', 'zarbex', 'nooreax', 'fabo', 'gronkh', 'rewinside', 'trymacs'].includes(b.login.toLowerCase()))) {
              lang = 'de';
            } else if (/\besp\b|español|\bes\b/i.test(titleLow)) {
              lang = 'es';
            } else if (/\bfr\b|français|\bfr\b/i.test(titleLow)) {
              lang = 'fr';
            }
            return {
              id: st.id || `stream_${b.login}`,
              login: b.login || '',
              displayName: b.displayName || b.login || 'Streamer',
              title: st.title || '',
              viewerCount: Number(st.viewersCount || 0),
              gameId: gid,
              gameName,
              language: lang,
              thumbnailUrl: st.previewImageURL || `https://static-cdn.jtvnw.net/previews-ttv/live_user_${b.login}-440x248.jpg`,
              avatarUrl: b.profileImageURL || '',
              isLive: true
            };
          });
        }
      }
    } catch (e) {}

    // 3. Fallback: Curated streams
    const popular = [
      { login: 'montanablack88', displayName: 'MontanaBlack88', title: 'FITNACRAFT Tag 2 · FITNA PUR !LTD !vip !prepmymeal', viewerCount: 19126, language: 'de' },
      { login: 'zarbex', displayName: 'zarbex', title: 'MR. GEIL STREAMT · FITNACRAFT TAG 2', viewerCount: 19422, language: 'de' },
      { login: 'nooreax', displayName: 'nooreax', title: 'FITNACRAFT TAG 2 · GRIND MIT DER COMMUNITY', viewerCount: 15107, language: 'de' },
      { login: 'papaplatte', displayName: 'Papaplatte', title: 'EDELTALK STREAM & REACTS', viewerCount: 11591, language: 'de' },
      { login: 'bastighg', displayName: 'BastiGHG', title: 'Minecraft Hardcore Challenge mit Community', viewerCount: 8900, language: 'de' },
      { login: 'letshugotv', displayName: 'LetsHugoTV', title: 'FITNACRAFT TAG 2', viewerCount: 7528, language: 'de' },
      { login: 'filow', displayName: 'Filow', title: 'FITNA CRAFT TAG 2', viewerCount: 1200, language: 'de' },
      { login: 'fabo', displayName: 'Fabo', title: 'Minecraft Community Grind', viewerCount: 1162, language: 'de' },
      { login: 'lusorkoeffizient', displayName: 'LusorKoeffizient', title: 'Minecraft Survival Action', viewerCount: 1211, language: 'de' },
      { login: 'gronkhtv', displayName: 'GronkhTV', title: 'the whispered WORLD', viewerCount: 1210, language: 'de' },
      { login: 'kedos', displayName: 'Kedos', title: 'Minecraft Server Battles', viewerCount: 680, language: 'de' },
      { login: 'eliasn97', displayName: 'Eliasn97', title: 'CHILLIGER STREAM MIT DEN BOYS', viewerCount: 18683, language: 'de' },
      { login: 'crew_sun79', displayName: 'crew_sun79', title: 'Twitch Community Stream & Games', viewerCount: 42, language: 'de' }
    ];
    return popular.map((p, idx) => ({
      id: `stream_${idx}`,
      login: p.login,
      displayName: p.displayName,
      title: p.title,
      viewerCount: p.viewerCount,
      gameId: gid || '27471',
      gameName: 'Twitch Live',
      language: p.language,
      thumbnailUrl: `https://static-cdn.jtvnw.net/previews-ttv/live_user_${p.login}-440x248.jpg`,
      isLive: true
    }));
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

    // Fallback via Twitch GQL (prüft Live-Status NUR für den eigenen Broadcaster-Kanal)
    const settings = settingsManager.get();
    const ownLogin = extractChannelName((this.authInfo && this.authInfo.login) || settings.authUsername || settings.broadcasterLogin || '');
    if (!ownLogin) return null;
    const gqlMap = await this.fetchGqlUsers([ownLogin]);
    const u = gqlMap.get(ownLogin.toLowerCase());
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

    // 1. If logged in with Twitch token & hasFollowsScope (and not a web-only GQL token), fetch official followed channels from Helix
    const isWebClientToken = Boolean(this.authInfo && this.authInfo.clientId === 'kimne78kx3ncx6brgo4mv6wki5h1ko');
    if (this.isAuthenticated && this.authInfo && this.authInfo.userId && !isWebClientToken && this.hasFollowsScope !== false) {
      try {
        const { headers } = await this.getHelixHeaders();
        let cursor = '';
        let pages = 0;
        do {
          const url = `https://api.twitch.tv/helix/channels/followed?user_id=${encodeURIComponent(this.authInfo.userId)}&first=100${cursor ? `&after=${encodeURIComponent(cursor)}` : ''}`;
          const res = await fetch(url, { headers });
          if (!res.ok) {
            if (res.status === 401 || res.status === 403) {
              this.hasFollowsScope = false;
            }
            break;
          }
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
        } while (cursor && pages < 10); // Bis zu 1.000 gefolgte Kanäle laden
        if (channels.length > 0) {
          this.hasFollowsScope = true;
        }
      } catch (err) {
        console.warn('[Twitch] Gefolgte Kanäle via Helix abrufen fehlgeschlagen:', err.message);
      }
    }

    // 1b. If no channels yet, fetch followed streams directly via Twitch GQL (using webview session auth token)
    if (channels.length === 0) {
      const candidateTokens = Array.from(new Set([
        this.sessionToken,
        cleanOAuthToken(settings.authSessionToken),
        cleanOAuthToken(settings.authOAuthToken),
        this.authInfo && this.authInfo.token
      ].filter((t) => t && t !== 'manual_user')));

      for (const tok of candidateTokens) {
        try {
          const gqlFollowed = await this.fetchGqlFollowed(tok);
          if (Array.isArray(gqlFollowed) && gqlFollowed.length > 0) {
            gqlFollowed.forEach((gf) => {
              gf.isFavorite = favorites.includes(gf.login.toLowerCase());
              channels.push(gf);
            });
            this.hasFollowsScope = true;
            break;
          }
        } catch (gqlErr) {
          console.warn('[Twitch] fetchGqlFollowed warning:', gqlErr.message);
        }
      }
      if (isWebClientToken) {
        this.hasFollowsScope = true;
      }
    }

    // 2. If no channels from Helix (guest mode, unauthenticated or missing scope), populate with favorites + rich streamers list
    if (channels.length === 0) {
      const defaultList = [
        'fabo',
        'montanablack88',
        'zarbex',
        'nooreax',
        'papaplatte',
        'letshugotv',
        'ziegenmenners',
        'lusorkoeffizient',
        'gronkhtv',
        'kedos',
        'thommyfromwa',
        'getonmylvltv',
        'dreamidragon',
        'doluuxx',
        'crew_sun79',
        'realgodwalk',
        'eliasn97',
        'filow',
        'bastighg',
        'trymacs',
        'rewinside',
        'gronkh',
        'amar',
        'rezo',
        'stegi',
        'rohat',
        'knossi',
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
        'theprimeagen',
        'ohnepixel',
        'revedtv',
        'anichu',
        'dhalucard',
        'honeypuu',
        'mahluna',
        'scurrows',
        'tanzverbot',
        'kamo',
        'vveb',
        'chefstrobel',
        'handiofiblut',
        'maxim',
        'kuchenfein',
        'ungespielt'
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

  async getChannelStatus(channelName) {
    const clean = extractChannelName(channelName);
    if (!clean) return null;
    try {
      const gqlMap = await this.fetchGqlUsers([clean]);
      const u = gqlMap.get(clean.toLowerCase());
      if (u) {
        return {
          login: u.login,
          displayName: u.displayName || u.login,
          avatarUrl: u.avatarUrl || '',
          isLive: Boolean(u.isLive),
          viewerCount: u.viewerCount || 0,
          gameName: u.gameName || 'Just Chatting',
          title: u.title || `Live-Übertragung von ${u.displayName || clean}`,
          isPartner: Boolean(u.isPartner),
          isAffiliate: Boolean(u.isAffiliate)
        };
      }
    } catch (e) {}

    return {
      login: clean,
      displayName: clean,
      avatarUrl: '',
      isLive: false,
      viewerCount: 0,
      gameName: 'Gaming',
      title: `${clean} auf Twitch`,
      isPartner: false,
      isAffiliate: false
    };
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
