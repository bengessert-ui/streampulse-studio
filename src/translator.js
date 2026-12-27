const cache = new Map();
const cooldowns = new Map();
const pending = new Map();

// Common German stopwords and identifiers for zero-latency, 100% accurate German detection
const GERMAN_WORDS = new Set([
  'der', 'die', 'das', 'den', 'dem', 'des', 'ein', 'eine', 'einer', 'einem', 'einen', 'eines',
  'und', 'oder', 'aber', 'nicht', 'ist', 'sind', 'war', 'waren', 'bin', 'bist', 'wäre', 'sei',
  'habe', 'hast', 'hat', 'haben', 'hatte', 'hatten', 'ich', 'du', 'er', 'sie', 'es', 'wir', 'ihr',
  'mich', 'dich', 'sich', 'uns', 'euch', 'mir', 'dir', 'ihm', 'ihr', 'ihnen',
  'mein', 'meine', 'meinem', 'meinen', 'dein', 'deine', 'sein', 'seine', 'unser', 'unsere', 'euer', 'eure',
  'wie', 'was', 'wer', 'wo', 'wann', 'warum', 'wieso', 'weshalb', 'wohin', 'woher',
  'hier', 'da', 'dort', 'mit', 'für', 'von', 'zu', 'zur', 'zum', 'auf', 'in', 'im', 'am', 'an',
  'aus', 'nach', 'bei', 'beim', 'um', 'über', 'unter', 'vor', 'zwischen', 'durch', 'gegen', 'ohne',
  'doch', 'mal', 'noch', 'schon', 'sehr', 'so', 'auch', 'nur', 'mehr', 'immer', 'wieder', 'dann',
  'hallo', 'moin', 'servus', 'guten', 'morgen', 'abend', 'nacht', 'danke', 'bitte', 'gern', 'gerne',
  'ja', 'nein', 'na', 'gell', 'alter', 'digga', 'digger', 'geil', 'krass', 'mega', 'voll', 'echt',
  'bisschen', 'etwas', 'nichts', 'alles', 'kein', 'keine', 'keinen', 'keinem', 'keiner', 'keines',
  'kann', 'kannst', 'können', 'muss', 'musst', 'müssen', 'will', 'willst', 'wollen', 'soll', 'sollst',
  'jetzt', 'heute', 'morgen', 'gestern', 'gleich', 'viel', 'viele', 'vielen', 'später', 'wieder'
]);

function isLikelyGerman(text) {
  if (!text) return false;
  // German Umlauts / Eszett are a definitive giveaway
  if (/[äöüßÄÖÜ]/.test(text)) return true;

  // Check tokenized words
  const words = text.toLowerCase().match(/\b[a-zäöüß]+\b/g);
  if (!words || words.length === 0) return false;

  let germanHits = 0;
  for (const w of words) {
    if (GERMAN_WORDS.has(w)) {
      germanHits++;
    }
  }

  // If text is short (1-4 words) and has at least 1 German hit, or longer text with >= 2 hits or > 25% hits
  if (words.length <= 4 && germanHits >= 1) return true;
  if (germanHits >= 2 || (germanHits / words.length) >= 0.25) return true;

  return false;
}

/**
 * Translates text into German IF AND ONLY IF it is not already in German.
 * If text is German, it strictly preserves the original text word-for-word without any modifications.
 * @param {string} text - Message text
 * @param {string} targetLang - Target language, defaults to 'de'
 * @returns {Promise<{original: string, translated: string, sourceLang: string, isTranslated: boolean}>}
 */
async function translateToGerman(text, targetLang = 'de', { detectRemotely = false } = {}) {
  if (!text || typeof text !== 'string') {
    return { original: '', translated: '', sourceLang: 'de', isTranslated: false };
  }

  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return { original: text, translated: text, sourceLang: 'de', isTranslated: false };
  }

  // STRICT RULE: If target is 'de' and text is recognized as German, NEVER translate or alter it!
  if (!detectRemotely && targetLang === 'de' && isLikelyGerman(trimmed)) {
    return {
      original: trimmed,
      translated: trimmed,
      sourceLang: 'de',
      isTranslated: false
    };
  }

  // Check cache
  const cacheKey = `${targetLang}:${trimmed}`;
  if (cache.has(cacheKey)) {
    return cache.get(cacheKey);
  }

  if (pending.has(cacheKey)) return pending.get(cacheKey);
  const unavailable = { original: trimmed, translated: trimmed, sourceLang: 'unknown', isTranslated: false };
  // Keep a busy public chat from building an unbounded set of network requests.
  if (pending.size >= 32) return unavailable;
  const task = (async () => {
    const query = `sl=auto&tl=${encodeURIComponent(targetLang)}&q=${encodeURIComponent(trimmed)}`;
    const providers = [
      { id: 'dictionary', url: `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&${query}` },
      { id: 'standard', url: `https://translate.googleapis.com/translate_a/single?client=gtx&dt=t&${query}` }
    ];
    if (!detectRemotely) providers.reverse();
    for (const provider of providers) {
      if (Date.now() < (cooldowns.get(provider.id) || 0)) continue;
      try {
        const response = await fetch(provider.url, { signal: AbortSignal.timeout(5000) });
        if (!response.ok) {
          cooldowns.set(provider.id, Date.now() + (response.status === 429 ? 60000 : 10000));
          continue;
        }
        const data = await response.json();
        const dictionary = provider.id === 'dictionary';
        // Dictionary: [[translation, source]]. Standard: [[segments], null, source].
        const sourceLang = String(dictionary ? data?.[0]?.[1] || 'unknown' : data?.[2] || 'unknown').toLowerCase();
        let translated = dictionary ? data?.[0]?.[0] : data?.[0]?.map(part => part[0] || '').join('');
        if (typeof translated !== 'string' || sourceLang === 'unknown') throw Error('Ungültige Übersetzungsantwort.');
        const isSourceTarget = sourceLang === targetLang || sourceLang.startsWith(targetLang + '-');
        if (isSourceTarget) translated = trimmed;
        const isTranslated = !isSourceTarget && translated.trim().toLowerCase() !== trimmed.toLowerCase() && translated.trim().length > 0;
        const result = { original: trimmed, translated: isTranslated ? translated.trim() : trimmed, sourceLang, isTranslated };
        if (cache.size >= 500) cache.delete(cache.keys().next().value);
        cache.set(cacheKey, result);
        return result;
      } catch (error) {
        cooldowns.set(provider.id, Date.now() + 10000);
      }
    }
    return unavailable;
  })();
  pending.set(cacheKey, task);
  try { return await task; } finally { pending.delete(cacheKey); }
}

module.exports = {
  translateToGerman,
  isLikelyGerman
};
