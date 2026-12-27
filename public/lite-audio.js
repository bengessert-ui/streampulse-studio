/* A single bounded player, shared by live messages only. History is never read again. */
class LiteAudioQueue {
  constructor({ settings, fetchAudio = (...args) => fetch(...args), createAudio = url => new Audio(url),
    createUrl = blob => URL.createObjectURL(blob), revokeUrl = url => URL.revokeObjectURL(url),
    changed = () => {}, failed = () => {} }) {
    Object.assign(this, { settings, fetchAudio, createAudio, createUrl, revokeUrl, changed, failed });
    this.queue = [];
    this.current = null;
    this.skipped = 0;
    this.lastSpokenText = '';
  }
  state() { return { pending: this.queue.length, playing: Boolean(this.current), preview: Boolean(this.current?.preview), skipped: this.skipped, hasLast: Boolean(this.lastSpokenText) }; }
  notify() { this.changed(this.state()); }
  enqueue(message) {
    if (!this.settings().ttsEnabled || message.isOnlyEmotes) return;
    // Failed translations stay visible but are not mispronounced by a German voice.
    if (message.sourceLang === 'unknown') return;
    const rawSpoken = (message.spokenText !== undefined && message.spokenText !== null)
      ? message.spokenText
      : (message.translatedText || message.originalText || '');
    const text = String(rawSpoken).trim();
    if (!text) return;
    if (this.queue.length >= 12) { this.skipped++; this.notify(); return; }
    const prefix = this.settings().readUsername && message.username ? `${message.username} sagt: ` : '';
    const finalText = (prefix + text).slice(0, 700);
    this.lastSpokenText = finalText;
    this.queue.push({ id: message.id, text: finalText });
    this.notify();
    this.pump();
  }
  speakNow(text, id = 'lite-manual-speak') {
    const clean = String(text || '').trim().slice(0, 700);
    if (!clean) return false;
    this.lastSpokenText = clean;
    this.skip();
    this.queue.unshift({ id, text: clean, manual: true });
    this.notify();
    this.pump();
    return true;
  }
  replayLast() {
    if (!this.lastSpokenText) return false;
    return this.speakNow(this.lastSpokenText, 'lite-replay-last');
  }
  remove(id) {
    this.queue = this.queue.filter(item => item.id !== id);
    if (this.current?.id === id) this.skip();
    this.notify();
  }
  stop() {
    this.queue.length = 0;
    this.skipped = 0;
    this.skip();
    this.notify();
  }
  skip() {
    const token = this.current;
    if (!token) return;
    token.cancelled = true;
    token.abort.abort();
    if (token.audio) token.audio.pause();
    if (token.finish) token.finish();
  }
  setVolume(value) { if (this.current?.audio) this.current.audio.volume = Math.max(0, Math.min(1, value / 100)); }
  testOutput() {
    this.stop();
    this.queue.push({id:'lite-audio-test',text:'StreamPulse. Die Nachrichten werden über diese Audioausgabe vorgelesen.',preview:true});
    this.pump();
  }
  async pump() {
    if (this.current || !this.queue.length || (!this.settings().ttsEnabled&&!this.queue[0].preview&&!this.queue[0].manual)) return;
    const token = { ...this.queue.shift(), abort: new AbortController(), cancelled: false };
    this.current = token;
    this.notify();
    try {
      const settings = this.settings();
      const response = await this.fetchAudio('/api/tts', { method: 'POST', signal: AbortSignal.any([token.abort.signal, AbortSignal.timeout(15000)]),
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: token.text, voice: settings.voice, rate: Number(settings.rate) || 0, pitch: 0 }) });
      if (!response.ok) throw Error('Vorlesen ist gerade nicht verfügbar. Bitte die Internetverbindung prüfen.');
      const blob = await response.blob();
      if (token.cancelled) return;
      token.url = this.createUrl(blob);
      token.audio = this.createAudio(token.url);
      token.audio.volume = 0;
      const finished = new Promise(resolve => { token.finish = resolve; token.audio.onended = resolve; token.audio.onerror = () => { this.failed('Die Sprachausgabe konnte nicht abgespielt werden.'); resolve(); }; });
      const sink = this.settings().audioDeviceId || 'default';
      if(sink!=='default'&&!token.audio.setSinkId)throw Error('Diese Ansicht unterstützt die gewählte Audioausgabe nicht. Bitte StreamPulse als App öffnen.');
      try { if(token.audio.setSinkId)await token.audio.setSinkId(sink); }
      catch { throw Error('Die gewählte Audioausgabe ist nicht verfügbar. Bitte ein angeschlossenes Gerät wählen.'); }
      if (token.cancelled) return;
      token.audio.volume = Math.max(0, Math.min(1, this.settings().volume / 100));
      await token.audio.play();
      await finished;
    } catch (error) {
      if (!token.cancelled) this.failed(error.message || 'Vorlesen fehlgeschlagen.');
    } finally {
      if (token.audio) { token.audio.onended = null; token.audio.onerror = null; token.audio.pause(); }
      if (token.url) this.revokeUrl(token.url);
      if (this.current === token) this.current = null;
      this.notify();
      this.pump();
    }
  }
}
if (typeof module !== 'undefined') module.exports = { LiteAudioQueue };
else window.LiteAudioQueue = LiteAudioQueue;
