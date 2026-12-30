// ==========================================================================
// STREAMPULSE STUDIO - GLOBAL TOPBAR MUSIC & MP3 PLAYER BAR
// Controls YouTube Music (persistent background webview!), YouTube, Spotify
// AND local MP3/WAV/OGG/FLAC playlists right above Stream & Chat!
// ==========================================================================
(() => {
  const $ = (id) => document.getElementById(id);

  function fmtTime(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${r < 10 ? '0' : ''}${r}`;
  }

  function cleanFilename(name) {
    return String(name || 'Unbekannter Track')
      .replace(/\.(mp3|wav|ogg|flac|m4a|aac|opus|webm)$/i, '')
      .replace(/[_]+/g, ' ')
      .trim();
  }

  const state = {
    mode: 'auto', // 'auto' | 'ytmusic' | 'webview' | 'mp3'
    activeSource: 'ytmusic', // 'ytmusic' | 'youtube' | 'spotify' | 'mp3' | 'web'
    playing: false,
    title: '',
    artist: '',
    artwork: '',
    currentTime: 0,
    duration: 0,
    volume: 85, // 0..200 (%) — 100% SEPARATE Studio Boost Amp!
    muted: false,
    seeking: false,
    collapsed: false,
    // Local MP3 Playlist
    mp3Queue: [], // [{ name, url }]
    mp3Index: -1
  };

  let localAudio = null;
  let mp3AmpCtx = null;
  let mp3AmpGain = null;

  function applyLocalMp3Gain() {
    const eff = state.muted ? 0 : Math.max(0, Math.min(2.0, (Number(state.volume) || 0) / 100));
    if (mp3AmpCtx && mp3AmpGain) {
      try {
        if (mp3AmpCtx.state === 'suspended') mp3AmpCtx.resume().catch(() => {});
        mp3AmpGain.gain.setTargetAtTime(eff, mp3AmpCtx.currentTime, 0.015);
      } catch (_) {
        mp3AmpGain.gain.value = eff;
      }
    } else if (localAudio) {
      localAudio.volume = Math.max(0, Math.min(1, eff));
      localAudio.muted = Boolean(state.muted);
    }
  }

  function persistVolumeState() {
    try {
      localStorage.setItem('sp_music_bar_vol', String(state.volume));
      localStorage.setItem('sp_music_bar_muted', state.muted ? '1' : '0');
    } catch (_) {}
  }

  function ensureLocalAudio() {
    if (!localAudio) {
      localAudio = new Audio();
      localAudio.preload = 'metadata';
      localAudio.volume = 1;
      localAudio.muted = false;
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          mp3AmpCtx = new AudioCtx();
          const src = mp3AmpCtx.createMediaElementSource(localAudio);
          mp3AmpGain = mp3AmpCtx.createGain();
          const limiter = mp3AmpCtx.createDynamicsCompressor();
          limiter.threshold.value = -1.0;
          limiter.knee.value = 3;
          limiter.ratio.value = 16;
          limiter.attack.value = 0.002;
          limiter.release.value = 0.06;
          src.connect(mp3AmpGain);
          mp3AmpGain.connect(limiter);
          limiter.connect(mp3AmpCtx.destination);
        }
      } catch (_) {
        mp3AmpCtx = null;
        mp3AmpGain = null;
      }
      applyLocalMp3Gain();
      localAudio.addEventListener('ended', () => {
        if (state.mp3Queue.length > 0) {
          playMp3At((state.mp3Index + 1) % state.mp3Queue.length);
        }
      });
      localAudio.addEventListener('play', () => {
        state.mode = 'mp3';
        state.activeSource = 'mp3';
        applyLocalMp3Gain();
        // Pause background webview music cleanly when local MP3 starts
        sendWebviewMediaControl(getTargetWebviewFor('ytmusic'), 'pause');
        renderBar();
      });
      localAudio.addEventListener('pause', () => renderBar());
      localAudio.addEventListener('timeupdate', () => {
        if (state.mode === 'mp3' && !state.seeking) {
          state.currentTime = localAudio.currentTime || 0;
          state.duration = Number.isFinite(localAudio.duration) ? localAudio.duration : 0;
          renderProgressOnly();
        }
      });
      localAudio.addEventListener('loadedmetadata', () => {
        if (state.mode === 'mp3') {
          state.duration = Number.isFinite(localAudio.duration) ? localAudio.duration : 0;
          renderBar();
        }
      });
    }
    return localAudio;
  }

  function playMp3At(idx) {
    if (!state.mp3Queue.length) return;
    const safeIdx = ((idx % state.mp3Queue.length) + state.mp3Queue.length) % state.mp3Queue.length;
    state.mp3Index = safeIdx;
    state.mode = 'mp3';
    state.activeSource = 'mp3';
    const track = state.mp3Queue[safeIdx];
    const audio = ensureLocalAudio();
    audio.src = track.url;
    applyLocalMp3Gain();
    audio.play().catch(() => {});
    state.title = track.name;
    state.artist = `Lokale MP3 · Track ${safeIdx + 1}/${state.mp3Queue.length}`;
    state.artwork = '';
    state.playing = true;
    renderBar();
  }

  function getTargetWebviewFor(sourceHint = '') {
    const musicWv = typeof window.getAppsMusicWebview === 'function' ? window.getAppsMusicWebview() : null;
    const primaryWv = typeof window.getAppsPrimaryWebview === 'function' ? window.getAppsPrimaryWebview() : null;
    if (sourceHint === 'ytmusic') return musicWv;
    if (sourceHint === 'youtube' || sourceHint === 'spotify' || sourceHint === 'web') return primaryWv;
    return musicWv || primaryWv;
  }

  async function queryWebviewState(wv) {
    if (!wv || typeof wv.executeJavaScript !== 'function') return null;
    try {
      return await wv.executeJavaScript(
        'typeof window.__spMediaGetState === "function" ? window.__spMediaGetState() : null',
        false
      );
    } catch (_) {
      return null;
    }
  }

  async function sendWebviewMediaControl(wv, action, value) {
    if (!wv || typeof wv.executeJavaScript !== 'function') return false;
    try {
      const res = await wv.executeJavaScript(
        `typeof window.__spMediaControl === "function" ? window.__spMediaControl(${JSON.stringify(action)}, ${JSON.stringify(value)}) : null`,
        false
      );
      return Boolean(res && res.ok);
    } catch (_) {
      return false;
    }
  }

  function renderProgressOnly() {
    const seek = $('spMusicSeekSlider');
    const timeEl = $('spMusicTimeLabel');
    const dur = Math.max(0, Number(state.duration) || 0);
    const cur = Math.max(0, Math.min(dur || 0, Number(state.currentTime) || 0));
    if (seek && !state.seeking) {
      seek.max = String(dur > 0 ? Math.floor(dur) : 100);
      seek.value = String(dur > 0 ? Math.floor(cur) : 0);
      const pct = dur > 0 ? Math.min(100, (cur / dur) * 100) : 0;
      seek.style.setProperty('--seek-pct', `${pct.toFixed(1)}%`);
    }
    if (timeEl) {
      timeEl.textContent = dur > 0 ? `${fmtTime(cur)} / ${fmtTime(dur)}` : '0:00 / 0:00';
    }
  }

  function renderBar() {
    const bar = $('spMusicBar');
    if (!bar) return;
    bar.classList.toggle('is-playing', Boolean(state.playing));
    bar.classList.toggle('is-collapsed', Boolean(state.collapsed));

    const restoreBtn = $('topbarMusicRestoreBtn');
    if (restoreBtn) {
      restoreBtn.style.display = state.collapsed ? 'inline-flex' : 'none';
      restoreBtn.classList.toggle('is-playing', Boolean(state.playing));
    }

    const srcBadge = $('spMusicSourceBadge');
    if (srcBadge) {
      const labels = {
        ytmusic: '🎧 YT Music',
        youtube: '📺 YouTube',
        spotify: '🎵 Spotify',
        mp3: '💿 MP3',
        web: '🔊 Web-Audio'
      };
      srcBadge.textContent = labels[state.activeSource] || '🎧 YT Music';
      srcBadge.dataset.source = state.activeSource;
    }

    const art = $('spMusicArt');
    if (art) {
      if (state.artwork) {
        art.innerHTML = `<img src="${state.artwork.replace(/"/g, '&quot;')}" alt="" class="sp-music-art-img">`;
      } else {
        art.innerHTML = state.playing
          ? '<span class="sp-music-eq" aria-hidden="true"><i></i><i></i><i></i></span>'
          : '<span class="sp-music-art-icon">🎵</span>';
      }
    }

    const titleEl = $('spMusicTitle');
    const artistEl = $('spMusicArtist');
    if (titleEl) {
      titleEl.textContent = state.title || 'YouTube Music & MP3-Player bereit';
      titleEl.title = state.title || 'Klicke „YT Music“ oder „MP3“, um Musik zu starten';
    }
    if (artistEl) {
      artistEl.textContent = state.artist || 'Klicke „YT Music“ oder lade eigene MP3s';
    }

    const playBtn = $('spMusicPlayBtn');
    if (playBtn) {
      playBtn.textContent = state.playing ? '⏸' : '▶';
      playBtn.title = state.playing ? 'Pause' : 'Abspielen';
      playBtn.classList.toggle('is-playing', Boolean(state.playing));
    }

    const muteBtn = $('spMusicMuteBtn');
    if (muteBtn) {
      muteBtn.textContent = (state.muted || state.volume === 0) ? '🔇' : (state.volume < 45 ? '🔉' : '🔊');
      muteBtn.classList.toggle('is-muted', Boolean(state.muted || state.volume === 0));
    }

    const isBoost = !state.muted && state.volume > 100;
    bar.classList.toggle('is-boost', isBoost);

    const volSlider = $('spMusicVolSlider');
    const volVal = $('spMusicVolVal');
    if (volSlider && document.activeElement !== volSlider) {
      volSlider.value = String(state.volume);
    }
    if (volSlider) {
      const pct = Math.max(0, Math.min(100, (state.volume / 200) * 100));
      volSlider.style.setProperty('--vol-pct', `${pct.toFixed(1)}%`);
      volSlider.classList.toggle('is-boost', isBoost);
    }
    if (volVal) {
      volVal.textContent = state.muted ? '0%' : (isBoost ? `${state.volume}%⚡` : `${state.volume}%`);
      volVal.classList.toggle('is-boost', isBoost);
    }

    const switchBtn = $('spMusicSwitchModeBtn');
    if (switchBtn) {
      const hasMp3 = state.mp3Queue.length > 0;
      switchBtn.style.display = hasMp3 ? 'inline-flex' : 'none';
      switchBtn.textContent = state.mode === 'mp3' ? '🎧 Zu YT Music' : `💿 MP3 (${state.mp3Queue.length})`;
    }

    renderProgressOnly();
  }

  async function pollMediaSources() {
    if (document.body.classList.contains('lite-mode')) return;

    // If local MP3 is actively playing, keep its live state (NEVER overwrite user's topbar volume!)
    if (state.mode === 'mp3' && localAudio && state.mp3Queue.length > 0) {
      state.playing = Boolean(!localAudio.paused && !localAudio.ended);
      state.currentTime = localAudio.currentTime || 0;
      state.duration = Number.isFinite(localAudio.duration) ? localAudio.duration : 0;
      renderBar();
      if (state.playing) return;
    }

    const musicWv = typeof window.getAppsMusicWebview === 'function' ? window.getAppsMusicWebview() : null;
    const primaryWv = typeof window.getAppsPrimaryWebview === 'function' ? window.getAppsPrimaryWebview() : null;

    const [ytmState, primState] = await Promise.all([
      queryWebviewState(musicWv),
      queryWebviewState(primaryWv)
    ]);

    // Pick whichever webview is currently playing (priority: playing YT Music -> playing Primary -> loaded YT Music -> loaded Primary)
    let chosen = null;
    let chosenWv = null;
    if (ytmState && ytmState.playing) { chosen = ytmState; chosenWv = musicWv; }
    else if (primState && primState.playing && primState.source !== 'ometv') { chosen = primState; chosenWv = primaryWv; }
    else if (state.mode !== 'mp3') {
      if (ytmState && ytmState.hasMedia) { chosen = ytmState; chosenWv = musicWv; }
      else if (primState && primState.hasMedia && primState.source !== 'ometv') { chosen = primState; chosenWv = primaryWv; }
    }

    if (chosen) {
      state.mode = chosen.source === 'ytmusic' ? 'ytmusic' : 'webview';
      state.activeSource = chosen.source || 'ytmusic';
      state.playing = Boolean(chosen.playing);
      state.title = chosen.title || '';
      state.artist = chosen.artist || '';
      state.artwork = chosen.artwork || '';
      state.currentTime = Number(chosen.currentTime) || 0;
      state.duration = Number(chosen.duration) || 0;
      // CRITICAL: Topbar volume & mute are 100% SEPARATE & persisted — NEVER overwrite them from the web app!
      // Instead, push OUR topbar volume/mute DOWN into the webview's separate 0-200% WebAudio Boost Amp!
      if (chosenWv && (chosen.studioVolume !== state.volume || Boolean(chosen.studioMuted) !== Boolean(state.muted) || (chosen.playing && !chosen.ampAttached))) {
        sendWebviewMediaControl(chosenWv, 'syncAmp', { volume: state.volume, muted: state.muted });
      }
      renderBar();
    }
  }

  async function handleControl(action, value) {
    if (state.mode === 'mp3' && state.mp3Queue.length > 0) {
      const audio = ensureLocalAudio();
      if (action === 'toggle') {
        if (audio.paused) {
          if (!audio.src) playMp3At(state.mp3Index >= 0 ? state.mp3Index : 0);
          else audio.play().catch(() => {});
        } else {
          audio.pause();
        }
      } else if (action === 'next') {
        playMp3At(state.mp3Index + 1);
      } else if (action === 'prev') {
        if (audio.currentTime > 4) audio.currentTime = 0;
        else playMp3At(state.mp3Index - 1);
      } else if (action === 'volume') {
        state.volume = Math.max(0, Math.min(200, Math.round(Number(value) || 0)));
        if (state.volume > 0 && state.muted) state.muted = false;
        applyLocalMp3Gain();
        persistVolumeState();
      } else if (action === 'mute') {
        state.muted = !state.muted;
        applyLocalMp3Gain();
        persistVolumeState();
      } else if (action === 'seek') {
        const sec = Number(value);
        if (Number.isFinite(sec) && Number.isFinite(audio.duration) && audio.duration > 0) {
          audio.currentTime = Math.max(0, Math.min(audio.duration, sec));
          state.currentTime = audio.currentTime;
        }
      }
      renderBar();
      return;
    }

    const wv = getTargetWebviewFor(state.activeSource);
    if (action === 'volume') {
      state.volume = Math.max(0, Math.min(200, Math.round(Number(value) || 0)));
      if (state.volume > 0) state.muted = false;
      persistVolumeState();
      renderBar();
      if (wv) await sendWebviewMediaControl(wv, 'volume', state.volume);
      return;
    }
    if (action === 'mute') {
      state.muted = !state.muted;
      persistVolumeState();
      renderBar();
      if (wv) await sendWebviewMediaControl(wv, 'mute', state.muted);
      return;
    }
    if (!wv) {
      if (action === 'toggle' || action === 'play') {
        if (typeof window.openYouTubeMusicInStudio === 'function') {
          window.openYouTubeMusicInStudio();
          if (typeof window.showToast === 'function') {
            window.showToast('🎧 YouTube Music wird geöffnet — starte einen Song & steuere ihn danach jederzeit hier oben!', '#00f5d4');
          }
        }
      }
      return;
    }

    if (action === 'seek') {
      state.currentTime = Number(value) || 0;
    }

    await sendWebviewMediaControl(wv, action, value);
    setTimeout(pollMediaSources, 140);
    renderBar();
  }

  function setCollapsed(next) {
    state.collapsed = Boolean(next);
    try { localStorage.setItem('sp_music_bar_collapsed', state.collapsed ? '1' : '0'); } catch (_) {}
    renderBar();
  }

  function initMusicPlayerBar() {
    if (window.__spMusicBarWired) return;
    window.__spMusicBarWired = true;

    try {
      const rawVol = localStorage.getItem('sp_music_bar_vol');
      if (rawVol !== null && rawVol !== '') {
        const savedVol = Number(rawVol);
        if (Number.isFinite(savedVol) && savedVol >= 0 && savedVol <= 200) state.volume = Math.round(savedVol);
      }
      state.muted = localStorage.getItem('sp_music_bar_muted') === '1';
      state.collapsed = localStorage.getItem('sp_music_bar_collapsed') === '1';
    } catch (_) {}

    // Wire Transport & Volume controls
    $('spMusicPlayBtn')?.addEventListener('click', () => handleControl('toggle'));
    $('spMusicPrevBtn')?.addEventListener('click', () => handleControl('prev'));
    $('spMusicNextBtn')?.addEventListener('click', () => handleControl('next'));
    $('spMusicMuteBtn')?.addEventListener('click', () => handleControl('mute'));

    $('spMusicVolSlider')?.addEventListener('input', (e) => {
      handleControl('volume', Number(e.target.value));
    });
    $('spMusicVolVal')?.addEventListener('dblclick', () => {
      handleControl('volume', 100);
    });

    const seek = $('spMusicSeekSlider');
    if (seek) {
      seek.addEventListener('pointerdown', () => { state.seeking = true; });
      seek.addEventListener('input', (e) => {
        state.currentTime = Number(e.target.value) || 0;
        renderProgressOnly();
      });
      const commitSeek = () => {
        state.seeking = false;
        handleControl('seek', Number(seek.value) || 0);
      };
      seek.addEventListener('change', commitSeek);
      seek.addEventListener('pointerup', commitSeek);
    }

    // Quick-Open YouTube Music in Apps Hub
    const openYtm = () => {
      if (typeof window.openYouTubeMusicInStudio === 'function') window.openYouTubeMusicInStudio();
    };
    $('spMusicOpenYtBtn')?.addEventListener('click', openYtm);
    $('spMusicSourceBadge')?.addEventListener('click', openYtm);
    $('spMusicTrackInfo')?.addEventListener('click', () => {
      if (state.mode !== 'mp3') openYtm();
    });

    // Local MP3 / WAV / OGG / FLAC Loader
    $('spMusicLoadMp3Btn')?.addEventListener('click', () => {
      $('spMusicMp3Input')?.click();
    });
    $('spMusicMp3Input')?.addEventListener('change', (e) => {
      const files = Array.from(e.target.files || []).filter((f) => f && f.size > 0);
      if (!files.length) return;
      // Release old object URLs cleanly
      state.mp3Queue.forEach((item) => { try { URL.revokeObjectURL(item.url); } catch (_) {} });
      state.mp3Queue = files.map((f) => ({
        name: cleanFilename(f.name),
        url: URL.createObjectURL(f)
      }));
      playMp3At(0);
      if (typeof window.showToast === 'function') {
        window.showToast(`💿 ${files.length} MP3-Track${files.length > 1 ? 's' : ''} geladen & gestartet!`, '#00f5d4');
      }
      e.target.value = '';
    });

    // Toggle between local MP3 playlist and YouTube Music
    $('spMusicSwitchModeBtn')?.addEventListener('click', () => {
      if (state.mode === 'mp3') {
        if (localAudio) localAudio.pause();
        state.mode = 'ytmusic';
        state.activeSource = 'ytmusic';
        pollMediaSources();
      } else if (state.mp3Queue.length > 0) {
        playMp3At(state.mp3Index >= 0 ? state.mp3Index : 0);
      }
      renderBar();
    });

    // Collapse / Restore toggle
    $('spMusicCollapseBtn')?.addEventListener('click', () => setCollapsed(true));
    $('topbarMusicRestoreBtn')?.addEventListener('click', () => setCollapsed(false));

    // Expose public control API for hotkeys / tests / macros
    window.streamPulseMusicBar = {
      getState: () => ({ ...state, mp3Count: state.mp3Queue.length }),
      control: handleControl,
      setCollapsed,
      poll: pollMediaSources,
      loadMp3Tracks: (tracks) => {
        if (!Array.isArray(tracks) || !tracks.length) return;
        state.mp3Queue = tracks.map((t) => ({ name: cleanFilename(t.name || 'Track'), url: t.url || '' }));
        state.mp3Index = 0;
        state.mode = 'mp3';
        state.activeSource = 'mp3';
        state.title = state.mp3Queue[0].name;
        state.artist = `Lokale MP3 · Track 1/${state.mp3Queue.length}`;
        renderBar();
      }
    };

    renderBar();
    setInterval(pollMediaSources, 700);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initMusicPlayerBar);
  } else {
    setTimeout(initMusicPlayerBar, 140);
  }
})();
