// ==========================================================================
// STREAMPULSE STUDIO - ONLINE FACE MASK & STICKER DATABASE SERVICE (v6.0.0)
// Connects to Iconify's 200,000+ open-license vector/emoji/game-icon database
// (Fluent Emoji, Noto Emoji, OpenMoji, Twemoji, Game-Icons) with German->English
// search mapping, curated 1-click Face-AR packs, and same-origin SVG proxying
// so Canvas2D & WebGL2 never get CORS-tainted (100% Discord Virtual-Cam safe!).
// ==========================================================================
const https = require('https');

const ICONIFY_PREFIXES = 'fluent-emoji,noto,openmoji,twemoji,game-icons';
const svgCache = new Map();
const searchCache = new Map();
const MAX_CACHE = 400;

const DE_TO_EN = {
  brille: 'glasses', sonnenbrille: 'sunglasses', krone: 'crown', hut: 'hat',
  muetze: 'cap', mütze: 'cap', helm: 'helmet', maske: 'mask',
  bart: 'mustache', schnurrbart: 'mustache', katze: 'cat', hund: 'dog',
  fuchs: 'fox', wolf: 'wolf', drache: 'dragon', teufel: 'devil',
  engel: 'angel', geist: 'ghost', schaedel: 'skull', schädel: 'skull',
  totenkopf: 'skull', alien: 'alien', roboter: 'robot', clown: 'clown',
  pirat: 'pirate', ninja: 'ninja', wikinger: 'viking', koenig: 'crown',
  könig: 'crown', prinzessin: 'tiara', herz: 'heart', stern: 'star',
  feuer: 'fire', blitz: 'lightning', regenbogen: 'rainbow', blume: 'flower',
  fluegel: 'wing', flügel: 'wing', kopfhoerer: 'headphone', kopfhörer: 'headphone',
  zigarre: 'cigar', kuss: 'lips', lippen: 'lips', auge: 'eye', augen: 'eyes',
  nase: 'nose', horn: 'horn', hoerner: 'horns', hörner: 'horns',
  schmetterling: 'butterfly', diamant: 'gem', geld: 'money', party: 'party',
  halloween: 'pumpkin', weihnachten: 'santa', cowboy: 'cowboy', zauberer: 'wizard',
  hexer: 'witch', hexe: 'witch', einhorn: 'unicorn', baer: 'bear', bär: 'bear',
  panda: 'panda', frosch: 'frog', affe: 'monkey', loewe: 'lion', löwe: 'lion',
  tiger: 'tiger', hai: 'shark', schwert: 'sword', schild: 'shield',
  narbe: 'scar', blut: 'blood', eis: 'snowflake', schnee: 'snowflake'
};

// Curated 1-click online packs with pre-calibrated 3D face anchor + scale!
const CURATED_PACKS = [
  { id: 'glasses', name: '🕶️ Brillen & Visiere', query: 'glasses sunglasses goggles', defaultAnchor: 'eyes', defaultScale: 1.05 },
  { id: 'hats', name: '👑 Kronen & Hüte', query: 'crown hat helmet cap tiara', defaultAnchor: 'headTop', defaultScale: 1.0 },
  { id: 'masks', name: '🎭 Masken & Gesichter', query: 'mask skull clown devil alien robot', defaultAnchor: 'face', defaultScale: 1.0 },
  { id: 'animals', name: '🐾 Tiere & Ohren', query: 'cat dog fox wolf tiger lion panda', defaultAnchor: 'face', defaultScale: 1.0 },
  { id: 'gaming', name: '⚡ Gaming & Cyber', query: 'headphone lightning fire sword dragon', defaultAnchor: 'headTop', defaultScale: 0.95 },
  { id: 'fun', name: '✨ Fun, Herzen & Party', query: 'heart star butterfly rainbow party', defaultAnchor: 'headTop', defaultScale: 0.9 }
];

function guessAnchorForIcon(name) {
  const s = String(name || '').toLowerCase();
  if (/glasses|sunglass|goggle|monocle|visor|eye|binocular/.test(s)) return 'eyes';
  if (/crown|hat|cap|helmet|tiara|halo|horn|headphone|bow|ribbon|flower|butterfly/.test(s)) return 'headTop';
  if (/mustache|beard|lips|mouth|cigar|cigarette|tongue|kiss|fang|pacifier/.test(s)) return 'mouth';
  if (/nose|pig|snout/.test(s)) return 'nose';
  if (/heart|star|blush|sparkle|cheek|flag/.test(s)) return 'cheeks';
  return 'face';
}

