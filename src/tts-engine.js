const { MsEdgeTTS, OUTPUT_FORMAT } = require('msedge-tts');

const GERMAN_VOICES = [
  { id: 'de-DE-KatjaNeural', name: 'Katja (Weiblich - Deutsch)', gender: 'Female', lang: 'de-DE' },
  { id: 'de-DE-ConradNeural', name: 'Conrad (Männlich - Deutsch)', gender: 'Male', lang: 'de-DE' },
  { id: 'de-DE-KillianNeural', name: 'Killian (Männlich - Deutsch)', gender: 'Male', lang: 'de-DE' },
  { id: 'de-DE-AmalaNeural', name: 'Amala (Weiblich - Deutsch)', gender: 'Female', lang: 'de-DE' },
  { id: 'de-DE-FlorianMultilingualNeural', name: 'Florian (Männlich - Multilingual)', gender: 'Male', lang: 'de-DE' },
  { id: 'de-DE-SeraphinaMultilingualNeural', name: 'Seraphina (Weiblich - Multilingual)', gender: 'Female', lang: 'de-DE' },
  { id: 'de-AT-IngridNeural', name: 'Ingrid (Österreich - Weiblich)', gender: 'Female', lang: 'de-AT' },
  { id: 'de-AT-JonasNeural', name: 'Jonas (Österreich - Männlich)', gender: 'Male', lang: 'de-AT' },
  { id: 'de-CH-LeniNeural', name: 'Leni (Schweiz - Weiblich)', gender: 'Female', lang: 'de-CH' },
  { id: 'de-CH-JanNeural', name: 'Jan (Schweiz - Männlich)', gender: 'Male', lang: 'de-CH' }
];

class TtsEngine {
  getAvailableVoices() {
    return GERMAN_VOICES;
  }

  /**
   * Synthesize text to a complete MP3 Buffer using Edge Neural TTS,
   * with automatic fallback to Google TTS if Edge TTS fails.
   */
  async synthesizeToBuffer(text, options = {}) {
    try {
      return await this.edgeSynthesizeToBuffer(text, options);
    } catch (err) {
      console.warn('[TTS] Edge TTS Fehler, nutze Google TTS Fallback:', err.message);
      return await this.googleFallbackToBuffer(text);
    }
  }

  async edgeSynthesizeToBuffer(text, options = {}) {
    const voice = options.voice || 'de-DE-KatjaNeural';
    const rateVal = options.rate !== undefined ? Number(options.rate) : 0;
    const pitchVal = options.pitch !== undefined ? Number(options.pitch) : 0;
    const rate = `${rateVal >= 0 ? '+' : ''}${rateVal}%`;
    const pitch = `${pitchVal >= 0 ? '+' : ''}${pitchVal}Hz`;

    const ttsInstance = new MsEdgeTTS();
    await ttsInstance.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);

    const cleanedText = String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');

    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        try { ttsInstance.close(); } catch (e) {}
        reject(new Error('Edge TTS Timeout'));
      }, 6000);

      try {
        const { audioStream } = ttsInstance.toStream(cleanedText, { rate, pitch });
        const chunks = [];

        audioStream.on('data', (chunk) => {
          chunks.push(Buffer.from(chunk));
        });

        audioStream.on('end', () => {
          clearTimeout(timeout);
          try { ttsInstance.close(); } catch (e) {}
          const finalBuffer = Buffer.concat(chunks);
          if (finalBuffer.length === 0) {
            reject(new Error('Empty audio buffer from Edge TTS'));
          } else {
            resolve(finalBuffer);
          }
        });

        audioStream.on('error', (err) => {
          clearTimeout(timeout);
          try { ttsInstance.close(); } catch (e) {}
          reject(err);
        });
      } catch (err) {
        clearTimeout(timeout);
        reject(err);
      }
    });
  }

  async googleFallbackToBuffer(text) {
    const shortText = String(text).slice(0, 200);
    const url = `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=gtx&tl=de&q=${encodeURIComponent(shortText)}`;
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      }
    });
    if (!response.ok) {
      throw new Error(`Google TTS Fallback HTTP ${response.status}`);
    }
    const arrayBuffer = await response.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }
}

module.exports = {
  TtsEngine,
  GERMAN_VOICES
};
