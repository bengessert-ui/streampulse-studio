const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');

const WEB_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const IOS_UA = 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)';
const ANDROID_UA = 'com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip';
const YT_CHUNK_BYTES = 256 * 1024; // 256 KB bounded range chunk (YouTube CDN rejects open-ended bytes=0- with HTTP 403!)

const MAX_AUDIO_BYTES = 25 * 1024 * 1024; // 25 MB safety limit
const STREAM_CACHE_TTL = 10 * 60 * 1000; // 10 min
const VISITOR_TTL = 20 * 60 * 1000; // 20 min

let cachedVisitor = { value: '', fetchedAt: 0 };
const streamCache = new Map(); // videoId -> { info, expiresAt }

function extractVideoId(input) {
  if (!input || typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  try {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const url = new URL(withProto);
    const host = url.hostname.replace(/^www\./i, '').toLowerCase();
    if (host === 'youtu.be') {
      const seg = url.pathname.replace(/^\/+/, '').split('/')[0];
      return /^[a-zA-Z0-9_-]{11}$/.test(seg) ? seg : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
      const v = url.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const m = url.pathname.match(/^\/(?:shorts|embed|live|v)\/([a-zA-Z0-9_-]{11})/);
      if (m) return m[1];
    }
  } catch (_) {}
  const fallback = trimmed.match(/(?:v=|youtu\.be\/|shorts\/|embed\/)([a-zA-Z0-9_-]{11})/);
  return fallback ? fallback[1] : null;
}

function parseDurationSeconds(text) {
  if (!text || typeof text !== 'string') return 0;
  const parts = text.trim().split(':').map((n) => parseInt(n, 10));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}

function formatDuration(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

async function getVisitorData(videoId = 'dQw4w9WgXcQ') {
  if (cachedVisitor.value && Date.now() - cachedVisitor.fetchedAt < VISITOR_TTL) {
    return cachedVisitor.value;
  }
  try {
    const res = await fetch(`https://www.youtube.com/embed/${videoId}`, {
      headers: { 'User-Agent': WEB_UA },
      signal: AbortSignal.timeout(7000)
    });
    const html = await res.text();
    const match = html.match(/"VISITOR_DATA":"([^"]+)"/);
    if (match && match[1]) {
      cachedVisitor = { value: match[1], fetchedAt: Date.now() };
      return match[1];
    }
  } catch (_) {}
  return cachedVisitor.value || '';
}

async function searchYouTube(query, limit = 16) {
  const q = String(query || '').trim();
  if (!q) return [];
  const res = await fetch('https://www.youtube.com/youtubei/v1/search?prettyPrint=false', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': WEB_UA },
    signal: AbortSignal.timeout(9000),
    body: JSON.stringify({
      query: q,
      context: {
        client: {
          clientName: 'WEB',
          clientVersion: '2.20250101.00.00',
          hl: 'de',
          gl: 'DE'
        }
      }
    })
  });
  if (!res.ok) throw new Error(`YouTube-Suche fehlgeschlagen (HTTP ${res.status})`);
  const data = await res.json();
  const sections = data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];
  const results = [];
  const seen = new Set();

  for (const sec of sections) {
    const items = sec?.itemSectionRenderer?.contents || [];
    for (const item of items) {
      const v = item?.videoRenderer;
      if (!v || !v.videoId || seen.has(v.videoId)) continue;
      // Skip live broadcasts (no lengthText)
      const durText = v.lengthText?.simpleText || '';
      if (!durText) continue;
      seen.add(v.videoId);
      const title = (v.title?.runs || []).map((r) => r.text).join('') || 'YouTube Audio';
      const channel = v.ownerText?.runs?.[0]?.text || v.longBylineText?.runs?.[0]?.text || 'YouTube';
      const thumbnail = `https://i.ytimg.com/vi/${v.videoId}/mqdefault.jpg`;
      results.push({
        videoId: v.videoId,
        url: `https://www.youtube.com/watch?v=${v.videoId}`,
        title,
        channel,
        duration: durText,
        durationSec: parseDurationSeconds(durText),
        thumbnail
      });
      if (results.length >= limit) break;
    }
    if (results.length >= limit) break;
  }
  return results;
}

