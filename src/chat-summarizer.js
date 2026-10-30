const settingsManager = require('./settings-manager');

class ChatSummarizer {
  summarize(messages = [], channelName = 'Streamer') {
    if (!Array.isArray(messages) || messages.length === 0) {
      return {
        summaryText: 'Noch nicht genügend Chat-Nachrichten für eine Zusammenfassung vorhanden.',
        messageCount: 0,
        topics: [],
        questions: [],
        mood: 'Ruhig'
      };
    }

    const recent = messages.slice(-50);
    const questions = [];
    const keywords = new Map();
    let hypeCount = 0;
    let lulCount = 0;
    let ripCount = 0;

    const stopWords = new Set([
      'der', 'die', 'das', 'und', 'in', 'den', 'von', 'zu', 'das', 'mit', 'sich', 'des', 'auf', 'für', 'ist', 'im',
      'dem', 'nicht', 'ein', 'eine', 'als', 'auch', 'es', 'an', 'werden', 'aus', 'er', 'hat', 'dass', 'sie', 'nach',
      'wird', 'bei', 'einer', 'um', 'am', 'sind', 'noch', 'wie', 'einem', 'über', 'einen', 'so', 'sie', 'war', 'haben',
      'the', 'and', 'to', 'of', 'a', 'in', 'that', 'is', 'was', 'he', 'for', 'it', 'with', 'as', 'his', 'on', 'be', 'at'
    ]);

    recent.forEach((m) => {
      const text = String(m.message || '').trim();
      const lower = text.toLowerCase();

      // Check for direct questions or questions to streamer
      if (text.includes('?') && text.length > 5) {
        questions.push({
          user: m.displayName || m.username,
          question: text
        });
      }

      // Track Mood
      if (lower.includes('hype') || lower.includes('pog') || lower.includes('omg') || lower.includes('gg') || lower.includes('krass')) {
        hypeCount++;
      }
      if (lower.includes('haha') || lower.includes('lul') || lower.includes('lol') || lower.includes('kekw') || lower.includes('xd')) {
        lulCount++;
      }
      if (lower.includes('rip') || lower.includes('fail') || lower.includes('f in the chat') || lower.includes('schade')) {
        ripCount++;
      }

      // Word frequency
      const words = lower.split(/[^a-zA-ZäöüÄÖÜß0-9]+/);
      words.forEach((w) => {
        if (w.length > 3 && !stopWords.has(w) && !w.startsWith('http')) {
          keywords.set(w, (keywords.get(w) || 0) + 1);
        }
      });
    });

    // Determine Mood
    let mood = 'Ausgeglichen & entspannt';
    if (hypeCount > lulCount && hypeCount > ripCount && hypeCount > 2) {
      mood = '🔥 Absoluter Hype & Begeisterung!';
    } else if (lulCount > hypeCount && lulCount > 2) {
      mood = '😂 Sehr amüsiert & lachend';
    } else if (ripCount > 2) {
      mood = '💀 Trauer & Fail-Mitleid (RIP-Momente)';
    }

    // Top Keywords
    const topWords = Array.from(keywords.entries())
      .filter(([word, count]) => count > 1)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([w]) => w.charAt(0).toUpperCase() + w.slice(1));

    const topicsText = topWords.length > 0
      ? `Häufigste Schlagworte im Chat: **${topWords.join(', ')}**`
      : 'Der Chat unterhält sich über das laufende Spielgeschehen.';

    let summaryText = `In den letzten ${recent.length} Nachrichten herrschte die Stimmung: **${mood}**.\n\n${topicsText}`;

    return {
      messageCount: recent.length,
      mood,
      topKeywords: topWords,
      questions: questions.slice(-4),
      summaryText,
      timestamp: Date.now()
    };
  }
}

module.exports = new ChatSummarizer();
