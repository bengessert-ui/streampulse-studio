// ==========================================================================
// STREAMPULSE STUDIO - PRO SOUNDBOARD UPLOADER, WAVEFORM TRIMMER & YOUTUBE DECK
// ==========================================================================
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => (typeof window.escapeHtml === 'function' ? window.escapeHtml(s) : String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));

  const fmtTime = (sec) => {
    const s = Math.max(0, Number(sec) || 0);
    const m = Math.floor(s / 60);
    const r = (s % 60).toFixed(2).padStart(5, '0');
    return `${m}:${r}`;
  };

  // --- STATE FOR CUSTOM SOUND STUDIO MODAL ---
  let modalMode = 'upload'; // 'upload' | 'record' | 'url'
  let editingSoundId = null;
  let pendingFile = null;
  let pendingBatchFiles = [];
  let pendingBlobUrl = '';
  let pendingDuration = 0;
  let pendingWaveformPeaks = null;
  let pendingUploadedSrc = '';
  let pendingUploadedFileName = '';
  let pendingYoutubeInfo = null;
  let previewAudio = null;
  let previewLoopEnabled = false;
  let previewPlayheadSec = 0;
  let previewAnimFrame = null;
  let previewTrimTimer = null;
  let waveZoom = 1;
  let waveViewStart = 0;
  let waveDragMode = null; // 'start' | 'end' | 'move' | 'seek'
  let waveDragOffsetSec = 0;
  let waveDragSpanSec = 0;
  let ytWaveformAbort = null;
  let mediaRecorder = null;
  let recordChunks = [];
  let recordTimer = null;
  let recordStartTs = 0;

  // --- STATE FOR YOUTUBE LIVE DECK ---
  let ytDeckController = null;
  let ytDeckCurrentVideo = null;
  let ytDeckIsPaused = false;
  let ytDeckIsDiscord = true;
  let ytDeckDuration = 0;
  let ytDeckCurrentTime = 0;
  let ytDeckClipStart = 0;
  let ytDeckClipEnd = 0;
  let ytSearchDebounce = null;

  function toast(msg, color = '#9146ff') {
    if (typeof window.showToast === 'function') window.showToast(msg, color);
  }

  function fileToBase64(fileOrBlob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Datei konnte nicht gelesen werden.'));
      reader.readAsDataURL(fileOrBlob);
    });
  }

  async function decodeWaveform(arrayBuffer) {
    try {
      const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      const ctx = Ctx ? new Ctx(1, 1, 22050) : new (window.AudioContext || window.webkitAudioContext)();
      const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
      const ch = decoded.getChannelData(0);
      const bars = 240;
      const step = Math.max(1, Math.floor(ch.length / bars));
      const peaks = [];
      for (let i = 0; i < bars; i++) {
        let max = 0;
        const start = i * step;
        const end = Math.min(ch.length, start + step);
        for (let j = start; j < end; j++) {
          const v = Math.abs(ch[j]);
          if (v > max) max = v;
        }
        peaks.push(max);
      }
      return { duration: decoded.duration || 0, peaks };
    } catch (_) {
      return { duration: 0, peaks: null };
    }
  }

  function getWaveViewBounds() {
    const dur = Math.max(0.1, pendingDuration || 1);
    const visibleDur = Math.max(0.25, dur / Math.max(1, waveZoom));
    const maxStart = Math.max(0, dur - visibleDur);
    const vStart = Math.max(0, Math.min(maxStart, waveViewStart));
    return { dur, vStart, vEnd: Math.min(dur, vStart + visibleDur), visibleDur, maxStart };
  }

  function getTrimRange() {
    const dur = Math.max(0.1, pendingDuration || 1);
    const s = Math.max(0, Math.min(dur - 0.05, Number($('sbTrimStartSlider')?.value || 0)));
    const rawE = Number($('sbTrimEndSlider')?.value || dur);
    const e = Math.max(s + 0.05, Math.min(dur, rawE > s ? rawE : dur));
    return { s, e, dur };
  }

  function setTrimRange(nextStart, nextEnd) {
    const dur = Math.max(0.1, pendingDuration || 1);
    const minSpan = Math.min(0.05, dur);
    let s = Math.max(0, Math.min(dur - minSpan, Number(nextStart) || 0));
    let e = Math.max(s + minSpan, Math.min(dur, Number(nextEnd) || dur));
    s = Number(s.toFixed(2));
    e = Number(e.toFixed(2));
    if ($('sbTrimStartSlider')) $('sbTrimStartSlider').value = String(s);
    if ($('sbTrimEndSlider')) $('sbTrimEndSlider').value = String(e);
    syncTrimLabels();
  }

  function setWaveZoom(mode) {
    const dur = Math.max(0.1, pendingDuration || 1);
    const { s, e } = getTrimRange();
    if (mode === 'fit') {
      const span = Math.max(0.5, (e - s) * 1.45);
      waveZoom = Math.max(1, Math.min(16, dur / span));
      const mid = (s + e) / 2;
      waveViewStart = Math.max(0, mid - (dur / waveZoom) / 2);
    } else {
      const z = Math.max(1, Math.min(16, Number(mode) || 1));
      const prevMid = (s + e) / 2;
      waveZoom = z;
      waveViewStart = z <= 1 ? 0 : Math.max(0, prevMid - (dur / z) / 2);
    }
    document.querySelectorAll('#sbWaveZoomGroup .sb-wave-zoom-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.waveZoom === String(mode));
    });
    const panWrap = $('sbWavePanWrap');
    const panSlider = $('sbWavePanSlider');
    const { vStart, maxStart } = getWaveViewBounds();
    waveViewStart = vStart;
    if (panWrap && panSlider) {
      panWrap.style.display = waveZoom > 1.05 && maxStart > 0.05 ? 'flex' : 'none';
      panSlider.max = String(maxStart.toFixed(2));
      panSlider.value = String(vStart.toFixed(2));
    }
    drawWaveform();
  }

  function autoTrimSilence() {
    if (!pendingWaveformPeaks || !pendingWaveformPeaks.length || pendingDuration <= 0.2) {
      toast('ℹ️ Stille-Erkennung wartet auf die geladene Wellenform.', '#94a3b8');
      return;
    }
    const maxPeak = Math.max(...pendingWaveformPeaks, 0.001);
    const thresh = maxPeak * 0.055;
    let firstIdx = 0;
    let lastIdx = pendingWaveformPeaks.length - 1;
    while (firstIdx < lastIdx && pendingWaveformPeaks[firstIdx] < thresh) firstIdx++;
    while (lastIdx > firstIdx && pendingWaveformPeaks[lastIdx] < thresh) lastIdx--;
    const pad = 0.03;
    const s = Math.max(0, (firstIdx / pendingWaveformPeaks.length) * pendingDuration - pad);
    const e = Math.min(pendingDuration, ((lastIdx + 1) / pendingWaveformPeaks.length) * pendingDuration + pad);
    if (e - s >= 0.08) {
      setTrimRange(s, e);
      toast(`⚡ Stille entfernt: ${fmtTime(s)} → ${fmtTime(e)}`, '#00f5d4');
    } else {
      toast('ℹ️ Keine Stille zum Entfernen gefunden.', '#94a3b8');
    }
  }

  async function decodeYoutubeWaveform(videoId, durationSec) {
    if (!videoId || (durationSec && durationSec > 240)) return;
    if (ytWaveformAbort) {
      try { ytWaveformAbort.abort(); } catch (_) {}
    }
    const ctrl = new AbortController();
    ytWaveformAbort = ctrl;
    const statusEl = $('sbWaveDecodeStatus');
    if (statusEl) {
      statusEl.style.display = 'inline';
      statusEl.textContent = 'Lade echte Wellenform…';
    }
    try {
      const resp = await fetch(`/api/soundboard/youtube/stream?v=${encodeURIComponent(videoId)}`, { signal: ctrl.signal });
      if (!resp.ok) throw new Error('Stream nicht abrufbar');
      const buf = await resp.arrayBuffer();
      if (ctrl.signal.aborted || pendingYoutubeInfo?.videoId !== videoId) return;
      const decoded = await decodeWaveform(buf);
      if (decoded.peaks && pendingYoutubeInfo?.videoId === videoId) {
        pendingWaveformPeaks = decoded.peaks;
        if (decoded.duration > 0.2) {
          const { s, e } = getTrimRange();
          updateTrimUI(decoded.duration, s, Math.min(e, decoded.duration));
        } else {
          drawWaveform();
        }
      }
    } catch (_) {
    } finally {
      if (statusEl) statusEl.style.display = 'none';
    }
  }

  function drawWaveform() {
    const canvas = $('sbWaveformCanvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    const rulerH = 18;
    const waveH = h - rulerH;
    ctx.clearRect(0, 0, w, h);

    const peaks = pendingWaveformPeaks;
    const { dur, vStart, vEnd, visibleDur } = getWaveViewBounds();
    const { s: startSec, e: endSec } = getTrimRange();
    const secToX = (sec) => ((sec - vStart) / visibleDur) * w;

    const startX = secToX(startSec);
    const endX = secToX(endSec);

    // Top time ruler background
    ctx.fillStyle = 'rgba(255, 255, 255, 0.03)';
    ctx.fillRect(0, 0, w, rulerH);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.beginPath();
    ctx.moveTo(0, rulerH);
    ctx.lineTo(w, rulerH);
    ctx.stroke();

    // Time ruler ticks
    const targetTicks = 8;
    const rawStep = visibleDur / targetTicks;
    const niceSteps = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60];
    const tickStep = niceSteps.find((st) => st >= rawStep) || 60;
    const firstTick = Math.ceil(vStart / tickStep) * tickStep;
    ctx.fillStyle = 'rgba(161, 161, 170, 0.78)';
    ctx.font = '10px "JetBrains Mono", monospace';
    for (let t = firstTick; t <= vEnd + 0.001; t += tickStep) {
      const tx = secToX(t);
      if (tx < 4 || tx > w - 26) continue;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.fillRect(tx, rulerH - 5, 1, 5);
      ctx.fillStyle = 'rgba(161, 161, 170, 0.85)';
      ctx.fillText(fmtTime(t).replace(/\.00$/, ''), tx + 3, 12);
    }

    // Dimmed outside region
    ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
    if (startX > 0) ctx.fillRect(0, rulerH, Math.min(w, startX), waveH);
    if (endX < w) ctx.fillRect(Math.max(0, endX), rulerH, w - Math.max(0, endX), waveH);

    // Highlighted selected trim window
    const selL = Math.max(0, startX);
    const selR = Math.min(w, endX);
    if (selR > selL) {
      const grad = ctx.createLinearGradient(selL, 0, selR, 0);
      grad.addColorStop(0, 'rgba(145, 70, 255, 0.24)');
      grad.addColorStop(1, 'rgba(0, 245, 212, 0.22)');
      ctx.fillStyle = grad;
      ctx.fillRect(selL, rulerH, selR - selL, waveH);
    }

    // Center hairline
    ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.fillRect(0, rulerH + waveH / 2, w, 1);

    // Draw waveform bars inside current zoom window
    const barCount = 128;
    const barW = w / barCount;
    for (let i = 0; i < barCount; i++) {
      const tMid = vStart + ((i + 0.5) / barCount) * visibleDur;
      let amp = 0.2 + Math.abs(Math.sin(tMid * 3.1)) * 0.45;
      if (peaks && peaks.length) {
        const pIdx = Math.max(0, Math.min(peaks.length - 1, Math.floor((tMid / dur) * peaks.length)));
        amp = Math.max(0.05, peaks[pIdx]);
      }
      const barH = amp * (waveH - 12);
      const x = i * barW + 0.8;
      const y = rulerH + (waveH - barH) / 2;
      const inRange = tMid >= startSec && tMid <= endSec;
      ctx.fillStyle = inRange ? '#22d3ee' : 'rgba(148, 163, 184, 0.30)';
      ctx.fillRect(x, y, Math.max(1.8, barW - 1.6), barH);
    }

    // Live Playhead Line
    if (previewPlayheadSec >= vStart && previewPlayheadSec <= vEnd) {
      const px = secToX(previewPlayheadSec);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(px - 1, rulerH, 2, waveH);
      ctx.beginPath();
      ctx.moveTo(px - 5, rulerH);
      ctx.lineTo(px + 5, rulerH);
      ctx.lineTo(px, rulerH + 6);
      ctx.closePath();
      ctx.fill();
    }

    // Draggable Start Handle (Purple)
    if (startX >= -6 && startX <= w + 6) {
      const sx = Math.max(0, Math.min(w - 3, startX));
      ctx.fillStyle = '#a855f7';
      ctx.fillRect(sx - 1.5, rulerH, 3, waveH);
      ctx.fillRect(sx - 6, rulerH + waveH / 2 - 14, 12, 28);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(sx - 2, rulerH + waveH / 2 - 6, 1.5, 12);
      ctx.fillRect(sx + 1, rulerH + waveH / 2 - 6, 1.5, 12);
    }

    // Draggable End Handle (Cyan)
    if (endX >= -6 && endX <= w + 6) {
      const ex = Math.max(3, Math.min(w, endX));
      ctx.fillStyle = '#00f5d4';
      ctx.fillRect(ex - 1.5, rulerH, 3, waveH);
      ctx.fillRect(ex - 6, rulerH + waveH / 2 - 14, 12, 28);
      ctx.fillStyle = '#090b10';
      ctx.fillRect(ex - 2, rulerH + waveH / 2 - 6, 1.5, 12);
      ctx.fillRect(ex + 1, rulerH + waveH / 2 - 6, 1.5, 12);
    }
  }

  function updateTrimUI(durationSec, initStart = 0, initEnd = 0) {
    pendingDuration = Math.max(0, Number(durationSec) || 0);
    const wrap = $('sbWaveformWrap');
    const sSlider = $('sbTrimStartSlider');
    const eSlider = $('sbTrimEndSlider');
    if (!wrap || !sSlider || !eSlider) return;

    if (pendingDuration > 0.2) {
      wrap.style.display = 'block';
      const maxD = Number(pendingDuration.toFixed(2));
      sSlider.min = '0';
      sSlider.max = String(maxD);
      sSlider.step = '0.05';
      const startVal = Math.min(maxD - 0.05, Math.max(0, Number(initStart) || 0));
      sSlider.value = String(startVal.toFixed(2));

      eSlider.min = '0';
      eSlider.max = String(maxD);
      eSlider.step = '0.05';
      const targetEnd = initEnd > startVal && initEnd <= maxD ? initEnd : maxD;
      eSlider.value = String(targetEnd.toFixed(2));
      previewPlayheadSec = startVal;
      waveZoom = 1;
      waveViewStart = 0;
      if ($('sbWavePanWrap')) $('sbWavePanWrap').style.display = 'none';
      document.querySelectorAll('#sbWaveZoomGroup .sb-wave-zoom-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.waveZoom === '1');
      });
      syncTrimLabels();
    } else {
      wrap.style.display = 'none';
    }
  }

  function syncTrimLabels() {
    const { s, e } = getTrimRange();
    if ($('sbTrimStartVal')) $('sbTrimStartVal').textContent = fmtTime(s);
    if ($('sbTrimEndVal')) $('sbTrimEndVal').textContent = fmtTime(e);
    if ($('sbTrimDurVal')) $('sbTrimDurVal').textContent = `${Math.max(0, e - s).toFixed(2)}s`;
    const sInp = $('sbTrimStartInput');
    const eInp = $('sbTrimEndInput');
    if (sInp && document.activeElement !== sInp) sInp.value = s.toFixed(2);
    if (eInp && document.activeElement !== eInp) eInp.value = e.toFixed(2);
    drawWaveform();
  }

  function stopModalPreview() {
    if (previewAnimFrame) {
      cancelAnimationFrame(previewAnimFrame);
      previewAnimFrame = null;
    }
    if (previewTrimTimer) {
      clearInterval(previewTrimTimer);
      previewTrimTimer = null;
    }
    if (previewAudio) {
      try { previewAudio.pause(); } catch (_) {}
      previewAudio = null;
    }
    const btn = $('sbModalPreviewBtn');
    if (btn) btn.textContent = '▶️ Testen';
    drawWaveform();
  }

  function resetModalState() {
    stopModalPreview();
    if (pendingBlobUrl) {
      try { URL.revokeObjectURL(pendingBlobUrl); } catch (_) {}
      pendingBlobUrl = '';
    }
    editingSoundId = null;
    pendingFile = null;
    pendingBatchFiles = [];
    pendingDuration = 0;
    pendingWaveformPeaks = null;
    pendingUploadedSrc = '';
    pendingUploadedFileName = '';
    pendingYoutubeInfo = null;

    if ($('customSoundModalTitle')) $('customSoundModalTitle').textContent = '✨ Sound-Studio · Eigenen Sound hinzufügen';
    if ($('customSoundNameInput')) $('customSoundNameInput').value = '';
    if ($('customSoundTriggerInput')) $('customSoundTriggerInput').value = '!meinSound';
    if ($('customSoundSrcInput')) $('customSoundSrcInput').value = '';
    if ($('customSoundIconInput')) $('customSoundIconInput').value = '⭐';
    if ($('customSoundColorInput')) $('customSoundColorInput').value = '#9146ff';
    if ($('customSoundVolSlider')) $('customSoundVolSlider').value = '100';
    if ($('customSoundVolVal')) $('customSoundVolVal').textContent = '100%';
    if ($('sbUploadFileInfo')) $('sbUploadFileInfo').style.display = 'none';
    if ($('sbBatchUploadBox')) $('sbBatchUploadBox').style.display = 'none';
    if ($('sbWaveformWrap')) $('sbWaveformWrap').style.display = 'none';
    if ($('sbUrlYoutubePreview')) $('sbUrlYoutubePreview').style.display = 'none';
    if ($('sbUploadFileInput')) $('sbUploadFileInput').value = '';
    if ($('saveCustomSoundBtn')) {
      $('saveCustomSoundBtn').disabled = false;
      $('saveCustomSoundBtn').textContent = '💾 Sound im Soundboard speichern';
    }
    document.querySelectorAll('.sb-color-swatch').forEach((sw) => {
      sw.classList.toggle('active', sw.dataset.color === '#9146ff');
    });
  }

  function switchModalTab(mode) {
    modalMode = mode;
    document.querySelectorAll('.sb-modal-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.sbModalTab === mode);
    });
    if ($('sbModalPaneUpload')) $('sbModalPaneUpload').style.display = mode === 'upload' ? 'block' : 'none';
    if ($('sbModalPaneRecord')) $('sbModalPaneRecord').style.display = mode === 'record' ? 'block' : 'none';
    if ($('sbModalPaneUrl')) $('sbModalPaneUrl').style.display = mode === 'url' ? 'block' : 'none';
  }

  async function handleFilesPicked(fileList) {
    const files = [...(fileList || [])].filter((f) => f && (f.type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|webm|flac|aac|opus)$/i.test(f.name)));
    if (!files.length) {
      toast('⚠️ Bitte gültige Audio-Dateien wählen (.mp3, .wav, .ogg, .m4a, .webm, .flac).', '#f59e0b');
      return;
    }

    if (files.length > 1) {
      pendingBatchFiles = files;
      pendingFile = null;
      if ($('sbWaveformWrap')) $('sbWaveformWrap').style.display = 'none';
      if ($('sbUploadFileInfo')) $('sbUploadFileInfo').style.display = 'none';
      const box = $('sbBatchUploadBox');
      const listEl = $('sbBatchFilesList');
      if (box && listEl) {
        box.style.display = 'block';
        listEl.innerHTML = files.map((f) => `<div class="sb-batch-row"><span>🎵 ${esc(f.name)}</span><span>${(f.size / 1024).toFixed(0)} KB</span></div>`).join('');
      }
      if ($('saveCustomSoundBtn')) $('saveCustomSoundBtn').textContent = `⚡ Alle ${files.length} Sounds jetzt hochladen`;
      return;
    }

    pendingBatchFiles = [];
    if ($('sbBatchUploadBox')) $('sbBatchUploadBox').style.display = 'none';
    const file = files[0];
    if (file.size > 25 * 1024 * 1024) {
      toast('⚠️ Datei ist größer als 25 MB.', '#ef4444');
      return;
    }

    pendingFile = file;
    pendingUploadedSrc = '';
    pendingUploadedFileName = '';
    if (pendingBlobUrl) URL.revokeObjectURL(pendingBlobUrl);
    pendingBlobUrl = URL.createObjectURL(file);

    const baseName = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
    if ($('customSoundNameInput') && !$('customSoundNameInput').value.trim()) {
      $('customSoundNameInput').value = baseName.slice(0, 50);
    }
    const trigClean = baseName.replace(/[^a-z0-9]/gi, '').slice(0, 14).toLowerCase() || 'sound';
    if ($('customSoundTriggerInput')) $('customSoundTriggerInput').value = `!${trigClean}`;

    if ($('sbUploadFileInfo')) {
      $('sbUploadFileInfo').style.display = 'flex';
      $('sbUploadFileInfo').innerHTML = `<span>🎵 <strong>${esc(file.name)}</strong> (${(file.size / 1024).toFixed(0)} KB)</span><span class="badge-ok">Bereit</span>`;
    }

    try {
      const buf = await file.arrayBuffer();
      const decoded = await decodeWaveform(buf);
      pendingWaveformPeaks = decoded.peaks;
      updateTrimUI(decoded.duration, 0, decoded.duration);
    } catch (_) {}
  }

  async function openCustomSoundModal(editSound = null, initialTab = 'upload', droppedFiles = null) {
    const modal = $('customSoundModal');
    if (!modal) return;
    resetModalState();
    modal.style.display = 'flex';

    if (editSound) {
      editingSoundId = editSound.id;
      if ($('customSoundModalTitle')) $('customSoundModalTitle').textContent = `✏️ Sound bearbeiten: ${editSound.name}`;
      if ($('customSoundNameInput')) $('customSoundNameInput').value = editSound.name || '';
      if ($('customSoundTriggerInput')) $('customSoundTriggerInput').value = (Array.isArray(editSound.triggers) && editSound.triggers[0]) || '!sound';
      if ($('customSoundIconInput')) $('customSoundIconInput').value = editSound.icon || '⭐';
      if ($('customSoundColorInput')) $('customSoundColorInput').value = editSound.color || '#9146ff';
      const volPct = Math.round((Number(editSound.volumeBoost ?? 1) || 1) * 100);
      if ($('customSoundVolSlider')) $('customSoundVolSlider').value = String(volPct);
      if ($('customSoundVolVal')) $('customSoundVolVal').textContent = `${volPct}%`;
      if ($('customSoundSrcInput')) $('customSoundSrcInput').value = editSound.audioSrc || '';
      pendingUploadedSrc = editSound.audioSrc || '';
      pendingUploadedFileName = editSound.fileName || '';
      if ($('saveCustomSoundBtn')) $('saveCustomSoundBtn').textContent = '💾 Änderungen speichern';
      document.querySelectorAll('.sb-color-swatch').forEach((sw) => {
        sw.classList.toggle('active', sw.dataset.color === (editSound.color || '#9146ff'));
      });
      switchModalTab('url');
      // Try loading audio metadata to allow editing trim!
      if (editSound.audioSrc) {
        try {
          const resp = await fetch(editSound.audioSrc);
          if (resp.ok) {
            const decoded = await decodeWaveform(await resp.arrayBuffer());
            pendingWaveformPeaks = decoded.peaks;
            updateTrimUI(decoded.duration, Number(editSound.startSec) || 0, Number(editSound.endSec) || decoded.duration);
          }
        } catch (_) {}
      }
      return;
    }

    switchModalTab(initialTab);
    if (droppedFiles && droppedFiles.length) {
      await handleFilesPicked(droppedFiles);
    }
  }

  window.openSoundboardCustomModal = openCustomSoundModal;

  async function saveModalSound() {
    const saveBtn = $('saveCustomSoundBtn');
    const modal = $('customSoundModal');

    // 1. Batch multi-file upload!
    if (modalMode === 'upload' && pendingBatchFiles.length > 1) {
      if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.textContent = `⏳ Lade ${pendingBatchFiles.length} Dateien hoch...`;
      }
      let added = 0;
      const icon = $('customSoundIconInput')?.value.trim() || '🎵';
      const color = $('customSoundColorInput')?.value || '#9146ff';
      const volumeBoost = (Number($('customSoundVolSlider')?.value) || 100) / 100;

      for (const file of pendingBatchFiles) {
        try {
          const b64 = await fileToBase64(file);
          const upRes = await fetch('/api/soundboard/upload', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fileName: file.name, dataBase64: b64, mimeType: file.type })
          });
          const upJson = await upRes.json();
          if (!upJson.ok) continue;
          const cleanName = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 50) || 'Eigener Sound';
          const trig = '!' + (cleanName.replace(/[^a-z0-9]/gi, '').slice(0, 14).toLowerCase() || 'sound');
          await fetch('/api/soundboard/custom', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              name: cleanName,
              trigger: trig,
              icon,
              color,
              volumeBoost,
              sourceType: 'upload',
              fileName: upJson.fileName,
              audioSrc: upJson.audioSrc
            })
          });
          added++;
        } catch (_) {}
      }
      toast(`✅ ${added} eigene Sounds zum Soundboard hinzugefügt!`, '#10b981');
      if (modal) modal.style.display = 'none';
      resetModalState();
      if (typeof window.refreshSoundboardTab === 'function') window.refreshSoundboardTab();
      return;
    }

    const name = ($('customSoundNameInput')?.value || '').trim();
    const trigger = ($('customSoundTriggerInput')?.value || '!meinSound').trim();
    const icon = ($('customSoundIconInput')?.value || '⭐').trim() || '⭐';
    const color = $('customSoundColorInput')?.value || '#9146ff';
    const volumeBoost = (Number($('customSoundVolSlider')?.value) || 100) / 100;
    const startSec = pendingDuration > 0.2 ? Number($('sbTrimStartSlider')?.value || 0) : 0;
    const rawEnd = pendingDuration > 0.2 ? Number($('sbTrimEndSlider')?.value || 0) : 0;
    const endSec = rawEnd > startSec && rawEnd < pendingDuration - 0.02 ? rawEnd : (rawEnd > startSec && pendingYoutubeInfo ? rawEnd : 0);

    if (!name) {
      toast('⚠️ Bitte einen Namen für den Sound eingeben.', '#f59e0b');
      return;
    }

    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.textContent = '⏳ Wird gespeichert...';
    }

    try {
      // Editing existing sound
      if (editingSoundId) {
        const res = await fetch(`/api/soundboard/custom/${encodeURIComponent(editingSoundId)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, trigger, icon, color, volumeBoost, startSec, endSec })
        });
        const json = await res.json();
        if (!json.ok) throw new Error(json.error || 'Bearbeiten fehlgeschlagen');
        toast(`✅ Sound "${name}" aktualisiert!`, '#10b981');
        if (modal) modal.style.display = 'none';
        resetModalState();
        if (typeof window.refreshSoundboardTab === 'function') window.refreshSoundboardTab();
        return;
      }

      // Case A: YouTube link in URL tab
      const urlVal = ($('customSoundSrcInput')?.value || '').trim();
      if (modalMode === 'url' && (pendingYoutubeInfo || /(youtube\.com|youtu\.be)/i.test(urlVal))) {
        if (saveBtn) saveBtn.textContent = '⏳ Lade YouTube-Audio herunter...';
        const res = await fetch('/api/soundboard/youtube/save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: urlVal,
            videoId: pendingYoutubeInfo?.videoId,
            name,
            trigger,
            icon,
            color,
            volumeBoost,
            startSec,
            endSec
          })
        });
        const json = await res.json();
        if (!json.ok) throw new Error(json.error || 'YouTube-Import fehlgeschlagen');
        toast(`🎬 YouTube-Sound "${name}" im Soundboard gespeichert!`, '#10b981');
        if (modal) modal.style.display = 'none';
        resetModalState();
        if (typeof window.refreshSoundboardTab === 'function') window.refreshSoundboardTab();
        return;
      }

      // Case B: Uploaded file or Mic Recording
      let audioSrc = pendingUploadedSrc;
      let fileName = pendingUploadedFileName;
      let sourceType = modalMode === 'record' ? 'recording' : (modalMode === 'upload' ? 'upload' : 'url');

      if ((modalMode === 'upload' || modalMode === 'record') && pendingFile) {
        const b64 = await fileToBase64(pendingFile);
        const upRes = await fetch('/api/soundboard/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fileName: pendingFile.name || (modalMode === 'record' ? 'mikrofon_clip.webm' : 'sound.mp3'),
            dataBase64: b64,
            mimeType: pendingFile.type || 'audio/mpeg'
          })
        });
        const upJson = await upRes.json();
        if (!upJson.ok) throw new Error(upJson.error || 'Upload fehlgeschlagen');
        audioSrc = upJson.audioSrc;
        fileName = upJson.fileName;
      } else if (modalMode === 'url') {
        audioSrc = urlVal;
      }

      if (!audioSrc) {
        throw new Error('Bitte zuerst eine Audio-Datei auswählen, aufnehmen oder einen Link einfügen.');
      }

      const res = await fetch('/api/soundboard/custom', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          trigger,
          icon,
          color,
          volumeBoost,
          startSec,
          endSec,
          sourceType,
          fileName,
          audioSrc
        })
      });
      const json = await res.json();
      if (!json.ok) throw new Error(json.error || 'Speichern fehlgeschlagen');

      toast(`✅ Sound "${name}" zum Soundboard hinzugefügt!`, '#10b981');
      if (modal) modal.style.display = 'none';
      resetModalState();
      if (typeof window.refreshSoundboardTab === 'function') window.refreshSoundboardTab();
    } catch (err) {
      toast(`❌ ${err.message}`, '#ef4444');
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.textContent = editingSoundId ? '💾 Änderungen speichern' : '💾 Sound im Soundboard speichern';
      }
    }
  }

  // --- YOUTUBE LIVE DECK ENGINE ---
  function stopYtDeck() {
    if (ytDeckController) {
      try { ytDeckController.stop(); } catch (_) {}
      ytDeckController = null;
    }
    ytDeckIsPaused = false;
    updateYtDeckUI();
  }

  function updateYtDeckUI() {
    const deck = $('ytLiveDeck');
    if (!deck) return;
    if (!ytDeckCurrentVideo) {
      deck.style.display = 'none';
      return;
    }
    deck.style.display = 'flex';
    if ($('ytDeckThumb')) $('ytDeckThumb').src = ytDeckCurrentVideo.thumbnail || 'icon.png';
    if ($('ytDeckTitle')) $('ytDeckTitle').textContent = ytDeckCurrentVideo.title || 'YouTube Audio';
    if ($('ytDeckChannel')) $('ytDeckChannel').textContent = ytDeckCurrentVideo.channel || 'YouTube';
    const badge = $('ytDeckRouteBadge');
    if (badge) {
      if (ytDeckIsDiscord) {
        const dcOn = Boolean(window.soundEngine && window.soundEngine.discordRoutingEnabled && window.soundEngine.discordSinkId);
        badge.textContent = dcOn ? '🎙️ LIVE in Discord + Kopfhörer' : '🔊 Live-Audio (Discord-Routing aktivieren für Freunde)';
        badge.className = `yt-deck-route-badge ${dcOn ? 'discord-live' : 'local-only'}`;
      } else {
        badge.textContent = '🎧 Nur Vorhören (Privat)';
        badge.className = 'yt-deck-route-badge preview-only';
      }
    }
    const playBtn = $('ytDeckPlayPauseBtn');
    if (playBtn) {
      playBtn.textContent = ytDeckController && !ytDeckIsPaused ? '⏸️ Pause' : '▶️ Play';
    }
    if ($('ytDeckClipRangeLabel')) {
      const s = fmtTime(ytDeckClipStart);
      const e = ytDeckClipEnd > ytDeckClipStart ? fmtTime(ytDeckClipEnd) : 'Ende';
      const span = ytDeckClipEnd > ytDeckClipStart ? ` (${(ytDeckClipEnd - ytDeckClipStart).toFixed(1)}s)` : '';
      $('ytDeckClipRangeLabel').textContent = `Ausschnitt: ${s} → ${e}${span}`;
    }
    const hl = $('ytDeckSeekHighlight');
    if (hl && ytDeckDuration > 0.2) {
      const leftPct = Math.max(0, Math.min(100, (ytDeckClipStart / ytDeckDuration) * 100));
      const rightPct = ytDeckClipEnd > ytDeckClipStart
        ? Math.max(leftPct, Math.min(100, (ytDeckClipEnd / ytDeckDuration) * 100))
        : 100;
      hl.style.left = `${leftPct}%`;
      hl.style.width = `${Math.max(0.5, rightPct - leftPct)}%`;
      hl.style.display = 'block';
    } else if (hl) {
      hl.style.display = 'none';
    }
  }

  async function openYoutubeInCutter(vid, initStart = 0, initEnd = 0) {
    if (!vid || !vid.videoId) return;
    stopYtDeck();
    await openCustomSoundModal(null, 'url');
    const urlStr = vid.url || `https://www.youtube.com/watch?v=${vid.videoId}`;
    if ($('customSoundSrcInput')) $('customSoundSrcInput').value = urlStr;
    if ($('customSoundNameInput')) $('customSoundNameInput').value = (vid.title || 'YouTube Sound').slice(0, 50);
    const trigClean = (vid.title || 'ytsound').replace(/[^a-z0-9]/gi, '').slice(0, 14).toLowerCase() || 'ytsound';
    if ($('customSoundTriggerInput')) $('customSoundTriggerInput').value = `!${trigClean}`;
    if ($('customSoundIconInput')) $('customSoundIconInput').value = '🎬';
    if ($('customSoundColorInput')) $('customSoundColorInput').value = '#ef4444';

    pendingYoutubeInfo = {
      videoId: vid.videoId,
      title: vid.title || 'YouTube Audio',
      channel: vid.channel || 'YouTube',
      duration: vid.duration || '',
      durationSec: Number(vid.durationSec) || 0,
      thumbnail: vid.thumbnail || `https://i.ytimg.com/vi/${vid.videoId}/mqdefault.jpg`
    };
    const prevBox = $('sbUrlYoutubePreview');
    if (prevBox) {
      prevBox.style.display = 'flex';
      prevBox.innerHTML = `<img src="${esc(pendingYoutubeInfo.thumbnail)}" alt=""><div><strong>${esc(pendingYoutubeInfo.title)}</strong><span>📺 ${esc(pendingYoutubeInfo.channel)} · ⏱️ ${esc(pendingYoutubeInfo.duration || fmtTime(pendingYoutubeInfo.durationSec))}</span></div>`;
    }

    let dur = Number(vid.durationSec) || 0;
    if (dur <= 0) {
      try {
        const res = await fetch(`/api/soundboard/youtube/info?v=${encodeURIComponent(vid.videoId)}`);
        const info = await res.json();
        if (info && info.ok) {
          pendingYoutubeInfo = info;
          dur = Number(info.durationSec) || 15;
        }
      } catch (_) {}
    }
    const endTarget = initEnd > initStart ? initEnd : Math.min(dur || 15, (initStart || 0) + 15);
    pendingWaveformPeaks = null;
    updateTrimUI(dur || 15, initStart || 0, endTarget);
    decodeYoutubeWaveform(vid.videoId, dur);
  }

  async function playYouTubeOnDeck(video, sendToDiscord = true, clipOpts = null) {
    if (!video || !video.videoId) return;
    stopYtDeck();
    ytDeckCurrentVideo = video;
    ytDeckIsDiscord = Boolean(sendToDiscord);
    ytDeckIsPaused = false;
    ytDeckDuration = Number(video.durationSec) || 0;
    ytDeckCurrentTime = clipOpts ? Number(clipOpts.startSec || 0) : 0;
    if (!clipOpts) {
      ytDeckClipStart = 0;
      ytDeckClipEnd = Math.min(ytDeckDuration || 15, 15);
    }
    updateYtDeckUI();

    const streamUrl = `/api/soundboard/youtube/stream?v=${encodeURIComponent(video.videoId)}`;
    const vol = (Number($('ytDeckVolSlider')?.value) || 85) / 100;

    if (window.soundEngine && typeof window.soundEngine.playAudioSrc === 'function') {
      ytDeckController = window.soundEngine.playAudioSrc(streamUrl, `yt_${video.videoId}`, {
        sendToDiscord: sendToDiscord,
        isSystem: !sendToDiscord,
        volumeBoost: vol,
        startSec: clipOpts ? Number(clipOpts.startSec || 0) : 0,
        endSec: clipOpts ? Number(clipOpts.endSec || 0) : 0,
        onProgress: (cur, dur) => {
          ytDeckCurrentTime = cur;
          if (Number.isFinite(dur) && dur > 0) ytDeckDuration = dur;
          const seek = $('ytDeckSeek');
          if (seek && ytDeckDuration > 0) {
            seek.max = String(Number(ytDeckDuration.toFixed(1)));
            if (document.activeElement !== seek) seek.value = String(Number(cur.toFixed(1)));
          }
          if ($('ytDeckTimeLabel')) {
            $('ytDeckTimeLabel').textContent = `${fmtTime(cur)} / ${fmtTime(ytDeckDuration)}`;
          }
          updateYtDeckUI();
        },
        onError: (msg) => {
          toast(`❌ YouTube-Wiedergabe fehlgeschlagen: ${msg}`, '#ef4444');
        },
        onEnded: () => {
          ytDeckController = null;
          ytDeckIsPaused = false;
          updateYtDeckUI();
        }
      });
    }

    if (clipOpts) {
      toast(`✂️ Teste Ausschnitt: ${fmtTime(clipOpts.startSec)} → ${fmtTime(clipOpts.endSec)}`, '#00f5d4');
    } else if (sendToDiscord) {
      toast(`🎬 YouTube Live gestartet: "${video.title.slice(0, 38)}"`, '#00f5d4');
    } else {
      toast(`🎧 Vorhören: "${video.title.slice(0, 38)}"`, '#9146ff');
    }
    updateYtDeckUI();
  }

  async function searchYouTubeSounds(query) {
    const grid = $('ytSoundGrid');
    const status = $('ytSearchStatusText');
    if (!grid) return;
    const q = String(query || '').trim();
    if (!q) return;

    grid.innerHTML = '<div class="loading-channels-hint" style="grid-column:1/-1;padding:36px;text-align:center;">🎬 Durchsuche YouTube...</div>';
    if (status) status.textContent = `Suche auf YouTube nach "${q}"...`;

    try {
      const res = await fetch(`/api/soundboard/youtube/search?q=${encodeURIComponent(q)}`);
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
      const results = data.results || [];

      if (status) {
        status.textContent = data.isDirectUrl
          ? `✅ YouTube-Link geladen: ${results[0]?.title || ''}`
          : `🎬 ${results.length} YouTube-Sounds gefunden für "${q}"`;
      }

      if (!results.length) {
        grid.innerHTML = '<div class="hint" style="grid-column:1/-1;padding:30px;text-align:center;">Keine YouTube-Videos gefunden.</div>';
        return;
      }

      grid.innerHTML = '';
      results.forEach((vid) => {
        const card = document.createElement('div');
        card.className = 'yt-sound-card';
        card.innerHTML = `
          <div class="yt-card-thumb-wrap">
            <img src="${esc(vid.thumbnail)}" alt="" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='https://i.ytimg.com/vi/${encodeURIComponent(vid.videoId)}/hqdefault.jpg'">
            <span class="yt-dur-badge">${esc(vid.duration || '0:00')}</span>
          </div>
          <div class="yt-card-body">
            <div class="yt-card-title" title="${esc(vid.title)}">${esc(vid.title)}</div>
            <div class="yt-card-channel">📺 ${esc(vid.channel)}</div>
            <div class="yt-card-actions">
              <button type="button" class="online-action-btn preview btn-yt-preview" title="Nur für dich auf deinen Kopfhörern anhören">🎧 Test</button>
              <button type="button" class="online-action-btn live btn-yt-live" title="Live für dich & alle anderen in Discord / Stream abspielen">🔊 Für Alle</button>
              <button type="button" class="online-action-btn preview btn-yt-cut" title="Im Profi-Wellenform-Cutter exakt zuschneiden &amp; ins Soundboard speichern">✂️ Cut</button>
              <button type="button" class="online-action-btn add btn-yt-save" title="Komplett als Pad in dein Soundboard speichern">➕ Board</button>
            </div>
          </div>
        `;

        card.querySelector('.btn-yt-preview')?.addEventListener('click', () => playYouTubeOnDeck(vid, false));
        card.querySelector('.btn-yt-live')?.addEventListener('click', () => playYouTubeOnDeck(vid, true));
        card.querySelector('.btn-yt-cut')?.addEventListener('click', () => openYoutubeInCutter(vid));
        card.querySelector('.btn-yt-save')?.addEventListener('click', async (e) => {
          const btn = e.currentTarget;
          btn.disabled = true;
          btn.textContent = '⏳...';
          try {
            const resp = await fetch('/api/soundboard/youtube/save', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                videoId: vid.videoId,
                name: vid.title.slice(0, 50),
                icon: '🎬',
                color: '#ef4444'
              })
            });
            const json = await resp.json();
            if (!json.ok) throw new Error(json.error || 'Import fehlgeschlagen');
            btn.textContent = '✅ Gespeichert';
            toast(`✅ "${vid.title.slice(0, 35)}" ins Soundboard gespeichert!`, '#10b981');
            if (typeof window.refreshSoundboardTab === 'function') window.refreshSoundboardTab();
          } catch (err) {
            btn.disabled = false;
            btn.textContent = '➕ Board';
            toast(`❌ ${err.message}`, '#ef4444');
          }
        });

        grid.appendChild(card);
      });
    } catch (err) {
      grid.innerHTML = `<div class="hint" style="grid-column:1/-1;padding:30px;text-align:center;color:#fca5a5;">❌ ${esc(err.message)}</div>`;
      if (status) status.textContent = 'YouTube-Suche fehlgeschlagen.';
    }
  }

  function syncQuickDiscordBanner() {
    const pill = $('sbQuickDiscordStatus');
    const toggle = $('discordAudioRoutingToggle');
    if (!pill) return;
    const isOn = Boolean(toggle?.checked || window.settings?.discordAudioRouting);
    pill.textContent = isOn ? '🎙️ Discord-Routing: AN (Freunde hören mit!)' : '🔇 Discord-Routing: AUS (Nur für dich)';
    pill.classList.toggle('active', isOn);
  }

  function bindProSoundboard() {
    // 1. Sub-tab switching (Local / YouTube / Online)
    const tabs = [
      { btn: 'sbModeLocalBtn', pane: 'soundboardLocalContainer', id: 'local' },
      { btn: 'sbModeYoutubeBtn', pane: 'soundboardYoutubeContainer', id: 'youtube' },
      { btn: 'sbModeOnlineBtn', pane: 'soundboardOnlineContainer', id: 'online' }
    ];
    let ytLoadedOnce = false;
    let onlineLoadedOnce = false;

    const activateSubTab = (targetId) => {
      tabs.forEach((t) => {
        const b = $(t.btn);
        const p = $(t.pane);
        if (b) b.classList.toggle('active', t.id === targetId);
        if (p) p.style.display = t.id === targetId ? 'block' : 'none';
      });
      if (targetId === 'youtube' && !ytLoadedOnce) {
        ytLoadedOnce = true;
        searchYouTubeSounds('viral meme sound effect');
      }
      if (targetId === 'online' && !onlineLoadedOnce) {
        onlineLoadedOnce = true;
        if (typeof window.loadOnlineSounds === 'function') window.loadOnlineSounds('', 1);
      }
    };

    tabs.forEach((t) => {
      const btn = $(t.btn);
      if (btn) {
        btn.addEventListener('click', () => activateSubTab(t.id));
      }
    });

    // Quick Discord toggle pill in Soundboard header
    const quickDiscordBtn = $('sbQuickDiscordStatus');
    if (quickDiscordBtn) {
      quickDiscordBtn.addEventListener('click', () => {
        activateSubTab('local');
        const card = $('sbDiscordRoutingCard');
        if (card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    }
    $('discordAudioRoutingToggle')?.addEventListener('change', syncQuickDiscordBanner);
    setInterval(syncQuickDiscordBanner, 1500);

    // 2. Quick Drag & Drop Banner inside "Mein Soundboard"
    const quickDrop = $('sbQuickDropBanner');
    if (quickDrop) {
      ['dragenter', 'dragover'].forEach((ev) => {
        quickDrop.addEventListener(ev, (e) => {
          e.preventDefault();
          quickDrop.classList.add('drag-active');
        });
      });
      ['dragleave', 'drop'].forEach((ev) => {
        quickDrop.addEventListener(ev, (e) => {
          e.preventDefault();
          quickDrop.classList.remove('drag-active');
        });
      });
      quickDrop.addEventListener('drop', (e) => {
        if (e.dataTransfer?.files?.length) {
          openCustomSoundModal(null, 'upload', e.dataTransfer.files);
        }
      });
      quickDrop.addEventListener('click', (e) => {
        if (!e.target.closest('button')) {
          openCustomSoundModal(null, 'upload');
        }
      });
    }

    $('btnQuickDropBrowse')?.addEventListener('click', (e) => {
      e.stopPropagation();
      openCustomSoundModal(null, 'upload');
      setTimeout(() => $('sbUploadFileInput')?.click(), 60);
    });
    $('btnQuickDropMic')?.addEventListener('click', (e) => {
      e.stopPropagation();
      openCustomSoundModal(null, 'record');
    });
    $('btnQuickDropYoutube')?.addEventListener('click', (e) => {
      e.stopPropagation();
      activateSubTab('youtube');
      setTimeout(() => $('ytSoundSearchInput')?.focus(), 80);
    });

    // 3. Override "+ Eigener Sound" top button to use Pro Studio modal
    const addBtn = $('btnAddCustomSoundBtn');
    if (addBtn) {
      const freshBtn = addBtn.cloneNode(true);
      addBtn.parentNode.replaceChild(freshBtn, addBtn);
      freshBtn.addEventListener('click', () => openCustomSoundModal(null, 'upload'));
    }

    // 4. Custom Sound Modal Controls
    document.querySelectorAll('.sb-modal-tab').forEach((btn) => {
      btn.addEventListener('click', () => switchModalTab(btn.dataset.sbModalTab));
    });

    const dropZone = $('sbUploadDropZone');
    const fileInput = $('sbUploadFileInput');
    if (dropZone && fileInput) {
      dropZone.addEventListener('click', () => fileInput.click());
      ['dragenter', 'dragover'].forEach((ev) => {
        dropZone.addEventListener(ev, (e) => { e.preventDefault(); dropZone.classList.add('drag-active'); });
      });
      ['dragleave', 'drop'].forEach((ev) => {
        dropZone.addEventListener(ev, (e) => { e.preventDefault(); dropZone.classList.remove('drag-active'); });
      });
      dropZone.addEventListener('drop', (e) => {
        if (e.dataTransfer?.files?.length) handleFilesPicked(e.dataTransfer.files);
      });
      fileInput.addEventListener('change', (e) => {
        if (e.target.files?.length) handleFilesPicked(e.target.files);
      });
    }

    // Trim sliders + precision inputs + nudge buttons + interactive canvas drag!
    $('sbTrimStartSlider')?.addEventListener('input', () => {
      const s = Number($('sbTrimStartSlider').value);
      const e = Number($('sbTrimEndSlider').value);
      if (s >= e - 0.05) $('sbTrimStartSlider').value = String(Math.max(0, e - 0.05).toFixed(2));
      syncTrimLabels();
    });
    $('sbTrimEndSlider')?.addEventListener('input', () => {
      const s = Number($('sbTrimStartSlider').value);
      const e = Number($('sbTrimEndSlider').value);
      if (e <= s + 0.05) $('sbTrimEndSlider').value = String(Math.min(pendingDuration, s + 0.05).toFixed(2));
      syncTrimLabels();
    });
    $('sbTrimStartInput')?.addEventListener('change', (e) => {
      const { e: curE } = getTrimRange();
      setTrimRange(Number(e.target.value), curE);
    });
    $('sbTrimEndInput')?.addEventListener('change', (e) => {
      const { s: curS } = getTrimRange();
      setTrimRange(curS, Number(e.target.value));
    });
    document.querySelectorAll('.sb-nudge-btn[data-nudge]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const { s, e } = getTrimRange();
        const delta = Number(btn.dataset.delta || 0);
        if (btn.dataset.nudge === 'start') setTrimRange(s + delta, e);
        else setTrimRange(s, e + delta);
      });
    });
    $('sbSetStartAtPlayheadBtn')?.addEventListener('click', () => {
      const { e } = getTrimRange();
      const t = previewAudio ? previewAudio.currentTime : previewPlayheadSec;
      setTrimRange(t, Math.max(t + 0.1, e));
    });
    $('sbSetEndAtPlayheadBtn')?.addEventListener('click', () => {
      const { s } = getTrimRange();
      const t = previewAudio ? previewAudio.currentTime : previewPlayheadSec;
      if (t > s + 0.05) setTrimRange(s, t);
    });
    $('sbAutoTrimSilenceBtn')?.addEventListener('click', autoTrimSilence);
    $('sbModalLoopToggleBtn')?.addEventListener('click', () => {
      previewLoopEnabled = !previewLoopEnabled;
      $('sbModalLoopToggleBtn')?.classList.toggle('active', previewLoopEnabled);
    });
    $('sbWaveZoomGroup')?.addEventListener('click', (e) => {
      const btn = e.target.closest('.sb-wave-zoom-btn');
      if (btn) setWaveZoom(btn.dataset.waveZoom);
    });
    $('sbWavePanSlider')?.addEventListener('input', (e) => {
      waveViewStart = Number(e.target.value) || 0;
      drawWaveform();
    });

    // Interactive Waveform Pointer Dragging (Handles, Selection Body Slide & Seek!)
    const waveCanvas = $('sbWaveformCanvas');
    if (waveCanvas) {
      const canvasEventToSec = (ev) => {
        const rect = waveCanvas.getBoundingClientRect();
        const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / Math.max(1, rect.width)));
        const { vStart, visibleDur } = getWaveViewBounds();
        return vStart + ratio * visibleDur;
      };
      const hitTestCanvas = (ev) => {
        const rect = waveCanvas.getBoundingClientRect();
        const px = ((ev.clientX - rect.left) / Math.max(1, rect.width)) * waveCanvas.width;
        const { vStart, visibleDur } = getWaveViewBounds();
        const { s, e } = getTrimRange();
        const sx = ((s - vStart) / visibleDur) * waveCanvas.width;
        const ex = ((e - vStart) / visibleDur) * waveCanvas.width;
        if (Math.abs(px - sx) <= 13) return 'start';
        if (Math.abs(px - ex) <= 13) return 'end';
        if (px > sx + 13 && px < ex - 13 && (ev.clientY - rect.top) > 16) return 'move';
        return 'seek';
      };

      waveCanvas.addEventListener('pointerdown', (ev) => {
        if (pendingDuration <= 0.2) return;
        waveDragMode = hitTestCanvas(ev);
        const sec = canvasEventToSec(ev);
        const { s, e } = getTrimRange();
        if (waveDragMode === 'move') {
          waveDragOffsetSec = sec - s;
          waveDragSpanSec = e - s;
        } else if (waveDragMode === 'start') {
          setTrimRange(sec, e);
        } else if (waveDragMode === 'end') {
          setTrimRange(s, sec);
        } else if (waveDragMode === 'seek') {
          previewPlayheadSec = Math.max(0, Math.min(pendingDuration, sec));
          if (previewAudio) {
            try { previewAudio.currentTime = previewPlayheadSec; } catch (_) {}
          }
          drawWaveform();
        }
        try { waveCanvas.setPointerCapture(ev.pointerId); } catch (_) {}
      });

      waveCanvas.addEventListener('pointermove', (ev) => {
        if (pendingDuration <= 0.2) return;
        if (!waveDragMode) {
          const hit = hitTestCanvas(ev);
          waveCanvas.style.cursor = (hit === 'start' || hit === 'end') ? 'ew-resize' : (hit === 'move' ? 'grab' : 'pointer');
          return;
        }
        const sec = canvasEventToSec(ev);
        const { s, e, dur } = getTrimRange();
        if (waveDragMode === 'start') {
          setTrimRange(sec, e);
        } else if (waveDragMode === 'end') {
          setTrimRange(s, sec);
        } else if (waveDragMode === 'move') {
          const nextS = Math.max(0, Math.min(dur - waveDragSpanSec, sec - waveDragOffsetSec));
          setTrimRange(nextS, nextS + waveDragSpanSec);
        } else if (waveDragMode === 'seek') {
          previewPlayheadSec = Math.max(0, Math.min(dur, sec));
          if (previewAudio) {
            try { previewAudio.currentTime = previewPlayheadSec; } catch (_) {}
          }
          drawWaveform();
        }
      });

      const endWaveDrag = () => { waveDragMode = null; };
      waveCanvas.addEventListener('pointerup', endWaveDrag);
      waveCanvas.addEventListener('pointercancel', endWaveDrag);
    }

    // Keyboard shortcuts when Sound-Cutter Modal is open (Space = Preview, I = Start, O = End)
    document.addEventListener('keydown', (e) => {
      const modal = $('customSoundModal');
      if (!modal || modal.style.display === 'none' || pendingDuration <= 0.2) return;
      const tag = (e.target && e.target.tagName) || '';
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;
      if (e.code === 'Space') {
        e.preventDefault();
        $('sbModalPreviewBtn')?.click();
      } else if (e.key.toLowerCase() === 'i') {
        e.preventDefault();
        $('sbSetStartAtPlayheadBtn')?.click();
      } else if (e.key.toLowerCase() === 'o') {
        e.preventDefault();
        $('sbSetEndAtPlayheadBtn')?.click();
      }
    });

    // Preview trimmed clip in modal with live animated playhead & 25ms precision loop!
    $('sbModalPreviewBtn')?.addEventListener('click', () => {
      if (previewAudio) {
        stopModalPreview();
        return;
      }
      const src = pendingBlobUrl || pendingUploadedSrc || (pendingYoutubeInfo ? `/api/soundboard/youtube/stream?v=${encodeURIComponent(pendingYoutubeInfo.videoId)}` : ($('customSoundSrcInput')?.value || '').trim());
      if (!src) return toast('⚠️ Noch keine Audio-Quelle geladen.', '#f59e0b');

      const { s: startSec } = getTrimRange();
      const vol = Math.min(1, ((Number($('customSoundVolSlider')?.value) || 100) / 100) * 0.85);

      const audio = new Audio(src);
      audio.volume = vol;
      previewAudio = audio;
      previewPlayheadSec = startSec;
      $('sbModalPreviewBtn').textContent = '⏹️ Stopp';

      audio.addEventListener('loadedmetadata', () => {
        if (startSec > 0 && Number.isFinite(audio.duration) && startSec < audio.duration) {
          audio.currentTime = startSec;
        }
      }, { once: true });

      const tickPlayhead = () => {
        if (!previewAudio || previewAudio !== audio) return;
        previewPlayheadSec = audio.currentTime || 0;
        drawWaveform();
        previewAnimFrame = requestAnimationFrame(tickPlayhead);
      };
      previewAnimFrame = requestAnimationFrame(tickPlayhead);

      previewTrimTimer = setInterval(() => {
        if (!previewAudio || previewAudio !== audio || audio.paused) return;
        const { s: curStart, e: curEnd } = getTrimRange();
        if (curEnd > curStart && audio.currentTime >= curEnd - 0.015) {
          if (previewLoopEnabled) {
            try { audio.currentTime = curStart; } catch (_) {}
          } else {
            stopModalPreview();
          }
        }
      }, 25);

      audio.onended = () => {
        if (previewLoopEnabled && previewAudio === audio) {
          const { s: curStart } = getTrimRange();
          try { audio.currentTime = curStart; audio.play().catch(() => stopModalPreview()); } catch (_) { stopModalPreview(); }
        } else {
          stopModalPreview();
        }
      };
      audio.onerror = () => { stopModalPreview(); toast('❌ Vorschau konnte nicht abgespielt werden.', '#ef4444'); };
      audio.play().catch(() => stopModalPreview());
    });

    // Mic Recording right inside modal
    $('sbRecordMicBtn')?.addEventListener('click', async () => {
      const btn = $('sbRecordMicBtn');
      const status = $('sbRecordStatus');
      if (mediaRecorder && mediaRecorder.state === 'recording') {
        mediaRecorder.stop();
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        recordChunks = [];
        mediaRecorder = new MediaRecorder(stream);
        mediaRecorder.ondataavailable = (ev) => { if (ev.data.size > 0) recordChunks.push(ev.data); };
        mediaRecorder.onstop = async () => {
          clearInterval(recordTimer);
          stream.getTracks().forEach((t) => t.stop());
          btn.textContent = '🎙️ Aufnahme starten';
          btn.classList.remove('recording-live');
          const blob = new Blob(recordChunks, { type: mediaRecorder.mimeType || 'audio/webm' });
          const recFile = new File([blob], `aufnahme_${Date.now()}.webm`, { type: blob.type });
          if (status) status.textContent = `✅ Aufnahme fertig (${(blob.size / 1024).toFixed(0)} KB) — unten zuschneiden & speichern!`;
          await handleFilesPicked([recFile]);
        };
        mediaRecorder.start();
        recordStartTs = Date.now();
        btn.textContent = '⏹️ Aufnahme stoppen';
        btn.classList.add('recording-live');
        if (status) status.textContent = '🔴 Aufnahme läuft... 0.0s';
        recordTimer = setInterval(() => {
          const elapsed = ((Date.now() - recordStartTs) / 1000).toFixed(1);
          if (status) status.textContent = `🔴 Aufnahme läuft... ${elapsed}s`;
          if (Date.now() - recordStartTs > 30000 && mediaRecorder?.state === 'recording') {
            mediaRecorder.stop();
          }
        }, 100);
      } catch (err) {
        toast(`❌ Mikrofon-Zugriff fehlgeschlagen: ${err.message}`, '#ef4444');
      }
    });

    // Load YouTube link inside URL modal tab
    $('sbUrlResolveBtn')?.addEventListener('click', async () => {
      const raw = ($('customSoundSrcInput')?.value || '').trim();
      if (!raw) return toast('⚠️ Bitte einen YouTube-Link oder eine Audio-URL einfügen.', '#f59e0b');
      const btn = $('sbUrlResolveBtn');
      btn.disabled = true;
      btn.textContent = '⏳ Prüfe...';
      try {
        if (/(youtube\.com|youtu\.be)/i.test(raw)) {
          const res = await fetch(`/api/soundboard/youtube/info?url=${encodeURIComponent(raw)}`);
          const info = await res.json();
          if (!res.ok || !info.ok) throw new Error(info.error || 'YouTube-Link konnte nicht geladen werden');
          pendingYoutubeInfo = info;
          if ($('customSoundNameInput') && !$('customSoundNameInput').value.trim()) {
            $('customSoundNameInput').value = info.title.slice(0, 50);
          }
          if ($('customSoundIconInput')) $('customSoundIconInput').value = '🎬';
          const prevBox = $('sbUrlYoutubePreview');
          if (prevBox) {
            prevBox.style.display = 'flex';
            prevBox.innerHTML = `<img src="${esc(info.thumbnail)}" alt=""><div><strong>${esc(info.title)}</strong><span>📺 ${esc(info.channel)} · ⏱️ ${esc(info.duration)}</span></div>`;
          }
          pendingWaveformPeaks = null;
          updateTrimUI(info.durationSec, 0, Math.min(info.durationSec, 15));
          decodeYoutubeWaveform(info.videoId, info.durationSec);
          toast('✅ YouTube-Video erkannt! Ausschnitt festlegen & speichern.', '#10b981');
        } else {
          pendingYoutubeInfo = null;
          if ($('sbUrlYoutubePreview')) $('sbUrlYoutubePreview').style.display = 'none';
          const audio = new Audio(raw);
          audio.addEventListener('loadedmetadata', () => {
            if (Number.isFinite(audio.duration)) updateTrimUI(audio.duration, 0, audio.duration);
          }, { once: true });
          toast('✅ Audio-Link übernommen!', '#10b981');
        }
      } catch (err) {
        toast(`❌ ${err.message}`, '#ef4444');
      } finally {
        btn.disabled = false;
        btn.textContent = '🔍 Laden';
      }
    });

    // Emoji quick picks & Color swatches
    document.querySelectorAll('.sb-emoji-pick').forEach((btn) => {
      btn.addEventListener('click', () => {
        if ($('customSoundIconInput')) $('customSoundIconInput').value = btn.textContent.trim();
      });
    });
    document.querySelectorAll('.sb-color-swatch').forEach((sw) => {
      sw.addEventListener('click', () => {
        const col = sw.dataset.color;
        if ($('customSoundColorInput')) $('customSoundColorInput').value = col;
        document.querySelectorAll('.sb-color-swatch').forEach((x) => x.classList.toggle('active', x === sw));
      });
    });
    $('customSoundVolSlider')?.addEventListener('input', (e) => {
      if ($('customSoundVolVal')) $('customSoundVolVal').textContent = `${e.target.value}%`;
    });

    // Replace save/cancel handlers cleanly
    const oldSave = $('saveCustomSoundBtn');
    if (oldSave) {
      const freshSave = oldSave.cloneNode(true);
      oldSave.parentNode.replaceChild(freshSave, oldSave);
      freshSave.addEventListener('click', saveModalSound);
    }
    const oldCancel = $('cancelCustomSoundBtn');
    if (oldCancel) {
      const freshCancel = oldCancel.cloneNode(true);
      oldCancel.parentNode.replaceChild(freshCancel, oldCancel);
      freshCancel.addEventListener('click', () => {
        stopModalPreview();
        if (mediaRecorder?.state === 'recording') mediaRecorder.stop();
        if ($('customSoundModal')) $('customSoundModal').style.display = 'none';
        resetModalState();
      });
    }

    // 5. YouTube Sound-Deck Controls
    const ytInput = $('ytSoundSearchInput');
    const ytSubmit = $('btnYtSearchSubmit');
    if (ytInput) {
      ytInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          clearTimeout(ytSearchDebounce);
          searchYouTubeSounds(ytInput.value);
        }
      });
      ytInput.addEventListener('paste', () => {
        setTimeout(() => {
          if (/(youtube\.com|youtu\.be)/i.test(ytInput.value)) {
            searchYouTubeSounds(ytInput.value);
          }
        }, 50);
      });
    }
    ytSubmit?.addEventListener('click', () => searchYouTubeSounds(ytInput?.value || ''));

    $('ytCategoryChips')?.addEventListener('click', (e) => {
      const chip = e.target.closest('.online-chip');
      if (!chip) return;
      $('ytCategoryChips').querySelectorAll('.online-chip').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      const q = chip.dataset.ytQuery || '';
      if (ytInput) ytInput.value = q;
      searchYouTubeSounds(q);
    });

    $('ytDeckPlayPauseBtn')?.addEventListener('click', () => {
      if (!ytDeckCurrentVideo) return;
      if (!ytDeckController) {
        playYouTubeOnDeck(ytDeckCurrentVideo, ytDeckIsDiscord);
        return;
      }
      if (ytDeckIsPaused) {
        ytDeckController.resume();
        ytDeckIsPaused = false;
      } else {
        ytDeckController.pause();
        ytDeckIsPaused = true;
      }
      updateYtDeckUI();
    });
    $('ytDeckStopBtn')?.addEventListener('click', stopYtDeck);
    $('ytDeckSeek')?.addEventListener('input', (e) => {
      if (ytDeckController) ytDeckController.seek(Number(e.target.value));
    });
    $('ytDeckSeek')?.addEventListener('change', (e) => {
      if (ytDeckController) ytDeckController.seek(Number(e.target.value));
    });
    $('ytDeckVolSlider')?.addEventListener('input', (e) => {
      if ($('ytDeckVolVal')) $('ytDeckVolVal').textContent = `${e.target.value}%`;
      if (ytDeckController) ytDeckController.setVolume(Number(e.target.value) / 100);
    });
    $('ytDeckMarkStartBtn')?.addEventListener('click', () => {
      ytDeckClipStart = Number(ytDeckCurrentTime.toFixed(2));
      if (ytDeckClipEnd <= ytDeckClipStart) ytDeckClipEnd = Math.min(ytDeckDuration || (ytDeckClipStart + 10), ytDeckClipStart + 10);
      updateYtDeckUI();
      toast(`✂️ Startpunkt gesetzt: ${fmtTime(ytDeckClipStart)}`, '#9146ff');
    });
    $('ytDeckMarkEndBtn')?.addEventListener('click', () => {
      const t = Number(ytDeckCurrentTime.toFixed(2));
      if (t > ytDeckClipStart) {
        ytDeckClipEnd = t;
        updateYtDeckUI();
        toast(`✂️ Endpunkt gesetzt: ${fmtTime(ytDeckClipEnd)}`, '#00f5d4');
      }
    });
    $('ytDeckPreviewClipBtn')?.addEventListener('click', () => {
      if (!ytDeckCurrentVideo) return;
      const endTarget = ytDeckClipEnd > ytDeckClipStart ? ytDeckClipEnd : Math.min(ytDeckDuration || 15, ytDeckClipStart + 10);
      playYouTubeOnDeck(ytDeckCurrentVideo, false, { startSec: ytDeckClipStart, endSec: endTarget });
    });
    $('ytDeckOpenCutterBtn')?.addEventListener('click', () => {
      if (!ytDeckCurrentVideo) return;
      openYoutubeInCutter(ytDeckCurrentVideo, ytDeckClipStart, ytDeckClipEnd);
    });
    $('ytDeckSaveClipBtn')?.addEventListener('click', async () => {
      if (!ytDeckCurrentVideo) return;
      const btn = $('ytDeckSaveClipBtn');
      btn.disabled = true;
      btn.textContent = '⏳ Speichere Ausschnitt...';
      try {
        const res = await fetch('/api/soundboard/youtube/save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            videoId: ytDeckCurrentVideo.videoId,
            name: ytDeckCurrentVideo.title.slice(0, 50),
            icon: '🎬',
            color: '#ef4444',
            startSec: ytDeckClipStart,
            endSec: ytDeckClipEnd > ytDeckClipStart ? ytDeckClipEnd : 0
          })
        });
        const json = await res.json();
        if (!json.ok) throw new Error(json.error || 'Speichern fehlgeschlagen');
        toast(`✅ Ausschnitt von "${ytDeckCurrentVideo.title.slice(0, 32)}" gespeichert!`, '#10b981');
        if (typeof window.refreshSoundboardTab === 'function') window.refreshSoundboardTab();
      } catch (err) {
        toast(`❌ ${err.message}`, '#ef4444');
      } finally {
        btn.disabled = false;
        btn.textContent = '💾 Ausschnitt ins Board';
      }
    });

    // When switching to tab-soundboard, make sure the active sub-tab loads content!
    document.querySelectorAll('.nav-btn[data-tab="tab-soundboard"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        setTimeout(() => {
          const onlineVisible = $('soundboardOnlineContainer')?.style.display !== 'none';
          const ytVisible = $('soundboardYoutubeContainer')?.style.display !== 'none';
          if (onlineVisible && !onlineLoadedOnce) {
            onlineLoadedOnce = true;
            if (typeof window.loadOnlineSounds === 'function') window.loadOnlineSounds('', 1);
          } else if (ytVisible && !ytLoadedOnce) {
            ytLoadedOnce = true;
            searchYouTubeSounds('viral meme sound effect');
          }
        }, 80);
      });
    });

    // Default to Local Board with quick upload banner visible & responsive
    activateSubTab('local');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindProSoundboard);
  } else {
    setTimeout(bindProSoundboard, 60);
  }
})();
