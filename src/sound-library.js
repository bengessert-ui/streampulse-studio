// ==========================================================================
// STREAMPULSE STUDIO - ECHTE SOUNDBOARD SOUND-BIBLIOTHEK (35 SOUNDS)
// Echte Audio-Dateien (MP3/WAV) aus public/sounds/ • 100% Offline & Authentisch
// ==========================================================================

const BUILTIN_SOUNDS = [
  // --- VIRALE MEMES & KLASSIKER ---
  {
    id: 'airhorn',
    name: 'MLG Airhorn',
    icon: '📢',
    category: 'meme',
    triggers: ['!airhorn', '!horn', 'airhorn'],
    audioSrc: '/sounds/airhorn.mp3',
    desc: 'Originales Hype MLG Airhorn Fanfare'
  },
  {
    id: 'bruh',
    name: 'Bruh Moment',
    icon: '🗿',
    category: 'meme',
    triggers: ['!bruh', 'bruh'],
    audioSrc: '/sounds/bruh.mp3',
    desc: 'Das weltbekannte tiefe Bruh'
  },
  {
    id: 'fail',
    name: 'Sad Trombone (Fail)',
    icon: '🎺',
    category: 'meme',
    triggers: ['!fail', '!rip', 'rip', 'fail'],
    audioSrc: '/sounds/fail.mp3',
    desc: 'Traurige Posaune Womp-Womp-Waa'
  },
  {
    id: 'sheesh',
    name: 'Sheesh',
    icon: '🥶',
    category: 'meme',
    triggers: ['!sheesh', 'sheesh'],
    audioSrc: '/sounds/sheesh.mp3',
    desc: 'Originaler Sheesh Sound'
  },
  {
    id: 'siu',
    name: 'Ronaldo SIUUU',
    icon: '⚽',
    category: 'meme',
    triggers: ['!siu', '!siuu', 'siu'],
    audioSrc: '/sounds/siu.mp3',
    desc: 'Cristiano Ronaldo SIUUU Jubel'
  },
  {
    id: 'papatastisch',
    name: 'Papatastisch',
    icon: '👑',
    category: 'meme',
    triggers: ['!papatastisch', '!papa'],
    audioSrc: '/sounds/papatastisch.mp3',
    desc: 'Papatastisch Meme von Papaplatte'
  },
  {
    id: 'emotional',
    name: 'Emotional Damage',
    icon: '💔',
    category: 'meme',
    triggers: ['!damage', '!emotional'],
    audioSrc: '/sounds/emotional_damage.mp3',
    desc: 'Originaler Emotional Damage Ausruf'
  },
  {
    id: 'egal',
    name: 'Michael Wendler Egal',
    icon: '🤷',
    category: 'meme',
    triggers: ['!egal'],
    audioSrc: '/sounds/egal.mp3',
    desc: 'Egal! Wendler Meme'
  },
  {
    id: 'directed_by',
    name: 'Directed by Robert',
    icon: '🎬',
    category: 'meme',
    triggers: ['!directed', '!curb'],
    audioSrc: '/sounds/directed_by.mp3',
    desc: 'Curb Your Enthusiasm Meme Outro'
  },
  {
    id: 'marcel_davis',
    name: 'Marcel D\'Avis 1&1',
    icon: '📞',
    category: 'meme',
    triggers: ['!marcel', '!1und1'],
    audioSrc: '/sounds/marcel_davis.mp3',
    desc: 'Hallo ich bin Marcel D\'Avis von 1&1'
  },
  {
    id: 'kranplaetze',
    name: 'Kranplätze Verdichten',
    icon: '🏗️',
    category: 'meme',
    triggers: ['!kran', '!ronny'],
    audioSrc: '/sounds/kranplaetze.mp3',
    desc: 'Kranplätze müssen verdichtet sein!'
  },
  {
    id: 'tanzverbot',
    name: 'Tanzi Klatscht',
    icon: '👏',
    category: 'meme',
    triggers: ['!tanzi', '!klatschen'],
    audioSrc: '/sounds/tanzverbot.mp3',
    desc: 'Tanzverbot Klatschen Meme'
  },
  {
    id: 'bodenlos',
    name: 'Bodenlos',
    icon: '🤦',
    category: 'meme',
    triggers: ['!bodenlos'],
    audioSrc: '/sounds/bodenlos.mp3',
    desc: 'Jugendwort des Jahres: Bodenlos!'
  },
  {
    id: 'digga',
    name: 'Digga Was?!',
    icon: '🧢',
    category: 'meme',
    triggers: ['!digga'],
    audioSrc: '/sounds/digga.mp3',
    desc: 'Digga Sprachsound'
  },
  {
    id: 'sus',
    name: 'Among Us Sus',
    icon: '📮',
    category: 'meme',
    triggers: ['!sus', '!impostor', 'sus'],
    audioSrc: '/sounds/sus.mp3',
    desc: 'Among Us Sabotage / Sus Sting'
  },
  {
    id: 'alarm',
    name: 'Alarm Stufe Rot',
    icon: '🚨',
    category: 'meme',
    triggers: ['!alarm'],
    audioSrc: '/sounds/alarm.mp3',
    desc: 'Alarm! Alarm! Sirene'
  },
  {
    id: 'quack',
    name: 'Ente Quack',
    icon: '🦆',
    category: 'meme',
    triggers: ['!quack', '!ente'],
    audioSrc: '/sounds/quack.mp3',
    desc: 'Lustiges Quietschenten-Quaken'
  },
  {
    id: 'boing',
    name: 'Cartoon Boing',
    icon: '🌀',
    category: 'meme',
    triggers: ['!boing'],
    audioSrc: '/sounds/boing.mp3',
    desc: 'Klassische Cartoon Sprungfeder'
  },
  {
    id: 'fart',
    name: 'Meme Furz',
    icon: '💨',
    category: 'meme',
    triggers: ['!fart', '!furz'],
    audioSrc: '/sounds/fart.mp3',
    desc: 'Trockener Meme Furz-Sound'
  },
  {
    id: 'laugh',
    name: 'Sitcom Lachen',
    icon: '😂',
    category: 'meme',
    triggers: ['!laugh', '!lol', '!haha'],
    audioSrc: '/sounds/laugh.mp3',
    desc: 'Publikum lacht über deinen Witz'
  },
  {
    id: 'wow',
    name: 'Anime Wow',
    icon: '✨',
    category: 'meme',
    triggers: ['!wow', 'wow'],
    audioSrc: '/sounds/wow.mp3',
    desc: 'Kultiger Anime Wow Sound'
  },
  {
    id: 'yeet',
    name: 'Yeet!',
    icon: '🚀',
    category: 'meme',
    triggers: ['!yeet'],
    audioSrc: '/sounds/yeet.mp3',
    desc: 'Kraftvolles YEET!'
  },
  {
    id: 'buzzer',
    name: 'Wrong Buzzer',
    icon: '❌',
    category: 'meme',
    triggers: ['!buzzer', '!falsch'],
    audioSrc: '/sounds/buzzer.mp3',
    desc: 'Quizshow Falsch-Buzzer'
  },

  // --- STREAM ALERTS & REACTION ---
  {
    id: 'cash',
    name: 'Ka-Ching (Spende)',
    icon: '💰',
    category: 'alert',
    triggers: ['!cash', '!money', '!spende'],
    audioSrc: '/sounds/cash.mp3',
    desc: 'Registrierkasse Ka-Ching'
  },
  {
    id: 'win',
    name: 'Sieges-Jingle',
    icon: '🏆',
    category: 'alert',
    triggers: ['!win', '!gg', '!gewonnen'],
    audioSrc: '/sounds/win.mp3',
    desc: 'Sieg-Fanfare für gewonnene Runden'
  },
  {
    id: 'drama',
    name: 'Inception Drama Braam',
    icon: '⚡',
    category: 'alert',
    triggers: ['!drama', '!omg'],
    audioSrc: '/sounds/drama.mp3',
    desc: 'Dramatischer Inception Bass-Hit'
  },
  {
    id: 'siren',
    name: 'Polizei Sirene',
    icon: '🚓',
    category: 'alert',
    triggers: ['!siren', '!police'],
    audioSrc: '/sounds/siren.mp3',
    desc: 'Amerikanische Polizei-Sirene'
  },
  {
    id: 'applause',
    name: 'Applaus & Jubel',
    icon: '👏',
    category: 'alert',
    triggers: ['!clap', '!applaus'],
    audioSrc: '/sounds/applause.mp3',
    desc: 'Beifall des Publikums'
  },
  {
    id: 'ding',
    name: 'Service Glocke',
    icon: '🔔',
    category: 'alert',
    triggers: ['!ding'],
    audioSrc: '/sounds/ding.mp3',
    desc: 'Heller Ding-Glockenton'
  },
  {
    id: 'drumroll',
    name: 'Trommelwirbel',
    icon: '🥁',
    category: 'alert',
    triggers: ['!drumroll', '!trommel'],
    audioSrc: '/sounds/drumroll.mp3',
    desc: 'Spannender Trommelwirbel'
  },

  // --- RETRO GAMING & 8-BIT ---
  {
    id: 'coin',
    name: '8-Bit Retro Coin',
    icon: '🪙',
    category: 'retro',
    triggers: ['!coin', 'münze'],
    audioSrc: '/sounds/coin.wav',
    desc: 'Mario-Style 8-Bit Münz-Aufheben'
  },
  {
    id: 'levelup',
    name: '8-Bit Level Up',
    icon: '⭐',
    category: 'retro',
    triggers: ['!levelup', '!level'],
    audioSrc: '/sounds/levelup.wav',
    desc: 'Retro RPG Levelaufstieg Fanfare'
  },
  {
    id: 'laser',
    name: 'Laser Blaster',
    icon: '🔫',
    category: 'retro',
    triggers: ['!laser', '!pew'],
    audioSrc: '/sounds/laser.wav',
    desc: 'Arcade Space Invaders Laser Schuss'
  },
  {
    id: 'jump',
    name: 'Retro Sprung',
    icon: '🦘',
    category: 'retro',
    triggers: ['!jump', '!hop'],
    audioSrc: '/sounds/jump.wav',
    desc: 'Klassischer Plattformer-Sprung'
  },
  {
    id: 'gameover',
    name: 'Retro Game Over',
    icon: '☠️',
    category: 'retro',
    triggers: ['!gameover'],
    audioSrc: '/sounds/gameover.wav',
    desc: 'Klassischer Game Over Jingle'
  }
];

function getAllBuiltinSounds() {
  return BUILTIN_SOUNDS;
}

function findSoundById(id) {
  return BUILTIN_SOUNDS.find((s) => s.id === id);
}

function findSoundByTrigger(triggerText) {
  if (!triggerText) return null;
  const clean = triggerText.trim().toLowerCase();
  return BUILTIN_SOUNDS.find((s) => s.triggers && s.triggers.some((t) => t.toLowerCase() === clean));
}

module.exports = {
  BUILTIN_SOUNDS,
  getAllBuiltinSounds,
  findSoundById,
  findSoundByTrigger
};