function pickBestAudioFormat(adaptiveFormats) {
  const audioFormats = (adaptiveFormats || []).filter(
    (f) => f && f.url && typeof f.mimeType === 'string' && f.mimeType.startsWith('audio/')
  );
  if (!audioFormats.length) return null;

  // Prefer WebM / Opus (itag 251/250/249) FIRST: 100% natively decoded by open-source Electron/Chromium
  // (<audio> AND WebAudio decodeAudioData), whereas proprietary AAC/MP4 fails in standard Electron builds!
  const webm = audioFormats
    .filter((f) => f.mimeType.includes('audio/webm'))
    .sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));
  if (webm.length) return webm[0];

  // Fallback to M4A / MP4 only if no WebM/Opus format is offered
  const mp4 = audioFormats
    .filter((f) => f.mimeType.includes('audio/mp4'))
    .sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));
  if (mp4.length) return mp4[0];

  return audioFormats.sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0))[0];
}

async function resolveYouTubeAudio(videoIdOrUrl, forceRefresh = false) {
  const videoId = extractVideoId(videoIdOrUrl);
  if (!videoId) throw new Error('Ungültiger YouTube-Link oder Video-ID.');

  if (!forceRefresh && streamCache.has(videoId)) {
    const cached = streamCache.get(videoId);
    if (Date.now() < cached.expiresAt) return cached.info;
    streamCache.delete(videoId);
  }

  const visitorData = await getVisitorData(videoId);
  const clients = [
    {
      ua: IOS_UA,
      client: {
        clientName: 'IOS',
        clientVersion: '20.10.4',
        deviceMake: 'Apple',
        deviceModel: 'iPhone16,2',
        osName: 'iPhone',
        osVersion: '18.3.2.22D82',
        hl: 'de',
        gl: 'DE',
        ...(visitorData ? { visitorData } : {})
      }
    },
    {
      ua: ANDROID_UA,
      client: {
        clientName: 'ANDROID',
        clientVersion: '20.10.38',
        androidSdkVersion: 34,
        hl: 'de',
        gl: 'DE',
        ...(visitorData ? { visitorData } : {})
      }
    }
  ];

  let lastReason = 'Audio-Stream konnte nicht geladen werden.';
  for (const cfg of clients) {
    try {
      const res = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': cfg.ua,
          ...(visitorData ? { 'X-Goog-Visitor-Id': visitorData } : {})
        },
        signal: AbortSignal.timeout(9000),
        body: JSON.stringify({
          videoId,
          contentCheckOk: true,
          racyCheckOk: true,
          context: { client: cfg.client }
        })
      });
      if (!res.ok) continue;
      const data = await res.json();
      const status = data?.playabilityStatus?.status;
      if (status !== 'OK') {
        lastReason = data?.playabilityStatus?.reason || `YouTube-Status: ${status}`;
        continue;
      }
      const best = pickBestAudioFormat(data?.streamingData?.adaptiveFormats);
      if (!best) continue;

      const details = data.videoDetails || {};
      const durationSec = Number(details.lengthSeconds) || Math.round((Number(best.approxDurationMs) || 0) / 1000);
      const rawMime = String(best.mimeType || 'audio/mp4').split(';')[0].trim();
      const ext = rawMime.includes('webm') ? '.webm' : '.m4a';
      const thumbs = details.thumbnail?.thumbnails || [];
      const thumbnail = (thumbs[thumbs.length - 1] || {}).url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

      const info = {
        videoId,
        title: details.title || 'YouTube Audio',
        channel: details.author || 'YouTube',
        durationSec,
        duration: formatDuration(durationSec),
        thumbnail,
        streamUrl: best.url,
        mimeType: rawMime,
        ext,
        contentLength: Number(best.contentLength) || 0,
        userAgent: cfg.ua
      };
      streamCache.set(videoId, { info, expiresAt: Date.now() + STREAM_CACHE_TTL });
      return info;
    } catch (err) {
      lastReason = err.message || lastReason;
    }
  }

  throw new Error(`YouTube-Audio nicht verfügbar: ${lastReason}`);
}

