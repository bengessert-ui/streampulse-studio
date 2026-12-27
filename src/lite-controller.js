const { sanitizeLiteProfile } = require('./lite-mode');

// Mode changes and channel changes share a queue so late reconnects cannot undo a switch.
class LiteController {
  constructor({ settings, twitch, ai, voiceMeeter, bot, obs, notify, changed }) {
    Object.assign(this, { settings, twitch, ai, voiceMeeter, bot, obs, notify, changed });
    this.queue = Promise.resolve();
    this.switching = false;
  }
  serialize(task) {
    const pending = this.queue.then(task);
    this.queue = pending.catch(() => {});
    return pending;
  }
  setMode(enabled) {
    if (typeof enabled !== 'boolean') return Promise.reject(Error('Ungültiger Modus.'));
    return this.serialize(async () => {
      if (Boolean(this.settings.get().liteMode) === enabled) return this.settings.get();
      this.switching = true;
      try {
        this.notify('modeChanging', { liteMode: enabled });
        if (enabled) {
          // Restore the temporary microphone route before unloading its renderer.
          if (this.voiceMeeter.session) await this.voiceMeeter.stop(this.voiceMeeter.session.token);
          await this.ai.cancel();
          await this.ai.stop();
          this.bot.stopTimers();
          this.obs.suspend();
        }
        await this.twitch.disconnect();
        const current = this.settings.save({ liteMode: enabled, voiceChangerEnabled: false });
        this.notify('chatCleared', {});
        await this.changed(current, true);
        if (!enabled) { this.bot.init(); this.obs.init(); }
        // No default channel on the first Lite launch, and no authenticated chat identity.
        if (current.channel) this.twitch.connect(current.channel, true).catch(error => this.notify('liteError', { error: error.message }));
        return current;
      } finally { this.switching = false; }
    });
  }
  update(input) {
    return this.serialize(async () => {
      this.assertLite();
      const patch = sanitizeLiteProfile(input);
      delete patch.channel;
      const current = this.settings.save(patch);
      await this.changed(current, false);
      return current;
    });
  }
  connect(input) {
    return this.serialize(async () => {
      this.assertLite();
      const { channel } = sanitizeLiteProfile({ channel: input });
      if (!channel) throw Error('Bitte einen Twitch-Kanal eingeben.');
      await this.twitch.disconnect();
      const current = this.settings.save({ channel });
      this.notify('chatCleared', {});
      await this.changed(current, false);
      // Report connection progress through the existing status events.
      this.twitch.connect(channel, true).catch(error => this.notify('liteError', { error: error.message }));
      return current;
    });
  }
  disconnect() {
    return this.serialize(async () => {
      this.assertLite();
      await this.twitch.disconnect();
      this.notify('emergencyStop', {});
    });
  }
  assertLite() { if (!this.settings.get().liteMode) throw Error('Bitte zuerst den Lite-Modus einschalten.'); }
}
module.exports = { LiteController };
