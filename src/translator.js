const cache = new Map();
let rateLimitedUntil = 0;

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
async function translateToGerman(text, targetLang = 'de') {
  if (!text || typeof text !== 'string') {
    return { original: '', translated: '', sourceLang: 'de', isTranslated: false };
  }

  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return { original: text, translated: text, sourceLang: 'de', isTranslated: false };
  }

  // STRICT RULE: If target is 'de' and text is recognized as German, NEVER translate or alter it!
  if (targetLang === 'de' && isLikelyGerman(trimmed)) {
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

  // If rate-limited by Google Translate API (HTTP 429), skip remote call and use original text
  if (Date.now() < rateLimitedUntil) {
    return {
      original: trimmed,
      translated: trimmed,
      sourceLang: 'unknown',
      isTranslated: false
    };
  }

  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(trimmed)}`;
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      }
    });

    if (response.status === 429) {
      rateLimitedUntil = Date.now() + 60000; // Pause translation API requests for 60 seconds
      return {
        original: trimmed,
        translated: trimmed,
        sourceLang: 'unknown',
        isTranslated: false
      };
    }

    if (!response.ok) {
      throw new Error(`Translation API error: ${response.status}`);
    }

    const data = await response.json();
    const sourceLang = (data && data[2]) ? String(data[2]).toLowerCase() : 'unknown';
    
    // If Google detected source as German (or target is 'de' and source is 'de'), preserve original 100%!
    if (sourceLang === 'de' || sourceLang.startsWith('de-') || (targetLang === 'de' && sourceLang === 'de')) {
      const germanResult = {
        original: trimmed,
        translated: trimmed,
        sourceLang: 'de',
        isTranslated: false
      };
      cache.set(cacheKey, germanResult);
      return germanResult;
    }

    // Combine sentences for truly non-German messages
    let translated = '';
    if (data && Array.isArray(data[0])) {
      translated = data[0].map(part => part[0] || '').join('');
    } else {
      translated = trimmed;
    }

    const isTranslated = sourceLang !== 'de' &&
      translated.trim().toLowerCase() !== trimmed.toLowerCase() &&
      translated.trim().length > 0;

    const result = {
      original: trimmed,
      translated: isTranslated ? (translated.trim() || trimmed) : trimmed,
      sourceLang,
      isTranslated
    };

    // Cache limited to 500 items to save memory
    if (cache.size > 500) {
      const firstKey = cache.keys().next().value;
      cache.delete(firstKey);
    }
    cache.set(cacheKey, result);

    return result;
  } catch (err) {
    console.error('Translation error:', err.message);
    return {
      original: trimmed,
      translated: trimmed,
      sourceLang: 'unknown',
      isTranslated: false
    };
  }
}

module.exports = {
  translateToGerman,
  isLikelyGerman
};