async function fetchBoundedChunk(info, startByte, endByte, refreshFn) {
  const doReq = (targetInfo) => fetch(targetInfo.streamUrl, {
    headers: {
      'User-Agent': targetInfo.userAgent || IOS_UA,
      Range: `bytes=${startByte}-${endByte}`
    },
    signal: AbortSignal.timeout(15000)
  });

  let activeInfo = info;
  let upstream = await doReq(activeInfo);
  if ((upstream.status === 403 || upstream.status === 410) && typeof refreshFn === 'function') {
    activeInfo = await refreshFn();
    upstream = await doReq(activeInfo);
  }
  if (!upstream.ok && upstream.status !== 206) {
    throw new Error(`YouTube Audio-Stream HTTP ${upstream.status}`);
  }
  return { upstream, info: activeInfo };
}

async function proxyYouTubeStream(videoId, req, res) {
  let info = await resolveYouTubeAudio(videoId, false);
  const refresh = async () => {
    info = await resolveYouTubeAudio(videoId, true);
    return info;
  };

  const totalLen = Number(info.contentLength) || 0;
  const rangeHeader = String(req.headers.range || '');

  // Case 1: Browser <audio> Range request (always convert open-ended `bytes=0-` into a bounded chunk!)
  if (rangeHeader) {
    const m = rangeHeader.match(/bytes=(\d+)-(\d*)/i);
    const start = m ? Math.max(0, parseInt(m[1], 10) || 0) : 0;
    const requestedEnd = m && m[2] ? parseInt(m[2], 10) : NaN;
    let end = Number.isFinite(requestedEnd) && requestedEnd >= start
      ? Math.min(requestedEnd, start + YT_CHUNK_BYTES - 1)
      : (start + YT_CHUNK_BYTES - 1);
    if (totalLen > 0) {
      end = Math.min(end, totalLen - 1);
    }

    let upstream;
    try {
      ({ upstream } = await fetchBoundedChunk(info, start, end, refresh));
    } catch (err) {
      if (start > 0 && /HTTP 403/i.test(err.message)) {
        res.status(416);
        res.setHeader('Content-Range', `bytes */${start}`);
        res.end();
        return;
      }
      throw err;
    }
    res.status(upstream.status);
    res.setHeader('Content-Type', upstream.headers.get('content-type') || info.mimeType || 'audio/webm');
    const len = upstream.headers.get('content-length');
    if (len) res.setHeader('Content-Length', len);
    const cr = upstream.headers.get('content-range');
    if (cr) res.setHeader('Content-Range', cr);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'no-cache');

    if (!upstream.body) {
      res.end();
      return;
    }
    const readable = Readable.fromWeb(upstream.body);
    req.on('close', () => {
      try { readable.destroy(); } catch (_) {}
    });
    await pipeline(readable, res).catch(() => {});
    return;
  }

  // Case 2: Plain GET without Range (e.g., Waveform decoder fetch) -> stream audio in 256 KB bounded chunks!
  // Note: We omit Content-Length upfront so if YouTube caps long videos past ~60s with HTTP 403 on later chunks,
  // we terminate the valid WebM/Opus stream cleanly with zero error and decode the full received audio!
  let offset = 0;
  let knownTotal = totalLen;
  let headersSent = false;
  let clientClosed = false;
  req.on('close', () => { clientClosed = true; });

  while (!clientClosed) {
    const end = knownTotal > 0
      ? Math.min(offset + YT_CHUNK_BYTES - 1, knownTotal - 1)
      : (offset + YT_CHUNK_BYTES - 1);
    let upstream;
    try {
      ({ upstream } = await fetchBoundedChunk(info, offset, end, refresh));
    } catch (err) {
      if (offset >= 16384 && /HTTP 403/i.test(err.message)) break;
      throw err;
    }

    const cr = upstream.headers.get('content-range') || '';
    const totalMatch = cr.match(/\/(\d+)$/);
    if (totalMatch) knownTotal = parseInt(totalMatch[1], 10) || knownTotal;

    if (!headersSent) {
      headersSent = true;
      res.status(200);
      res.setHeader('Content-Type', upstream.headers.get('content-type') || info.mimeType || 'audio/webm');
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'no-cache');
    }

    const buf = Buffer.from(await upstream.arrayBuffer());
    if (clientClosed) break;
    if (buf.length > 0) {
      res.write(buf);
      offset += buf.length;
    }
    if (buf.length === 0 || (knownTotal > 0 && offset >= knownTotal) || buf.length < (end - (offset - buf.length) + 1)) {
      break;
    }
  }
  if (!res.writableEnded) res.end();
}

