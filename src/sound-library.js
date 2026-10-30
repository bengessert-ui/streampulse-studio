// ==========================================================================
// BUILT-IN SOUNDBOARD LIBRARY (35+ SOUNDS)
// Kategorien: Meme & Viral, Retro Gaming, Stream Alerts, Fun & Voice
// ==========================================================================

const BUILTIN_SOUNDS = [
  // --- MEME & VIRAL ---
  {
    id: 'airhorn',
    name: 'Airhorn Fanfare',
    icon: '📢',
    category: 'meme',
    triggers: ['!airhorn', '!horn', 'airhorn'],
    synthType: 'airhorn',
    desc: 'Klassisches MLG / Hype Airhorn Fanfare'
  },
  {
    id: 'bruh',
    name: 'Bruh Moment',
    icon: '🗿',
    category: 'meme',
    triggers: ['!bruh', 'bruh'],
    synthType: 'bruh',
    desc: 'Tiefer trockener Bruh-Sound'
  },
  {
    id: 'wow',
    name: 'Anime Wow',
    icon: '✨',
    category: 'meme',
    triggers: ['!wow', 'wow'],
    synthType: 'wow',
    desc: 'Heller glitzernder Wow-Akkord'
  },
  {
    id: 'fail',
    name: 'Sad Trombone (Fail)',
    icon: '🎺',
    category: 'meme',
    triggers: ['!fail', '!rip', 'rip', 'fail'],
    synthType: 'fail',
    desc: 'Traurige Posaune Womp-Womp-Waa'
  },
  {
    id: 'gg',
    name: 'GG Fanfare',
    icon: '🏆',
    category: 'meme',
    triggers: ['!gg', 'gg', 'good game'],
    synthType: 'gg',
    desc: 'Epischer Sieg-Akkord für gute Runden'
  },
  {
    id: 'rimshot',
    name: 'Ba-Dum-Tss (Joke)',
    icon: '🥁',
    category: 'meme',
    triggers: ['!joke', '!rimshot', 'badumtss'],
    synthType: 'rimshot',
    desc: 'Schlagzeug-Pointe für Flachwitze'
  },
  {
    id: 'sheesh',
    name: 'Sheesh Pitch',
    icon: '🥶',
    category: 'meme',
    triggers: ['!sheesh', 'sheesh'],
    synthType: 'sheesh',
    desc: 'Aufsteigender Hype Sheesh-Ton'
  },
  {
    id: 'nani',
    name: 'Nani?! Shock',
    icon: '⚡',
    category: 'meme',
    triggers: ['!nani', '!what', 'nani'],
    synthType: 'nani',
    desc: 'Dramatischer Anime-Schock-Akkord'
  },
  {
    id: 'sus',
    name: 'Sus / Among Us',
    icon: '📮',
    category: 'meme',
    triggers: ['!sus', 'sus', 'impostor'],
    synthType: 'sus',
    desc: 'Unheimlicher Staccato-Klang'
  },
  {
    id: 'emotional',
    name: 'Emotional Damage',
    icon: '💔',
    category: 'meme',
    triggers: ['!emotional', '!damage'],
    synthType: 'emotional',
    desc: 'Dramatischer Streicher-Crash'
  },

  // --- RETRO GAMING & ARCADE ---
  {
    id: 'coin',
    name: '8-Bit Retro Coin',
    icon: '🪙',
    category: 'gaming',
    triggers: ['!coin', 'coin', '!gold'],
    synthType: 'coin',
    desc: 'Klassische Super Mario Arcade-Münze'
  },
  {
    id: '1up',
    name: '1-Up / Level Up',
    icon: '🍄',
    category: 'gaming',
    triggers: ['!level', '!1up', '!levelup'],
    synthType: '1up',
    desc: 'Fröhliche aufsteigende Arpeggio-Tonleiter'
  },
  {
    id: 'victory',
    name: 'Victory Jingle',
    icon: '👑',
    category: 'gaming',
    triggers: ['!win', '!victory', 'win'],
    synthType: 'victory',
    desc: '8-Bit RPG Sieges-Hymne'
  },
  {
    id: 'gameover',
    name: 'Game Over / Death',
    icon: '☠️',
    category: 'gaming',
    triggers: ['!death', '!gameover', 'tot'],
    synthType: 'gameover',
    desc: 'Absteigende 8-Bit Todes-Tonleiter'
  },
  {
    id: 'laser',
    name: 'Sci-Fi Laser Gun',
    icon: '🔫',
    category: 'gaming',
    triggers: ['!laser', '!pew', 'pewpew'],
    synthType: 'laser',
    desc: 'Schneller Pew-Pew Laser-Schuss'
  },
  {
    id: 'explosion',
    name: 'Mega Explosion',
    icon: '💥',
    category: 'gaming',
    triggers: ['!boom', '!explosion', 'boom'],
    synthType: 'explosion',
    desc: 'Wuchtiger Bassexplosions-Klang'
  },
  {
    id: 'hitmarker',
    name: 'Hitmarker Click',
    icon: '🎯',
    category: 'gaming',
    triggers: ['!hit', 'hitmarker'],
    synthType: 'hitmarker',
    desc: 'Befriedigender Shooter-Treffer-Tick'
  },
  {
    id: 'headshot',
    name: 'Headshot Ding',
    icon: '🏹',
    category: 'gaming',
    triggers: ['!headshot', 'headshot'],
    synthType: 'headshot',
    desc: 'Metallisches Klingeln für Headshots'
  },
  {
    id: 'punch',
    name: 'Heavy Smack / Punch',
    icon: '🥊',
    category: 'gaming',
    triggers: ['!punch', '!bonk', 'punch'],
    synthType: 'punch',
    desc: 'Kräftiger Comic-Schlag-Sound'
  },
  {
    id: 'jump',
    name: 'Retro Jump',
    icon: '🦘',
    category: 'gaming',
    triggers: ['!jump', 'hop'],
    synthType: 'jump',
    desc: 'Kurzer aufsteigender Sprung-Bogen'
  },

  // --- STREAM ALERTS & CHIMES ---
  {
    id: 'bell',
    name: 'Ding-Dong Chime',
    icon: '🔔',
    category: 'alerts',
    triggers: ['!bell', '!dingdong', 'dingdong'],
    synthType: 'bell',
    desc: 'Saubere zweistimmige Türklingel'
  },
  {
    id: 'discord',
    name: 'Discord Ping',
    icon: '💬',
    category: 'alerts',
    triggers: ['!ping', '!discordping', 'ping'],
    synthType: 'discord',
    desc: 'Der bekannte kurze Benachrichtigungston'
  },
  {
    id: 'bits',
    name: 'Twitch Bits Sparkle',
    icon: '💎',
    category: 'alerts',
    triggers: ['!bits', '!cheer', 'bits'],
    synthType: 'bits',
    desc: 'Glitzernde Kristall-Akkorde für Spenden'
  },
  {
    id: 'train',
    name: 'Hype Train Whistle',
    icon: '🚂',
    category: 'alerts',
    triggers: ['!train', '!hypetrain', 'hype'],
    synthType: 'train',
    desc: 'Dampflok-Pfeife für Hype-Trains'
  },
  {
    id: 'money',
    name: 'Cha-Ching Cash',
    icon: '💰',
    category: 'alerts',
    triggers: ['!cash', '!money', 'stonks'],
    synthType: 'money',
    desc: 'Registrierkassen-Klick und Münzklingeln'
  },
  {
    id: 'tada',
    name: 'Tadaa Fanfare',
    icon: '🎉',
    category: 'alerts',
    triggers: ['!tada', '!tadaa', 'tada'],
    synthType: 'tada',
    desc: 'Fröhlicher Enthüllungs-Tusch'
  },
  {
    id: 'secret',
    name: 'Secret Unlocked',
    icon: '🗝️',
    category: 'alerts',
    triggers: ['!secret', '!quest'],
    synthType: 'secret',
    desc: 'Zelda-artiges Rätsel-Lösungs-Jingle'
  },

  // --- FUN, VOICE & FX ---
  {
    id: 'applause',
    name: 'Crowd Applause',
    icon: '👏',
    category: 'fun',
    triggers: ['!applause', '!cheers', 'klatsch'],
    synthType: 'applause',
    desc: 'Jubel und Beifall aus dem Publikum'
  },
  {
    id: 'evillaugh',
    name: 'Evil Laugh (Muahaha)',
    icon: '😈',
    category: 'fun',
    triggers: ['!evil', '!muahaha'],
    synthType: 'evillaugh',
    desc: 'Finsteres 8-Bit Bösewicht-Lachen'
  },
  {
    id: 'boing',
    name: 'Cartoon Boing',
    icon: '🌀',
    category: 'fun',
    triggers: ['!boing', 'boing'],
    synthType: 'boing',
    desc: 'Federnder Cartoon-Gummiband-Sound'
  },
  {
    id: 'scratch',
    name: 'Record Scratch',
    icon: '💿',
    category: 'fun',
    triggers: ['!scratch', '!pause', 'halt'],
    synthType: 'scratch',
    desc: 'Plötzlicher DJ-Vinyl-Stopp'
  },
  {
    id: 'alarm',
    name: 'Red Alert Siren',
    icon: '🚨',
    category: 'fun',
    triggers: ['!alarm', '!siren', 'panik'],
    synthType: 'alarm',
    desc: 'Wobbelnde Sci-Fi Notfall-Sirene'
  },
  {
    id: 'crickets',
    name: 'Awkward Crickets',
    icon: '🦗',
    category: 'fun',
    triggers: ['!crickets', '!grillen', 'peinlich'],
    synthType: 'crickets',
    desc: 'Zirpen bei peinlicher Stille'
  },
  {
    id: 'drama',
    name: 'Dun-Dun-Dun Dramatic',
    icon: '🎬',
    category: 'fun',
    triggers: ['!drama', '!dundundun'],
    synthType: 'drama',
    desc: 'Drei dramatische Donnerschläge'
  },
  {
    id: 'fart',
    name: 'Funny Wet Squeak',
    icon: '💨',
    category: 'fun',
    triggers: ['!wet', '!oops', 'upsi'],
    synthType: 'fart',
    desc: 'Witziger kurzer Cartoon-Quietscher'
  }
];

module.exports = {
  BUILTIN_SOUNDS
};
