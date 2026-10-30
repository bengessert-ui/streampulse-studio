const cache = new Map();

/**
 * Translates text into German if it is not already in German.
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

  // Check cache
  const cacheKey = `${targetLang}:${trimmed}`;
  if (cache.has(cacheKey)) {
    return cache.get(cacheKey);
  }

  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(trimmed)}`;
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      }
    });

    if (!response.ok) {
      throw new Error(`Translation API error: ${response.status}`);
    }

    const data = await response.json();
    const sourceLang = (data && data[2]) ? data[2].toLowerCase() : 'unknown';
    
    // Combine sentences
    let translated = '';
    if (data && Array.isArray(data[0])) {
      translated = data[0].map(part => part[0] || '').join('');
    } else {
      translated = trimmed;
    }

    const isTranslated = sourceLang !== 'de' && translated.trim().toLowerCase() !== trimmed.toLowerCase();

    const result = {
      original: trimmed,
      translated: translated.trim() || trimmed,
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
  translateToGerman
};