async function downloadYouTubeAudioToDir(videoIdOrUrl, targetDir) {
  let info = await resolveYouTubeAudio(videoIdOrUrl, false);
  const refresh = async () => {
    info = await resolveYouTubeAudio(videoIdOrUrl, true);
    return info;
  };
  if (info.durationSec > 900) {
    throw new Error('Video ist länger als 15 Minuten. Für das Soundboard bitte kürzere Videos wählen oder live streamen.');
  }
  if (info.contentLength && info.contentLength > MAX_AUDIO_BYTES) {
    throw new Error('Die Audio-Datei ist größer als 25 MB.');
  }

  await fsp.mkdir(targetDir, { recursive: true });
  const safeBase = `yt_${info.videoId}_${Date.now()}${info.ext}`;
  const fullPath = path.join(targetDir, safeBase);
  const tmpPath = `${fullPath}.part`;

  let totalBytes = 0;
  let knownTotal = Number(info.contentLength) || 0;
  const ws = fs.createWriteStream(tmpPath);
  try {
    while (true) {
      const start = totalBytes;
      const end = knownTotal > 0
        ? Math.min(start + YT_CHUNK_BYTES - 1, knownTotal - 1)
        : (start + YT_CHUNK_BYTES - 1);
      let upstream;
      try {
        ({ upstream } = await fetchBoundedChunk(info, start, end, refresh));
      } catch (err) {
        if (totalBytes >= 16384 && /HTTP 403/i.test(err.message)) break;
        throw err;
      }

      const cr = upstream.headers.get('content-range') || '';
      const totalMatch = cr.match(/\/(\d+)$/);
      if (totalMatch) knownTotal = parseInt(totalMatch[1], 10) || knownTotal;
      if (knownTotal > MAX_AUDIO_BYTES) {
        throw new Error('Die Audio-Datei ist größer als 25 MB.');
      }

      const buf = Buffer.from(await upstream.arrayBuffer());
      if (buf.length === 0) break;
      totalBytes += buf.length;
      if (totalBytes > MAX_AUDIO_BYTES) {
        throw new Error('Audio-Download überschreitet das 25-MB-Limit.');
      }
      if (!ws.write(buf)) {
        await new Promise((resolve) => ws.once('drain', resolve));
      }
      if ((knownTotal > 0 && totalBytes >= knownTotal) || buf.length < (end - start + 1)) {
        break;
      }
    }
    await new Promise((resolve, reject) => {
      ws.on('finish', resolve);
      ws.on('error', reject);
      ws.end();
    });
    await fsp.rename(tmpPath, fullPath);
  } catch (err) {
    try { ws.destroy(); } catch (_) {}
    await fsp.rm(tmpPath, { force: true }).catch(() => {});
    throw err;
  }

  return {
    fileName: safeBase,
    fullPath,
    sizeBytes: totalBytes,
    info
  };
}

module.exports = {
  extractVideoId,
  parseDurationSeconds,
  formatDuration,
  searchYouTube,
  resolveYouTubeAudio,
  proxyYouTubeStream,
  downloadYouTubeAudioToDir,
  MAX_AUDIO_BYTES
};