function translateQuery(raw) {
  const words = String(raw || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return 'glasses';
  return words.map((w) => DE_TO_EN[w] || w).join(' ');
}

function fetchHttpsText(url, timeoutMs = 6500) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'StreamPulse-Studio/6.0.0' }, timeout: timeoutMs }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        return fetchHttpsText(res.headers.location, timeoutMs).then(resolve, reject);
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`HTTP ${res.statusCode}`));
      }
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => resolve(data));
    });
    req.on('timeout', () => { req.destroy(); reject(new Error('Timeout')); });
    req.on('error', reject);
  });
}

async function searchOnlineFaceAssets(rawQuery, limit = 48, overrideAnchor = '') {
  const translated = translateQuery(rawQuery);
  const safeLimit = Math.max(8, Math.min(80, Number(limit) || 48));
  const cacheKey = `${translated}:${safeLimit}:${overrideAnchor}`;
  if (searchCache.has(cacheKey)) {
    return searchCache.get(cacheKey);
  }

  // Iconify /search uses AND across words -> query each keyword cleanly in parallel & merge unique results!
  const terms = translated.split(/\s+/).filter(Boolean).slice(0, 4);
  const perTermLimit = Math.max(16, Math.ceil(safeLimit / Math.max(1, terms.length)) + 8);
  const responses = await Promise.all(terms.map(async (term) => {
    try {
      const url = `https://api.iconify.design/search?query=${encodeURIComponent(term)}&limit=${perTermLimit}&prefixes=${encodeURIComponent(ICONIFY_PREFIXES)}`;
      const body = await fetchHttpsText(url, 7000);
      return JSON.parse(body);
    } catch (_) {
      return { icons: [], total: 0 };
    }
  }));

  const seen = new Set();
  const icons = [];
  let totalSum = 0;
  for (const parsed of responses) {
    totalSum += Number(parsed.total || 0);
    const arr = Array.isArray(parsed.icons) ? parsed.icons : [];
    for (const iconId of arr) {
      if (!seen.has(iconId)) {
        seen.add(iconId);
        icons.push(iconId);
        if (icons.length >= safeLimit) break;
      }
    }
    if (icons.length >= safeLimit) break;
  }

  const items = icons.map((iconId) => {
    const [prefix, name] = String(iconId).split(':');
    const cleanName = (name || iconId)
      .replace(/[-_]+/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase());
    return {
      id: iconId,
      prefix: prefix || 'iconify',
      name: cleanName,
      anchor: overrideAnchor || guessAnchorForIcon(name),
      svgUrl: `/api/face-assets/svg?id=${encodeURIComponent(iconId)}`
    };
  });

  const result = {
    ok: true,
    query: rawQuery,
    translatedQuery: translated,
    total: Math.max(items.length, totalSum),
    items
  };
  if (searchCache.size >= MAX_CACHE) searchCache.delete(searchCache.keys().next().value);
  searchCache.set(cacheKey, result);
  return result;
}

async function fetchIconSvg(iconId) {
  const clean = String(iconId || '').trim();
  if (!/^[a-z0-9-]+:[a-z0-9-]+$/i.test(clean)) {
    throw new Error('Ungültige Asset-ID');
  }
  if (svgCache.has(clean)) {
    return svgCache.get(clean);
  }
  const [prefix, name] = clean.split(':');
  // For game-icons (monochrome), tint bright crisp white/neon so they pop on dark webcams!
  const colorParam = prefix === 'game-icons' ? '&color=%23f8fafc' : '';
  const url = `https://api.iconify.design/${encodeURIComponent(prefix)}/${encodeURIComponent(name)}.svg?width=512&height=512${colorParam}`;
  const svg = await fetchHttpsText(url, 7000);
  if (!svg || !svg.includes('<svg')) {
    throw new Error('Ungültige SVG-Antwort');
  }
  if (svgCache.size >= MAX_CACHE) svgCache.delete(svgCache.keys().next().value);
  svgCache.set(clean, svg);
  return svg;
}

module.exports = {
  CURATED_PACKS,
  translateQuery,
  guessAnchorForIcon,
  searchOnlineFaceAssets,
  fetchIconSvg
};
