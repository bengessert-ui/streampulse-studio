const fs = require('fs');
const path = require('path');

const SOUNDS_DIR = path.join(__dirname, '..', 'public', 'sounds');
if (!fs.existsSync(SOUNDS_DIR)) {
  fs.mkdirSync(SOUNDS_DIR, { recursive: true });
}

function writeWav(filename, durationSec, sampleRate, generatorFn) {
  const numSamples = Math.floor(sampleRate * durationSec);
  const blockAlign = 2; // 16-bit mono
  const byteRate = sampleRate * blockAlign;
  const dataSize = numSamples * blockAlign;
  const buf = Buffer.alloc(44 + dataSize);

  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // Mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(byteRate, 28);
  buf.writeUInt16LE(blockAlign, 32);
  buf.writeUInt16LE(16, 34); // 16-bit
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    let s = generatorFn(t, i, numSamples, sampleRate);
    s = Math.max(-1, Math.min(1, s));
    const intVal = Math.floor(s < 0 ? s * 32768 : s * 32767);
    buf.writeInt16LE(intVal, 44 + i * 2);
  }

  // Write .wav
  const wavPath = path.join(SOUNDS_DIR, filename + '.wav');
  fs.writeFileSync(wavPath, buf);

  // Also write .mp3 copy so whatever extension is requested works immediately
  const mp3Path = path.join(SOUNDS_DIR, filename + '.mp3');
  fs.writeFileSync(mp3Path, buf);
}

const SR = 44100;
const PI2 = Math.PI * 2;

function sine(freq, t) { return Math.sin(PI2 * freq * t); }
function square(freq, t) { return Math.sin(PI2 * freq * t) >= 0 ? 1 : -1; }
function saw(freq, t) { return 2 * ((t * freq) % 1) - 1; }
function triangle(freq, t) { return 2 * Math.abs(2 * ((t * freq) % 1) - 1) - 1; }
function noise() { return Math.random() * 2 - 1; }

