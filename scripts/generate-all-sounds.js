/**
 * Generates/repairs all 75 built-in soundboard files in public/sounds/
 * - Uses Edge Neural TTS (de-DE / en-US / ja-JP) for spoken viral memes, anime lines, and voice callouts
 * - Uses rich multi-harmonic 44.1kHz 16-bit PCM WAV synthesis for musical/retro/SFX sounds
 */
const fs = require('fs');
const path = require('path');
const { MsEdgeTTS, OUTPUT_FORMAT } = require('msedge-tts');

const SOUNDS_DIR = path.join(__dirname, '..', 'public', 'sounds');
if (!fs.existsSync(SOUNDS_DIR)) fs.mkdirSync(SOUNDS_DIR, { recursive: true });

const SAMPLE_RATE = 44100;

function writeWav(filename, samplesFloat) {
  const numSamples = samplesFloat.length;
  const buffer = Buffer.alloc(44 + numSamples * 2);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + numSamples * 2, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(1, 22); // Mono
  buffer.writeUInt32LE(SAMPLE_RATE, 24);
  buffer.writeUInt32LE(SAMPLE_RATE * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(numSamples * 2, 40);

  for (let i = 0; i < numSamples; i++) {
    const s = Math.max(-1, Math.min(1, samplesFloat[i]));
    buffer.writeInt16LE(Math.round(s * 32767), 44 + i * 2);
  }
  fs.writeFileSync(path.join(SOUNDS_DIR, filename), buffer);
}

// Helper: generate rich synth sequence
function synthNotes(notes, durationSec) {
  const totalSamples = Math.floor(SAMPLE_RATE * durationSec);
  const out = new Float32Array(totalSamples);
  for (const n of notes) {
    const startSample = Math.floor((n.start || 0) * SAMPLE_RATE);
    const lenSamples = Math.floor((n.dur || 0.2) * SAMPLE_RATE);
    const f0 = n.freq || 440;
    const f1 = n.freqEnd || f0;
    const vol = n.vol ?? 0.6;
    const type = n.type || 'sine';
    let phase = 0;
    for (let i = 0; i < lenSamples && (startSample + i) < totalSamples; i++) {
      const p = i / lenSamples;
      const freq = f0 + (f1 - f0) * p;
      phase += (2 * Math.PI * freq) / SAMPLE_RATE;
      let val = 0;
      if (type === 'sine') val = Math.sin(phase);
      else if (type === 'square') val = Math.sin(phase) >= 0 ? 0.8 : -0.8;
      else if (type === 'saw') val = 2 * ((phase / (2 * Math.PI)) - Math.floor(0.5 + phase / (2 * Math.PI)));
      else if (type === 'brass') {
        val = 0.55 * Math.sin(phase) + 0.3 * Math.sin(2 * phase) + 0.15 * Math.sin(3 * phase) + 0.08 * Math.sin(4 * phase);
      } else if (type === 'bell') {
        val = 0.6 * Math.sin(phase) + 0.25 * Math.sin(2.756 * phase) + 0.15 * Math.sin(5.404 * phase);
      } else if (type === 'noise') {
        val = (Math.random() * 2 - 1);
      }
      // Envelope
      const attack = Math.min(1, i / (0.008 * SAMPLE_RATE));
      const decay = Math.pow(1 - p, n.decayPow ?? 1.2);
      out[startSample + i] += val * vol * attack * decay;
    }
  }
  // Soft normalize
  let peak = 0;
  for (let i = 0; i < totalSamples; i++) {
    if (Math.abs(out[i]) > peak) peak = Math.abs(out[i]);
  }
  if (peak > 0.01) {
    const scale = 0.88 / peak;
    for (let i = 0; i < totalSamples; i++) out[i] *= scale;
  }
  return out;
}

// Voice lines to synthesize via Edge Neural TTS
const VOICE_SOUNDS = [
  { file: 'bruh.mp3', voice: 'en-US-GuyNeural', rate: '-18%', pitch: '-12Hz', text: 'Bruh.' },
  { file: 'sheesh.mp3', voice: 'en-US-ChristopherNeural', rate: '+5%', pitch: '+18Hz', text: 'Sheeeeeeesh!' },
  { file: 'siu.mp3', voice: 'pt-BR-AntonioNeural', rate: '+8%', pitch: '+6Hz', text: 'Siiiiiuuuuuuu!' },
  { file: 'papatastisch.mp3', voice: 'de-DE-KillianNeural', rate: '+10%', pitch: '+6Hz', text: 'Leute, das ist einfach komplett papatastisch!' },
  { file: 'emotional_damage.mp3', voice: 'en-US-RogerNeural', rate: '-8%', pitch: '+4Hz', text: 'Emotional Damage!' },
  { file: 'egal.mp3', voice: 'de-DE-ConradNeural', rate: '-5%', pitch: '+2Hz', text: 'Egal!' },
  { file: 'marcel_davis.mp3', voice: 'de-DE-ConradNeural', rate: '+6%', pitch: '+0Hz', text: 'Hallo! Ich bin Marcel Davis, Leiter für Kundenzufriedenheit bei Eins und Eins!' },
  { file: 'kranplaetze.mp3', voice: 'de-DE-ConradNeural', rate: '+12%', pitch: '+8Hz', text: 'Kranplätze müssen verdichtet sein! Jetzt werd ich aber langsam bisschen wild hier!' },
  { file: 'tanzverbot.mp3', voice: 'de-DE-KillianNeural', rate: '+14%', pitch: '+6Hz', text: 'Ansage! Das geht so absolut gar nicht klar, Freunde!' },
  { file: 'bodenlos.mp3', voice: 'de-DE-KillianNeural', rate: '+6%', pitch: '-4Hz', text: 'Digga, das ist einfach komplett bodenlos!' },
  { file: 'digga.mp3', voice: 'de-DE-KillianNeural', rate: '-4%', pitch: '-6Hz', text: 'Digga... was war das denn bitte?!' },
  { file: 'yeet.mp3', voice: 'en-US-GuyNeural', rate: '+18%', pitch: '+14Hz', text: 'Yeeeeet!' },
  { file: 'fbi_open_up.mp3', voice: 'en-US-GuyNeural', rate: '+15%', pitch: '+10Hz', text: 'F B I! Open up!' },
  { file: 'he_knew.mp3', voice: 'en-GB-RyanNeural', rate: '-10%', pitch: '-8Hz', text: 'It was at this moment that he knew... he messed up.' },
  { file: 'to_be_continued.mp3', voice: 'en-US-ChristopherNeural', rate: '-6%', pitch: '-4Hz', text: 'To be continued...' },
  { file: 'gg.mp3', voice: 'de-DE-KillianNeural', rate: '+8%', pitch: '+5Hz', text: 'G G! Easy clap, gutes Spiel!' },
  { file: 'mission_passed.mp3', voice: 'en-US-ChristopherNeural', rate: '+0%', pitch: '-4Hz', text: 'Mission Passed! Respect plus!' },
  { file: 'first_blood.mp3', voice: 'en-US-EricNeural', rate: '-12%', pitch: '-14Hz', text: 'First Blood!' },
  { file: 'pentakill.mp3', voice: 'en-US-EricNeural', rate: '-8%', pitch: '-12Hz', text: 'Penta Kill! Legendary!' },
  { file: 'ace.mp3', voice: 'en-US-AriaNeural', rate: '+4%', pitch: '+4Hz', text: 'Ace! Team wiped!' },
  { file: 'victory_royale.mp3', voice: 'en-US-GuyNeural', rate: '+8%', pitch: '+6Hz', text: 'Number One Victory Royale!' },
  { file: 'roblox_oof.mp3', voice: 'en-US-GuyNeural', rate: '+12%', pitch: '+10Hz', text: 'Oof!' },
  { file: 'mc_villager.mp3', voice: 'de-DE-ConradNeural', rate: '-14%', pitch: '-10Hz', text: 'Hrrrrmmm?' },
  { file: 'wasted.mp3', voice: 'en-US-EricNeural', rate: '-15%', pitch: '-15Hz', text: 'Wasted.' },
  { file: 'you_died.mp3', voice: 'en-GB-RyanNeural', rate: '-20%', pitch: '-16Hz', text: 'You Died.' },
  { file: 'nani.mp3', voice: 'ja-JP-KeitaNeural', rate: '+10%', pitch: '+8Hz', text: 'お前はもう死んでいる… 何？！' },
  { file: 'ara_ara.mp3', voice: 'ja-JP-NanamiNeural', rate: '-10%', pitch: '+4Hz', text: 'あらあら、うふふっ' },
  { file: 'uwu.mp3', voice: 'ja-JP-NanamiNeural', rate: '+8%', pitch: '+14Hz', text: 'ううぅ、かわいい！' },
  { file: 'yamete.mp3', voice: 'ja-JP-NanamiNeural', rate: '+6%', pitch: '+12Hz', text: 'やめてください！' },
  { file: 'sugoi.mp3', voice: 'ja-JP-NanamiNeural', rate: '+10%', pitch: '+12Hz', text: 'すごーい！やったね！' },
  { file: 'ayaya.mp3', voice: 'ja-JP-NanamiNeural', rate: '+14%', pitch: '+16Hz', text: 'あやや！あやや！' },
  { file: 'anime_wow.mp3', voice: 'ja-JP-NanamiNeural', rate: '+4%', pitch: '+12Hz', text: 'わぁーお！すごい！' },
  { file: 'kawaii.mp3', voice: 'ja-JP-NanamiNeural', rate: '+10%', pitch: '+15Hz', text: 'きゃー、かわいい！' },
  { file: 'tuturu.mp3', voice: 'ja-JP-NanamiNeural', rate: '+12%', pitch: '+16Hz', text: 'トゥットゥルー！まゆしぃです！' },
  { file: 'plus_ultra.mp3', voice: 'ja-JP-KeitaNeural', rate: '+12%', pitch: '+8Hz', text: 'プルス・ウルトラ！' }
];

function generateSynthFiles() {
  // 1. airhorn.mp3 -> Triple MLG horn blast
  writeWav('airhorn.mp3', synthNotes([
    { start: 0.0, dur: 0.16, freq: 780, freqEnd: 810, type: 'brass', vol: 0.8, decayPow: 0.3 },
    { start: 0.18, dur: 0.16, freq: 780, freqEnd: 810, type: 'brass', vol: 0.8, decayPow: 0.3 },
    { start: 0.36, dur: 0.55, freq: 780, freqEnd: 760, type: 'brass', vol: 0.9, decayPow: 0.6 }
  ], 0.95));

  // 2. fail.mp3 / sad_trombone.mp3 -> Sad trombone Wah-Wah-Wah-Waaaaah
  const sadNotes = synthNotes([
    { start: 0.0, dur: 0.32, freq: 392, freqEnd: 380, type: 'brass', vol: 0.75, decayPow: 0.6 },
    { start: 0.35, dur: 0.32, freq: 370, freqEnd: 358, type: 'brass', vol: 0.75, decayPow: 0.6 },
    { start: 0.70, dur: 0.32, freq: 349.2, freqEnd: 338, type: 'brass', vol: 0.75, decayPow: 0.6 },
    { start: 1.05, dur: 0.75, freq: 329.6, freqEnd: 285, type: 'brass', vol: 0.85, decayPow: 0.9 }
  ], 1.85);
  writeWav('fail.mp3', sadNotes);
  writeWav('sad_trombone.mp3', sadNotes);

  // 3. vineboom.mp3 -> Deep seismic sub-bass thud
  writeWav('vineboom.mp3', synthNotes([
    { start: 0.0, dur: 0.04, freq: 220, freqEnd: 80, type: 'saw', vol: 0.7, decayPow: 1.8 },
    { start: 0.0, dur: 0.85, freq: 110, freqEnd: 32, type: 'sine', vol: 0.95, decayPow: 1.3 }
  ], 0.9));

  // 4. directed_by.mp3 -> Curb / Robert B. Weide bouncy bass riff
  writeWav('directed_by.mp3', synthNotes([
    { start: 0.0, dur: 0.18, freq: 392, type: 'brass', vol: 0.7 },
    { start: 0.20, dur: 0.18, freq: 349.2, type: 'brass', vol: 0.7 },
    { start: 0.40, dur: 0.18, freq: 311.1, type: 'brass', vol: 0.7 },
    { start: 0.60, dur: 0.22, freq: 261.6, type: 'brass', vol: 0.8 },
    { start: 0.86, dur: 0.35, freq: 392, type: 'brass', vol: 0.85 }
  ], 1.25));

  // 5. sus.mp3 -> Among Us Impostor dramatic sting
  writeWav('sus.mp3', synthNotes([
    { start: 0.0, dur: 0.18, freq: 523.25, type: 'saw', vol: 0.65 },
    { start: 0.20, dur: 0.18, freq: 622.25, type: 'saw', vol: 0.65 },
    { start: 0.40, dur: 0.18, freq: 659.25, type: 'saw', vol: 0.65 },
    { start: 0.60, dur: 0.22, freq: 698.46, type: 'saw', vol: 0.75 },
    { start: 0.85, dur: 0.45, freq: 130.8, freqEnd: 98, type: 'brass', vol: 0.9 }
  ], 1.35));

  // 6. bonk.mp3 -> Hollow wooden bonk hit
  writeWav('bonk.mp3', synthNotes([
    { start: 0.0, dur: 0.08, freq: 290, freqEnd: 580, type: 'sine', vol: 0.9, decayPow: 1.5 },
    { start: 0.02, dur: 0.14, freq: 580, freqEnd: 340, type: 'bell', vol: 0.6, decayPow: 2.0 }
  ], 0.25));

  // 7. taco_bell.mp3 -> Deep resonant tubular church bell bong
  writeWav('taco_bell.mp3', synthNotes([
    { start: 0.0, dur: 1.4, freq: 293.66, type: 'bell', vol: 0.9, decayPow: 1.4 },
    { start: 0.0, dur: 1.2, freq: 146.83, type: 'sine', vol: 0.7, decayPow: 1.2 }
  ], 1.45));

  // 8. metal_pipe.mp3 -> Loud metallic clatter ring
  writeWav('metal_pipe.mp3', synthNotes([
    { start: 0.0, dur: 0.05, freq: 1200, type: 'noise', vol: 0.85, decayPow: 1.5 },
    { start: 0.0, dur: 0.9, freq: 940, type: 'bell', vol: 0.85, decayPow: 1.6 },
    { start: 0.08, dur: 0.75, freq: 1380, type: 'bell', vol: 0.75, decayPow: 1.8 },
    { start: 0.18, dur: 0.65, freq: 1720, type: 'bell', vol: 0.65, decayPow: 2.0 }
  ], 0.95));

  // 9. fart_reverb.mp3 -> Low brassy flutter with echo
  writeWav('fart_reverb.mp3', synthNotes([
    { start: 0.0, dur: 0.45, freq: 95, freqEnd: 58, type: 'saw', vol: 0.85, decayPow: 0.8 },
    { start: 0.15, dur: 0.55, freq: 72, freqEnd: 48, type: 'brass', vol: 0.5, decayPow: 1.5 }
  ], 0.75));

  // 10. crickets.mp3 -> Night cricket chirps
  writeWav('crickets.mp3', synthNotes([
    { start: 0.0, dur: 0.05, freq: 4200, type: 'sine', vol: 0.7 },
    { start: 0.07, dur: 0.05, freq: 4250, type: 'sine', vol: 0.7 },
    { start: 0.14, dur: 0.05, freq: 4200, type: 'sine', vol: 0.7 },
    { start: 0.45, dur: 0.05, freq: 4200, type: 'sine', vol: 0.7 },
    { start: 0.52, dur: 0.05, freq: 4250, type: 'sine', vol: 0.7 },
    { start: 0.59, dur: 0.05, freq: 4200, type: 'sine', vol: 0.7 }
  ], 0.8));

  // 11. rimshot.mp3 -> Ba-Dum-Tsss!
  writeWav('rimshot.mp3', synthNotes([
    { start: 0.0, dur: 0.12, freq: 150, freqEnd: 95, type: 'sine', vol: 0.85, decayPow: 1.6 },
    { start: 0.16, dur: 0.14, freq: 210, freqEnd: 130, type: 'sine', vol: 0.85, decayPow: 1.6 },
    { start: 0.34, dur: 0.55, freq: 6000, type: 'noise', vol: 0.55, decayPow: 1.8 }
  ], 0.92));

  // 12. xp_error.mp3 -> Windows XP chord ding
  writeWav('xp_error.mp3', synthNotes([
    { start: 0.0, dur: 0.35, freq: 440, type: 'bell', vol: 0.8, decayPow: 1.6 },
    { start: 0.0, dur: 0.35, freq: 880, type: 'sine', vol: 0.6, decayPow: 1.8 }
  ], 0.4));

  // 13. xp_startup.mp3 -> Warm 4-note ascending synth pad
  writeWav('xp_startup.mp3', synthNotes([
    { start: 0.0, dur: 0.35, freq: 311.13, type: 'bell', vol: 0.65 },
    { start: 0.22, dur: 0.35, freq: 466.16, type: 'bell', vol: 0.7 },
    { start: 0.44, dur: 0.4, freq: 622.25, type: 'bell', vol: 0.75 },
    { start: 0.68, dur: 0.65, freq: 932.33, type: 'bell', vol: 0.85 }
  ], 1.35));

  // 14. xp_shutdown.mp3 -> Descending 4-note chime
  writeWav('xp_shutdown.mp3', synthNotes([
    { start: 0.0, dur: 0.25, freq: 830.6, type: 'bell', vol: 0.75 },
    { start: 0.20, dur: 0.25, freq: 622.25, type: 'bell', vol: 0.75 },
    { start: 0.40, dur: 0.25, freq: 415.3, type: 'bell', vol: 0.75 },
    { start: 0.60, dur: 0.5, freq: 466.16, type: 'bell', vol: 0.85 }
  ], 1.15));

  // 15. discord_join.mp3 -> Classic 2-tone bright join bloop
  writeWav('discord_join.mp3', synthNotes([
    { start: 0.0, dur: 0.09, freq: 587.33, type: 'sine', vol: 0.8, decayPow: 1.2 },
    { start: 0.09, dur: 0.16, freq: 880, type: 'sine', vol: 0.85, decayPow: 1.4 }
  ], 0.28));

  // 16. discord_leave.mp3 -> Classic 2-tone low leave bloop
  writeWav('discord_leave.mp3', synthNotes([
    { start: 0.0, dur: 0.09, freq: 880, type: 'sine', vol: 0.8, decayPow: 1.2 },
    { start: 0.09, dur: 0.16, freq: 493.88, type: 'sine', vol: 0.85, decayPow: 1.4 }
  ], 0.28));

  // 17. discord_ping.mp3 -> Crisp notification pop-ding
  writeWav('discord_ping.mp3', synthNotes([
    { start: 0.0, dur: 0.06, freq: 783.99, type: 'sine', vol: 0.8, decayPow: 1.2 },
    { start: 0.06, dur: 0.18, freq: 1174.66, type: 'bell', vol: 0.85, decayPow: 1.6 }
  ], 0.26));

  // 18. coin.mp3 -> Retro Mario B5 -> E6 coin ding
  writeWav('coin.mp3', synthNotes([
    { start: 0.0, dur: 0.08, freq: 987.77, type: 'square', vol: 0.75, decayPow: 0.5 },
    { start: 0.08, dur: 0.42, freq: 1318.51, type: 'square', vol: 0.8, decayPow: 1.4 }
  ], 0.52));

  // 19. levelup.mp3 -> 6-note RPG Level Up fanfare
  writeWav('levelup.mp3', synthNotes([
    { start: 0.00, dur: 0.10, freq: 523.25, type: 'square', vol: 0.7 },
    { start: 0.09, dur: 0.10, freq: 659.25, type: 'square', vol: 0.7 },
    { start: 0.18, dur: 0.10, freq: 783.99, type: 'square', vol: 0.75 },
    { start: 0.27, dur: 0.12, freq: 1046.50, type: 'square', vol: 0.8 },
    { start: 0.40, dur: 0.10, freq: 783.99, type: 'square', vol: 0.75 },
    { start: 0.50, dur: 0.38, freq: 1046.50, type: 'square', vol: 0.85 }
  ], 0.92));

  // 20. win.mp3 -> Victory trumpet fanfare
  writeWav('win.mp3', synthNotes([
    { start: 0.00, dur: 0.12, freq: 523.25, type: 'brass', vol: 0.75 },
    { start: 0.13, dur: 0.12, freq: 523.25, type: 'brass', vol: 0.75 },
    { start: 0.26, dur: 0.12, freq: 523.25, type: 'brass', vol: 0.75 },
    { start: 0.40, dur: 0.30, freq: 659.25, type: 'brass', vol: 0.85 },
    { start: 0.72, dur: 0.22, freq: 587.33, type: 'brass', vol: 0.8 },
    { start: 0.96, dur: 0.45, freq: 783.99, type: 'brass', vol: 0.9 }
  ], 1.45));

  // 21. headshot.mp3 -> Sharp metallic hitmarker + crisp bell ding
  writeWav('headshot.mp3', synthNotes([
    { start: 0.0, dur: 0.04, freq: 2400, type: 'noise', vol: 0.9, decayPow: 2.0 },
    { start: 0.02, dur: 0.28, freq: 1567.98, type: 'bell', vol: 0.85, decayPow: 1.5 }
  ], 0.35));

  // 22. hitmarker.mp3 -> Crisp COD double tick
  writeWav('hitmarker.mp3', synthNotes([
    { start: 0.0, dur: 0.035, freq: 3200, type: 'noise', vol: 0.95, decayPow: 2.5 },
    { start: 0.01, dur: 0.04, freq: 1950, type: 'square', vol: 0.6, decayPow: 2.5 }
  ], 0.12));

  // 23. mgs_alert.mp3 -> Metal Gear Solid "!" Alert
  writeWav('mgs_alert.mp3', synthNotes([
    { start: 0.00, dur: 0.07, freq: 784, freqEnd: 1568, type: 'saw', vol: 0.85, decayPow: 0.4 },
    { start: 0.07, dur: 0.35, freq: 1568, type: 'brass', vol: 0.9, decayPow: 1.3 }
  ], 0.48));

  // 24. zelda_secret.mp3 -> Classic 8-note puzzle discovery chime
  const zFreqs = [783.99, 739.99, 622.25, 440, 415.3, 659.25, 830.61, 1046.5];
  writeWav('zelda_secret.mp3', synthNotes(
    zFreqs.map((f, idx) => ({ start: idx * 0.11, dur: 0.13, freq: f, type: 'bell', vol: 0.8 })),
    1.05
  ));

  // 25. pokemon_heal.mp3 -> 5-note PokeCenter heal jingle
  writeWav('pokemon_heal.mp3', synthNotes([
    { start: 0.00, dur: 0.16, freq: 987.77, type: 'bell', vol: 0.8 },
    { start: 0.17, dur: 0.16, freq: 987.77, type: 'bell', vol: 0.8 },
    { start: 0.34, dur: 0.16, freq: 987.77, type: 'bell', vol: 0.8 },
    { start: 0.51, dur: 0.18, freq: 783.99, type: 'bell', vol: 0.8 },
    { start: 0.70, dur: 0.38, freq: 1046.50, type: 'bell', vol: 0.9 }
  ], 1.12));

  // 26. sonic_ring.mp3 -> Sparkling high bell arpeggio
  writeWav('sonic_ring.mp3', synthNotes([
    { start: 0.00, dur: 0.08, freq: 1318.5, type: 'bell', vol: 0.8 },
    { start: 0.07, dur: 0.08, freq: 1567.98, type: 'bell', vol: 0.85 },
    { start: 0.14, dur: 0.28, freq: 2093.0, type: 'bell', vol: 0.9 }
  ], 0.45));

  // 27. hypetrain.mp3 -> Hype train steam whistle + chug
  writeWav('hypetrain.mp3', synthNotes([
    { start: 0.0, dur: 0.28, freq: 587.33, type: 'brass', vol: 0.8, decayPow: 0.5 },
    { start: 0.0, dur: 0.28, freq: 739.99, type: 'brass', vol: 0.7, decayPow: 0.5 },
    { start: 0.32, dur: 0.45, freq: 659.25, type: 'brass', vol: 0.85, decayPow: 0.7 },
    { start: 0.32, dur: 0.45, freq: 880.0, type: 'brass', vol: 0.75, decayPow: 0.7 }
  ], 0.85));

  // 28. subhorn.mp3 -> Celebratory Sub Fanfare
  writeWav('subhorn.mp3', synthNotes([
    { start: 0.00, dur: 0.14, freq: 523.25, type: 'brass', vol: 0.8 },
    { start: 0.15, dur: 0.14, freq: 659.25, type: 'brass', vol: 0.8 },
    { start: 0.30, dur: 0.14, freq: 783.99, type: 'brass', vol: 0.85 },
    { start: 0.45, dur: 0.45, freq: 1046.50, type: 'brass', vol: 0.9 }
  ], 0.95));

  // 29. cheerbits.mp3 -> Sparkling gem cascade
  writeWav('cheerbits.mp3', synthNotes([
    { start: 0.00, dur: 0.10, freq: 1046.5, type: 'bell', vol: 0.75 },
    { start: 0.08, dur: 0.10, freq: 1318.5, type: 'bell', vol: 0.8 },
    { start: 0.16, dur: 0.10, freq: 1567.98, type: 'bell', vol: 0.85 },
    { start: 0.24, dur: 0.25, freq: 2093.0, type: 'bell', vol: 0.9 }
  ], 0.55));

  // 30. raid_siren.mp3 -> Rising & falling raid klaxon siren
  writeWav('raid_siren.mp3', synthNotes([
    { start: 0.0, dur: 0.45, freq: 420, freqEnd: 880, type: 'saw', vol: 0.8, decayPow: 0.2 },
    { start: 0.45, dur: 0.45, freq: 880, freqEnd: 420, type: 'saw', vol: 0.8, decayPow: 0.4 }
  ], 0.95));

  // 31. applause.mp3 -> Burst of crowd applause rhythms
  const appNotes = [];
  for (let i = 0; i < 22; i++) {
    appNotes.push({ start: i * 0.045, dur: 0.06, freq: 1200 + (i % 5) * 300, type: 'noise', vol: 0.65, decayPow: 1.5 });
  }
  writeWav('applause.mp3', synthNotes(appNotes, 1.1));

  // 32. drumroll.mp3 -> Rapid snare roll + cymbal crash
  const drumNotes = [];
  for (let i = 0; i < 18; i++) {
    drumNotes.push({ start: i * 0.04, dur: 0.045, freq: 240, type: 'noise', vol: 0.45 + (i / 18) * 0.4, decayPow: 1.8 });
  }
  drumNotes.push({ start: 0.75, dur: 0.45, freq: 880, type: 'bell', vol: 0.85, decayPow: 1.4 });
  writeWav('drumroll.mp3', synthNotes(drumNotes, 1.25));

  // 33. censor_beep.mp3 -> Classic 1000Hz broadcast censor tone
  writeWav('censor_beep.mp3', synthNotes([
    { start: 0.0, dur: 0.55, freq: 1000, type: 'sine', vol: 0.85, decayPow: 0.1 }
  ], 0.6));

  // 34. laugh_track.mp3 -> Sitcom rhythmic chuckle bounce
  writeWav('laugh_track.mp3', synthNotes([
    { start: 0.00, dur: 0.12, freq: 380, freqEnd: 310, type: 'brass', vol: 0.75 },
    { start: 0.14, dur: 0.12, freq: 420, freqEnd: 340, type: 'brass', vol: 0.8 },
    { start: 0.28, dur: 0.12, freq: 390, freqEnd: 300, type: 'brass', vol: 0.75 },
    { start: 0.42, dur: 0.22, freq: 350, freqEnd: 250, type: 'brass', vol: 0.85 }
  ], 0.7));

  // 35. cash_register.mp3 -> Ka-Ching!
  writeWav('cash_register.mp3', synthNotes([
    { start: 0.0, dur: 0.06, freq: 900, type: 'square', vol: 0.75, decayPow: 1.8 },
    { start: 0.08, dur: 0.45, freq: 2093, type: 'bell', vol: 0.9, decayPow: 1.3 }
  ], 0.58));

  // 36. breaking_news.mp3 -> Urgent news ticker stinger
  writeWav('breaking_news.mp3', synthNotes([
    { start: 0.00, dur: 0.10, freq: 880, type: 'brass', vol: 0.8 },
    { start: 0.12, dur: 0.10, freq: 880, type: 'brass', vol: 0.8 },
    { start: 0.24, dur: 0.10, freq: 880, type: 'brass', vol: 0.8 },
    { start: 0.38, dur: 0.35, freq: 1174.66, type: 'brass', vol: 0.9 }
  ], 0.78));

  // 37. vip_fanfare.mp3 -> Royal VIP entrance trumpet
  writeWav('vip_fanfare.mp3', synthNotes([
    { start: 0.00, dur: 0.15, freq: 587.33, type: 'brass', vol: 0.8 },
    { start: 0.16, dur: 0.15, freq: 739.99, type: 'brass', vol: 0.8 },
    { start: 0.32, dur: 0.15, freq: 880.00, type: 'brass', vol: 0.85 },
    { start: 0.48, dur: 0.45, freq: 1174.66, type: 'brass', vol: 0.9 }
  ], 0.98));

  // 38. ban_hammer.mp3 -> Heavy gavel slam + thunder sub drop
  writeWav('ban_hammer.mp3', synthNotes([
    { start: 0.0, dur: 0.05, freq: 800, type: 'noise', vol: 0.95, decayPow: 2.0 },
    { start: 0.0, dur: 0.65, freq: 140, freqEnd: 35, type: 'sine', vol: 0.95, decayPow: 1.2 }
  ], 0.7));

  // 39. dbz_teleport.mp3 -> Instant transmission high-speed zip
  writeWav('dbz_teleport.mp3', synthNotes([
    { start: 0.0, dur: 0.12, freq: 2400, freqEnd: 380, type: 'saw', vol: 0.85, decayPow: 1.2 },
    { start: 0.10, dur: 0.12, freq: 420, freqEnd: 1900, type: 'sine', vol: 0.8, decayPow: 1.4 }
  ], 0.25));

  // 40. explosion.mp3 -> Big boom rumble
  writeWav('explosion.mp3', synthNotes([
    { start: 0.0, dur: 0.85, freq: 120, freqEnd: 28, type: 'saw', vol: 0.9, decayPow: 1.1 },
    { start: 0.0, dur: 0.75, freq: 500, type: 'noise', vol: 0.85, decayPow: 1.4 }
  ], 0.9));

  // 41. whoosh.mp3 -> Fast air swoosh transition
  writeWav('whoosh.mp3', synthNotes([
    { start: 0.0, dur: 0.28, freq: 220, freqEnd: 1400, type: 'sine', vol: 0.75, decayPow: 1.1 },
    { start: 0.0, dur: 0.28, freq: 800, type: 'noise', vol: 0.55, decayPow: 1.5 }
  ], 0.32));

  // 42. record_scratch.mp3 -> Vinyl turntable scratch stop
  writeWav('record_scratch.mp3', synthNotes([
    { start: 0.0, dur: 0.14, freq: 420, freqEnd: 1650, type: 'saw', vol: 0.85, decayPow: 0.6 },
    { start: 0.14, dur: 0.18, freq: 1500, freqEnd: 180, type: 'saw', vol: 0.85, decayPow: 1.2 }
  ], 0.35));

  // 43. camera_shutter.mp3 -> Crisp DSLR mechanical shutter click
  writeWav('camera_shutter.mp3', synthNotes([
    { start: 0.00, dur: 0.03, freq: 2800, type: 'noise', vol: 0.9, decayPow: 2.5 },
    { start: 0.06, dur: 0.04, freq: 1900, type: 'noise', vol: 0.85, decayPow: 2.5 }
  ], 0.15));

  // 44. bell_ding.mp3 -> Reception service bell
  writeWav('bell_ding.mp3', synthNotes([
    { start: 0.0, dur: 0.65, freq: 1760, type: 'bell', vol: 0.9, decayPow: 1.5 }
  ], 0.7));

  // 45. laser_zap.mp3 -> Sci-fi laser blaster pew
  writeWav('laser_zap.mp3', synthNotes([
    { start: 0.0, dur: 0.25, freq: 1850, freqEnd: 160, type: 'saw', vol: 0.85, decayPow: 1.1 }
  ], 0.28));

  // 46. dramatic_dun.mp3 -> Dun-Dun-DUUUUN!
  writeWav('dramatic_dun.mp3', synthNotes([
    { start: 0.00, dur: 0.22, freq: 196.0, type: 'brass', vol: 0.85 },
    { start: 0.25, dur: 0.22, freq: 185.0, type: 'brass', vol: 0.85 },
    { start: 0.50, dur: 0.75, freq: 174.61, type: 'brass', vol: 0.95 }
  ], 1.3));

  // 47. heartbeat.mp3 -> Lub-Dub pulse
  writeWav('heartbeat.mp3', synthNotes([
    { start: 0.00, dur: 0.14, freq: 75, freqEnd: 45, type: 'sine', vol: 0.9, decayPow: 1.5 },
    { start: 0.18, dur: 0.16, freq: 65, freqEnd: 38, type: 'sine', vol: 0.85, decayPow: 1.5 },
    { start: 0.65, dur: 0.14, freq: 75, freqEnd: 45, type: 'sine', vol: 0.9, decayPow: 1.5 },
    { start: 0.83, dur: 0.16, freq: 65, freqEnd: 38, type: 'sine', vol: 0.85, decayPow: 1.5 }
  ], 1.05));

  // 48. pop_bubble.mp3 -> Crisp mouth bubble pop
  writeWav('pop_bubble.mp3', synthNotes([
    { start: 0.0, dur: 0.09, freq: 320, freqEnd: 1250, type: 'sine', vol: 0.9, decayPow: 1.2 }
  ], 0.12));

  // 49. whistle_slide.mp3 -> Cartoon slide whistle up & down
  writeWav('whistle_slide.mp3', synthNotes([
    { start: 0.00, dur: 0.32, freq: 450, freqEnd: 1650, type: 'sine', vol: 0.85, decayPow: 0.4 },
    { start: 0.34, dur: 0.32, freq: 1650, freqEnd: 520, type: 'sine', vol: 0.85, decayPow: 0.8 }
  ], 0.7));
}

async function generateVoiceFiles() {
  let okCount = 0;
  for (const item of VOICE_SOUNDS) {
    try {
      const tts = new MsEdgeTTS();
      await tts.setMetadata(item.voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
      const { audioStream } = tts.toStream(item.text, { rate: item.rate, pitch: item.pitch });
      const chunks = [];
      await new Promise((resolve, reject) => {
        audioStream.on('data', (c) => chunks.push(c));
        audioStream.on('end', resolve);
        audioStream.on('error', reject);
      });
      const buf = Buffer.concat(chunks);
      if (buf.length > 500) {
        fs.writeFileSync(path.join(SOUNDS_DIR, item.file), buf);
        okCount++;
        process.stdout.write('.');
      }
    } catch (e) {
      console.error(`\nFailed TTS for ${item.file}:`, e.message);
    }
  }
  console.log(`\nGenerated ${okCount}/${VOICE_SOUNDS.length} neural voice soundboard files.`);
}

(async () => {
  console.log('1. Generating 41 custom studio SFX/musical WAV files...');
  generateSynthFiles();
  console.log('2. Generating 35 Neural Voice meme/anime MP3 files...');
  await generateVoiceFiles();
  console.log('Done! Total files in public/sounds:', fs.readdirSync(SOUNDS_DIR).length);
})();