const generators = {
  // 1. Vine Boom: heavy sub-bass boom dropping from 110Hz to 28Hz with punchy attack
  vineboom: {
    duration: 1.1,
    fn: (t) => {
      const f = 110 * Math.exp(-t * 3.5) + 26;
      const env = Math.exp(-t * 2.8);
      const sub = sine(f, t) * 0.8;
      const punch = (t < 0.08) ? noise() * Math.exp(-t * 60) * 0.5 : 0;
      const sat = Math.tanh((sub + punch) * 1.4);
      return sat * env;
    }
  },

  // 2. Headshot: metallic ringing crack
  headshot: {
    duration: 0.6,
    fn: (t) => {
      const ping = (sine(2150, t) * 0.6 + sine(3420, t) * 0.4) * Math.exp(-t * 8);
      const crack = (t < 0.03) ? noise() * (1 - t / 0.03) * 0.7 : 0;
      return (ping + crack) * 0.85;
    }
  },

  // 3. CoD Hitmarker: crisp double-tick (50ms gap)
  hitmarker: {
    duration: 0.25,
    fn: (t) => {
      let sig = 0;
      if (t >= 0 && t < 0.03) {
        sig += (sine(2800, t) + noise() * 0.3) * Math.exp(-t * 120);
      }
      if (t >= 0.06 && t < 0.09) {
        const t2 = t - 0.06;
        sig += (sine(3200, t2) + noise() * 0.3) * Math.exp(-t2 * 120);
      }
      return sig * 0.9;
    }
  },

  // 4. Bonk: hollow wooden thwack
  bonk: {
    duration: 0.45,
    fn: (t) => {
      const f = 550 * Math.exp(-t * 9) + 160;
      const wood = (triangle(f, t) * 0.7 + sine(f * 2.1, t) * 0.3) * Math.exp(-t * 10);
      const pop = (t < 0.02) ? sine(900, t) * 0.5 : 0;
      return (wood + pop) * 0.9;
    }
  },

  // 5. Roblox OOF: classic pitch envelope
  roblox: {
    duration: 0.38,
    fn: (t) => {
      const f = 340 * Math.exp(-t * 3.8) + 130;
      const env = Math.sin(Math.min(Math.PI, (t / 0.35) * Math.PI));
      const tone = (saw(f, t) * 0.4 + sine(f, t) * 0.6);
      return tone * env * 0.85;
    }
  },

  // 6. Metal Gear Alert (!): iconic two high-tension stabs
  metalgear: {
    duration: 0.55,
    fn: (t) => {
      const f1 = 1568; // G6
      const f2 = 2093; // C7
      const env = (t < 0.06) ? 1 : Math.exp(-(t - 0.06) * 7);
      const sting = (square(f1, t) * 0.4 + square(f2, t) * 0.4 + saw(f2 * 1.5, t) * 0.2);
      return sting * env * 0.65;
    }
  },

  // 7. Sad Violin: melancholic violin tone with vibrato
  sadviolin: {
    duration: 2.2,
    fn: (t) => {
      const vib = Math.sin(PI2 * 5 * t) * 6;
      const f = (t < 1.0 ? 293.66 : 277.18) + vib; // D4 -> C#4
      const bow = (saw(f, t) * 0.6 + saw(f * 2, t) * 0.25 + sine(f, t) * 0.15);
      const env = Math.min(1, t * 4) * Math.exp(-t * 0.8);
      return bow * env * 0.7;
    }
  },

  // 8. Ding Dong: doorbell
  dingdong: {
    duration: 1.4,
    fn: (t) => {
      let sig = 0;
      // Ding (E5: 659Hz)
      if (t >= 0) {
        sig += (sine(659.25, t) + sine(659.25 * 3, t) * 0.2) * Math.exp(-t * 3.5);
      }
      // Dong (C5: 523Hz)
      if (t >= 0.5) {
        const t2 = t - 0.5;
        sig += (sine(523.25, t2) + sine(523.25 * 2.7, t2) * 0.2) * Math.exp(-t2 * 2.8);
      }
      return sig * 0.8;
    }
  },

  // 9. Goofy Cough
  cough: {
    duration: 0.65,
    fn: (t) => {
      let sig = 0;
      // Cough 1
      if (t < 0.25) {
        const env = Math.sin((t / 0.25) * Math.PI);
        sig += (noise() * 0.7 + triangle(180, t) * 0.3) * env;
      }
      // Cough 2
      if (t >= 0.28 && t < 0.6) {
        const t2 = t - 0.28;
        const env = Math.sin((t2 / 0.32) * Math.PI);
        sig += (noise() * 0.8 + triangle(210, t2) * 0.2) * env;
      }
      return sig * 0.75;
    }
  },

  // 10. Cartoon Punch
  punch: {
    duration: 0.4,
    fn: (t) => {
      const f = 220 * Math.exp(-t * 12) + 45;
      const thud = sine(f, t) * Math.exp(-t * 9);
      const slap = (t < 0.04) ? noise() * (1 - t / 0.04) * 0.6 : 0;
      return (thud + slap) * 0.9;
    }
  },

  // 11. Face Slap
  slap: {
    duration: 0.35,
    fn: (t) => {
      const crack = noise() * Math.exp(-t * 22);
      const ring = sine(1200, t) * Math.exp(-t * 15) * 0.3;
      return (crack + ring) * 0.9;
    }
  },

  // 12. Crickets: nocturnal chirping
  crickets: {
    duration: 1.8,
    fn: (t) => {
      const cycle = t % 0.6;
      if (cycle < 0.35) {
        const mod = Math.sin(PI2 * 35 * cycle);
        const chirp = sine(4600 + mod * 400, t) * (mod > 0 ? mod : 0);
        return chirp * 0.45;
      }
      return 0;
    }
  },

  // 13. Rimshot: ba-dum-tss
  rimshot: {
    duration: 1.0,
    fn: (t) => {
      let sig = 0;
      // Ba (0.0s)
      if (t < 0.12) {
        sig += (triangle(180, t) + noise() * 0.2) * Math.exp(-t * 25);
      }
      // Dum (0.16s)
      if (t >= 0.16 && t < 0.32) {
        const t2 = t - 0.16;
        sig += (triangle(140, t2) + noise() * 0.3) * Math.exp(-t2 * 22);
      }
      // Tss (0.36s)
      if (t >= 0.36) {
        const t3 = t - 0.36;
        sig += noise() * Math.exp(-t3 * 7) * 0.7;
      }
      return sig * 0.85;
    }
  },

  // 14. Victory Fanfare
  victory: {
    duration: 1.6,
    fn: (t) => {
      const notes = [
        { f: 523.25, start: 0, end: 0.14 },
        { f: 523.25, start: 0.14, end: 0.28 },
        { f: 523.25, start: 0.28, end: 0.42 },
        { f: 659.25, start: 0.42, end: 0.60 },
        { f: 783.99, start: 0.60, end: 0.82 },
        { f: 1046.50, start: 0.82, end: 1.55 }
      ];
      for (const n of notes) {
        if (t >= n.start && t < n.end) {
          const loc = t - n.start;
          const dur = n.end - n.start;
          const env = (1 - loc / dur) * (loc < 0.02 ? loc / 0.02 : 1);
          return (saw(n.f, t) * 0.5 + square(n.f, t) * 0.3 + sine(n.f, t) * 0.2) * env * 0.75;
        }
      }
      return 0;
    }
  },

  // 15. Quest Complete
  quest: {
    duration: 1.3,
    fn: (t) => {
      const freqs = [587.33, 739.99, 880, 1174.66];
      let sig = 0;
      freqs.forEach((f, idx) => {
        const st = idx * 0.12;
        if (t >= st) {
          const loc = t - st;
          sig += (sine(f, loc) + sine(f * 2, loc) * 0.3) * Math.exp(-loc * 4);
        }
      });
      return sig * 0.6;
    }
  },

  // 16. Shield Break: crystal impact
  shieldbreak: {
    duration: 0.75,
    fn: (t) => {
      const glass = (sine(2400, t) + sine(3150, t) * 0.8 + sine(4200, t) * 0.6) * Math.exp(-t * 9);
      const thud = sine(120, t) * Math.exp(-t * 14);
      const crack = noise() * Math.exp(-t * 18) * 0.6;
      return (glass + thud + crack) * 0.7;
    }
  },

  // 17. Zelda Secret Discovery: 8-note rising jingle
  zelda: {
    duration: 1.4,
    fn: (t) => {
      const notes = [440, 466.16, 493.88, 523.25, 587.33, 659.25, 698.46, 783.99];
      const step = 0.09;
      const idx = Math.min(notes.length - 1, Math.floor(t / step));
      if (t < step * notes.length) {
        const loc = t - idx * step;
        const f = notes[idx];
        const env = Math.exp(-loc * 5);
        return (square(f, t) * 0.4 + sine(f, t) * 0.4) * env * 0.75;
      }
      return 0;
    }
  },

  // 18. Skyrim Level Up
  skyrim: {
    duration: 1.8,
    fn: (t) => {
      const f1 = 110;
      const f2 = 164.81;
      const f3 = 220;
      const env = Math.min(1, t * 2) * Math.exp(-t * 0.7);
      const choir = (sine(f1, t) * 0.4 + sine(f2, t) * 0.3 + sine(f3, t) * 0.3 + saw(f3 * 1.5, t) * 0.15);
      return choir * env * 0.8;
    }
  },

  // 19. Pacman Waka / Death
  pacman: {
    duration: 1.1,
    fn: (t) => {
      if (t < 0.6) {
        const wakaF = 380 + Math.sin(PI2 * 12 * t) * 140;
        return square(wakaF, t) * 0.45;
      } else {
        const t2 = t - 0.6;
        const downF = 600 * Math.exp(-t2 * 4) + 60;
        return saw(downF, t2) * Math.exp(-t2 * 2.5) * 0.5;
      }
    }
  },

  // 20. 1-Up Extra Life
  oneup: {
    duration: 0.6,
    fn: (t) => {
      const notes = [659.25, 783.99, 1318.51, 1046.50, 1174.66, 1567.98];
      const step = 0.08;
      const idx = Math.min(notes.length - 1, Math.floor(t / step));
      if (t < step * notes.length) {
        const loc = t - idx * step;
        return square(notes[idx], t) * Math.exp(-loc * 7) * 0.45;
      }
      return 0;
    }
  },

  // 21. Price is Right Failhorn: wah-wah-wah-waaaah
  failhorn: {
    duration: 2.3,
    fn: (t) => {
      const parts = [
        { f: 311.13, start: 0, end: 0.4 },     // Eb4
        { f: 293.66, start: 0.45, end: 0.85 },  // D4
        { f: 277.18, start: 0.90, end: 1.30 },  // Db4
        { f: 261.63, start: 1.35, end: 2.25 }   // C4 down glide
      ];
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        if (t >= p.start && t < p.end) {
          const loc = t - p.start;
          let f = p.f;
          if (i === 3) {
            f = p.f * Math.exp(-loc * 0.25); // sad slide down
          }
          const tremolo = 1 + Math.sin(PI2 * 7 * loc) * 0.25;
          const horn = (saw(f, t) * 0.6 + square(f, t) * 0.25);
          return horn * tremolo * Math.exp(-loc * 1.2) * 0.7;
        }
      }
      return 0;
    }
  },

  // 22. Wrong Answer X Buzzer
  buzzerwrong: {
    duration: 0.8,
    fn: (t) => {
      const f1 = 130;
      const f2 = 138; // discordant detuning
      const buz = (saw(f1, t) * 0.5 + saw(f2, t) * 0.5) * Math.exp(-t * 1.6);
      return Math.tanh(buz * 1.5) * 0.8;
    }
  },

  // 23. Twitch Sub Fanfare
  subhorn: {
    duration: 1.1,
    fn: (t) => {
      const notes = [440, 554.37, 659.25];
      let sig = 0;
      notes.forEach((f, i) => {
        const st = i * 0.08;
        if (t >= st) {
          const loc = t - st;
          sig += (saw(f, loc) * 0.5 + square(f, loc) * 0.3) * Math.exp(-loc * 3.2);
        }
      });
      return sig * 0.65;
    }
  },

  // 24. Hype Train Whistle
  hypetrain: {
    duration: 1.2,
    fn: (t) => {
      const ch1 = saw(523.25, t) * 0.4;
      const ch2 = saw(659.25, t) * 0.4;
      const hiss = noise() * 0.15;
      const env = Math.min(1, t * 6) * Math.exp(-t * 1.4);
      return (ch1 + ch2 + hiss) * env * 0.7;
    }
  },

  // 25. Mod Bann-Hammer: judge gavel impact
  modhammer: {
    duration: 0.9,
    fn: (t) => {
      const f = 240 * Math.exp(-t * 16) + 40;
      const thud = triangle(f, t) * Math.exp(-t * 8);
      const slap = (t < 0.03) ? noise() * 0.8 : 0;
      return (thud + slap) * 0.85;
    }
  },

  // 26. Stadium Crowd Roar
  crowd: {
    duration: 2.2,
    fn: (t) => {
      const env = Math.sin(Math.min(Math.PI, (t / 2.2) * Math.PI));
      const roar = (noise() * 0.7 + sine(220 + Math.sin(t * 10) * 80, t) * 0.3);
      return roar * env * 0.65;
    }
  },

  // 27. Bits Cheer Fanfare: sparkling coins
  cheerbits: {
    duration: 1.1,
    fn: (t) => {
      const pitches = [1318.51, 1567.98, 2093.00, 2637.02, 3135.96];
      let sig = 0;
      pitches.forEach((f, i) => {
        const st = i * 0.07;
        if (t >= st) {
          const loc = t - st;
          sig += sine(f, loc) * Math.exp(-loc * 6);
        }
      });
      return sig * 0.55;
    }
  },

  // 28. Boxing Ring Bell
  bell: {
    duration: 1.6,
    fn: (t) => {
      const strike = (sine(1250, t) * 0.6 + sine(1250 * 2.1, t) * 0.25 + sine(1250 * 3.4, t) * 0.15);
      return strike * Math.exp(-t * 2.6) * 0.85;
    }
  },

  // 29. Anime NANI: high tension discovery
  nani: {
    duration: 0.75,
    fn: (t) => {
      const f = 500 * Math.exp(t * 2.2);
      const env = (t < 0.05 ? t / 0.05 : 1) * Math.exp(-t * 2.2);
      return saw(f, t) * env * 0.7;
    }
  },

  // 30. Anime UWU Chime
  uwu: {
    duration: 0.65,
    fn: (t) => {
      const freqs = [739.99, 1108.73, 1479.98];
      let sig = 0;
      freqs.forEach((f, i) => {
        const st = i * 0.09;
        if (t >= st) {
          const loc = t - st;
          sig += (sine(f, loc) + sine(f * 2, loc) * 0.2) * Math.exp(-loc * 5);
        }
      });
      return sig * 0.65;
    }
  },

  // 31. Ara Ara Melody
  araara: {
    duration: 1.3,
    fn: (t) => {
      const notes = [659.25, 587.33, 523.25, 440];
      const step = 0.22;
      const idx = Math.min(notes.length - 1, Math.floor(t / step));
      const loc = t - idx * step;
      return triangle(notes[idx], t) * Math.exp(-loc * 4) * 0.7;
    }
  },

  // 32. Tuturu Greeting
  tuturu: {
    duration: 0.75,
    fn: (t) => {
      const notes = [739.99, 880, 739.99];
      const step = 0.14;
      const idx = Math.min(notes.length - 1, Math.floor(t / step));
      const loc = t - idx * step;
      return (sine(notes[idx], t) + triangle(notes[idx], t) * 0.3) * Math.exp(-loc * 5) * 0.7;
    }
  },

  // 33. Anime Sparkle Wow
  wowanime: {
    duration: 1.2,
    fn: (t) => {
      const sweep = 800 + Math.sin(t * 15) * 400;
      const shimmer = sine(sweep, t) * Math.exp(-t * 2.5);
      const chime = sine(2400, t) * Math.exp(-t * 4) * 0.4;
      return (shimmer + chime) * 0.75;
    }
  },

  // 34. Triple MLG Airhorn
  airhorn2: {
    duration: 1.4,
    fn: (t) => {
      const blasts = [0, 0.25, 0.55];
      let sig = 0;
      blasts.forEach((st) => {
        if (t >= st && t < st + 0.22) {
          const loc = t - st;
          const f = 466.16; // Bb4
          const horn = (saw(f, loc) * 0.5 + square(f * 1.01, loc) * 0.5);
          sig += horn * (loc < 0.02 ? loc / 0.02 : 1) * (1 - loc / 0.22);
        }
      });
      return sig * 0.7;
    }
  },

  // 35. Camera Shutter Click
  camera: {
    duration: 0.45,
    fn: (t) => {
      let sig = 0;
      if (t < 0.05) sig += noise() * (1 - t / 0.05) * 0.8;
      if (t >= 0.12 && t < 0.20) {
        const t2 = t - 0.12;
        sig += noise() * (1 - t2 / 0.08) * 0.6;
      }
      return sig * 0.85;
    }
  },

  // 36. Referee Whistle
  whistle: {
    duration: 0.85,
    fn: (t) => {
      const flutter = 1 + Math.sin(PI2 * 28 * t) * 0.3;
      const w1 = sine(2600 * flutter, t) * 0.5;
      const w2 = sine(2850 * flutter, t) * 0.5;
      const env = (t < 0.05 ? t / 0.05 : 1) * Math.exp(-t * 1.8);
      return (w1 + w2) * env * 0.65;
    }
  },

  // 37. Sci-Fi Plasma Blaster
  laser2: {
    duration: 0.4,
    fn: (t) => {
      const f = 3500 * Math.exp(-t * 12) + 150;
      return saw(f, t) * Math.exp(-t * 8) * 0.75;
    }
  },

  // 38. Standing Ovation
  applause2: {
    duration: 2.2,
    fn: (t) => {
      const env = Math.min(1, t * 3) * Math.exp(-t * 0.8);
      const claps = noise() * (1 + Math.sin(t * 40) * 0.3);
      return claps * env * 0.6;
    }
  },

  // 39. RPG Power Up
  levelup2: {
    duration: 1.1,
    fn: (t) => {
      const notes = [523.25, 659.25, 783.99, 1046.50, 1318.51];
      const step = 0.11;
      const idx = Math.min(notes.length - 1, Math.floor(t / step));
      const loc = t - idx * step;
      return (triangle(notes[idx], t) * 0.7 + sine(notes[idx] * 2, t) * 0.3) * Math.exp(-loc * 4) * 0.75;
    }
  },

  // 40. Magic Wand Sparkle
  magic: {
    duration: 1.3,
    fn: (t) => {
      const sweep = 1200 + t * 1800;
      const sparkle = sine(sweep, t) * (1 + Math.sin(PI2 * 20 * t) * 0.5) * Math.exp(-t * 2.2);
      return sparkle * 0.65;
    }
  }
};

let count = 0;
for (const [id, config] of Object.entries(generators)) {
  writeWav(id, config.duration, SR, config.fn);
  count++;
}

console.log(`Successfully generated ${count} sound files (.wav and .mp3) in public/sounds!`);
