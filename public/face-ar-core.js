// ==========================================================================
// STREAMPULSE STUDIO - 478-POINT 3D FACE LANDMARK & BLENDSHAPE AR ENGINE (v5.4.0)
// Powered by Local MediaPipe FaceLandmarker (478 3D Landmarks + 52 ARKit Blendshapes)
// Locks every filter directly onto eyes, nose, lips, cheeks, temples, jawline & head roll!
// ==========================================================================
(function (root) {
  'use strict';

  const FACE_FILTER_CATALOG = [
    { id: 'none', name: 'Original (Aus)', icon: '🎥', category: 'video', triggers: [], desc: 'Unverändertes Kamerabild ohne Effekt.' },

    // --- 32 ECHTE 3D UV FACE-MESH MASKEN (468 Vertices · 898 WebGL2 3D-Dreiecke · Wickeln sich wie Snapchat 3D auf deine Haut!) ---
    { id: 'mesh_joker', name: '3D Joker / Horror-Clown', icon: '🃏', category: 'mesh3d', triggers: ['🧊 3D UV-Mesh', '😊 Lächeln'], desc: 'Echtes 3D Face-Mesh: Weiße Schminke, blaue Augen-Dreiecke & rote Joker-Narben kleben 1:1 auf deiner Haut!' },
    { id: 'mesh_skull_sugar', name: '3D Zuckerschädel (Muertos)', icon: '💀', category: 'mesh3d', triggers: ['🧊 3D UV-Mesh', '😮 Mund'], desc: 'Dia de los Muertos 3D-Bemalung mit Blumen-Augen & vernähten Zähnen — öffnet sich echt beim Reden!' },
    { id: 'mesh_cyber_circuit', name: '3D Cyberpunk 2077 Chrom', icon: '🤖', category: 'mesh3d', triggers: ['🧊 3D UV-Mesh', '✨ 3D-Glanz'], desc: 'Metallische Cyberware-Platten & leuchtende Neon-Leiterbahnen direkt über Wangen, Nase & Kinn!' },
    { id: 'mesh_iron_armor', name: '3D Iron-Titan Rüstung', icon: '🦾', category: 'mesh3d', triggers: ['🧊 3D UV-Mesh', '✨ 3D-Glanz'], desc: 'Gebürstete Gold- & Rot-Metall-Rüstungsmaske mit 3D-Lichtreflexion & leuchtenden Cyan-Augenschlitzen!' },
    { id: 'mesh_spider_hero', name: '3D Spinnen-Held Maske', icon: '🕷️', category: 'mesh3d', triggers: ['🧊 3D UV-Mesh', '🧠 478-Track'], desc: 'Komplette rote 3D-Spinnennetz-Maske exakt vom Nasenrücken ausstrahlend mit weißen Helden-Linsen!' },
    { id: 'mesh_venom', name: '3D Symbiont (Half-Face)', icon: '🖤', category: 'mesh3d', triggers: ['🧊 3D UV-Mesh', '😮 Mund'], desc: 'Schwarzer Symbiont kriecht über die halbe 3D-Gesichtsseite mit weißem Monster-Auge & Reißzähnen!' },
    { id: 'mesh_tiger', name: '3D Tiger-Gesicht', icon: '🐯', category: 'mesh3d', triggers: ['🧊 3D UV-Mesh', '🧠 478-Track'], desc: '3D-Tigerfell mit schwarzen Streifen, weißer Schnauze & rosa Nase — bewegt sich mit jeder Mimik!' },
    { id: 'mesh_lion', name: '3D Goldener Löwe', icon: '🦁', category: 'mesh3d', triggers: ['🧊 3D UV-Mesh', '🧠 478-Track'], desc: 'Majestätisches 3D-Löwengesicht mit goldener Schattierung & Schnurrhaar-Punkten.' },
    { id: 'mesh_fox', name: '3D Kitsune Fuchs-Maske', icon: '🦊', category: 'mesh3d', triggers: ['🧊 3D UV-Mesh', '🧠 478-Track'], desc: 'Japanische Kitsune-Kriegsmaske in Porzellanweiß & Karmesinrot über Augen & Wangen.' },
    { id: 'mesh_panda', name: '3D Süßer Panda', icon: '🐼', category: 'mesh3d', triggers: ['🧊 3D UV-Mesh', '😊 Lächeln'], desc: 'Knuffiges 3D-Panda-Gesicht mit dunklen Augenringen & rosa Bäckchen.' },
    { id: 'mesh_vampire', name: '3D Vampir-Lord', icon: '🧛', category: 'mesh3d', triggers: ['🧊 3D UV-Mesh', '😮 Mund'], desc: 'Blasse Gothic-Haut, dunkle Smokey-Eyes & Blutspur am Mundwinkel.' },
    { id: 'mesh_zombie', name: '3D Zombie-Apokalypse', icon: '🧟', category: 'mesh3d', triggers: ['🧊 3D UV-Mesh', '😮 Mund'], desc: 'Untote grüne 3D-Hauttextur, Augenringe & vernähte Stirnnarbe.' },
    { id: 'mesh_demon_oni', name: '3D Oni-Dämon Maske', icon: '👹', category: 'mesh3d', triggers: ['🧊 3D UV-Mesh', '✨ 3D-Glanz'], desc: 'Blutrote Oni-Kriegsmaske mit goldenen Brauen & glühenden Lavarissen.' },
    { id: 'mesh_gold_statue', name: '3D 24K Gold-Statue', icon: '🏆', category: 'mesh3d', triggers: ['🧊 3D UV-Mesh', '✨ 3D-Glanz'], desc: 'Flüssiges 24-Karat-Gold über deinem 3D-Gesicht — glänzt realistisch beim Kopf-Drehen!' },
    { id: 'mesh_chrome_liquid', name: '3D T-1000 Chrom-Haut', icon: '🪩', category: 'mesh3d', triggers: ['🧊 3D UV-Mesh', '✨ 3D-Glanz'], desc: 'Spiegelglattes flüssiges Silber-Chrom mit echten 3D-Glanzlichtern auf Wangen & Nase!' },
    { id: 'mesh_ice_queen', name: '3D Frost-König (Eis-Haut)', icon: '🧊', category: 'mesh3d', triggers: ['🧊 3D UV-Mesh', '✨ 3D-Glanz'], desc: 'Kristalline blaue Eishaut mit Schneekristall-Adern auf beiden Wangen.' },
    { id: 'mesh_galaxy_nebula', name: '3D Galaxie-Kosmos', icon: '🌌', category: 'mesh3d', triggers: ['🧊 3D UV-Mesh', '✨ 3D-Glanz'], desc: 'Leuchtender Weltraum-Nebel mit funkelnden Sternen über deiner ganzen 3D-Gesichtskontur.' },
    { id: 'mesh_neon_tribal', name: '3D UV Schwarzlicht Tribal', icon: '⚡', category: 'mesh3d', triggers: ['🧊 3D UV-Mesh', '✨ Leuchtend'], desc: 'Leuchtende Cyan-, Magenta- & Lila-Rave-Bemalung über deiner echten Haut!' },
    { id: 'mesh_camo_tactical', name: '3D Spezialeinheit Tarnung', icon: '🪖', category: 'mesh3d', triggers: ['🧊 3D UV-Mesh', '🧠 478-Track'], desc: 'Taktische Wald- & Schwarz-Tarnfarbe perfekt an dein 3D-Gesicht angepasst.' },
    { id: 'mesh_viking_war', name: '3D Wikinger Kriegsfarbe', icon: '⚔️', category: 'mesh3d', triggers: ['🧊 3D UV-Mesh', '🧠 478-Track'], desc: 'Schwarzes Wikinger-Augenband mit roten Runen auf Wangen & Stirn.' },
    { id: 'mesh_football_de', name: '3D Deutschland Fan-Flagge', icon: '🇩🇪', category: 'mesh3d', triggers: ['🧊 3D UV-Mesh', '🧠 478-Track'], desc: 'Schwarz-Rot-Gold Fahnen gestochen scharf auf beiden Wangen — verrutscht nie!' },
    { id: 'mesh_rainbow_pride', name: '3D Regenbogen-Wangen', icon: '🏳️‍🌈', category: 'mesh3d', triggers: ['🧊 3D UV-Mesh', '😊 Lächeln'], desc: 'Farbenfrohe Regenbogen-Streifen 3D-angepasst auf beiden Wangenknochen.' },
    { id: 'mesh_anime_kawaii', name: '3D Anime-Blush & Pflaster', icon: '🌸', category: 'mesh3d', triggers: ['🧊 3D UV-Mesh', '😊 Lächeln'], desc: 'Süßes Kawaii-Pflaster exakt über dem Nasenrücken + rosiger Anime-Blush!' },
    { id: 'mesh_freckles_sun', name: '3D Sommer-Sommersprossen', icon: '☀️', category: 'mesh3d', triggers: ['🧊 3D UV-Mesh', '🧠 478-Track'], desc: 'Natürliche Sommersprossen & sonnengeküsster Glow über Nase & Wangen.' },
    { id: 'mesh_goth_glam', name: '3D E-Girl / Goth Liner', icon: '🖤', category: 'mesh3d', triggers: ['🧊 3D UV-Mesh', '😉 Blinzeln'], desc: 'Scharfer Winged-Eyeliner, dunkle Lippen & kleine schwarze Herzen unter beiden Augen.' },
    { id: 'mesh_pirate_scar', name: '3D Pirat (Augenklappe)', icon: '🏴‍☠️', category: 'mesh3d', triggers: ['🧊 3D UV-Mesh', '🧠 478-Track'], desc: 'Leder-Augenklappe mit Riemen + tiefe Kampfnarbe exakt über deiner Wange!' },
    { id: 'mesh_mime', name: '3D Pariser Pantomime', icon: '🎭', category: 'mesh3d', triggers: ['🧊 3D UV-Mesh', '😮 Mund'], desc: 'Klassische weiße Pantomime-Schminke mit Träne & geschwungenen Brauen.' },
    { id: 'mesh_avatar_navi', name: '3D Na\'vi Alien-Haut', icon: '🔵', category: 'mesh3d', triggers: ['🧊 3D UV-Mesh', '✨ Leuchtend'], desc: 'Leuchtend blaue Alien-Haut mit biolumineszenten weißen Punkten auf Nase & Wangen!' },
    { id: 'mesh_hulk_rage', name: '3D Gamma-Monster Haut', icon: '💚', category: 'mesh3d', triggers: ['🧊 3D UV-Mesh', '😮 Mund'], desc: 'Kraftvolle grüne Monster-Haut mit zornigen Stirnadern!' },
    { id: 'mesh_mummy', name: '3D Mumien-Bandagen', icon: '🧻', category: 'mesh3d', triggers: ['🧊 3D UV-Mesh', '🧠 478-Track'], desc: 'Antike Leinen-Bandagen wickeln sich 3D um dein ganzes Gesicht mit freien Augen!' },
    { id: 'mesh_corpse_bride', name: '3D Geister-Phantom', icon: '💙', category: 'mesh3d', triggers: ['🧊 3D UV-Mesh', '😮 Mund'], desc: 'Mondlicht-blauer Geister-Look mit tiefen Schatten & vernähten Lippen.' },
    { id: 'mesh_pixel_mosaic', name: '3D 8-Bit Retro-Mosaik', icon: '🕹️', category: 'mesh3d', triggers: ['🧊 3D UV-Mesh', '🧠 478-Track'], desc: 'Bunte 8-Bit-Pixel-Quadrate direkt auf deine lebende 3D-Gesichtsgeometrie gemappt!' },

    // --- 20 ECHTE SNAPCHAT VERZERRUNGS-FILTER (WebGL2 GPU Pixel-Warp auf 478 Gesichtspunkten!) ---
    { id: 'warp_crybaby', name: 'Cry-Baby (Wein-Filter)', icon: '😢', category: 'warp', triggers: ['🤪 GPU Warp', '🤨 Brauen', '😮 Mund'], desc: 'Snapchat-Viral-Hit: Zieht deine Mundwinkel traurig runter + animierte Wasserfall-Tränen aus beiden Augen!' },
    { id: 'warp_frog_eyes', name: 'Frosch-Augen (Bug-Eyes)', icon: '🐸', category: 'warp', triggers: ['🤪 GPU Warp', '😮 Mund auf'], desc: 'Riesige hervorquellende Froschaugen + Mund öffnen schnellt eine rosa Froschzunge nach einer Fliege!' },
    { id: 'warp_mega_forehead', name: '5Head Mega-Stirn', icon: '🧠', category: 'warp', triggers: ['🤪 GPU Warp', '🧠 478-Track'], desc: 'Twitch-Klassiker: Zieht deine Stirn gigantisch in die Höhe — legendär für 200-IQ-Momente!' },
    { id: 'warp_pinhead', name: 'Mini-Kopf (Pinhead)', icon: '🥜', category: 'warp', triggers: ['🤪 GPU Warp', '🧠 478-Track'], desc: 'Schrumpft deinen gesamten Kopf winzig klein, während deine Schultern riesig bleiben!' },
    { id: 'warp_wide_putin', name: 'Wide Meme (Breit-Kopf)', icon: '📏', category: 'warp', triggers: ['🤪 GPU Warp', '👋 Kopf'], desc: 'Streckt dein Gesicht & Kopf ultrabreit wie im legendären Wide-Walk Meme!' },
    { id: 'warp_long_chin', name: 'Troll-Kinn (Long Chin)', icon: '🗿', category: 'warp', triggers: ['🤪 GPU Warp', '😮 Mund auf'], desc: 'Zieht dein Kinn & Unterkiefer extrem lang nach unten — beim Reden noch länger!' },
    { id: 'warp_kaleidoscope', name: 'Kaleidoskop (4-Fach)', icon: '🔮', category: 'warp', triggers: ['🤪 GPU Warp', '👋 Kopf'], desc: 'Spiegelt dein Gesicht 4-fach rund um deine Nasenspitze — trippiger Hypno-Effekt!' },
    { id: 'warp_bulge_center', name: '0.5x Kugel-Linse (Ultra-Wide)', icon: '🫧', category: 'warp', triggers: ['🤪 GPU Warp', '🧠 478-Track'], desc: 'Kultiger TikTok/Snap 0.5x-Fischaugen-Look exakt zentriert auf deinem Gesicht!' },
    { id: 'warp_ripple_drop', name: 'Wasser-Welle (Ripple)', icon: '💧', category: 'warp', triggers: ['🤪 GPU Warp', '🎙️ Stimme'], desc: 'Konzentrische Wasserwellen strahlen von deinem Gesicht aus — schneller bei Stimme!' },
    { id: 'warp_mini_mouth', name: 'Mini-Mund (Winzig)', icon: '😗', category: 'warp', triggers: ['🤪 GPU Warp', '😮 Mund'], desc: 'Schrumpft deinen echten Mund zu einem winzigen Punkt — zum Totlachen beim Reden!' },
    { id: 'warp_big_eyes', name: 'Mega Baby-Augen', icon: '🥺', category: 'warp', triggers: ['🤪 GPU Warp', '🤨 Brauen', '🧠 478-Track'], desc: 'Snapchat-Klassiker: Vergrößert deine echten Augen riesig — Brauen hochziehen macht sie noch größer!' },
    { id: 'warp_big_mouth', name: 'Riesen-Mund (Live)', icon: '👄', category: 'warp', triggers: ['🤪 GPU Warp', '😮 Mund auf', '🎙️ Stimme'], desc: 'Bläht deinen echten Mund gigantisch auf — wird beim Sprechen & Mund-Öffnen noch größer!' },
    { id: 'warp_tiny_face', name: 'Mini-Gesicht (Meme)', icon: '🤏', category: 'warp', triggers: ['🤪 GPU Warp', '🧠 478-Track'], desc: 'Schrumpft Augen, Nase & Mund zu einem winzigen Meme-Gesicht in der Mitte deines Kopfes!' },
    { id: 'warp_gigachad', name: 'GigaChad Breit-Kinn', icon: '🗿', category: 'warp', triggers: ['🤪 GPU Warp', '🎬 S/W'], desc: 'Breites GigaChad-Kinn & Wangenknochen + markanter Schwarz-Weiß-Kontrast in Echtzeit!' },
    { id: 'warp_alien_head', name: 'Alien Mega-Kopf', icon: '🛸', category: 'warp', triggers: ['🤪 GPU Warp', '🧠 478-Track'], desc: 'Zieht deine Stirn hoch, macht das Kinn spitz und vergrößert deine Augen zu echten Alien-Augen!' },
    { id: 'warp_fisheye_nose', name: 'Riesen-Nase (Fisheye)', icon: '👃', category: 'warp', triggers: ['🤪 GPU Warp', '🎙️ Stimme'], desc: 'Vergrößert deine echte Nasenspitze extrem per Fischaugen-Linse — pulsiert live beim Sprechen!' },
    { id: 'warp_fat_cheeks', name: 'Hamster-Backen', icon: '🐹', category: 'warp', triggers: ['🤪 GPU Warp', '😊 Lächeln'], desc: 'Pustet beide echten Wangen wie bei einem Hamster dick auf — beim Lächeln & Backen-Aufblasen noch dicker!' },
    { id: 'warp_swirl_vortex', name: 'Strudel-Gesicht', icon: '🌀', category: 'warp', triggers: ['🤪 GPU Warp', '🎙️ Stimme'], desc: 'Dreht dein Gesicht in einen echten Strudel — verstärkt sich live, wenn du sprichst!' },
    { id: 'warp_mirror_split', name: 'Symmetrie-Spiegel', icon: '🪞', category: 'warp', triggers: ['🤪 GPU Warp', '👋 Kopf'], desc: 'Spiegelt dein Gesicht live exakt an deiner Nasenbrücke — urkomisch beim Kopf-Drehen!' },
    { id: 'warp_wavy_acid', name: 'Wabbel-Welle (Liquid)', icon: '🌊', category: 'warp', triggers: ['🤪 GPU Warp', '🎙️ Stimme'], desc: 'Flüssige Wabbel-Verzerrung über dein ganzes Bild — pulsiert schneller bei lauter Stimme!' },

    // --- 21 INTERAKTIVE SNAPCHAT-STYLE LENSES (Echte 478-Punkt-Mimik & 52 Blendshapes!) ---
    { id: 'mind_blown', name: 'Kopf-Explosion (Mind Blown)', icon: '🤯', category: 'interactive', triggers: ['🤨 Brauen hoch', '😮 Mund auf'], desc: 'Risse glühen über deiner Stirn — Brauen hochziehen oder Mund aufreißen sprengt deinen Kopf als Pilzwolke!' },
    { id: 'ghost_rider', name: 'Ghost Rider (Flammen-Kopf)', icon: '🔥', category: 'interactive', triggers: ['👋 Kopf', '😮 Mund auf', '🎙️ Stimme'], desc: 'Lodernde 3D-Flammen rund um deine Gesichtskontur schwingen mit jeder Kopfbewegung + brennende Augen!' },
    { id: 'butterfly_crown', name: 'Schmetterlings-Krone', icon: '🦋', category: 'interactive', triggers: ['👋 Kopf schütteln', '😊 Lächeln'], desc: '7 flatternde Neon-Schmetterlinge auf deinem Kopf — beim Lächeln oder Kopfschütteln fliegen sie los!' },
    { id: 'angel_halo', name: 'Engel-Heiligenschein', icon: '😇', category: 'interactive', triggers: ['👋 Kopf', '😊 Lächeln'], desc: 'Schwebender Gold-Heiligenschein mit echter Feder-Physik über deinem Kopf + Flügel & Federn beim Lächeln!' },
    { id: 'terminator_hud', name: 'Terminator Cyborg-HUD', icon: '🤖', category: 'interactive', triggers: ['😉 Zwinkern', '🤨 Brauen'], desc: 'Cyborg-Platte & rotes Zielradar exakt auf deinem rechten Auge — Zwinkern schaltet TARGET LOCK scharf!' },
    { id: 'rainbow_laser', name: 'Regenbogen-Augen-Laser', icon: '🌈', category: 'interactive', triggers: ['😉 Blinzeln', '😊 Lächeln', '🤨 Brauen'], desc: 'Funkelnde Stern-Augen — Blinzeln, Zwinkern oder Lächeln feuert fette Regenbogen-Laserstrahlen!' },
    { id: 'crazy_tongue', name: 'Giga-Zunge & Herz-Augen', icon: '🤪', category: 'interactive', triggers: ['😮 Mund auf', '😊 Lächeln'], desc: 'Hüpfende Herz-Augen + gigantische Wackel-Zunge, die sich exakt mit deiner Mundöffnung ausrollt!' },
    { id: 'rainbow_puke', name: 'Regenbogen-Kotze', icon: '🌈', category: 'interactive', triggers: ['😮 Mund auf', '😊 Lächeln'], desc: 'Snapchat-Klassiker: Öffne deinen Mund — der Regenbogen strömt direkt aus deinen echten Lippen!' },
    { id: 'dragon_fire', name: 'Drachen-Feueratem', icon: '🐉', category: 'interactive', triggers: ['😮 Mund auf', '🎙️ Schreien'], desc: 'Hörner sitzen fest an deinen Schläfen — Mund öffnen oder schreien zündet Flammen aus deinem Mund!' },
    { id: 'big_anime_eyes', name: 'Kawaii Anime-Augen', icon: '👁️', category: 'interactive', triggers: ['😉 Blinzeln', '😊 Lächeln', '🤨 Brauen'], desc: 'Riesige glitzernde Anime-Augen direkt auf deinen Augen — blinzeln echt mit & strahlen beim Lächeln!' },
    { id: 'neon_facemesh', name: 'Cyber 3D Face-Mesh', icon: '🧬', category: 'interactive', triggers: ['😊 Lächeln', '😮 Mund auf', '🎙️ Stimme'], desc: 'Futuristisches 478-Punkt Neon-Gesichtsnetz direkt über deiner Kontur, Augen, Brauen & Lippen!' },
    { id: 'super_saiyan', name: 'Super-Saiyajin Aura', icon: '⚡', category: 'interactive', triggers: ['🤨 Brauen', '😮 Mund', '🎙️ Stimme'], desc: 'Goldene Haare drehen sich mit deinem Kopf — Brauen hoch, Mund auf oder Stimme lädt Blitze auf!' },
    { id: 'laser_eyes', name: 'Laser-Augen (Zwinkern)', icon: '🔴', category: 'interactive', triggers: ['😉 Zwinkern', '🤨 Brauen', '🎙️ Laut'], desc: 'Zielringe direkt auf beiden Pupillen — Zwinkern feuert einseitig, Blinzeln/Brauen feuert beide Laser!' },
    { id: 'heart_burst', name: 'Herz-Explosion', icon: '💖', category: 'interactive', triggers: ['😊 Lächeln', '😘 Kussmund', '😉 Zwinkern'], desc: 'Herz-Krone auf deiner Stirn — Lächeln, Kussmund oder Zwinkern lässt Herzen aus deinem Gesicht fliegen!' },
    { id: 'money_rain', name: 'Geldregen VIP', icon: '💸', category: 'interactive', triggers: ['👋 Kopf', '😊 Lächeln', '🎙️ Stimme'], desc: 'Gold-Dollar-Brille exakt auf deinen Augen — Kopf schütteln, Lächeln oder Sound lässt Geld regnen!' },
    { id: 'deal_with_it', name: 'Deal With It (Drop)', icon: '🕶️', category: 'interactive', triggers: ['🤨 Brauen hoch', '👋 Nicken'], desc: '8-Bit Kult-Brille landet perfekt gedreht auf deinen Augen — Brauen hochziehen lässt sie neu droppen!' },
    { id: 'bass_rage', name: 'Rage Bass-Shake', icon: '💥', category: 'interactive', triggers: ['😮 Schreien', '🎙️ Stimme', '🔊 Sound'], desc: 'Bei offenem Mund, lautem Schreien oder Soundboard bebt die Kamera mit rotem Rage-Zoom & Speedlines!' },
    { id: 'voice_equalizer', name: 'Neon Voice-Halo', icon: '🎵', category: 'interactive', triggers: ['🎙️ Stimme', '😮 Mund'], desc: '36-Band Neon-Equalizer folgt deinem Kopf und pulsiert live im Takt deiner Stimme & Mundbewegung!' },
    { id: 'ice_frost', name: 'Eis-König Frost-Atem', icon: '❄️', category: 'interactive', triggers: ['😮 Mund auf', '🤨 Brauen'], desc: 'Kristall-Krone dreht mit deiner Stirn — Mund öffnen bläst glitzernde Schneeflocken aus deinen Lippen!' },
    { id: 'anime_spark', name: 'Anime Hype-Lines', icon: '✨', category: 'interactive', triggers: ['🤨 Brauen', '👋 Bewegung', '🎙️ Stimme'], desc: 'Brauen hoch, schnelle Bewegung oder Hype-Stimme zündet Manga-Speedlines & Anime-Funkeln!' },
    { id: 'glitch_hacker', name: 'Cyber Glitch-Schock', icon: '👾', category: 'interactive', triggers: ['😉 Blinzeln', '🎙️ Stimme', '👋 Kopf'], desc: 'Cyber-HUD mit Live-Gesichtsrahmen — Blinzeln, Stimme oder Bewegung zerreißt das Bild in RGB-Glitches!' },

    // --- INTERAKTIVE AR-MASKEN (Exakt auf 478 Landmarks verankert!) ---
    { id: 'snap_dog', name: 'Snap Hund (Live Zunge)', icon: '🐶', category: 'ar', triggers: ['😮 Mund auf', '👋 Kopf'], desc: 'Ohren & Nase kleben exakt an deinen Schläfen/Nasenrücken — Zunge schnellt erst beim Mund-Öffnen raus!' },
    { id: 'kawaii_cat', name: 'Kawaii Katze', icon: '🐱', category: 'ar', triggers: ['😊 Lächeln', '😉 Blinzeln'], desc: 'Katzenohren, Nase & Schnurrhaare sitzen exakt im Gesicht — Ohren zucken & Wangen glühen beim Lächeln!' },
    { id: 'gold_crown', name: 'VIP Gold-Krone', icon: '👑', category: 'ar', triggers: ['👋 Kopf', '😊 Lächeln'], desc: 'Goldene Streamer-Krone sitzt exakt über deiner Stirn & neigt sich mit jeder Kopfbewegung!' },
    { id: 'cyber_demon', name: 'Cyber-Dämon', icon: '😈', category: 'ar', triggers: ['😮 Mund auf', '🤨 Brauen'], desc: 'Teufelshörner & glühende Pupillen — bei offenem Mund oder hochgezogenen Brauen fliegen Feuerfunken!' },
    { id: 'cyber_visor', name: 'Cyberpunk Visor', icon: '🥽', category: 'ar', triggers: ['🎙️ Stimme', '👋 Kopf'], desc: 'Neon-Visier exakt über beiden Augen mit sprachreaktivem Scanner-Balken.' },
    { id: 'thug_cigar', name: 'Boss-Brille & Zigarre', icon: '😎', category: 'ar', triggers: ['😮 Mund', '🎙️ Stimme', '👋 Kopf'], desc: 'Gold-Gangsterbrille auf deinen Augen + glühende Zigarre am Mundwinkel, die beim Reden wippt & raucht!' },
    { id: 'sir_gentleman', name: 'Sir Gentleman (Zylinder)', icon: '🎩', category: 'ar', triggers: ['👋 Kopf', '😊 Lächeln', '😮 Mund'], desc: 'Zylinder mit Neigungs-Physik auf dem Kopf, Gold-Monokel am rechten Auge + zuckender Zwirbelbart!' },
    { id: 'ar_vr_headset', name: 'Sci-Fi VR-Visier', icon: '🥽', category: 'ar', triggers: ['👋 Kopf', '🎙️ Stimme'], desc: 'Glänzendes Futuristik-VR-Headset mit 3D-Kopf-Drehung & leuchtender Holo-Welle.' },
    { id: 'ar_viking_helmet', name: 'Wikinger Hörner-Helm', icon: '🪖', category: 'ar', triggers: ['👋 Kopf', '😮 Mund'], desc: 'Geschmiedeter Stahl-Helm mit geschwungenen Hörnern — sitzt exakt auf dem Kopf!' },
    { id: 'ar_cowboy_hat', name: 'Cowboy-Hut (Wild West)', icon: '🤠', category: 'ar', triggers: ['👋 Kopf', '😊 Lächeln'], desc: 'Breiter Western-Hut mit Feder-Physik beim Nicken + goldener Sheriff-Stern!' },
    { id: 'ar_santa_hat', name: 'Weihnachtsmütze & Bart', icon: '🎅', category: 'ar', triggers: ['👋 Kopf', '😮 Mund'], desc: 'Rote Mütze mit wippendem Bommel + flauschiger weißer Bart um Kinn & Mund!' },
    { id: 'ar_pirate_hat', name: 'Kapitän Piratenhut', icon: '🏴‍☠️', category: 'ar', triggers: ['👋 Kopf', '😉 Zwinkern'], desc: 'Schwarzer Dreispitz-Piratenhut mit Totenkopf-Emblem & goldenem Rand!' },
    { id: 'ar_party_hat', name: 'Party-Hut & Tröte', icon: '🥳', category: 'ar', triggers: ['😮 Mund auf', '😊 Lächeln'], desc: 'Bunter Partyhut — Mund öffnen bläst eine ausrollende Party-Tröte + Konfetti!' },
    { id: 'ar_headphones_rgb', name: 'RGB Katzen-Headset', icon: '🎧', category: 'ar', triggers: ['🎙️ Stimme', '👋 Kopf'], desc: 'Leuchtendes RGB-Gaming-Headset mit Katzenohren an Schläfen & Kopf — pulsiert zur Stimme!' },

    // --- OME.TV PRIVACY / ANONYM (Exakt auf deine 36-Punkt-Gesichtskontur geclippt!) ---
    { id: 'pixel_censor', name: 'Anonym Pixel-Zensur', icon: '🎭', category: 'privacy', triggers: ['🧠 478-Track'], desc: 'Verpixelt exakt deine echte Gesichtskontur in Echtzeit — folgt jeder Bewegung perfekt auf Ome.tv!' },
    { id: 'face_blur', name: 'Anonym Weichzeichner', icon: '🌫️', category: 'privacy', triggers: ['🧠 478-Track'], desc: 'Weichzeichner exakt auf deiner Gesichtskontur — perfekt für anonyme Video-Chats.' },

    // --- MEME & SPASS ---
    { id: 'clown_meme', name: 'Meme Clown (Hupe)', icon: '🤡', category: 'funny', triggers: ['😮 Mund', '🎙️ Stimme', '👋 Kopf'], desc: 'Rote Nase direkt auf deiner Nasenspitze bläht sich beim Sprechen auf + Konfetti beim Kopfschütteln!' },
    { id: 'skull_mask', name: 'Ghost Skull', icon: '💀', category: 'funny', triggers: ['😮 Mund auf', '🎙️ Stimme'], desc: 'Totenkopf dreht exakt mit deinem Gesicht und wächst beim Mund-Öffnen.' },
    { id: 'alien_warp', name: 'Alien Besucher', icon: '👽', category: 'funny', triggers: ['😉 Blinzeln', '🎙️ Stimme'], desc: 'Alien-Maske exakt auf deinem Gesicht mit Sprach-Reaktion.' },
    { id: 'thermal_cam', name: 'Wärmebild-Cam', icon: '🌡️', category: 'funny', triggers: ['🎙️ Stimme'], desc: 'Infrarot-Wärmebild-Effekt mit Hitzewellen bei lauter Stimme.' },

    // --- STUDIO VIDEO FX ---
    { id: 'diamond_glitter', name: 'Diamant-Glitzer Beauty', icon: '💎', category: 'video', triggers: ['😊 Lächeln', '😉 Blinzeln'], desc: 'TikTok/Snapchat Sparkle-Glow mit funkelnden Diamant-Sternen auf Wangen, Augen & Lippen!' },
    { id: 'studio_beauty', name: 'Studio Beauty Glow', icon: '🌟', category: 'video', triggers: [], desc: 'Warmer, sauberer Creator-Look mit sanftem Kontrast.' },
    { id: 'rgb_frame', name: 'RGB Gaming Frame', icon: '🌈', category: 'video', triggers: ['🎙️ Stimme'], desc: 'Animierter Neon-RGB-Rahmen, der im Takt deiner Stimme breiter pulsiert.' },
    { id: 'vhs_retro', name: 'VHS 1998 Retro', icon: '📼', category: 'video', triggers: ['👋 Bewegung'], desc: '90er Camcorder mit Scanlines, Sepia & REC-Stempel.' },
    { id: 'matrix_cam', name: 'Matrix Hacker Vision', icon: '🟩', category: 'video', triggers: ['🎙️ Stimme'], desc: 'Fallender grüner Matrix-Code, der bei Stimme schneller rauscht.' },
    { id: 'comic_pop', name: 'Comic Pop-Art', icon: '🎨', category: 'video', triggers: ['🔊 Sound'], desc: 'Kräftiger Cartoon- & Pop-Art-Farblook mit „BOOM!“-Blitzen bei Sounds.' },
    { id: 'cinematic_noir', name: 'Kino Noir (S/W)', icon: '🎬', category: 'video', triggers: [], desc: 'Kontrastreiches Schwarz-Weiß im Film-Noir-Stil.' },
    { id: 'fx_cyberpunk_neon', name: 'Cyberpunk Neon-Glow', icon: '🌆', category: 'video', triggers: ['🎙️ Stimme'], desc: 'Dramatisches Cyan/Magenta Studio-Grading mit leuchtendem Neon-Rimlight!' },
    { id: 'fx_golden_hour', name: 'Golden Hour Sunset', icon: '🌅', category: 'video', triggers: [], desc: 'Warme goldene Sonnenstrahlen & kinoreifer Creator-Look.' },
    { id: 'fx_crt_arcade', name: '90er Arcade CRT', icon: '📺', category: 'video', triggers: ['🎙️ Stimme'], desc: 'Retro Röhren-Monitor mit Phosphor-Scanlines & Neon-Scoreboard.' }
  ];

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function createSession() {
    const analysisCanvas = document.createElement('canvas');
    analysisCanvas.width = 64;
    analysisCanvas.height = 36;
    const analysisCtx = analysisCanvas.getContext('2d', { willReadFrequently: true });
    let prevGray = null;
    let warpGL = null;
    let meshGL = null;
    let customImgCache = { url: '', img: null, loaded: false };
    let censorCanvas = null;
    let blurCanvas = null;
    let bgBlurCanvas = null;

    function getOffscreen(refName, rw, rh) {
      if (typeof document === 'undefined') return null;
      let c = refName === 'censor' ? censorCanvas : (refName === 'blur' ? blurCanvas : bgBlurCanvas);
      if (!c) {
        c = document.createElement('canvas');
        if (refName === 'censor') censorCanvas = c;
        else if (refName === 'blur') blurCanvas = c;
        else bgBlurCanvas = c;
      }
      if (c.width !== rw || c.height !== rh) {
        c.width = rw;
        c.height = rh;
      }
      return c;
    }

    function getWarpGL() {
      if (!warpGL && root.StreamPulseFaceWarpGL && typeof root.StreamPulseFaceWarpGL.createWarpEngine === 'function') {
        try { warpGL = root.StreamPulseFaceWarpGL.createWarpEngine(); } catch (_) { warpGL = null; }
      }
      return warpGL;
    }

    function getMeshGL() {
      if (!meshGL && root.StreamPulseFaceMeshGL && typeof root.StreamPulseFaceMeshGL.createMeshEngine === 'function') {
        try { meshGL = root.StreamPulseFaceMeshGL.createMeshEngine(); } catch (_) { meshGL = null; }
      }
      return meshGL;
    }

    function resolveCustomImage(url) {
      if (!url) return null;
      if (customImgCache.url === url) return customImgCache.loaded ? customImgCache.img : null;
      if (typeof Image === 'undefined') return null;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      customImgCache = { url, img, loaded: false };
      img.onload = () => {
        if (customImgCache.url === url) customImgCache.loaded = true;
      };
      img.src = url;
      return null;
    }

    const session = {
      tick: 0,
      mp: null, // Latest 478-point MediaPipe result
      trackingMode: 'demo', // 'mediapipe-478' | 'motion-fallback' | 'demo'
      face: { cx: 0.5, cy: 0.44, r: 0.24, vx: 0, vy: 0, roll: 0, yaw: 0, pitch: 0, detected: false },
      spring: { x: 0, vx: 0, rot: 0, dropY: 0 },
      sensors: {
        mouthOpen: 0,
        smile: 0,
        frown: 0,
        blink: 0,
        blinkL: 0,
        blinkR: 0,
        wink: null,
        browUp: 0,
        pucker: 0,
        cheekPuff: 0,
        motion: 0,
        voice: 0,
        voicePeak: 0,
        soundBurst: 0,
        shakeCooldown: 0,
        browCooldown: 0
      },
      activeReaction: { type: null, untilTick: 0, x: 0.5, y: 0.5, by: '' },
      calibration: { mouthOpen: 0, smile: 0, browUp: 0, blink: 0 },
      chatBanner: { text: '', untilMs: 0 },
      particles: [],
      audio: { ctx: null, analyser: null, data: null, stream: null, source: null },

      calibrateNeutral() {
        this.calibration = {
          mouthOpen: clamp(this.sensors.mouthOpen * 0.85, 0, 0.45),
          smile: clamp(this.sensors.smile * 0.85, 0, 0.45),
          browUp: clamp(this.sensors.browUp * 0.85, 0, 0.45),
          blink: clamp(this.sensors.blink * 0.6, 0, 0.35)
        };
        return { ...this.calibration };
      },

      resetCalibration() {
        this.calibration = { mouthOpen: 0, smile: 0, browUp: 0, blink: 0 };
      },

      setChatBanner(text, durationMs = 4500) {
        this.chatBanner = { text: String(text || ''), untilMs: text ? Date.now() + Math.max(1500, durationMs) : 0 };
      },

      attachAudioStream(stream) {
        try {
          if (!stream || !stream.getAudioTracks || !stream.getAudioTracks().length) return false;
          const AudioCtx = root.AudioContext || root.webkitAudioContext;
          if (!AudioCtx) return false;
          if (!this.audio.ctx || this.audio.ctx.state === 'closed') {
            this.audio.ctx = new AudioCtx();
          }
          if (this.audio.ctx.state === 'suspended') {
            this.audio.ctx.resume().catch(() => {});
          }
          if (this.audio.source) {
            try { this.audio.source.disconnect(); } catch (_) {}
          }
          const audioOnly = new MediaStream(stream.getAudioTracks().slice(0, 1));
          const src = this.audio.ctx.createMediaStreamSource(audioOnly);
          const analyser = this.audio.ctx.createAnalyser();
          analyser.fftSize = 256;
          analyser.smoothingTimeConstant = 0.65;
          src.connect(analyser); // Silent analysis only (zero echo!)
          this.audio.source = src;
          this.audio.analyser = analyser;
          this.audio.data = new Uint8Array(analyser.frequencyBinCount);
          this.audio.stream = stream;
          return true;
        } catch (_) {
          return false;
        }
      },

      detachAudio() {
        try { if (this.audio.source) this.audio.source.disconnect(); } catch (_) {}
        this.audio.source = null;
        this.audio.analyser = null;
        this.audio.data = null;
        this.audio.stream = null;
        this.sensors.voice = 0;
        this.sensors.voicePeak = 0;
      },

      sampleVoice(sensitivity = 1.0) {
        if (!this.audio.analyser || !this.audio.data) {
          this.sensors.voice = lerp(this.sensors.voice, 0, 0.18);
          this.sensors.voicePeak = Math.max(0, this.sensors.voicePeak - 0.04);
          return;
        }
        try {
          this.audio.analyser.getByteTimeDomainData(this.audio.data);
          let sumSq = 0;
          const arr = this.audio.data;
          for (let i = 0; i < arr.length; i++) {
            const d = (arr[i] - 128) / 128;
            sumSq += d * d;
          }
          const rms = Math.sqrt(sumSq / arr.length);
          const norm = clamp((rms - 0.014) * 7.8 * sensitivity, 0, 1);
          this.sensors.voice = lerp(this.sensors.voice, norm, norm > this.sensors.voice ? 0.44 : 0.16);
          if (norm > 0.4) this.sensors.voicePeak = Math.max(this.sensors.voicePeak, norm);
          else this.sensors.voicePeak = Math.max(0, this.sensors.voicePeak - 0.045);
        } catch (_) {}
      },

      triggerReaction(type, nx = null, ny = null, by = '') {
        const cleanType = String(type || 'spark').toLowerCase();
        const fx = nx !== null && Number.isFinite(Number(nx)) ? clamp(Number(nx), 0.05, 0.95) : this.face.cx;
        const fy = ny !== null && Number.isFinite(Number(ny)) ? clamp(Number(ny), 0.05, 0.95) : this.face.cy;
        this.activeReaction = { type: cleanType, untilTick: this.tick + 75, x: fx, y: fy, by: String(by || '') };
        if (by) {
          this.setChatBanner(`⚡ ${by} → ${cleanType.toUpperCase()}`, 3800);
        }

        if (cleanType === 'soundboard' || cleanType === 'shockwave' || cleanType === 'rage') {
          this.sensors.soundBurst = 1.0;
          this.spring.vx += (Math.random() - 0.5) * 18;
          this.spawnBurst(fx, fy, 'shockwave', 16);
        } else if (cleanType === 'fire') {
          this.spawnBurst(fx, fy + 0.08, 'fire', 28);
        } else if (cleanType === 'rainbow') {
          this.spawnBurst(fx, fy + 0.08, 'rainbow', 32);
        } else if (cleanType === 'hearts') {
          this.spawnBurst(fx, fy, 'heart', 24);
        } else if (cleanType === 'money') {
          this.spawnBurst(fx, 0.08, 'money', 22);
        } else if (cleanType === 'laser') {
          this.sensors.blink = 1.0;
          this.spawnBurst(fx, fy - 0.04, 'spark', 20);
        } else if (cleanType === 'confetti') {
          this.spawnBurst(fx, fy - 0.1, 'confetti', 34);
        } else if (cleanType === 'glasses_drop') {
          this.spring.dropY = -1.35;
        } else {
          this.spawnBurst(fx, fy, 'spark', 18);
        }
      },

      spawnBurst(nx, ny, kind, count = 14) {
        const maxParticles = 210;
        const colors = ['#ef4444', '#f97316', '#facc15', '#22c55e', '#38bdf8', '#a855f7', '#ec4899'];
        for (let i = 0; i < count; i++) {
          if (this.particles.length >= maxParticles) this.particles.shift();
          const ang = Math.random() * Math.PI * 2;
          const spd = 0.004 + Math.random() * 0.014;
          this.particles.push({
            kind,
            x: nx + (Math.random() - 0.5) * (kind === 'money' ? 0.85 : kind === 'butterfly' ? 0.18 : 0.06),
            y: ny + (Math.random() - 0.5) * 0.04,
            vx: kind === 'money' ? (Math.random() - 0.5) * 0.006
              : kind === 'smoke' ? (Math.random() - 0.5) * 0.004 + 0.0015
              : kind === 'tear' ? (Math.random() - 0.5) * 0.0025
              : kind === 'butterfly' ? (Math.random() - 0.5) * 0.011
              : Math.cos(ang) * spd,
            vy: kind === 'fire' ? (-0.006 - Math.random() * 0.012)
              : kind === 'smoke' ? (-0.005 - Math.random() * 0.007)
              : kind === 'tear' ? (0.008 + Math.random() * 0.011)
              : kind === 'butterfly' ? (-0.006 - Math.random() * 0.009)
              : kind === 'feather' ? (0.003 + Math.random() * 0.006)
              : kind === 'money' ? (0.006 + Math.random() * 0.011)
              : kind === 'heart' ? (-0.006 - Math.random() * 0.014)
              : kind === 'snow' ? (0.003 + Math.random() * 0.007)
              : Math.sin(ang) * spd,
            size: kind === 'smoke' ? (10 + Math.random() * 14) : (12 + Math.random() * 16),
            life: 1.0,
            decay: kind === 'smoke' ? 0.012 : kind === 'butterfly' ? 0.01 : (0.014 + Math.random() * 0.018),
            rot: Math.random() * Math.PI * 2,
            vrot: (Math.random() - 0.5) * 0.16,
            color: colors[i % colors.length]
          });
        }
      },

      updateTracking(source, mirror = true, sensitivity = 1.0) {
        if (!source || !(source.videoWidth > 0)) {
          this.mp = null;
          this.trackingMode = 'demo';
          this.face.detected = false;
          return;
        }

        // 1. REAL 478-Point 3D MediaPipe FaceLandmarker + 52 ARKit Blendshapes!
        const tracker = root.StreamPulseMediaPipeTracker;
        if (tracker && tracker.isReady()) {
          const mp = tracker.detectFrame(source, (typeof performance !== 'undefined' ? performance.now() : Date.now()), mirror);
          if (mp && mp.detected) {
            this.mp = mp;
            this.trackingMode = 'mediapipe-478';
            const prevX = this.face.cx;
            const prevY = this.face.cy;
            // Ultra-snappy tracking (0.72) -> glued to your real face & tilts with zero lag!
            this.face.cx = lerp(this.face.cx, mp.cx, 0.72);
            this.face.cy = lerp(this.face.cy, mp.cy, 0.72);
            this.face.r = lerp(this.face.r, mp.r, 0.62);
            this.face.roll = lerp(this.face.roll, mp.roll, 0.72);
            this.face.yaw = lerp(this.face.yaw, mp.yaw || 0, 0.55);
            this.face.pitch = lerp(this.face.pitch, mp.pitch || 0, 0.55);
            this.face.vx = this.face.cx - prevX;
            this.face.vy = this.face.cy - prevY;
            this.face.detected = true;

            // Real neural blendshapes scaled cleanly by user sensitivity!
            const bs = mp.blendshapes;
            const jawTarget = clamp((bs.jawOpen - 0.04) * 1.75 * sensitivity, 0, 1);
            const smileTarget = clamp((bs.smile - 0.08) * 1.65 * sensitivity, 0, 1);
            const frownTarget = clamp(((bs.frown || 0) - 0.08) * 1.8 * sensitivity, 0, 1);
            const browTarget = clamp((bs.browUp - 0.1) * 1.8 * sensitivity, 0, 1);
            const blinkLTarget = clamp((bs.blinkL - 0.15) * 1.85 * sensitivity, 0, 1);
            const blinkRTarget = clamp((bs.blinkR - 0.15) * 1.85 * sensitivity, 0, 1);
            const puckerTarget = clamp((bs.pucker - 0.14) * 1.75 * sensitivity, 0, 1);
            const puffTarget = clamp(((bs.cheekPuff || 0) - 0.12) * 1.8 * sensitivity, 0, 1);

            this.sensors.mouthOpen = lerp(this.sensors.mouthOpen, jawTarget, 0.62);
            this.sensors.smile = lerp(this.sensors.smile, smileTarget, 0.52);
            this.sensors.frown = lerp(this.sensors.frown, frownTarget, 0.52);
            this.sensors.browUp = lerp(this.sensors.browUp, browTarget, 0.52);
            this.sensors.blinkL = lerp(this.sensors.blinkL, blinkLTarget, 0.72);
            this.sensors.blinkR = lerp(this.sensors.blinkR, blinkRTarget, 0.72);
            this.sensors.blink = Math.max(this.sensors.blinkL, this.sensors.blinkR);
            this.sensors.wink = bs.wink;
            this.sensors.pucker = lerp(this.sensors.pucker, puckerTarget, 0.52);
            this.sensors.cheekPuff = lerp(this.sensors.cheekPuff, puffTarget, 0.52);

            // Real head velocity motion!
            const headSpeed = clamp(Math.hypot(this.face.vx, this.face.vy) * 32 * sensitivity, 0, 1);
            this.sensors.motion = lerp(this.sensors.motion, headSpeed, headSpeed > this.sensors.motion ? 0.55 : 0.18);
            return;
          } else {
            this.mp = null;
            this.face.detected = false;
            this.sensors.mouthOpen = lerp(this.sensors.mouthOpen, 0, 0.25);
            this.sensors.smile = lerp(this.sensors.smile, 0, 0.25);
            this.sensors.frown = lerp(this.sensors.frown, 0, 0.25);
            this.sensors.browUp = lerp(this.sensors.browUp, 0, 0.25);
            this.sensors.blink = lerp(this.sensors.blink, 0, 0.3);
          }
        }

        // 2. Smart RGB-Lighting-Agnostic Head-Centroid + Motion Fallback (powers Ome.tv cross-origin webview!)
        this.trackingMode = 'motion-fallback';
        if (this.tick % 2 !== 0) return;
        const aw = analysisCanvas.width, ah = analysisCanvas.height;
        analysisCtx.save();
        if (mirror) { analysisCtx.translate(aw, 0); analysisCtx.scale(-1, 1); }
        analysisCtx.drawImage(source, 0, 0, aw, ah);
        analysisCtx.restore();
        let img;
        try { img = analysisCtx.getImageData(0, 0, aw, ah).data; } catch (_) { return; }
        const total = aw * ah;
        const gray = new Uint8Array(total);
        let diffSum = 0;
        let skinX = 0, skinY = 0, skinCount = 0;
        let litX = 0, litY = 0, litWeight = 0;
        let motX = 0, motY = 0, motCount = 0;
        for (let y = 0; y < ah; y++) {
          for (let x = 0; x < aw; x++) {
            const idx = y * aw + x;
            const p = idx * 4;
            const r = img[p], g = img[p + 1], b = img[p + 2];
            const luma = (r * 77 + g * 150 + b * 29) >> 8;
            const maxC = r > g ? (r > b ? r : b) : (g > b ? g : b);
            gray[idx] = luma;
            if (y > ah * 0.08 && y < ah * 0.8 && x > aw * 0.1 && x < aw * 0.9) {
              if (r > 42 && r > g * 1.06 && r > b * 1.15 && (r - b) > 10) {
                skinX += x / aw;
                skinY += y / ah;
                skinCount++;
              } else if (maxC > 48) {
                // Works even in pure Blue/Purple RGB gaming rooms!
                litX += (x / aw) * maxC;
                litY += (y / ah) * maxC;
                litWeight += maxC;
              }
            }
            if (prevGray) {
              const d = Math.abs(luma - prevGray[idx]);
              if (d > 12) {
                diffSum += d;
                if (y < ah * 0.82) {
                  motX += (x / aw) * d;
                  motY += (y / ah) * d;
                  motCount += d;
                }
              }
            }
          }
        }
        const rawMotion = prevGray ? clamp((diffSum / (total * 20)) * sensitivity, 0, 1) : 0;
        this.sensors.motion = lerp(this.sensors.motion, rawMotion, 0.35);
        const prevX = this.face.cx;
        const prevY = this.face.cy;
        if (motCount > 160) {
          const tx = clamp(motX / motCount, 0.18, 0.82);
          const ty = clamp(motY / motCount, 0.2, 0.72);
          this.face.cx = lerp(this.face.cx, tx, 0.24);
          this.face.cy = lerp(this.face.cy, ty, 0.24);
          this.face.detected = true;
        } else if (skinCount > 18) {
          const tx = clamp(skinX / skinCount, 0.18, 0.82);
          const ty = clamp(skinY / skinCount, 0.2, 0.72);
          this.face.cx = lerp(this.face.cx, tx, 0.2);
          this.face.cy = lerp(this.face.cy, ty, 0.2);
          this.face.r = lerp(this.face.r, clamp(Math.sqrt(skinCount / total) * 0.65, 0.18, 0.32), 0.15);
          this.face.detected = true;
        } else if (litWeight > 2500) {
          const tx = clamp(litX / litWeight, 0.2, 0.8);
          const ty = clamp(litY / litWeight, 0.22, 0.68);
          this.face.cx = lerp(this.face.cx, tx, 0.14);
          this.face.cy = lerp(this.face.cy, ty, 0.14);
        }
        this.face.vx = this.face.cx - prevX;
        this.face.vy = this.face.cy - prevY;
        prevGray = gray;
      },

      computeCoverCrop(source, w, h) {
        const sw = source ? (source.videoWidth || source.width || 0) : 0;
        const sh = source ? (source.videoHeight || source.height || 0) : 0;
        if (!(sw > 0 && sh > 0 && w > 0 && h > 0)) {
          return { sx: 0, sy: 0, sw: sw || w, sh: sh || h, cropX: 0, cropY: 0, cropW: 1, cropH: 1 };
        }
        const srcRatio = sw / sh;
        const dstRatio = w / h;
        let cropX = 0, cropY = 0, cropW = 1, cropH = 1;
        if (srcRatio > dstRatio) {
          cropW = dstRatio / srcRatio;
          cropX = (1 - cropW) * 0.5;
        } else if (srcRatio < dstRatio) {
          cropH = srcRatio / dstRatio;
          cropY = (1 - cropH) * 0.5;
        }
        return {
          sx: cropX * sw,
          sy: cropY * sh,
          sw: cropW * sw,
          sh: cropH * sh,
          cropX,
          cropY,
          cropW,
          cropH
        };
      },

      // Resolve exact pixel-space facial geometry from 478 MediaPipe landmarks through the EXACT same cover crop!
      getAnchors(w, h, state, cover) {
        const c = cover || { cropX: 0, cropY: 0, cropW: 1, cropH: 1 };
        const scaleMul = (Number(state.scale) || 100) / 100;
        const offY = (Number(state.offsetY) || 0) * 0.004 * h;

        if (this.mp && this.mp.detected && this.mp.pts) {
          const mp = this.mp;
          const pts = mp.pts;
          const toPx = (pt) => ({
            x: ((pt.x - c.cropX) / Math.max(0.001, c.cropW)) * w,
            y: ((pt.y - c.cropY) / Math.max(0.001, c.cropH)) * h + offY
          });
          const leftEye = toPx(pts.leftEye);
          const rightEye = toPx(pts.rightEye);
          const leftLowerLid = pts.leftLowerLid ? toPx(pts.leftLowerLid) : { x: leftEye.x, y: leftEye.y + 8 };
          const rightLowerLid = pts.rightLowerLid ? toPx(pts.rightLowerLid) : { x: rightEye.x, y: rightEye.y + 8 };
          const eyeCenter = toPx(pts.eyeCenter);
          const noseTip = toPx(pts.noseTip);
          const noseBridge = toPx(pts.noseBridge);
          const forehead = toPx(pts.forehead);
          const chin = toPx(pts.chin);
          const leftTemple = toPx(pts.leftTemple);
          const rightTemple = toPx(pts.rightTemple);
          const leftEarTop = toPx(pts.leftEarTop);
          const rightEarTop = toPx(pts.rightEarTop);
          const leftCheek = toPx(pts.leftCheek);
          const rightCheek = toPx(pts.rightCheek);
          const mouthLeft = toPx(pts.mouthLeft);
          const mouthRight = toPx(pts.mouthRight);
          const upperLip = toPx(pts.upperLip);
          const lowerLip = toPx(pts.lowerLip);
          const mouthCenter = toPx(pts.mouthCenter);

          const faceW = Math.hypot(rightTemple.x - leftTemple.x, rightTemple.y - leftTemple.y) * scaleMul;
          const faceH = Math.hypot(chin.x - forehead.x, chin.y - forehead.y) * scaleMul;
          const eyeDist = Math.hypot(rightEye.x - leftEye.x, rightEye.y - leftEye.y) * scaleMul;
          const mouthW = Math.hypot(mouthRight.x - mouthLeft.x, mouthRight.y - mouthLeft.y) * scaleMul;
          const faceR = (faceW * 0.52 + faceH * 0.44) * 0.5;
          const roll = Math.atan2(rightEye.y - leftEye.y, rightEye.x - leftEye.x);

          // True anatomical skull-top & upper-temple anchors rotated with exact head tilt!
          const upX = Math.sin(roll);
          const upY = -Math.cos(roll);
          const rightX = Math.cos(roll);
          const rightY = Math.sin(roll);
          const headTop = {
            x: forehead.x + upX * faceH * 0.24,
            y: forehead.y + upY * faceH * 0.24
          };
          const skullLeft = {
            x: leftEarTop.x + upX * faceH * 0.14 - rightX * faceW * 0.1,
            y: leftEarTop.y + upY * faceH * 0.14 - rightY * faceW * 0.1
          };
          const skullRight = {
            x: rightEarTop.x + upX * faceH * 0.14 + rightX * faceW * 0.1,
            y: rightEarTop.y + upY * faceH * 0.14 + rightY * faceW * 0.1
          };

          return {
            hasLandmarks: true,
            cx: (leftTemple.x + rightTemple.x) * 0.5,
            cy: (forehead.y + chin.y) * 0.5,
            faceR,
            faceW,
            faceH,
            eyeDist,
            mouthW,
            roll,
            yaw: mp.yaw || 0,
            pitch: mp.pitch || 0,
            headTop,
            skullLeft,
            skullRight,
            leftEye,
            rightEye,
            leftLowerLid,
            rightLowerLid,
            eyeCenter,
            noseTip,
            noseBridge,
            forehead,
            chin,
            leftTemple,
            rightTemple,
            leftEarTop,
            rightEarTop,
            leftCheek,
            rightCheek,
            mouthLeft,
            mouthRight,
            upperLip,
            lowerLip,
            mouthCenter,
            oval: pts.oval.map(toPx),
            leftEyeRing: pts.leftEyeRing.map(toPx),
            rightEyeRing: pts.rightEyeRing.map(toPx),
            lipsOuter: pts.lipsOuter.map(toPx),
            leftBrow: pts.leftBrow.map(toPx),
            rightBrow: pts.rightBrow.map(toPx)
          };
        }

        // Demo silhouette fallback (when camera is paused)
        const cx = w * this.face.cx;
        const cy = h * this.face.cy + offY;
        const faceR = Math.min(w, h) * this.face.r * scaleMul;
        const eyeY = cy - faceR * 0.14;
        return {
          hasLandmarks: false,
          cx,
          cy,
          faceR,
          faceW: faceR * 1.85,
          faceH: faceR * 2.15,
          eyeDist: faceR * 0.72,
          mouthW: faceR * 0.62,
          roll: this.spring.rot,
          yaw: 0,
          pitch: 0,
          headTop: { x: cx, y: cy - faceR * 1.15 },
          skullLeft: { x: cx - faceR * 0.85, y: cy - faceR * 0.85 },
          skullRight: { x: cx + faceR * 0.85, y: cy - faceR * 0.85 },
          leftEye: { x: cx - faceR * 0.36, y: eyeY },
          rightEye: { x: cx + faceR * 0.36, y: eyeY },
          leftLowerLid: { x: cx - faceR * 0.36, y: eyeY + faceR * 0.1 },
          rightLowerLid: { x: cx + faceR * 0.36, y: eyeY + faceR * 0.1 },
          eyeCenter: { x: cx, y: eyeY },
          noseTip: { x: cx, y: cy + faceR * 0.14 },
          noseBridge: { x: cx, y: eyeY },
          forehead: { x: cx, y: cy - faceR * 0.96 },
          chin: { x: cx, y: cy + faceR * 1.05 },
          leftTemple: { x: cx - faceR * 0.9, y: cy - faceR * 0.1 },
          rightTemple: { x: cx + faceR * 0.9, y: cy - faceR * 0.1 },
          leftEarTop: { x: cx - faceR * 0.76, y: cy - faceR * 0.74 },
          rightEarTop: { x: cx + faceR * 0.76, y: cy - faceR * 0.74 },
          leftCheek: { x: cx - faceR * 0.54, y: cy + faceR * 0.18 },
          rightCheek: { x: cx + faceR * 0.54, y: cy + faceR * 0.18 },
          mouthLeft: { x: cx - faceR * 0.3, y: cy + faceR * 0.4 },
          mouthRight: { x: cx + faceR * 0.3, y: cy + faceR * 0.4 },
          upperLip: { x: cx, y: cy + faceR * 0.35 },
          lowerLip: { x: cx, y: cy + faceR * 0.46 },
          mouthCenter: { x: cx, y: cy + faceR * 0.4 },
          oval: null
        };
      },

      computePhysicsTriggers(state, activeIds, anc) {
        const ax = -this.spring.x * 0.18 - this.face.vx * 1.6;
        this.spring.vx = (this.spring.vx + ax) * 0.8;
        this.spring.x = clamp(this.spring.x + this.spring.vx, -0.18, 0.18);
        this.spring.rot = lerp(this.spring.rot, anc.roll + this.spring.vx * 0.45, 0.35);
        this.spring.dropY = lerp(this.spring.dropY, 0, 0.14);

        this.sensors.soundBurst = Math.max(0, this.sensors.soundBurst - 0.035);
        if (this.sensors.shakeCooldown > 0) this.sensors.shakeCooldown--;
        if (this.sensors.browCooldown > 0) this.sensors.browCooldown--;

        const cal = this.calibration || { mouthOpen: 0, smile: 0, browUp: 0, blink: 0 };
        const calNorm = (val, base) => clamp((val - base) / Math.max(0.25, 1 - base), 0, 1);

        const react = this.activeReaction.untilTick > this.tick ? this.activeReaction : null;
        const mouthPower = clamp(Math.max(calNorm(this.sensors.mouthOpen, cal.mouthOpen), react && (react.type === 'rainbow' || react.type === 'fire') ? 0.95 : 0), 0, 1);
        const smilePower = calNorm(this.sensors.smile, cal.smile);
        const browPower = calNorm(this.sensors.browUp, cal.browUp);
        const puckerPower = clamp(this.sensors.pucker, 0, 1);
        const voicePower = clamp(Math.max(this.sensors.voice, this.sensors.soundBurst * 0.95), 0, 1);
        const blinkPower = clamp(Math.max(calNorm(this.sensors.blink, cal.blink), react && (react.type === 'laser' || react.type === 'hearts') ? 1.0 : 0), 0, 1);
        const motionPower = clamp(Math.max(this.sensors.motion, this.sensors.soundBurst * 0.85), 0, 1);

        const ids = Array.isArray(activeIds) ? activeIds : [activeIds];
        const has = (id) => ids.includes(id);

        return { mouthPower, smilePower, browPower, puckerPower, voicePower, blinkPower, motionPower, react, has };
      },

      emitAndRenderParticles(ctx, w, h, triggers, anc) {
        const { mouthPower, smilePower, browPower, puckerPower, voicePower, blinkPower, motionPower, has } = triggers;
        const mouthNx = anc.mouthCenter.x / w;
        const mouthNy = anc.mouthCenter.y / h;

        // Real Expression-Driven Particle Emission anchored to EXACT landmarks!
        if (has('rainbow_puke') && mouthPower > 0.22) {
          if (this.tick % 2 === 0) this.spawnBurst(mouthNx, mouthNy + 0.05, 'rainbow', 3);
        }
        if (has('dragon_fire') && (mouthPower > 0.2 || voicePower > 0.45)) {
          this.spawnBurst(mouthNx, mouthNy + 0.03, 'fire', Math.max(2, Math.round(5 * Math.max(mouthPower, voicePower))));
        }
        if (has('heart_burst') && (smilePower > 0.48 || puckerPower > 0.45 || blinkPower > 0.6)) {
          if (this.tick % 3 === 0) this.spawnBurst(mouthNx, mouthNy - 0.04, 'heart', 3);
        }
        if (has('money_rain') && (motionPower > 0.24 || smilePower > 0.55 || voicePower > 0.38)) {
          if (this.tick % 3 === 0) this.spawnBurst(anc.cx / w, 0.05, 'money', 2);
        }
        if (has('ice_frost') && (mouthPower > 0.22 || browPower > 0.55)) {
          if (this.tick % 2 === 0) this.spawnBurst(mouthNx, mouthNy, 'snow', 3);
        }
        if (has('clown_meme') && motionPower > 0.34 && this.sensors.shakeCooldown === 0) {
          this.spawnBurst(anc.cx / w, anc.forehead.y / h, 'confetti', 16);
          this.sensors.shakeCooldown = 18;
        }
        if (has('cyber_demon') && (mouthPower > 0.25 || browPower > 0.5 || voicePower > 0.45)) {
          if (this.tick % 3 === 0) this.spawnBurst(anc.forehead.x / w, anc.forehead.y / h, 'fire', 2);
        }
        if (has('deal_with_it') && (browPower > 0.52 || motionPower > 0.5) && this.sensors.browCooldown === 0) {
          this.spring.dropY = -1.25;
          this.sensors.browCooldown = 36;
        }
        if (has('warp_crybaby')) {
          const cryRate = (mouthPower > 0.25 || browPower > 0.35 || this.sensors.frown > 0.3) ? 2 : 5;
          if (this.tick % cryRate === 0) {
            this.spawnBurst(anc.leftLowerLid.x / w, anc.leftLowerLid.y / h, 'tear', 1);
            this.spawnBurst(anc.rightLowerLid.x / w, anc.rightLowerLid.y / h, 'tear', 1);
          }
        }
        if (has('mind_blown') && (browPower > 0.38 || mouthPower > 0.45 || voicePower > 0.55)) {
          if (this.tick % 2 === 0) {
            this.spawnBurst(anc.headTop.x / w, anc.headTop.y / h - 0.04, 'fire', 3);
            this.spawnBurst(anc.headTop.x / w, anc.headTop.y / h - 0.06, 'confetti', 2);
          }
        }
        if (has('ghost_rider')) {
          if (this.tick % 2 === 0) {
            this.spawnBurst(anc.headTop.x / w + (Math.random() - 0.5) * 0.16, anc.headTop.y / h, 'fire', 2 + Math.round(mouthPower * 3));
          }
        }
        if (has('butterfly_crown') && (smilePower > 0.38 || motionPower > 0.24 || browPower > 0.42)) {
          if (this.tick % 6 === 0) {
            this.spawnBurst(anc.headTop.x / w, anc.headTop.y / h - 0.03, 'butterfly', 2);
          }
        }
        if (has('angel_halo') && (smilePower > 0.35 || browPower > 0.45)) {
          if (this.tick % 5 === 0) {
            this.spawnBurst(anc.headTop.x / w, anc.headTop.y / h - 0.06, 'feather', 2);
          }
        }
        if (has('thug_cigar')) {
          if (this.tick % 5 === 0) {
            this.spawnBurst((anc.mouthRight.x + anc.faceW * 0.26) / w, (anc.mouthRight.y + anc.faceH * 0.02) / h, 'smoke', 1);
          }
        }
        if (has('rainbow_laser') && (blinkPower > 0.25 || smilePower > 0.4 || browPower > 0.38)) {
          if (this.tick % 3 === 0) {
            this.spawnBurst(anc.eyeCenter.x / w, anc.eyeCenter.y / h, 'star', 2);
          }
        }
        if (has('diamond_glitter') && (smilePower > 0.3 || blinkPower > 0.35)) {
          if (this.tick % 4 === 0) {
            this.spawnBurst(anc.cx / w, anc.cy / h, 'diamond', 2);
          }
        }

        // Advance & render all particles IN FRONT OF 3D masks and AR layers!
        for (let i = this.particles.length - 1; i >= 0; i--) {
          const p = this.particles[i];
          p.x += p.vx + this.face.vx * 0.2;
          p.y += p.vy;
          if (p.kind === 'confetti' || p.kind === 'rainbow') p.vy += 0.00055;
          if (p.kind === 'fire') p.vy -= 0.00025;
          if (p.kind === 'heart') p.vx += Math.sin(this.tick * 0.15 + i) * 0.0004;
          p.rot += p.vrot;
          p.life -= p.decay;
          if (p.life <= 0 || p.y > 1.2 || p.y < -0.25 || p.x < -0.2 || p.x > 1.2) {
            this.particles.splice(i, 1);
            continue;
          }
          const px = p.x * w, py = p.y * h;
          ctx.save();
          ctx.globalAlpha = clamp(p.life, 0, 1);
          ctx.translate(px, py);
          ctx.rotate(p.rot);
          if (p.kind === 'heart') {
            ctx.font = `${Math.round(p.size)}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('💖', 0, 0);
          } else if (p.kind === 'money') {
            ctx.font = `${Math.round(p.size * 1.25)}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(i % 4 === 0 ? '🪙' : '💵', 0, 0);
          } else if (p.kind === 'snow') {
            ctx.font = `${Math.round(p.size)}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('❄️', 0, 0);
          } else if (p.kind === 'tear') {
            ctx.fillStyle = '#38bdf8';
            ctx.beginPath();
            ctx.moveTo(0, -p.size * 0.55);
            ctx.quadraticCurveTo(p.size * 0.42, p.size * 0.15, 0, p.size * 0.45);
            ctx.quadraticCurveTo(-p.size * 0.42, p.size * 0.15, 0, -p.size * 0.55);
            ctx.fill();
            ctx.fillStyle = 'rgba(255,255,255,0.75)';
            ctx.beginPath(); ctx.arc(-p.size * 0.1, p.size * 0.05, p.size * 0.12, 0, Math.PI * 2); ctx.fill();
          } else if (p.kind === 'butterfly') {
            ctx.font = `${Math.round(p.size * 1.15)}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('🦋', 0, 0);
          } else if (p.kind === 'feather') {
            ctx.font = `${Math.round(p.size * 1.05)}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('🪶', 0, 0);
          } else if (p.kind === 'smoke') {
            const sr = p.size * (1.2 + (1 - p.life) * 1.6);
            const sg = ctx.createRadialGradient(0, 0, 1, 0, 0, sr);
            sg.addColorStop(0, `rgba(226,232,240,${p.life * 0.42})`);
            sg.addColorStop(1, 'rgba(148,163,184,0)');
            ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(0, 0, sr, 0, Math.PI * 2); ctx.fill();
          } else if (p.kind === 'star' || p.kind === 'diamond') {
            ctx.fillStyle = p.kind === 'diamond' ? '#e0f2fe' : p.color;
            ctx.shadowColor = '#ffffff'; ctx.shadowBlur = 10;
            const sr = p.size * 0.48;
            ctx.beginPath();
            for (let k = 0; k < 4; k++) {
              const a = (k * Math.PI) / 2;
              ctx.lineTo(Math.cos(a) * sr, Math.sin(a) * sr);
              ctx.lineTo(Math.cos(a + Math.PI / 4) * sr * 0.28, Math.sin(a + Math.PI / 4) * sr * 0.28);
            }
            ctx.closePath(); ctx.fill();
          } else if (p.kind === 'fire') {
            const g = ctx.createRadialGradient(0, 0, 1, 0, 0, p.size * 0.85);
            g.addColorStop(0, '#fef08a'); g.addColorStop(0.45, '#f97316'); g.addColorStop(1, 'rgba(239,68,68,0)');
            ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, p.size * 0.85, 0, Math.PI * 2); ctx.fill();
          } else if (p.kind === 'rainbow' || p.kind === 'confetti') {
            ctx.fillStyle = p.color; ctx.fillRect(-p.size * 0.35, -p.size * 0.2, p.size * 0.7, p.size * 0.4);
          } else if (p.kind === 'shockwave') {
            ctx.strokeStyle = p.color; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0, (1.1 - p.life) * p.size * 3.5, 0, Math.PI * 2); ctx.stroke();
          } else {
            ctx.fillStyle = p.color; ctx.shadowColor = p.color; ctx.shadowBlur = 10; ctx.beginPath(); ctx.arc(0, 0, p.size * 0.28, 0, Math.PI * 2); ctx.fill();
          }
          ctx.restore();
        }
      },

      render(ctx, source, w, h, state = {}) {
        this.tick++;
        const sens = clamp(Number(state.reactivity ?? 100) / 100, 0.2, 2.0);
        const primaryFid = state.enabled ? (state.filterId || 'none') : 'none';
        const inten = clamp(Number(state.intensity ?? 100) / 100, 0, 1);
        const bgBlurPct = state.bgBlurEnabled ? clamp(Number(state.bgBlur || 0), 0, 100) : 0;

        // Multi-Layer 4-Stage Stack Resolution (Warp + 3D Mesh + AR/Sticker + Video FX simultaneously!)
        const layers = (state.enabled && state.layerStack && state.activeLayers) ? state.activeLayers : null;
        const activeWarp = layers ? (layers.warp || '') : (primaryFid.startsWith('warp_') ? primaryFid : '');
        const activeMesh = layers ? (layers.mesh3d || '') : (primaryFid.startsWith('mesh_') ? primaryFid : '');
        const activeFx = layers ? (layers.fx || '') : (['fx_cyberpunk_neon', 'fx_golden_hour', 'fx_crt_arcade', 'studio_beauty', 'vhs_retro', 'cinematic_noir', 'comic_pop', 'matrix_cam', 'thermal_cam', 'bass_rage', 'ice_frost', 'rgb_frame'].includes(primaryFid) ? primaryFid : '');
        const activeAr = layers
          ? (layers.ar || (activeWarp === 'warp_crybaby' || activeWarp === 'warp_frog_eyes' ? activeWarp : ''))
          : ((!primaryFid.startsWith('mesh_') && primaryFid !== 'none') ? primaryFid : '');
        const activeIds = [activeWarp, activeMesh, activeAr, activeFx, primaryFid].filter((x) => x && x !== 'none');
        const fid = activeAr || activeFx || activeMesh || activeWarp || primaryFid;

        if (state.interactive !== false) {
          this.updateTracking(source, state.mirror !== false, sens);
          this.sampleVoice(sens);
        }

        const cover = this.computeCoverCrop(source, w, h);
        const anc = this.getAnchors(w, h, state, cover);
        const triggers = this.computePhysicsTriggers(state, activeIds, anc);
        const { mouthPower, smilePower, browPower, voicePower, blinkPower, motionPower, react, has } = triggers;

        const ragePower = has('bass_rage')
          ? clamp(Math.max(this.sensors.voice * 1.25, this.sensors.mouthOpen * 1.15, this.sensors.soundBurst), 0, 1)
          : 0;
        const saiyanShake = (has('super_saiyan') || has('mind_blown')) && (this.sensors.voice > 0.42 || this.sensors.mouthOpen > 0.48 || (has('mind_blown') && this.sensors.browUp > 0.45))
          ? Math.max(this.sensors.voice, this.sensors.mouthOpen, this.sensors.browUp) * 11
          : 0;
        const shakeAmt = ragePower > 0.2 ? ragePower * 18 : saiyanShake;
        const shakeX = shakeAmt > 0 ? (Math.random() - 0.5) * shakeAmt : 0;
        const shakeY = shakeAmt > 0 ? (Math.random() - 0.5) * shakeAmt : 0;
        const camZoom = clamp(Number(state.zoom || 100) / 100, 1.0, 1.6);
        const zoomAmt = (ragePower > 0.2 ? 1 + ragePower * 0.14 : 1) * camZoom;

        ctx.save();
        ctx.clearRect(0, 0, w, h);

        const baseBright = clamp(Number(state.brightness) || 100, 50, 160);
        const baseContrast = clamp(Number(state.contrast) || 100, 65, 160);
        const baseSat = clamp(Number(state.saturation) || 100, 40, 180);
        const warmth = clamp(Number(state.warmth) || 0, -40, 40);
        let cssFilter = `brightness(${baseBright}%) contrast(${baseContrast}%) saturate(${baseSat}%)`;
        if (warmth > 2) cssFilter += ` sepia(${Math.round(warmth * 0.65)}%)`;
        else if (warmth < -2) cssFilter += ` hue-rotate(${Math.round(warmth * 0.45)}deg)`;
        if (has('studio_beauty') || has('diamond_glitter')) cssFilter += ` contrast(${100 + Math.round(9 * inten)}%) saturate(${100 + Math.round(20 * inten)}%)`;
        if (has('vhs_retro')) cssFilter += ` contrast(118%) saturate(135%) sepia(${Math.round(30 * inten)}%)`;
        if (has('cinematic_noir')) cssFilter += ` grayscale(${Math.round(100 * inten)}%) contrast(135%)`;
        if (has('comic_pop')) cssFilter += ` contrast(${100 + Math.round(65 * inten)}%) saturate(${100 + Math.round(90 * inten)}%)`;
        if (has('matrix_cam')) cssFilter += ` contrast(130%) hue-rotate(85deg) saturate(190%)`;
        if (has('thermal_cam')) cssFilter += ` contrast(${180 + Math.round(this.sensors.voice * 45)}%) saturate(260%) hue-rotate(${Math.round(190 * inten)}deg) invert(${Math.round(85 * inten)}%)`;
        if (has('bass_rage') && ragePower > 0.2) cssFilter += ` contrast(${105 + Math.round(ragePower * 70)}%) saturate(${110 + Math.round(ragePower * 120)}%)`;
        if (has('ice_frost')) cssFilter += ` contrast(106%) saturate(115%) hue-rotate(-10deg)`;
        if (has('fx_cyberpunk_neon')) cssFilter += ` contrast(${114 + Math.round(14 * inten)}%) saturate(${130 + Math.round(45 * inten)}%) hue-rotate(-14deg)`;
        if (has('fx_golden_hour')) cssFilter += ` contrast(108%) saturate(126%) sepia(${Math.round(24 * inten)}%)`;
        if (has('fx_crt_arcade')) cssFilter += ` contrast(125%) saturate(145%)`;

        ctx.filter = cssFilter;
        const warpFid = activeWarp;
        let drewWarped = false;

        if (warpFid && source && (source.videoWidth > 0 || source.width > 0)) {
          const glEng = getWarpGL();
          if (glEng) {
            const nx = (pt) => pt.x / Math.max(1, w);
            const ny = (pt) => pt.y / Math.max(1, h);
            const rNorm = anc.faceR / Math.max(1, h);
            const eNorm = anc.eyeDist / Math.max(1, h);
            const voiceBoost = this.sensors.voice * 0.45;
            const mouthBoost = this.sensors.mouthOpen * 0.5;

            let mode = 0;
            let warps = [];
            if (warpFid === 'warp_crybaby') {
              mode = 6;
              const cryBoost = 0.72 + this.sensors.browUp * 0.35 + this.sensors.mouthOpen * 0.25;
              warps = [
                [nx(anc.leftEye), ny(anc.leftEye), Math.max(0.1, eNorm * 0.78), cryBoost],
                [nx(anc.rightEye), ny(anc.rightEye), Math.max(0.1, eNorm * 0.78), cryBoost],
                [nx(anc.mouthCenter), ny(anc.mouthCenter), Math.max(0.12, rNorm * 0.55), 0.38]
              ];
            } else if (warpFid === 'warp_frog_eyes') {
              mode = 7;
              const eyePop = 1.28 + this.sensors.browUp * 0.35;
              warps = [
                [nx(anc.leftEye), ny(anc.leftEye) - rNorm * 0.05, Math.max(0.13, eNorm * 0.98), eyePop],
                [nx(anc.rightEye), ny(anc.rightEye) - rNorm * 0.05, Math.max(0.13, eNorm * 0.98), eyePop],
                [nx(anc.mouthCenter), ny(anc.mouthCenter), Math.max(0.16, rNorm * 0.72), 0.72 + mouthBoost]
              ];
            } else if (warpFid === 'warp_big_eyes') {
              const eyeS = 0.95 + this.sensors.browUp * 0.42 - this.sensors.blink * 0.35;
              warps = [
                [nx(anc.leftEye), ny(anc.leftEye), Math.max(0.11, eNorm * 0.88), clamp(eyeS, 0.4, 1.45)],
                [nx(anc.rightEye), ny(anc.rightEye), Math.max(0.11, eNorm * 0.88), clamp(eyeS, 0.4, 1.45)]
              ];
            } else if (warpFid === 'warp_big_mouth') {
              const s = 1.05 + mouthBoost + voiceBoost;
              warps = [[nx(anc.mouthCenter), ny(anc.mouthCenter), Math.max(0.15, rNorm * 0.72), s]];
            } else if (warpFid === 'warp_tiny_face') {
              warps = [[nx(anc.noseTip), ny(anc.noseTip), Math.max(0.24, rNorm * 1.15), -0.82]];
            } else if (warpFid === 'warp_gigachad') {
              mode = 4;
              warps = [
                [nx(anc.chin), ny(anc.chin) - rNorm * 0.12, Math.max(0.18, rNorm * 0.9), 0.92],
                [nx(anc.leftCheek), ny(anc.leftCheek) + rNorm * 0.25, Math.max(0.14, rNorm * 0.65), 0.65],
                [nx(anc.rightCheek), ny(anc.rightCheek) + rNorm * 0.25, Math.max(0.14, rNorm * 0.65), 0.65]
              ];
            } else if (warpFid === 'warp_alien_head') {
              mode = 5;
              warps = [
                [nx(anc.leftEye), ny(anc.leftEye), Math.max(0.12, eNorm * 0.92), 1.05],
                [nx(anc.rightEye), ny(anc.rightEye), Math.max(0.12, eNorm * 0.92), 1.05],
                [nx(anc.chin), ny(anc.chin), Math.max(0.15, rNorm * 0.75), -0.62]
              ];
            } else if (warpFid === 'warp_fisheye_nose') {
              warps = [[nx(anc.noseTip), ny(anc.noseTip), Math.max(0.18, rNorm * 0.85), 1.22 + voiceBoost * 0.45 + mouthBoost * 0.35]];
            } else if (warpFid === 'warp_fat_cheeks') {
              const sm = 0.92 + this.sensors.smile * 0.35 + (this.sensors.cheekPuff || 0) * 0.45;
              warps = [
                [nx(anc.leftCheek), ny(anc.leftCheek) + rNorm * 0.08, Math.max(0.15, rNorm * 0.72), sm],
                [nx(anc.rightCheek), ny(anc.rightCheek) + rNorm * 0.08, Math.max(0.15, rNorm * 0.72), sm]
              ];
            } else if (warpFid === 'warp_swirl_vortex') {
              mode = 1;
            } else if (warpFid === 'warp_mirror_split') {
              mode = 2;
            } else if (warpFid === 'warp_wavy_acid') {
              mode = 3;
            } else if (warpFid === 'warp_mega_forehead') {
              mode = 8;
              warps = [[nx(anc.forehead), ny(anc.forehead), Math.max(0.22, rNorm * 1.15), 0.72]];
            } else if (warpFid === 'warp_pinhead') {
              warps = [[nx(anc.noseTip), ny(anc.noseTip) - rNorm * 0.1, Math.max(0.32, rNorm * 1.55), -0.88]];
            } else if (warpFid === 'warp_wide_putin') {
              mode = 9;
            } else if (warpFid === 'warp_long_chin') {
              mode = 10;
              warps = [[nx(anc.chin), ny(anc.chin), Math.max(0.18, rNorm * 0.92), 0.85 + mouthBoost * 0.7]];
            } else if (warpFid === 'warp_kaleidoscope') {
              mode = 11;
            } else if (warpFid === 'warp_bulge_center') {
              warps = [[nx(anc.noseTip), ny(anc.noseTip), Math.max(0.34, rNorm * 1.65), 1.05]];
            } else if (warpFid === 'warp_ripple_drop') {
              mode = 12;
            } else if (warpFid === 'warp_mini_mouth') {
              warps = [[nx(anc.mouthCenter), ny(anc.mouthCenter), Math.max(0.14, rNorm * 0.68), -0.92]];
            }

            const ok = glEng.renderWarp(source, w, h, {
              mirror: state.mirror !== false,
              cropX: cover.cropX,
              cropY: cover.cropY,
              cropW: cover.cropW,
              cropH: cover.cropH,
              time: this.tick * (0.045 + this.sensors.voice * 0.06),
              intensity: inten * (warpFid === 'warp_swirl_vortex' ? (0.85 + voiceBoost) : 1.0),
              mode,
              warps,
              cx: nx(warpFid === 'warp_mirror_split' ? anc.noseBridge : anc.noseTip),
              cy: ny(anc.noseTip),
              faceR: rNorm
            });
            if (ok) {
              ctx.translate(w / 2 + shakeX, h / 2 + shakeY);
              ctx.scale(zoomAmt, zoomAmt);
              ctx.translate(-w / 2, -h / 2);
              ctx.drawImage(glEng.canvas, 0, 0, w, h);
              drewWarped = true;
            }
          }
        }

        if (!drewWarped) {
          ctx.translate(w / 2 + shakeX, h / 2 + shakeY);
          ctx.scale((state.mirror !== false ? -1 : 1) * zoomAmt, zoomAmt);
          ctx.translate(-w / 2, -h / 2);

          if (source && (source.videoWidth > 0 || source.width > 0)) {
            ctx.drawImage(source, cover.sx, cover.sy, cover.sw, cover.sh, 0, 0, w, h);
          } else {
            const bg = ctx.createLinearGradient(0, 0, w, h);
            bg.addColorStop(0, '#111320');
            bg.addColorStop(1, '#1a1430');
            ctx.fillStyle = bg;
            ctx.fillRect(0, 0, w, h);
            ctx.fillStyle = 'rgba(255,255,255,0.07)';
            ctx.beginPath(); ctx.arc(w * 0.5, h * 0.44, Math.min(w, h) * 0.2, 0, Math.PI * 2); ctx.fill();
            ctx.beginPath(); ctx.ellipse(w * 0.5, h * 0.85, Math.min(w, h) * 0.34, Math.min(w, h) * 0.24, 0, 0, Math.PI * 2); ctx.fill();
          }
        }
        ctx.restore();
        ctx.filter = 'none';

        // --- SILKY FEATHERED STUDIO BOKEH / BACKGROUND BLUR (ONLY when bgBlurEnabled is ON!) ---
        if (bgBlurPct > 2) {
          const sharpCopy = getOffscreen('bgblur', w, h);
          const maskC = getOffscreen('blur', w, h);
          if (sharpCopy && maskC) {
            const sctx = sharpCopy.getContext('2d');
            sctx.clearRect(0, 0, w, h);
            sctx.drawImage(ctx.canvas, 0, 0);

            // 1. Softly blur background onto main canvas
            const blurPx = Math.max(2, Math.round((bgBlurPct / 100) * 18));
            ctx.save();
            ctx.filter = `blur(${blurPx}px)`;
            ctx.drawImage(sharpCopy, 0, 0);
            ctx.restore();
            ctx.filter = 'none';

            // 2. Build silky-feathered radial alpha mask around tracked head + torso (ZERO hard diagonal/oval edge!)
            const mctx = maskC.getContext('2d');
            mctx.clearRect(0, 0, w, h);
            mctx.drawImage(sharpCopy, 0, 0);
            mctx.globalCompositeOperation = 'destination-in';

            const headR = Math.max(anc.faceW, anc.faceH) * 1.18;
            const headG = mctx.createRadialGradient(anc.cx, anc.cy, headR * 0.45, anc.cx, anc.cy, headR * 1.18);
            headG.addColorStop(0, 'rgba(0,0,0,1)');
            headG.addColorStop(0.62, 'rgba(0,0,0,0.92)');
            headG.addColorStop(1, 'rgba(0,0,0,0)');
            mctx.fillStyle = headG;
            mctx.fillRect(0, 0, w, h);

            // Add soft torso/shoulder lobe so shoulders stay sharp too!
            mctx.globalCompositeOperation = 'source-over';
            // Second pass: combine head+shoulders softly on sharpCopy then composite
            sctx.globalCompositeOperation = 'destination-in';
            const bodyCy = Math.min(h * 0.96, anc.chin.y + anc.faceH * 0.85);
            const bodyR = Math.max(anc.faceW * 1.95, anc.faceH * 1.55);
            const bodyG = sctx.createRadialGradient(anc.cx, bodyCy, bodyR * 0.35, anc.cx, bodyCy, bodyR * 1.05);
            bodyG.addColorStop(0, 'rgba(0,0,0,1)');
            bodyG.addColorStop(0.55, 'rgba(0,0,0,0.85)');
            bodyG.addColorStop(1, 'rgba(0,0,0,0)');
            sctx.fillStyle = bodyG;
            sctx.fillRect(0, 0, w, h);
            sctx.globalCompositeOperation = 'source-over';
            mctx.globalCompositeOperation = 'source-over';

            ctx.drawImage(sharpCopy, 0, 0);
            ctx.drawImage(maskC, 0, 0);
          }
        }

        const { cx, cy, faceR, faceW, faceH, eyeDist, mouthW, roll, yaw, headTop, skullLeft, skullRight, leftEye, rightEye, leftLowerLid, rightLowerLid, eyeCenter, noseTip, forehead, leftEarTop, rightEarTop, leftCheek, rightCheek, mouthLeft, mouthRight, upperLip, mouthCenter, oval } = anc;

        // --- LAYER 2: REAL 468-VERTEX / 898-TRIANGLE 3D WEBGL2 FACE-MESH MASKS (mesh_* & mesh_custom) ---
        const hasLiveSource = Boolean(source && (source.videoWidth > 0 || source.width > 0));
        if (activeMesh && activeMesh.startsWith('mesh_')) {
          const mgl = getMeshGL();
          const customImg = (activeMesh === 'mesh_custom' && state.customAsset && state.customAsset.url)
            ? resolveCustomImage(state.customAsset.url)
            : null;
          if (mgl && this.mp && this.mp.detected && this.mp.landmarks468) {
            const ok = mgl.renderMesh(this.mp.landmarks468, w, h, {
              maskId: activeMesh,
              customImage: customImg,
              videoSource: hasLiveSource ? source : null,
              mirror: state.mirror !== false,
              cropX: cover.cropX,
              cropY: cover.cropY,
              cropW: cover.cropW,
              cropH: cover.cropH,
              offsetY: state.offsetY || 0,
              scale: state.scale || 100,
              opacity: clamp(inten * 0.96, 0.2, 1.0),
              time: this.tick * 0.04
            });
            if (ok) {
              ctx.save();
              ctx.drawImage(mgl.canvas, 0, 0, w, h);
              ctx.restore();
            }
          } else if (!hasLiveSource && activeMesh !== 'mesh_custom' && root.StreamPulseFaceMeshGL && typeof root.StreamPulseFaceMeshGL.generateProceduralMaskCanvas === 'function') {
            // Clean demo preview ONLY when camera is stopped (NEVER glue a static 2D square onto a live room!)
            const demoTex = root.StreamPulseFaceMeshGL.generateProceduralMaskCanvas(activeMesh);
            ctx.save();
            ctx.globalAlpha = clamp(inten * 0.85, 0.2, 0.92);
            ctx.translate(cx, cy);
            ctx.rotate(roll);
            ctx.beginPath();
            ctx.ellipse(0, 0, faceW * 0.46, faceH * 0.54, 0, 0, Math.PI * 2);
            ctx.clip();
            ctx.drawImage(demoTex, -faceW * 0.54, -faceH * 0.54, faceW * 1.08, faceH * 1.08);
            ctx.restore();
          }
        }

        // --- LAYER 3A: ONLINE DATABASE / CUSTOM PNG 3D-ANCHORED STICKER (sticker_custom) ---
        if (has('sticker_custom') && state.customAsset && state.customAsset.url) {
          const img = resolveCustomImage(state.customAsset.url);
          if (img) {
            const anchor = state.customAsset.anchor || 'headTop';
            const liveScalePct = Number(state.scale || state.customAsset.scale || 100);
            const customScale = clamp(liveScalePct / 100, 0.4, 2.2);
            const yawScale = Math.max(0.58, Math.cos((yaw || 0) * 1.45));
            ctx.save();
            ctx.globalAlpha = Math.max(0.25, inten);
            if (anchor === 'cheeks') {
              const sz = faceW * 0.32 * customScale;
              [leftCheek, rightCheek].forEach((pt) => {
                ctx.save(); ctx.translate(pt.x, pt.y); ctx.rotate(roll); ctx.scale(yawScale, 1);
                ctx.drawImage(img, -sz / 2, -sz / 2, sz, sz);
                ctx.restore();
              });
            } else {
              let pt = headTop;
              let drawW = faceW * 1.15 * customScale;
              let drawH = faceW * 1.15 * customScale;
              let yBias = -faceH * 0.22;
              if (anchor === 'eyes') {
                pt = eyeCenter; drawW = eyeDist * 2.55 * customScale; drawH = eyeDist * 1.45 * customScale; yBias = 0;
              } else if (anchor === 'nose') {
                pt = noseTip; drawW = faceW * 0.48 * customScale; drawH = faceW * 0.48 * customScale; yBias = 0;
              } else if (anchor === 'mouth') {
                pt = mouthCenter; drawW = mouthW * 1.75 * customScale; drawH = mouthW * 1.35 * customScale; yBias = 0;
              } else if (anchor === 'face') {
                pt = { x: cx, y: cy }; drawW = faceW * 1.32 * customScale; drawH = faceH * 1.28 * customScale; yBias = 0;
              }
              ctx.translate(pt.x + this.spring.x * faceW * 0.25, pt.y + yBias);
              ctx.rotate(roll + (anchor === 'headTop' ? this.spring.vx * 0.55 : 0));
              ctx.scale(yawScale, 1);
              ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
            }
            ctx.restore();
          }
        }

        // --- PRIVACY FILTERS (Reused offscreen canvases — zero GC churn & zero self-blit bug!) ---
        if (has('pixel_censor')) {
          const rx = Math.max(0, Math.round(cx - faceR * 1.08));
          const ry = Math.max(0, Math.round(cy - faceR * 1.18));
          const rw = Math.min(w - rx, Math.round(faceR * 2.16));
          const rh = Math.min(h - ry, Math.round(faceR * 2.36));
          if (rw > 12 && rh > 12) {
            const block = Math.max(8, Math.round(18 * inten));
            const sw = Math.max(4, Math.floor(rw / block));
            const sh = Math.max(4, Math.floor(rh / block));
            const tmp = getOffscreen('censor', sw, sh);
            if (tmp) {
              tmp.getContext('2d').drawImage(ctx.canvas, rx, ry, rw, rh, 0, 0, sw, sh);
              ctx.save();
              if (oval && oval.length > 6) {
                ctx.beginPath();
                ctx.moveTo(oval[0].x, oval[0].y);
                for (let i = 1; i < oval.length; i++) ctx.lineTo(oval[i].x, oval[i].y);
                ctx.closePath();
                ctx.clip();
              }
              ctx.imageSmoothingEnabled = false;
              ctx.drawImage(tmp, 0, 0, sw, sh, rx, ry, rw, rh);
              ctx.restore();
              if (oval && oval.length > 6) {
                ctx.save();
                ctx.strokeStyle = 'rgba(0, 245, 212, 0.5)';
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.moveTo(oval[0].x, oval[0].y);
                for (let i = 1; i < oval.length; i++) ctx.lineTo(oval[i].x, oval[i].y);
                ctx.closePath();
                ctx.stroke();
                ctx.restore();
              }
            }
          }
        }
        if (has('face_blur')) {
          const tmpBlur = getOffscreen('blur', w, h);
          if (tmpBlur) {
            tmpBlur.getContext('2d').drawImage(ctx.canvas, 0, 0);
            ctx.save();
            ctx.beginPath();
            if (oval && oval.length > 6) {
              ctx.moveTo(oval[0].x, oval[0].y);
              for (let i = 1; i < oval.length; i++) ctx.lineTo(oval[i].x, oval[i].y);
              ctx.closePath();
            } else {
              ctx.ellipse(cx, cy, faceR * 1.0, faceR * 1.2, roll, 0, Math.PI * 2);
            }
            ctx.clip();
            ctx.filter = `blur(${Math.max(8, Math.round(24 * inten))}px)`;
            ctx.drawImage(tmpBlur, 0, 0);
            ctx.restore();
          }
        }

        // Don't glue phantom center-of-screen AR stickers when live camera + MediaPipe is active and user stepped out of frame!
        const skipFaceLockedAr = hasLiveSource && root.StreamPulseMediaPipeTracker && root.StreamPulseMediaPipeTracker.isReady() && !anc.hasLandmarks;
        if (activeAr && activeAr !== 'none' && activeAr !== 'sticker_custom' && activeAr !== 'pixel_censor' && activeAr !== 'face_blur' && !skipFaceLockedAr) {
        const fid = activeAr;
        ctx.save();
        ctx.globalAlpha = Math.max(0.28, inten);

        // ============================================================
        // 1. REAL 478-POINT INTERACTIVE LENSES
        // ============================================================
        if (fid === 'rainbow_puke') {
          // Rosy cheeks locked to EXACT leftCheek & rightCheek landmarks — brighten on real SMILE!
          const blushA = 0.34 + smilePower * 0.42;
          ctx.fillStyle = `rgba(244, 114, 182, ${blushA})`;
          ctx.beginPath(); ctx.ellipse(leftCheek.x, leftCheek.y, faceR * 0.22, faceR * 0.12, roll, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.ellipse(rightCheek.x, rightCheek.y, faceR * 0.22, faceR * 0.12, roll, 0, Math.PI * 2); ctx.fill();

          // Anime eye sparkles locked to EXACT leftEye & rightEye!
          ctx.fillStyle = '#ffffff';
          ctx.beginPath(); ctx.arc(leftEye.x - eyeDist * 0.06, leftEye.y - eyeDist * 0.05, eyeDist * 0.075, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.arc(rightEye.x - eyeDist * 0.06, rightEye.y - eyeDist * 0.05, eyeDist * 0.075, 0, Math.PI * 2); ctx.fill();

          // Rainbow stream pours out of EXACT mouthCenter & mouthW when jawOpen!
          if (mouthPower > 0.14) {
            const bands = ['#ef4444', '#f97316', '#facc15', '#22c55e', '#3b82f6', '#a855f7'];
            const streamLen = Math.max(80, (h - mouthCenter.y) * clamp(mouthPower * 1.45, 0.28, 1.05));
            const topW = Math.max(mouthW * 0.85, faceR * 0.35);
            const botW = topW * (2.1 + mouthPower * 1.4);
            const bandTop = topW / bands.length;
            const bandBot = botW / bands.length;
            const wave = Math.sin(this.tick * 0.26) * faceR * 0.08;
            bands.forEach((col, idx) => {
              const x0 = mouthCenter.x - topW / 2 + idx * bandTop;
              const x1 = mouthCenter.x - botW / 2 + idx * bandBot + wave;
              ctx.fillStyle = col;
              ctx.beginPath();
              ctx.moveTo(x0, mouthCenter.y);
              ctx.lineTo(x0 + bandTop + 1, mouthCenter.y);
              ctx.lineTo(x1 + bandBot + 1, mouthCenter.y + streamLen);
              ctx.lineTo(x1, mouthCenter.y + streamLen);
              ctx.closePath();
              ctx.fill();
            });
            ctx.fillStyle = 'rgba(255,255,255,0.9)';
            for (let k = -2; k <= 2; k++) {
              ctx.beginPath();
              ctx.arc(mouthCenter.x + k * botW * 0.18 + wave, mouthCenter.y + streamLen - 6, faceR * (0.16 + Math.sin(this.tick * 0.22 + k) * 0.03), 0, Math.PI * 2);
              ctx.fill();
            }
          }
        } else if (fid === 'dragon_fire') {
          // Dragon Horns anchored cleanly at true upper skull corners (headTop)!
          ctx.save();
          ctx.translate(headTop.x, headTop.y);
          ctx.rotate(roll);
          ctx.fillStyle = '#991b1b'; ctx.strokeStyle = '#f97316'; ctx.lineWidth = 2.5;
          for (const sgn of [-1, 1]) {
            ctx.beginPath();
            ctx.moveTo(sgn * faceW * 0.3, faceH * 0.08);
            ctx.quadraticCurveTo(sgn * faceW * 0.72, -faceH * 0.28, sgn * faceW * 0.5, -faceH * 0.52);
            ctx.quadraticCurveTo(sgn * faceW * 0.44, -faceH * 0.14, sgn * faceW * 0.14, faceH * 0.02);
            ctx.closePath(); ctx.fill(); ctx.stroke();
          }
          ctx.restore();

          // Glowing Dragon Eyes on EXACT leftEye & rightEye
          const fireLvl = clamp(Math.max(mouthPower * 1.25, voicePower), 0, 1);
          ctx.shadowColor = '#f97316'; ctx.shadowBlur = 12 + fireLvl * 20;
          ctx.fillStyle = fireLvl > 0.25 ? '#fef08a' : '#f97316';
          ctx.beginPath(); ctx.ellipse(leftEye.x, leftEye.y, eyeDist * 0.17, eyeDist * 0.1, roll, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.ellipse(rightEye.x, rightEye.y, eyeDist * 0.17, eyeDist * 0.1, roll, 0, Math.PI * 2); ctx.fill();

          if (fireLvl > 0.16) {
            const len = faceR * (1.1 + fireLvl * 2.4);
            const spread = faceR * (0.5 + fireLvl * 1.2);
            const grad = ctx.createRadialGradient(mouthCenter.x, mouthCenter.y, faceR * 0.06, mouthCenter.x, mouthCenter.y + len * 0.45, len);
            grad.addColorStop(0, 'rgba(255, 255, 224, 0.96)');
            grad.addColorStop(0.35, 'rgba(250, 204, 21, 0.88)');
            grad.addColorStop(0.7, 'rgba(249, 115, 22, 0.72)');
            grad.addColorStop(1, 'rgba(239, 68, 68, 0)');
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.moveTo(mouthCenter.x - mouthW * 0.35, mouthCenter.y);
            ctx.quadraticCurveTo(mouthCenter.x - spread, mouthCenter.y + len * 0.65, mouthCenter.x + Math.sin(this.tick * 0.45) * 14, mouthCenter.y + len);
            ctx.quadraticCurveTo(mouthCenter.x + spread, mouthCenter.y + len * 0.65, mouthCenter.x + mouthW * 0.35, mouthCenter.y);
            ctx.closePath(); ctx.fill();
          }
        } else if (fid === 'big_anime_eyes') {
          // Huge sparkling Kawaii Anime Eyes that ACTUALLY BLINK SHUT with eyeBlinkLeft/Right!
          const drawAnimeEye = (pt, blinkVal) => {
            const openH = Math.max(0.08, 1 - blinkVal * 0.96);
            const erx = eyeDist * (0.31 + browPower * 0.06);
            const ery = eyeDist * (0.33 + browPower * 0.08) * openH;
            ctx.save();
            ctx.translate(pt.x, pt.y);
            ctx.rotate(roll);
            if (openH <= 0.18) {
              // Cute closed happy/winking arc!
              ctx.strokeStyle = '#18181b'; ctx.lineWidth = 4; ctx.lineCap = 'round';
              ctx.beginPath(); ctx.arc(0, 0, erx * 0.8, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
            } else {
              // White sclera
              ctx.fillStyle = '#ffffff';
              ctx.beginPath(); ctx.ellipse(0, 0, erx, ery, 0, 0, Math.PI * 2); ctx.fill();
              // Gradient iris
              const ig = ctx.createLinearGradient(0, -ery, 0, ery);
              ig.addColorStop(0, '#4f46e5'); ig.addColorStop(0.55, '#a855f7'); ig.addColorStop(1, '#38bdf8');
              ctx.fillStyle = ig;
              ctx.beginPath(); ctx.ellipse(0, ery * 0.04, erx * 0.72, ery * 0.78, 0, 0, Math.PI * 2); ctx.fill();
              // Pupil
              ctx.fillStyle = '#09090b';
              ctx.beginPath(); ctx.ellipse(0, ery * 0.04, erx * 0.32, ery * 0.36, 0, 0, Math.PI * 2); ctx.fill();
              // Big sparkling anime highlights
              ctx.fillStyle = '#ffffff';
              ctx.beginPath(); ctx.arc(-erx * 0.28, -ery * 0.28, erx * 0.22, 0, Math.PI * 2); ctx.fill();
              ctx.beginPath(); ctx.arc(erx * 0.25, ery * 0.22, erx * 0.11, 0, Math.PI * 2); ctx.fill();
              // Upper thick anime eyelash
              ctx.strokeStyle = '#09090b'; ctx.lineWidth = 4.5; ctx.lineCap = 'round';
              ctx.beginPath(); ctx.ellipse(0, 0, erx, ery, 0, Math.PI * 1.05, Math.PI * 1.95); ctx.stroke();
            }
            ctx.restore();
          };
          drawAnimeEye(leftEye, this.sensors.blinkL);
          drawAnimeEye(rightEye, this.sensors.blinkR);

          // Smile-reactive anime cheek blush!
          if (smilePower > 0.18) {
            ctx.fillStyle = `rgba(244, 114, 182, ${0.22 + smilePower * 0.45})`;
            ctx.beginPath(); ctx.ellipse(leftCheek.x, leftCheek.y, faceR * 0.22, faceR * 0.1, roll, 0, Math.PI * 2); ctx.fill();
            ctx.beginPath(); ctx.ellipse(rightCheek.x, rightCheek.y, faceR * 0.22, faceR * 0.1, roll, 0, Math.PI * 2); ctx.fill();
          }
        } else if (fid === 'neon_facemesh') {
          // Futuristic 478-Point 3D Cyber Face-Mesh directly over YOUR real contours!
          const hue = (180 + smilePower * 120 + mouthPower * 60 + this.tick * 1.5) % 360;
          const drawPoly = (ptsArr, closed, color, lw) => {
            if (!ptsArr || ptsArr.length < 2) return;
            ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.shadowColor = color; ctx.shadowBlur = 12;
            ctx.beginPath(); ctx.moveTo(ptsArr[0].x, ptsArr[0].y);
            for (let i = 1; i < ptsArr.length; i++) ctx.lineTo(ptsArr[i].x, ptsArr[i].y);
            if (closed) ctx.closePath();
            ctx.stroke();
          };
          if (anc.hasLandmarks) {
            drawPoly(anc.oval, true, `hsl(${hue}, 95%, 60%)`, 2.4);
            drawPoly(anc.leftEyeRing, true, '#00f5d4', 2);
            drawPoly(anc.rightEyeRing, true, '#00f5d4', 2);
            drawPoly(anc.lipsOuter, true, `hsl(${(hue + 140) % 360}, 95%, 62%)`, 2.2);
            drawPoly(anc.leftBrow, false, '#a855f7', 2.4);
            drawPoly(anc.rightBrow, false, '#a855f7', 2.4);
            // Triangulation lines connecting nose bridge, eyes, cheeks & chin
            ctx.strokeStyle = `hsla(${hue}, 95%, 65%, 0.42)`; ctx.lineWidth = 1.2; ctx.shadowBlur = 0;
            const pairs = [
              [anc.forehead, anc.noseBridge], [anc.noseBridge, anc.noseTip], [anc.noseTip, anc.mouthCenter],
              [anc.leftEye, anc.noseBridge], [anc.rightEye, anc.noseBridge],
              [anc.leftCheek, anc.noseTip], [anc.rightCheek, anc.noseTip],
              [anc.leftCheek, anc.mouthLeft], [anc.rightCheek, anc.mouthRight],
              [anc.mouthLeft, anc.chin], [anc.mouthRight, anc.chin]
            ];
            pairs.forEach(([a, b]) => { ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); });
            // Glowing landmark dots
            ctx.fillStyle = '#ffffff';
            [anc.leftEye, anc.rightEye, anc.noseTip, anc.forehead, anc.chin, anc.mouthLeft, anc.mouthRight].forEach((pt) => {
              ctx.beginPath(); ctx.arc(pt.x, pt.y, 3.2, 0, Math.PI * 2); ctx.fill();
            });
          } else {
            ctx.strokeStyle = `hsl(${hue}, 95%, 60%)`; ctx.lineWidth = 2.5;
            ctx.beginPath(); ctx.ellipse(cx, cy, faceR * 0.9, faceR * 1.15, 0, 0, Math.PI * 2); ctx.stroke();
          }
        } else if (fid === 'super_saiyan') {
          const pwr = clamp(Math.max(voicePower * 1.25, mouthPower * 1.1, browPower * 1.0, motionPower * 0.65, 0.2), 0.2, 1);
          const aura = ctx.createRadialGradient(cx, cy, faceR * 0.6, cx, cy, Math.max(w, h) * (0.45 + pwr * 0.34));
          aura.addColorStop(0, `rgba(250, 204, 21, ${0.12 + pwr * 0.28})`);
          aura.addColorStop(0.55, `rgba(253, 224, 71, ${0.14 + pwr * 0.34})`);
          aura.addColorStop(1, 'rgba(234, 179, 8, 0)');
          ctx.fillStyle = aura; ctx.fillRect(0, 0, w, h);

          ctx.save();
          ctx.translate(headTop.x, headTop.y);
          ctx.rotate(roll);
          const spikeScale = 0.85 + pwr * 0.65;
          ctx.fillStyle = '#facc15'; ctx.strokeStyle = '#ca8a04'; ctx.lineWidth = 3;
          ctx.shadowColor = '#fde047'; ctx.shadowBlur = 16 + pwr * 26;
          ctx.beginPath();
          const spikes = [
            [-0.64, 0.22], [-0.82, -0.26 * spikeScale], [-0.44, -0.08],
            [-0.52, -0.62 * spikeScale], [-0.18, -0.18],
            [0, -0.86 * spikeScale], [0.18, -0.18],
            [0.52, -0.62 * spikeScale], [0.44, -0.08],
            [0.82, -0.26 * spikeScale], [0.64, 0.22]
          ];
          ctx.moveTo(spikes[0][0] * faceW, spikes[0][1] * faceH);
          spikes.slice(1).forEach(([sx, sy]) => ctx.lineTo(sx * faceW, sy * faceH));
          ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.restore();

          if (pwr > 0.36) {
            const boltCount = Math.round(2 + pwr * 5);
            ctx.strokeStyle = '#38bdf8'; ctx.shadowColor = '#38bdf8'; ctx.shadowBlur = 14; ctx.lineWidth = 2.5;
            for (let b = 0; b < boltCount; b++) {
              let bx = cx + (Math.random() - 0.5) * faceR * 3.0;
              let by = cy + (Math.random() - 0.5) * faceR * 2.2;
              ctx.beginPath(); ctx.moveTo(bx, by);
              for (let seg = 0; seg < 4; seg++) {
                bx += (Math.random() - 0.5) * 44; by += (Math.random() - 0.5) * 44;
                ctx.lineTo(bx, by);
              }
              ctx.stroke();
            }
          }
          ctx.fillStyle = '#22d3ee'; ctx.shadowColor = '#22d3ee'; ctx.shadowBlur = 12;
          ctx.beginPath(); ctx.arc(leftEye.x, leftEye.y, eyeDist * 0.11, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.arc(rightEye.x, rightEye.y, eyeDist * 0.11, 0, Math.PI * 2); ctx.fill();
        } else if (fid === 'laser_eyes') {
          const leftFire = clamp(Math.max(this.sensors.blinkL, browPower, voicePower, react && react.type === 'laser' ? 1 : 0), 0, 1);
          const rightFire = clamp(Math.max(this.sensors.blinkR, browPower, voicePower, react && react.type === 'laser' ? 1 : 0), 0, 1);
          const drawLaserEye = (pt, pwr) => {
            ctx.strokeStyle = '#ef4444'; ctx.shadowColor = '#ff003c'; ctx.shadowBlur = 16 + pwr * 26; ctx.lineWidth = 3;
            ctx.beginPath(); ctx.arc(pt.x, pt.y, eyeDist * (0.16 + pwr * 0.1), 0, Math.PI * 2); ctx.stroke();
            ctx.fillStyle = '#ffffff';
            ctx.beginPath(); ctx.arc(pt.x, pt.y, eyeDist * (0.07 + pwr * 0.05), 0, Math.PI * 2); ctx.fill();
            if (pwr > 0.25) {
              const tx = react ? react.x * w : pt.x + (pt.x - eyeCenter.x) * 1.4;
              const ty = react ? react.y * h : h;
              ctx.strokeStyle = 'rgba(239, 68, 68, 0.85)'; ctx.lineWidth = 10 + pwr * 16;
              ctx.beginPath(); ctx.moveTo(pt.x, pt.y); ctx.lineTo(tx, ty); ctx.stroke();
              ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3 + pwr * 5;
              ctx.beginPath(); ctx.moveTo(pt.x, pt.y); ctx.lineTo(tx, ty); ctx.stroke();
            }
          };
          drawLaserEye(leftEye, leftFire);
          drawLaserEye(rightEye, rightFire);
        } else if (fid === 'heart_burst') {
          ctx.save();
          ctx.translate(headTop.x, headTop.y);
          ctx.rotate(roll);
          ctx.font = `${Math.round(faceW * (0.24 + smilePower * 0.08))}px sans-serif`;
          ctx.textAlign = 'center';
          for (let i = -2; i <= 2; i++) {
            const bob = Math.sin(this.tick * 0.12 + i) * (4 + smilePower * 8);
            ctx.fillText(i % 2 === 0 ? '💖' : '✨', i * faceW * 0.24, -faceH * 0.06 + Math.abs(i) * faceH * 0.05 + bob);
          }
          ctx.restore();
        } else if (fid === 'money_rain') {
          ctx.save();
          ctx.translate(eyeCenter.x, eyeCenter.y);
          ctx.rotate(roll);
          const lensW = eyeDist * 0.92, lensH = eyeDist * 0.56;
          ctx.fillStyle = 'rgba(17, 24, 39, 0.86)'; ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 4;
          ctx.beginPath(); ctx.roundRect(-eyeDist * 0.5 - lensW / 2, -lensH / 2, lensW, lensH, 8); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.roundRect(eyeDist * 0.5 - lensW / 2, -lensH / 2, lensW, lensH, 8); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(-eyeDist * 0.06, 0); ctx.lineTo(eyeDist * 0.06, 0); ctx.stroke();
          ctx.fillStyle = '#22c55e'; ctx.font = `bold ${Math.round(lensH * 0.72)}px sans-serif`;
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText('$', -eyeDist * 0.5, 0); ctx.fillText('$', eyeDist * 0.5, 0);
          ctx.restore();
        } else if (fid === 'deal_with_it') {
          const gw = eyeDist * 2.25;
          const gh = eyeDist * 0.52;
          ctx.save();
          ctx.translate(eyeCenter.x, eyeCenter.y + this.spring.dropY * h * 0.45);
          ctx.rotate(roll);
          ctx.fillStyle = '#09090b';
          ctx.fillRect(-gw / 2, -gh * 0.4, gw, gh * 0.28);
          ctx.fillRect(-gw * 0.45, -gh * 0.4, gw * 0.39, gh);
          ctx.fillRect(gw * 0.06, -gh * 0.4, gw * 0.39, gh);
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(-gw * 0.37, -gh * 0.14, gw * 0.07, gh * 0.26);
          ctx.fillRect(-gw * 0.25, -gh * 0.14, gw * 0.07, gh * 0.26);
          ctx.fillRect(gw * 0.14, -gh * 0.14, gw * 0.07, gh * 0.26);
          ctx.fillRect(gw * 0.26, -gh * 0.14, gw * 0.07, gh * 0.26);
          ctx.restore();
        } else if (fid === 'bass_rage') {
          if (ragePower > 0.15) {
            const vGrad = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.2, w / 2, h / 2, Math.max(w, h) * 0.7);
            vGrad.addColorStop(0, 'rgba(0,0,0,0)'); vGrad.addColorStop(1, `rgba(220, 38, 38, ${ragePower * 0.75})`);
            ctx.fillStyle = vGrad; ctx.fillRect(0, 0, w, h);
            ctx.strokeStyle = `rgba(255,255,255,${ragePower * 0.75})`; ctx.lineWidth = 3;
            for (let i = 0; i < 24; i++) {
              const a = (i / 24) * Math.PI * 2 + this.tick * 0.08;
              ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * faceR * 1.35, cy + Math.sin(a) * faceR * 1.35);
              ctx.lineTo(cx + Math.cos(a) * Math.max(w, h), cy + Math.sin(a) * Math.max(w, h)); ctx.stroke();
            }
          }
        } else if (fid === 'voice_equalizer') {
          const bars = 36, baseR = faceR * 1.28, hueBase = (this.tick * 3) % 360;
          const pwr = Math.max(voicePower, mouthPower * 0.85);
          for (let i = 0; i < bars; i++) {
            const ang = (i / bars) * Math.PI * 2 - Math.PI / 2;
            const wave = Math.abs(Math.sin(this.tick * 0.14 + i * 0.55));
            const len = 8 + (pwr * 52 + 6) * (0.45 + wave * 0.75);
            ctx.strokeStyle = `hsl(${(hueBase + i * 10) % 360}, 95%, 60%)`;
            ctx.lineWidth = 4; ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(cx + Math.cos(ang) * baseR, cy + Math.sin(ang) * baseR);
            ctx.lineTo(cx + Math.cos(ang) * (baseR + len), cy + Math.sin(ang) * (baseR + len));
            ctx.stroke();
          }
        } else if (fid === 'ice_frost') {
          const frost = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.72);
          frost.addColorStop(0, 'rgba(56,189,248,0)'); frost.addColorStop(1, `rgba(125,211,252,${0.22 + mouthPower * 0.38})`);
          ctx.fillStyle = frost; ctx.fillRect(0, 0, w, h);
          ctx.save(); ctx.translate(headTop.x, headTop.y); ctx.rotate(roll);
          ctx.fillStyle = 'rgba(186, 230, 253, 0.85)'; ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2.5;
          ctx.shadowColor = '#38bdf8'; ctx.shadowBlur = 16;
          ctx.beginPath();
          ctx.moveTo(-faceW * 0.36, 0); ctx.lineTo(-faceW * 0.3, -faceH * 0.26); ctx.lineTo(-faceW * 0.12, -faceH * 0.1);
          ctx.lineTo(0, -faceH * 0.38); ctx.lineTo(faceW * 0.12, -faceH * 0.1); ctx.lineTo(faceW * 0.3, -faceH * 0.26); ctx.lineTo(faceW * 0.36, 0);
          ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
        } else if (fid === 'anime_spark') {
          const hype = clamp(Math.max(browPower * 1.2, motionPower * 1.25, voicePower, 0.2), 0.2, 1);
          ctx.strokeStyle = `rgba(255, 255, 255, ${hype * 0.65})`; ctx.lineWidth = 2;
          for (let i = 0; i < 28; i++) {
            const a = (i / 28) * Math.PI * 2 + (this.tick % 6) * 0.03;
            const inner = faceR * (1.7 - hype * 0.45);
            ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
            ctx.lineTo(cx + Math.cos(a) * Math.max(w, h), cy + Math.sin(a) * Math.max(w, h)); ctx.stroke();
          }
          ctx.font = `${Math.round(eyeDist * 0.45)}px sans-serif`; ctx.textAlign = 'center';
          ctx.fillText('✨', leftEye.x - eyeDist * 0.45, leftEye.y - eyeDist * 0.45);
          ctx.fillText('✨', rightEye.x + eyeDist * 0.45, rightEye.y - eyeDist * 0.45);
        } else if (fid === 'glitch_hacker') {
          const gPwr = clamp(Math.max(blinkPower * 0.9, voicePower * 1.1, motionPower * 1.1), 0, 1);
          ctx.strokeStyle = 'rgba(0, 245, 212, 0.65)'; ctx.lineWidth = 2;
          ctx.strokeRect(cx - faceR * 1.05, cy - faceR * 1.15, faceR * 2.1, faceR * 2.3);
          ctx.fillStyle = '#00f5d4'; ctx.font = 'bold 11px monospace';
          ctx.fillText(`478-MESH // JAW:${Math.round(mouthPower * 100)}% SMILE:${Math.round(smilePower * 100)}%`, cx - faceR, cy - faceR * 1.22);
          if (gPwr > 0.2) {
            const slices = Math.round(2 + gPwr * 8);
            for (let s = 0; s < slices; s++) {
              const sy = Math.floor(Math.random() * (h - 24));
              const sh = 6 + Math.floor(Math.random() * 18);
              const sx = Math.round((Math.random() - 0.5) * 38 * gPwr);
              try { ctx.drawImage(ctx.canvas, 0, sy, w, sh, sx, sy, w, sh); } catch (_) {}
              ctx.fillStyle = s % 2 === 0 ? 'rgba(0, 245, 212, 0.22)' : 'rgba(236, 72, 153, 0.22)';
              ctx.fillRect(0, sy, w, 3);
            }
          }
        }
        // ============================================================
        // 2. FACE-LOCKED AR MASKS (EXACT 478 LANDMARK ANCHORS!)
        // ============================================================
        else if (fid === 'snap_dog') {
          // Ears anchored cleanly outside the upper skull corners (never blocking eyes!)
          const earBounce = this.spring.vx * 0.5;
          ctx.fillStyle = '#8b5a2b';
          ctx.beginPath(); ctx.ellipse(skullLeft.x - faceW * 0.08, skullLeft.y + faceH * 0.06, faceW * 0.17, faceH * 0.28, roll + 0.32 + earBounce, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.ellipse(skullRight.x + faceW * 0.08, skullRight.y + faceH * 0.06, faceW * 0.17, faceH * 0.28, roll - 0.32 + earBounce, 0, Math.PI * 2); ctx.fill();
          // Snout + Nose glued dead-center to EXACT noseTip!
          ctx.save(); ctx.translate(noseTip.x, noseTip.y); ctx.rotate(roll);
          ctx.fillStyle = '#d4a373';
          ctx.beginPath(); ctx.ellipse(0, faceH * 0.03, faceW * 0.2, faceH * 0.11, 0, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#2b1d12';
          ctx.beginPath(); ctx.ellipse(0, -faceH * 0.015, faceW * 0.11, faceH * 0.065, 0, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
          // Live Tongue pops out of EXACT mouthCenter ONLY when you open your mouth (jawOpen)!
          if (mouthPower > 0.14) {
            const tongueLen = faceH * (0.08 + mouthPower * 0.24);
            const wag = Math.sin(this.tick * (0.2 + mouthPower * 0.24)) * faceW * 0.06;
            ctx.save(); ctx.translate(mouthCenter.x, mouthCenter.y); ctx.rotate(roll);
            ctx.fillStyle = '#fb7185';
            ctx.beginPath(); ctx.ellipse(wag * 0.4, tongueLen * 0.55, faceW * (0.08 + mouthPower * 0.03), tongueLen, wag * 0.02, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = '#e11d48'; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.moveTo(wag * 0.2, 4); ctx.lineTo(wag * 0.45, tongueLen * 0.9); ctx.stroke();
            ctx.restore();
          }
        } else if (fid === 'kawaii_cat') {
          const twitch = blinkPower * 0.1 + smilePower * 0.08;
          // Cat ears perched cleanly on top corners of headTop!
          ctx.save(); ctx.translate(headTop.x, headTop.y); ctx.rotate(roll);
          ctx.fillStyle = '#18181b';
          ctx.beginPath(); ctx.moveTo(-faceW * 0.46, faceH * 0.12); ctx.lineTo(-faceW * (0.3 + twitch), -faceH * 0.28); ctx.lineTo(-faceW * 0.08, faceH * 0.04); ctx.closePath(); ctx.fill();
          ctx.beginPath(); ctx.moveTo(faceW * 0.46, faceH * 0.12); ctx.lineTo(faceW * (0.3 + twitch), -faceH * 0.28); ctx.lineTo(faceW * 0.08, faceH * 0.04); ctx.closePath(); ctx.fill();
          ctx.fillStyle = '#f472b6';
          ctx.beginPath(); ctx.moveTo(-faceW * 0.39, faceH * 0.09); ctx.lineTo(-faceW * (0.3 + twitch), -faceH * 0.19); ctx.lineTo(-faceW * 0.15, faceH * 0.04); ctx.closePath(); ctx.fill();
          ctx.beginPath(); ctx.moveTo(faceW * 0.39, faceH * 0.09); ctx.lineTo(faceW * (0.3 + twitch), -faceH * 0.19); ctx.lineTo(faceW * 0.15, faceH * 0.04); ctx.closePath(); ctx.fill();
          ctx.restore();
          // Blush on EXACT cheeks
          ctx.fillStyle = `rgba(244, 114, 182, ${0.32 + smilePower * 0.45})`;
          ctx.beginPath(); ctx.ellipse(leftCheek.x, leftCheek.y, faceW * 0.11, faceH * 0.055, roll, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.ellipse(rightCheek.x, rightCheek.y, faceW * 0.11, faceH * 0.055, roll, 0, Math.PI * 2); ctx.fill();
          // Nose + Whiskers on EXACT noseTip!
          ctx.save(); ctx.translate(noseTip.x, noseTip.y); ctx.rotate(roll);
          ctx.fillStyle = '#fb7185';
          ctx.beginPath(); ctx.arc(0, 0, faceW * 0.055, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.4;
          for (const sgn of [-1, 1]) {
            for (const dy of [-0.04, 0.02, 0.08]) {
              ctx.beginPath(); ctx.moveTo(sgn * faceW * 0.16, faceH * dy * 0.4);
              ctx.lineTo(sgn * faceW * 0.48, faceH * (dy + Math.sin(this.tick * 0.2) * smilePower * 0.025)); ctx.stroke();
            }
          }
          ctx.restore();
        } else if (fid === 'gold_crown') {
          ctx.save(); ctx.translate(headTop.x, headTop.y); ctx.rotate(roll);
          const cw = faceW * 0.78, ch = faceH * 0.36;
          ctx.fillStyle = '#fbbf24'; ctx.strokeStyle = '#92400e'; ctx.lineWidth = 3;
          ctx.shadowColor = '#facc15'; ctx.shadowBlur = 10 + smilePower * 22;
          ctx.beginPath();
          ctx.moveTo(-cw / 2, 0); ctx.lineTo(-cw * 0.55, -ch * 0.82); ctx.lineTo(-cw * 0.22, -ch * 0.42);
          ctx.lineTo(0, -ch); ctx.lineTo(cw * 0.22, -ch * 0.42); ctx.lineTo(cw * 0.55, -ch * 0.82); ctx.lineTo(cw / 2, 0);
          ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.fillStyle = '#ef4444'; ctx.beginPath(); ctx.arc(0, -ch * 0.3, cw * 0.07, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
        } else if (fid === 'cyber_demon') {
          ctx.save(); ctx.translate(headTop.x, headTop.y); ctx.rotate(roll);
          ctx.fillStyle = '#dc2626';
          ctx.beginPath(); ctx.moveTo(-faceW * 0.36, faceH * 0.08); ctx.quadraticCurveTo(-faceW * 0.62, -faceH * 0.34, -faceW * 0.22, -faceH * 0.36); ctx.quadraticCurveTo(-faceW * 0.32, -faceH * 0.1, -faceW * 0.16, 0); ctx.fill();
          ctx.beginPath(); ctx.moveTo(faceW * 0.36, faceH * 0.08); ctx.quadraticCurveTo(faceW * 0.62, -faceH * 0.34, faceW * 0.22, -faceH * 0.36); ctx.quadraticCurveTo(faceW * 0.32, -faceH * 0.1, faceW * 0.16, 0); ctx.fill();
          ctx.restore();
          const flare = Math.max(voicePower, mouthPower, browPower);
          ctx.shadowColor = '#ef4444'; ctx.shadowBlur = 16 + flare * 28;
          ctx.fillStyle = flare > 0.35 ? '#fef08a' : '#ff2a5f';
          ctx.beginPath(); ctx.arc(leftEye.x, leftEye.y, eyeDist * (0.14 + flare * 0.06), 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.arc(rightEye.x, rightEye.y, eyeDist * (0.14 + flare * 0.06), 0, Math.PI * 2); ctx.fill();
        } else if (fid === 'cyber_visor') {
          ctx.save(); ctx.translate(eyeCenter.x, eyeCenter.y); ctx.rotate(roll);
          const vw = eyeDist * 2.25, vh = eyeDist * 0.56;
          const grad = ctx.createLinearGradient(-vw / 2, 0, vw / 2, 0);
          grad.addColorStop(0, 'rgba(145, 70, 255, 0.84)'); grad.addColorStop(0.5, 'rgba(0, 245, 212, 0.90)'); grad.addColorStop(1, 'rgba(236, 72, 153, 0.84)');
          ctx.fillStyle = grad; ctx.shadowColor = '#00f5d4'; ctx.shadowBlur = 16 + voicePower * 18;
          ctx.beginPath(); ctx.roundRect(-vw / 2, -vh / 2, vw, vh, 12); ctx.fill();
          const barW = vw * (0.16 + Math.max(voicePower, mouthPower) * 0.72);
          ctx.fillStyle = 'rgba(255,255,255,0.88)'; ctx.fillRect(-barW / 2, -2, barW, 4);
          ctx.restore();
        } else if (fid === 'clown_meme') {
          ctx.save(); ctx.translate(headTop.x, headTop.y + faceH * 0.18); ctx.rotate(roll);
          const colors = ['#ef4444', '#f97316', '#facc15', '#22c55e', '#3b82f6', '#a855f7'];
          for (let i = 0; i < 9; i++) {
            const ang = Math.PI + (i / 8) * Math.PI;
            ctx.fillStyle = colors[i % colors.length];
            ctx.beginPath(); ctx.arc(Math.cos(ang) * faceW * 0.56, Math.sin(ang) * faceH * 0.38, faceW * 0.18, 0, Math.PI * 2); ctx.fill();
          }
          ctx.restore();
          ctx.fillStyle = '#ef4444';
          ctx.beginPath(); ctx.arc(noseTip.x, noseTip.y, faceW * (0.11 + Math.max(voicePower, mouthPower) * 0.08), 0, Math.PI * 2); ctx.fill();
        } else if (fid === 'skull_mask') {
          ctx.save(); ctx.translate(cx, cy); ctx.rotate(roll);
          ctx.font = `${Math.round(faceR * (2.05 + mouthPower * 0.28))}px sans-serif`;
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('💀', 0, 0); ctx.restore();
        } else if (fid === 'alien_warp') {
          ctx.save(); ctx.translate(cx, cy); ctx.rotate(roll);
          ctx.font = `${Math.round(faceR * (2.05 + voicePower * 0.2))}px sans-serif`;
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('👽', 0, 0); ctx.restore();
        } else if (fid === 'rgb_frame') {
          const hue = (this.tick * 4) % 360;
          ctx.lineWidth = Math.max(8, Math.round((12 + voicePower * 16) * inten));
          ctx.strokeStyle = `hsl(${hue}, 95%, 58%)`; ctx.shadowColor = `hsl(${(hue + 60) % 360}, 95%, 58%)`; ctx.shadowBlur = 24 + voicePower * 20;
          ctx.strokeRect(8, 8, w - 16, h - 16);
        } else if (fid === 'vhs_retro') {
          ctx.fillStyle = 'rgba(0, 0, 0, 0.16)'; for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 1.5);
          ctx.fillStyle = '#f8fafc'; ctx.font = 'bold 16px monospace'; ctx.fillText('● REC  VHS 1998', 18, 30);
        } else if (fid === 'matrix_cam') {
          ctx.fillStyle = 'rgba(16, 185, 129, 0.55)'; ctx.font = 'bold 14px monospace';
          const spd = Math.round(6 + voicePower * 10);
          for (let x = 10; x < w; x += 26) {
            const y = ((this.tick * spd + x * 13) % (h + 40)) - 20;
            ctx.fillText(String.fromCharCode(0x30A0 + ((x + this.tick) % 64)), x, y);
          }
        } else if (fid === 'comic_pop' && this.sensors.soundBurst > 0.2) {
          ctx.save(); ctx.font = `900 ${Math.round(faceR * 0.65)}px Impact, sans-serif`;
          ctx.fillStyle = '#facc15'; ctx.strokeStyle = '#09090b'; ctx.lineWidth = 5; ctx.textAlign = 'center';
          ctx.strokeText('BOOM!', cx + faceR * 0.9, cy - faceR * 0.7); ctx.fillText('BOOM!', cx + faceR * 0.9, cy - faceR * 0.7); ctx.restore();
        }
        // ============================================================
        // 3. 12 NEW SNAPCHAT-STYLE ULTRA-INTERACTIVE EFFECTS (v5.8.0!)
        // ============================================================
        else if (fid === 'warp_crybaby') {
          // Shimmering tear pools right along both lower eyelids + cascading waterfalls!
          const flow = 0.65 + clamp(Math.max(mouthPower, browPower, this.sensors.frown), 0, 1) * 0.7;
          [leftLowerLid, rightLowerLid].forEach((lid, idx) => {
            const side = idx === 0 ? -1 : 1;
            // Watery eye pool
            ctx.fillStyle = 'rgba(125, 211, 252, 0.72)';
            ctx.shadowColor = '#38bdf8'; ctx.shadowBlur = 10;
            ctx.beginPath();
            ctx.ellipse(lid.x, lid.y + eyeDist * 0.04, eyeDist * 0.24, eyeDist * 0.09, roll, 0, Math.PI * 2);
            ctx.fill();
            // Animated waterfall stream down cheek!
            const streamH = faceH * (0.48 + flow * 0.55);
            const streamW = eyeDist * (0.14 + flow * 0.07);
            const grad = ctx.createLinearGradient(lid.x, lid.y, lid.x, lid.y + streamH);
            grad.addColorStop(0, 'rgba(186, 230, 253, 0.85)');
            grad.addColorStop(0.55, 'rgba(56, 189, 248, 0.68)');
            grad.addColorStop(1, 'rgba(56, 189, 248, 0)');
            ctx.fillStyle = grad;
            ctx.beginPath();
            const wobble = Math.sin(this.tick * 0.28 + idx * 2.1) * 5;
            ctx.moveTo(lid.x - streamW * 0.5, lid.y);
            ctx.quadraticCurveTo(lid.x + side * 8 + wobble, lid.y + streamH * 0.5, lid.x + side * 14 - wobble, lid.y + streamH);
            ctx.lineTo(lid.x + streamW + side * 14 - wobble, lid.y + streamH);
            ctx.quadraticCurveTo(lid.x + streamW * 0.6 + side * 8 + wobble, lid.y + streamH * 0.5, lid.x + streamW * 0.5, lid.y);
            ctx.closePath();
            ctx.fill();
            // Highlight sparkle on tear
            ctx.fillStyle = 'rgba(255,255,255,0.88)';
            ctx.beginPath(); ctx.arc(lid.x - eyeDist * 0.06, lid.y - eyeDist * 0.04, eyeDist * 0.055, 0, Math.PI * 2); ctx.fill();
          });
        } else if (fid === 'warp_frog_eyes') {
          // Glossy cartoon frog highlights on bulging eyes + buzzing fly + snapping tongue on jawOpen!
          const flyX = cx + Math.sin(this.tick * 0.07) * faceW * 0.95;
          const flyY = cy - faceH * 0.35 + Math.cos(this.tick * 0.11) * faceH * 0.22;
          ctx.fillStyle = 'rgba(255,255,255,0.75)';
          ctx.beginPath(); ctx.arc(leftEye.x - eyeDist * 0.1, leftEye.y - eyeDist * 0.1, eyeDist * 0.1, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.arc(rightEye.x - eyeDist * 0.1, rightEye.y - eyeDist * 0.1, eyeDist * 0.1, 0, Math.PI * 2); ctx.fill();
          if (mouthPower > 0.16) {
            const reach = clamp((mouthPower - 0.12) * 1.45, 0, 1);
            const tx = lerp(mouthCenter.x, flyX, reach);
            const ty = lerp(mouthCenter.y, flyY, reach);
            ctx.strokeStyle = '#fb7185'; ctx.lineWidth = Math.max(10, faceW * 0.09); ctx.lineCap = 'round';
            ctx.beginPath(); ctx.moveTo(mouthCenter.x, mouthCenter.y); ctx.lineTo(tx, ty); ctx.stroke();
            ctx.fillStyle = '#f43f5e';
            ctx.beginPath(); ctx.arc(tx, ty, Math.max(8, faceW * 0.075), 0, Math.PI * 2); ctx.fill();
          }
          ctx.font = `${Math.round(Math.max(18, faceW * 0.16))}px sans-serif`;
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText('🪰', flyX, flyY);
        } else if (fid === 'mind_blown') {
          const charge = clamp(Math.max(browPower * 1.35, mouthPower * 1.25, voicePower * 1.15), 0, 1);
          // Glowing forehead energy cracks locked to forehead -> headTop!
          ctx.save(); ctx.translate(forehead.x, forehead.y); ctx.rotate(roll);
          ctx.strokeStyle = charge > 0.32 ? '#fef08a' : 'rgba(249, 115, 22, 0.72)';
          ctx.shadowColor = '#f97316'; ctx.shadowBlur = 10 + charge * 24; ctx.lineWidth = 2.5 + charge * 2.5;
          for (const sgn of [-1, 0, 1]) {
            ctx.beginPath();
            ctx.moveTo(sgn * faceW * 0.12, faceH * 0.06);
            ctx.lineTo(sgn * faceW * 0.22, -faceH * 0.06);
            ctx.lineTo(sgn * faceW * 0.15, -faceH * 0.18);
            ctx.stroke();
          }
          ctx.restore();
          // Mushroom-cloud + floating glowing brain explosion above headTop when triggered!
          if (charge > 0.26) {
            const exp = clamp((charge - 0.22) * 1.5, 0.2, 1.35);
            ctx.save(); ctx.translate(headTop.x, headTop.y - faceH * 0.1); ctx.rotate(roll + this.spring.x * 0.6);
            // Glowing stem
            const stemG = ctx.createLinearGradient(0, 0, 0, -faceH * 0.7 * exp);
            stemG.addColorStop(0, '#fef08a'); stemG.addColorStop(0.5, '#f97316'); stemG.addColorStop(1, '#ef4444');
            ctx.fillStyle = stemG; ctx.shadowColor = '#f97316'; ctx.shadowBlur = 24;
            ctx.beginPath();
            ctx.moveTo(-faceW * 0.16 * exp, 0);
            ctx.quadraticCurveTo(-faceW * 0.08, -faceH * 0.35 * exp, -faceW * 0.42 * exp, -faceH * 0.56 * exp);
            ctx.lineTo(faceW * 0.42 * exp, -faceH * 0.56 * exp);
            ctx.quadraticCurveTo(faceW * 0.08, -faceH * 0.35 * exp, faceW * 0.16 * exp, 0);
            ctx.closePath(); ctx.fill();
            // Roaring cloud puffs
            const puffColors = ['#ef4444', '#f97316', '#facc15', '#fb923c', '#fde047'];
            for (let k = -2; k <= 2; k++) {
              ctx.fillStyle = puffColors[(k + 2) % puffColors.length];
              const pr = faceW * (0.22 + (k === 0 ? 0.1 : 0)) * exp;
              ctx.beginPath();
              ctx.arc(k * faceW * 0.22 * exp, -faceH * (0.58 + (k === 0 ? 0.1 : 0)) * exp + Math.sin(this.tick * 0.3 + k) * 4, pr, 0, Math.PI * 2);
              ctx.fill();
            }
            ctx.font = `${Math.round(faceW * 0.34 * exp)}px sans-serif`;
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillText('🧠', 0, -faceH * 0.62 * exp);
            ctx.restore();
          }
        } else if (fid === 'ghost_rider') {
          // Animated multi-layer fire flames locked right onto your head contour + swaying with head velocity!
          const fireBoost = 0.75 + Math.max(mouthPower, voicePower) * 0.85;
          const sway = -this.face.vx * 360;
          const flameAnchors = (oval && oval.length > 10)
            ? oval.filter((_, idx) => idx < 9 || idx > 27)
            : [skullLeft, headTop, skullRight, leftEarTop, rightEarTop];
          flameAnchors.forEach((pt, idx) => {
            const flicker = Math.sin(this.tick * 0.34 + idx * 1.4) * faceH * 0.08;
            const fh = faceH * (0.36 + (idx % 3) * 0.1) * fireBoost + flicker;
            const fw = faceW * 0.16;
            const fg = ctx.createLinearGradient(pt.x, pt.y + 8, pt.x + sway, pt.y - fh);
            fg.addColorStop(0, 'rgba(254, 240, 138, 0.92)');
            fg.addColorStop(0.42, 'rgba(249, 115, 22, 0.84)');
            fg.addColorStop(0.82, 'rgba(220, 38, 38, 0.65)');
            fg.addColorStop(1, 'rgba(220, 38, 38, 0)');
            ctx.fillStyle = fg;
            ctx.beginPath();
            ctx.moveTo(pt.x - fw, pt.y + 8);
            ctx.quadraticCurveTo(pt.x - fw * 0.5 + sway * 0.4, pt.y - fh * 0.5, pt.x + sway, pt.y - fh);
            ctx.quadraticCurveTo(pt.x + fw * 0.5 + sway * 0.4, pt.y - fh * 0.5, pt.x + fw, pt.y + 8);
            ctx.closePath(); ctx.fill();
          });
          // Burning Ghost Rider eye sockets!
          [leftEye, rightEye].forEach((eye) => {
            ctx.fillStyle = 'rgba(15, 10, 10, 0.72)';
            ctx.beginPath(); ctx.ellipse(eye.x, eye.y, eyeDist * 0.24, eyeDist * 0.18, roll, 0, Math.PI * 2); ctx.fill();
            ctx.shadowColor = '#f97316'; ctx.shadowBlur = 18;
            ctx.fillStyle = '#fef08a';
            ctx.beginPath(); ctx.arc(eye.x, eye.y, eyeDist * (0.1 + fireBoost * 0.03), 0, Math.PI * 2); ctx.fill();
          });
        } else if (fid === 'butterfly_crown') {
          ctx.save(); ctx.translate(headTop.x, headTop.y); ctx.rotate(roll);
          const bColors = ['#f472b6', '#38bdf8', '#a855f7', '#fbbf24', '#34d399', '#fb7185', '#60a5fa'];
          for (let i = -3; i <= 3; i++) {
            const flapSpeed = 0.22 + smilePower * 0.28 + motionPower * 0.25;
            const wingScaleX = 0.45 + Math.abs(Math.sin(this.tick * flapSpeed + i * 1.1)) * 0.65;
            const bx = i * faceW * 0.16;
            const by = -faceH * 0.08 + Math.abs(i) * faceH * 0.055 + Math.sin(this.tick * 0.1 + i) * 5;
            const bs = faceW * (i === 0 ? 0.12 : 0.095);
            const col = bColors[(i + 3) % bColors.length];
            ctx.save(); ctx.translate(bx, by); ctx.rotate(i * 0.16); ctx.scale(wingScaleX, 1);
            ctx.fillStyle = col; ctx.shadowColor = col; ctx.shadowBlur = 10;
            ctx.beginPath(); ctx.ellipse(-bs * 0.55, -bs * 0.25, bs * 0.6, bs * 0.42, -0.3, 0, Math.PI * 2); ctx.fill();
            ctx.beginPath(); ctx.ellipse(bs * 0.55, -bs * 0.25, bs * 0.6, bs * 0.42, 0.3, 0, Math.PI * 2); ctx.fill();
            ctx.beginPath(); ctx.ellipse(-bs * 0.4, bs * 0.32, bs * 0.4, bs * 0.32, 0.3, 0, Math.PI * 2); ctx.fill();
            ctx.beginPath(); ctx.ellipse(bs * 0.4, bs * 0.32, bs * 0.4, bs * 0.32, -0.3, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = '#18181b'; ctx.fillRect(-1.5, -bs * 0.45, 3, bs * 0.9);
            ctx.restore();
          }
          ctx.restore();
        } else if (fid === 'angel_halo') {
          // Soft radiant angel wings behind head/shoulders + floating 3D golden halo with real spring lag!
          const haloLagX = this.spring.x * faceW * 1.4;
          const haloBob = Math.sin(this.tick * 0.1) * 5;
          // Angel wings
          ctx.save(); ctx.translate(cx, cy + faceH * 0.42); ctx.rotate(roll * 0.35);
          for (const sgn of [-1, 1]) {
            const wingFlap = Math.sin(this.tick * (0.1 + smilePower * 0.18)) * 0.14;
            ctx.save(); ctx.scale(sgn, 1); ctx.rotate(wingFlap);
            ctx.fillStyle = 'rgba(255, 255, 255, 0.78)'; ctx.shadowColor = '#fef08a'; ctx.shadowBlur = 18;
            ctx.beginPath();
            ctx.moveTo(faceW * 0.52, 0);
            ctx.quadraticCurveTo(faceW * 1.25, -faceH * 0.65, faceW * 1.55, -faceH * 0.12);
            ctx.quadraticCurveTo(faceW * 1.28, faceH * 0.25, faceW * 0.55, faceH * 0.32);
            ctx.closePath(); ctx.fill();
            ctx.restore();
          }
          ctx.restore();
          // Floating golden halo above headTop!
          ctx.save(); ctx.translate(headTop.x + haloLagX, headTop.y - faceH * 0.24 + haloBob); ctx.rotate(roll + this.spring.vx * 0.8);
          ctx.strokeStyle = '#fde047'; ctx.lineWidth = Math.max(7, faceW * 0.065);
          ctx.shadowColor = '#facc15'; ctx.shadowBlur = 24 + smilePower * 18;
          ctx.beginPath(); ctx.ellipse(0, 0, faceW * 0.48, faceH * 0.13, 0, 0, Math.PI * 2); ctx.stroke();
          ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.5;
          ctx.beginPath(); ctx.ellipse(0, 0, faceW * 0.48, faceH * 0.13, 0, 0, Math.PI * 2); ctx.stroke();
          ctx.restore();
        } else if (fid === 'terminator_hud') {
          // Battle-damaged metallic cybernetic eye plate + live rotating crimson targeting HUD on rightEye!
          const locked = this.sensors.blinkR > 0.25 || this.sensors.blinkL > 0.25 || browPower > 0.38;
          ctx.save(); ctx.translate(rightEye.x, rightEye.y); ctx.rotate(roll);
          // Metallic plate around right eye
          const plateG = ctx.createLinearGradient(-eyeDist * 0.45, -eyeDist * 0.4, eyeDist * 0.5, eyeDist * 0.45);
          plateG.addColorStop(0, 'rgba(148, 163, 184, 0.78)');
          plateG.addColorStop(0.5, 'rgba(71, 85, 105, 0.82)');
          plateG.addColorStop(1, 'rgba(30, 41, 59, 0.84)');
          ctx.fillStyle = plateG; ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(-eyeDist * 0.36, -eyeDist * 0.36);
          ctx.lineTo(eyeDist * 0.44, -eyeDist * 0.44);
          ctx.lineTo(eyeDist * 0.52, eyeDist * 0.32);
          ctx.lineTo(-eyeDist * 0.22, eyeDist * 0.38);
          ctx.closePath(); ctx.fill(); ctx.stroke();
          // Glowing red Terminator cyber iris
          ctx.fillStyle = '#ef4444'; ctx.shadowColor = '#ff003c'; ctx.shadowBlur = locked ? 28 : 14;
          ctx.beginPath(); ctx.arc(0, 0, eyeDist * (locked ? 0.17 : 0.13), 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(0, 0, eyeDist * 0.05, 0, Math.PI * 2); ctx.fill();
          // Rotating targeting reticle
          ctx.rotate(this.tick * (locked ? 0.14 : 0.04));
          ctx.strokeStyle = locked ? '#fef08a' : '#ef4444'; ctx.lineWidth = 2.2;
          const rr = eyeDist * (locked ? 0.36 : 0.46);
          ctx.beginPath(); ctx.arc(0, 0, rr, 0, Math.PI * 1.6); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(-rr * 1.25, 0); ctx.lineTo(-rr * 0.75, 0); ctx.moveTo(rr * 0.75, 0); ctx.lineTo(rr * 1.25, 0);
          ctx.moveTo(0, -rr * 1.25); ctx.lineTo(0, -rr * 0.75); ctx.moveTo(0, rr * 0.75); ctx.lineTo(0, rr * 1.25); ctx.stroke();
          ctx.restore();
          // Live Terminator Tactical HUD Box
          ctx.fillStyle = 'rgba(239, 68, 68, 0.9)'; ctx.font = 'bold 12px monospace';
          ctx.fillText(locked ? '▶ TARGET LOCKED [T-800]' : '▶ SCANNING FACE...', rightEye.x + eyeDist * 0.55, rightEye.y - eyeDist * 0.2);
          ctx.fillStyle = 'rgba(248, 113, 113, 0.85)'; ctx.font = '10px monospace';
          ctx.fillText(`TILT:${Math.round(roll * 57)}° YAW:${Math.round((yaw || 0) * 100)}`, rightEye.x + eyeDist * 0.55, rightEye.y + 4);
        } else if (fid === 'rainbow_laser') {
          const leftFire = clamp(Math.max(this.sensors.blinkL, smilePower, browPower, react && react.type === 'laser' ? 1 : 0), 0, 1);
          const rightFire = clamp(Math.max(this.sensors.blinkR, smilePower, browPower, react && react.type === 'laser' ? 1 : 0), 0, 1);
          const rainbowCols = ['#ef4444', '#f97316', '#facc15', '#22c55e', '#38bdf8', '#a855f7'];
          const drawRainbowEye = (pt, pwr) => {
            const hue = (this.tick * 5) % 360;
            ctx.fillStyle = `hsl(${hue}, 95%, 65%)`; ctx.shadowColor = `hsl(${hue}, 95%, 65%)`; ctx.shadowBlur = 18;
            ctx.beginPath(); ctx.arc(pt.x, pt.y, eyeDist * (0.14 + pwr * 0.08), 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(pt.x, pt.y, eyeDist * 0.06, 0, Math.PI * 2); ctx.fill();
            if (pwr > 0.22) {
              const tx = pt.x + (pt.x - eyeCenter.x) * 1.7 + Math.sin(this.tick * 0.2) * 16;
              const ty = h + 20;
              rainbowCols.forEach((col, idx) => {
                ctx.strokeStyle = col;
                ctx.lineWidth = (4 + pwr * 7);
                const off = (idx - 2.5) * (3 + pwr * 3.5);
                ctx.beginPath(); ctx.moveTo(pt.x + off * 0.4, pt.y); ctx.lineTo(tx + off * 1.5, ty); ctx.stroke();
              });
            }
          };
          drawRainbowEye(leftEye, leftFire);
          drawRainbowEye(rightEye, rightFire);
        } else if (fid === 'crazy_tongue') {
          // Bouncing heart eyes + rosy cheeks + ultra-expressive wobbling cartoon tongue on jawOpen!
          const pulse = 1 + Math.sin(this.tick * 0.22) * 0.1 + smilePower * 0.25;
          ctx.font = `${Math.round(eyeDist * 0.62 * pulse)}px sans-serif`;
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(smilePower > 0.45 ? '💖' : '❤️', leftEye.x, leftEye.y);
          ctx.fillText(smilePower > 0.45 ? '💖' : '❤️', rightEye.x, rightEye.y);
          ctx.fillStyle = `rgba(244, 114, 182, ${0.35 + smilePower * 0.35})`;
          ctx.beginPath(); ctx.ellipse(leftCheek.x, leftCheek.y, faceW * 0.13, faceH * 0.065, roll, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.ellipse(rightCheek.x, rightCheek.y, faceW * 0.13, faceH * 0.065, roll, 0, Math.PI * 2); ctx.fill();
          if (mouthPower > 0.12) {
            const tLen = faceH * (0.14 + mouthPower * 0.42);
            const tW = faceW * (0.12 + mouthPower * 0.06);
            const wag = Math.sin(this.tick * 0.28) * faceW * 0.09;
            ctx.save(); ctx.translate(mouthCenter.x, mouthCenter.y); ctx.rotate(roll);
            ctx.fillStyle = '#fb7185'; ctx.strokeStyle = '#be123c'; ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(-tW * 0.75, 0);
            ctx.bezierCurveTo(-tW, tLen * 0.65, wag - tW * 0.6, tLen, wag, tLen);
            ctx.bezierCurveTo(wag + tW * 0.6, tLen, tW, tLen * 0.65, tW * 0.75, 0);
            ctx.closePath(); ctx.fill(); ctx.stroke();
            ctx.strokeStyle = '#e11d48'; ctx.lineWidth = 2.5;
            ctx.beginPath(); ctx.moveTo(0, 4); ctx.quadraticCurveTo(wag * 0.4, tLen * 0.5, wag * 0.8, tLen * 0.86); ctx.stroke();
            ctx.restore();
          }
        } else if (fid === 'thug_cigar') {
          // Gold-rimmed gangster sunglasses on exact eyes!
          ctx.save(); ctx.translate(eyeCenter.x, eyeCenter.y); ctx.rotate(roll);
          const lensW = eyeDist * 0.96, lensH = eyeDist * 0.52;
          ctx.fillStyle = 'rgba(9, 9, 11, 0.92)'; ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 4;
          ctx.beginPath(); ctx.roundRect(-eyeDist * 0.52 - lensW / 2, -lensH / 2, lensW, lensH, 10); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.roundRect(eyeDist * 0.52 - lensW / 2, -lensH / 2, lensW, lensH, 10); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(-eyeDist * 0.04, -lensH * 0.15); ctx.lineTo(eyeDist * 0.04, -lensH * 0.15); ctx.stroke();
          // Diagonal lens shine
          ctx.strokeStyle = 'rgba(255,255,255,0.38)'; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.moveTo(-eyeDist * 0.75, -lensH * 0.3); ctx.lineTo(-eyeDist * 0.42, lensH * 0.3); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(eyeDist * 0.28, -lensH * 0.3); ctx.lineTo(eyeDist * 0.62, lensH * 0.3); ctx.stroke();
          ctx.restore();
          // Animated lit cigar clamped to mouthRight that bobs when talking!
          const bobAng = 0.22 - Math.max(mouthPower, voicePower) * 0.38;
          const cigLen = faceW * 0.44;
          const cigH = Math.max(8, faceH * 0.055);
          ctx.save(); ctx.translate(mouthRight.x - faceW * 0.04, mouthRight.y); ctx.rotate(roll + bobAng);
          ctx.fillStyle = '#78350f'; ctx.strokeStyle = '#451a03'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.roundRect(0, -cigH / 2, cigLen, cigH, 4); ctx.fill(); ctx.stroke();
          // Gold cigar band
          ctx.fillStyle = '#facc15'; ctx.fillRect(cigLen * 0.28, -cigH / 2, cigLen * 0.12, cigH);
          // Ash & glowing ember tip (glows brighter when speaking/inhaling!)
          ctx.fillStyle = '#9ca3af'; ctx.fillRect(cigLen * 0.84, -cigH / 2, cigLen * 0.16, cigH);
          ctx.fillStyle = '#f97316'; ctx.shadowColor = '#ef4444'; ctx.shadowBlur = 10 + Math.max(mouthPower, voicePower) * 18;
          ctx.beginPath(); ctx.arc(cigLen, 0, cigH * 0.55, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
        } else if (fid === 'sir_gentleman') {
          // Victorian Top Hat with spring-tilt physics on headTop!
          ctx.save(); ctx.translate(headTop.x, headTop.y); ctx.rotate(roll + this.spring.vx * 0.9);
          const brimW = faceW * 1.05, crownW = faceW * 0.68, hatH = faceH * 0.52;
          ctx.fillStyle = '#18181b'; ctx.strokeStyle = '#3f3f46'; ctx.lineWidth = 2.5;
          ctx.beginPath(); ctx.roundRect(-brimW / 2, -hatH * 0.1, brimW, hatH * 0.14, 6); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.roundRect(-crownW / 2, -hatH, crownW, hatH * 0.92, 6); ctx.fill(); ctx.stroke();
          ctx.fillStyle = '#b91c1c'; ctx.fillRect(-crownW / 2, -hatH * 0.26, crownW, hatH * 0.16);
          ctx.restore();
          // Golden Monocle + Chain on EXACT rightEye!
          ctx.save(); ctx.translate(rightEye.x, rightEye.y); ctx.rotate(roll);
          const mr = eyeDist * 0.34;
          ctx.fillStyle = 'rgba(254, 240, 138, 0.14)'; ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 3.5;
          ctx.beginPath(); ctx.arc(0, 0, mr, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          // Dangling gold chain
          ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 2; ctx.setLineDash([4, 3]);
          ctx.beginPath(); ctx.moveTo(mr, 0); ctx.quadraticCurveTo(mr * 1.45, faceH * 0.32, mr * 0.95, faceH * 0.68); ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
          // Curling Handlebar Mustache between noseTip & upperLip (twitches when you talk or smile!)
          const mx = (noseTip.x + upperLip.x) * 0.5;
          const my = (noseTip.y + upperLip.y) * 0.52;
          const twitch = Math.sin(this.tick * 0.35) * (mouthPower + voicePower) * 0.18 + smilePower * 0.15;
          ctx.save(); ctx.translate(mx, my); ctx.rotate(roll);
          ctx.fillStyle = '#27272a'; ctx.strokeStyle = '#09090b'; ctx.lineWidth = 2;
          for (const sgn of [-1, 1]) {
            ctx.save(); ctx.scale(sgn, 1); ctx.rotate(-twitch);
            ctx.beginPath();
            ctx.moveTo(0, -faceH * 0.02);
            ctx.bezierCurveTo(faceW * 0.12, -faceH * 0.09, faceW * 0.28, faceH * 0.06, faceW * 0.34, -faceH * 0.05);
            ctx.bezierCurveTo(faceW * 0.28, faceH * 0.14, faceW * 0.12, faceH * 0.07, 0, faceH * 0.04);
            ctx.closePath(); ctx.fill(); ctx.stroke();
            ctx.restore();
          }
          ctx.restore();
        } else if (fid === 'diamond_glitter') {
          // Twinkling 4-point diamond star glints locked onto cheekbones, brows, eyes & lips!
          const glintPts = [leftCheek, rightCheek, leftEye, rightEye, forehead, mouthLeft, mouthRight];
          glintPts.forEach((pt, idx) => {
            const phase = (Math.sin(this.tick * 0.16 + idx * 1.3) + 1) * 0.5;
            const sz = eyeDist * (0.1 + phase * 0.18 + smilePower * 0.12);
            ctx.save(); ctx.translate(pt.x, pt.y); ctx.rotate(this.tick * 0.03 + idx);
            ctx.fillStyle = idx % 2 === 0 ? '#ffffff' : '#e0f2fe';
            ctx.shadowColor = '#38bdf8'; ctx.shadowBlur = 14;
            ctx.beginPath();
            for (let k = 0; k < 4; k++) {
              const a = (k * Math.PI) / 2;
              ctx.lineTo(Math.cos(a) * sz, Math.sin(a) * sz);
              ctx.lineTo(Math.cos(a + Math.PI / 4) * sz * 0.22, Math.sin(a + Math.PI / 4) * sz * 0.22);
            }
            ctx.closePath(); ctx.fill();
            ctx.restore();
          });
        } else if (fid === 'ar_vr_headset') {
          const yawScale = Math.max(0.62, Math.cos((yaw || 0) * 1.45));
          ctx.save(); ctx.translate(eyeCenter.x, eyeCenter.y); ctx.rotate(roll); ctx.scale(yawScale, 1);
          const vw = eyeDist * 2.55, vh = eyeDist * 1.05;
          const vg = ctx.createLinearGradient(-vw / 2, -vh / 2, vw / 2, vh / 2);
          vg.addColorStop(0, '#0f172a'); vg.addColorStop(0.5, '#1e293b'); vg.addColorStop(1, '#312e81');
          ctx.fillStyle = vg; ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 4;
          ctx.beginPath(); ctx.roundRect(-vw / 2, -vh / 2, vw, vh, 24); ctx.fill(); ctx.stroke();
          // Glossy curved glass reflection + reactive voice wave
          const shine = ctx.createLinearGradient(-vw * 0.4, -vh * 0.4, vw * 0.4, vh * 0.2);
          shine.addColorStop(0, 'rgba(56, 189, 248, 0.45)'); shine.addColorStop(0.5, 'rgba(255,255,255,0.22)'); shine.addColorStop(1, 'rgba(168, 85, 247, 0.35)');
          ctx.fillStyle = shine;
          ctx.beginPath(); ctx.roundRect(-vw * 0.44, -vh * 0.38, vw * 0.88, vh * 0.72, 18); ctx.fill();
          ctx.strokeStyle = '#00f5d4'; ctx.lineWidth = 3;
          ctx.beginPath();
          for (let i = -8; i <= 8; i++) {
            const x = (i / 8) * vw * 0.36;
            const y = Math.sin(this.tick * 0.25 + i * 0.8) * (4 + voicePower * 18);
            if (i === -8) ctx.moveTo(x, y); else ctx.lineTo(x, y);
          }
          ctx.stroke();
          ctx.restore();
        } else if (fid === 'ar_viking_helmet') {
          const yawScale = Math.max(0.62, Math.cos((yaw || 0) * 1.35));
          ctx.save(); ctx.translate(headTop.x, headTop.y + faceH * 0.08); ctx.rotate(roll + this.spring.vx * 0.5); ctx.scale(yawScale, 1);
          // Curved ivory horns
          for (const sgn of [-1, 1]) {
            ctx.fillStyle = '#fef3c7'; ctx.strokeStyle = '#92400e'; ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(sgn * faceW * 0.46, -faceH * 0.05);
            ctx.quadraticCurveTo(sgn * faceW * 1.05, -faceH * 0.14, sgn * faceW * 0.86, -faceH * 0.62);
            ctx.quadraticCurveTo(sgn * faceW * 0.72, -faceH * 0.28, sgn * faceW * 0.38, -faceH * 0.26);
            ctx.closePath(); ctx.fill(); ctx.stroke();
          }
          // Steel dome + nose guard
          const hg = ctx.createLinearGradient(0, -faceH * 0.5, 0, faceH * 0.1);
          hg.addColorStop(0, '#cbd5e1'); hg.addColorStop(0.5, '#64748b'); hg.addColorStop(1, '#334155');
          ctx.fillStyle = hg; ctx.strokeStyle = '#1e293b'; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.arc(0, 0, faceW * 0.56, Math.PI, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.fillStyle = '#fbbf24'; ctx.fillRect(-faceW * 0.58, -faceH * 0.06, faceW * 1.16, faceH * 0.08);
          ctx.restore();
        } else if (fid === 'ar_cowboy_hat') {
          const yawScale = Math.max(0.62, Math.cos((yaw || 0) * 1.35));
          ctx.save(); ctx.translate(headTop.x, headTop.y + faceH * 0.04); ctx.rotate(roll + this.spring.vx * 0.7); ctx.scale(yawScale, 1);
          ctx.fillStyle = '#78350f'; ctx.strokeStyle = '#451a03'; ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(-faceW * 0.92, -faceH * 0.06);
          ctx.quadraticCurveTo(0, faceH * 0.16, faceW * 0.92, -faceH * 0.06);
          ctx.quadraticCurveTo(faceW * 0.55, faceH * 0.04, 0, faceH * 0.02);
          ctx.quadraticCurveTo(-faceW * 0.55, faceH * 0.04, -faceW * 0.92, -faceH * 0.06);
          ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.fillStyle = '#92400e';
          ctx.beginPath();
          ctx.moveTo(-faceW * 0.46, 0); ctx.lineTo(-faceW * 0.34, -faceH * 0.44);
          ctx.quadraticCurveTo(0, -faceH * 0.32, faceW * 0.34, -faceH * 0.44);
          ctx.lineTo(faceW * 0.46, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.fillStyle = '#fbbf24'; ctx.fillRect(-faceW * 0.44, -faceH * 0.08, faceW * 0.88, faceH * 0.07);
          ctx.font = `${Math.round(faceW * 0.16)}px sans-serif`; ctx.textAlign = 'center'; ctx.fillText('⭐', 0, -faceH * 0.16);
          ctx.restore();
        } else if (fid === 'ar_santa_hat') {
          ctx.save(); ctx.translate(headTop.x, headTop.y + faceH * 0.06); ctx.rotate(roll + this.spring.vx * 0.65);
          ctx.fillStyle = '#dc2626'; ctx.strokeStyle = '#991b1b'; ctx.lineWidth = 2.5;
          const droopX = faceW * 0.68 + this.spring.x * faceW * 1.4;
          ctx.beginPath();
          ctx.moveTo(-faceW * 0.52, 0);
          ctx.quadraticCurveTo(-faceW * 0.1, -faceH * 0.68, droopX, -faceH * 0.18);
          ctx.quadraticCurveTo(faceW * 0.25, -faceH * 0.25, faceW * 0.52, 0);
          ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.fillStyle = '#ffffff';
          ctx.beginPath(); ctx.roundRect(-faceW * 0.58, -faceH * 0.08, faceW * 1.16, faceH * 0.16, 16); ctx.fill();
          ctx.beginPath(); ctx.arc(droopX, -faceH * 0.16, faceW * 0.13, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
          // Fluffy Santa beard around chin!
          ctx.save(); ctx.translate(anc.chin.x, anc.chin.y - faceH * 0.04); ctx.rotate(roll);
          ctx.fillStyle = 'rgba(255,255,255,0.92)';
          for (let i = -2; i <= 2; i++) {
            ctx.beginPath(); ctx.arc(i * faceW * 0.16, -Math.abs(i) * faceH * 0.06 + faceH * 0.08, faceW * 0.18, 0, Math.PI * 2); ctx.fill();
          }
          ctx.restore();
        } else if (fid === 'ar_pirate_hat') {
          const yawScale = Math.max(0.62, Math.cos((yaw || 0) * 1.35));
          ctx.save(); ctx.translate(headTop.x, headTop.y + faceH * 0.04); ctx.rotate(roll + this.spring.vx * 0.6); ctx.scale(yawScale, 1);
          ctx.fillStyle = '#18181b'; ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 3.5;
          ctx.beginPath();
          ctx.moveTo(-faceW * 0.82, 0);
          ctx.quadraticCurveTo(-faceW * 0.6, -faceH * 0.44, 0, -faceH * 0.52);
          ctx.quadraticCurveTo(faceW * 0.6, -faceH * 0.44, faceW * 0.82, 0);
          ctx.quadraticCurveTo(0, faceH * 0.12, -faceW * 0.82, 0);
          ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.font = `${Math.round(faceW * 0.24)}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText('☠️', 0, -faceH * 0.22);
          ctx.restore();
        } else if (fid === 'ar_party_hat') {
          ctx.save(); ctx.translate(headTop.x, headTop.y); ctx.rotate(roll + this.spring.vx * 0.8);
          const pg = ctx.createLinearGradient(-faceW * 0.3, -faceH * 0.55, faceW * 0.3, 0);
          pg.addColorStop(0, '#ec4899'); pg.addColorStop(0.5, '#a855f7'); pg.addColorStop(1, '#38bdf8');
          ctx.fillStyle = pg; ctx.strokeStyle = '#fef08a'; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.moveTo(-faceW * 0.36, 0); ctx.lineTo(0, -faceH * 0.62); ctx.lineTo(faceW * 0.36, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.fillStyle = '#facc15'; ctx.beginPath(); ctx.arc(0, -faceH * 0.64, faceW * 0.09, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
          // Party blower unrolls from mouthCenter when mouth opens!
          if (mouthPower > 0.14) {
            const blen = faceW * (0.35 + mouthPower * 0.72);
            ctx.save(); ctx.translate(mouthCenter.x, mouthCenter.y); ctx.rotate(roll + 0.15);
            ctx.fillStyle = '#ef4444'; ctx.fillRect(0, -7, blen, 14);
            ctx.fillStyle = '#facc15'; ctx.fillRect(blen * 0.35, -7, blen * 0.18, 14);
            ctx.fillStyle = '#38bdf8'; ctx.beginPath(); ctx.arc(blen, 0, 11, 0, Math.PI * 2); ctx.fill();
            ctx.restore();
          }
        } else if (fid === 'ar_headphones_rgb') {
          const hue = (this.tick * 4) % 360;
          const col = `hsl(${hue}, 95%, 60%)`;
          ctx.save(); ctx.translate(cx, cy); ctx.rotate(roll);
          // Headband arc over headTop
          ctx.strokeStyle = '#18181b'; ctx.lineWidth = Math.max(12, faceW * 0.085);
          ctx.beginPath(); ctx.arc(0, -faceH * 0.06, faceW * 0.64, Math.PI * 1.05, Math.PI * 1.95); ctx.stroke();
          ctx.strokeStyle = col; ctx.lineWidth = 4; ctx.shadowColor = col; ctx.shadowBlur = 14 + voicePower * 16;
          ctx.beginPath(); ctx.arc(0, -faceH * 0.06, faceW * 0.64, Math.PI * 1.12, Math.PI * 1.88); ctx.stroke();
          // Glowing RGB Cat Ears on headband!
          for (const sgn of [-1, 1]) {
            ctx.fillStyle = '#18181b'; ctx.strokeStyle = col; ctx.lineWidth = 3.5;
            ctx.beginPath();
            ctx.moveTo(sgn * faceW * 0.44, -faceH * 0.56);
            ctx.lineTo(sgn * faceW * 0.36, -faceH * 0.88);
            ctx.lineTo(sgn * faceW * 0.14, -faceH * 0.64);
            ctx.closePath(); ctx.fill(); ctx.stroke();
            // Ear cups locked to temples!
            ctx.beginPath(); ctx.roundRect(sgn * faceW * 0.56 - (sgn > 0 ? 0 : faceW * 0.18), -faceH * 0.22, faceW * 0.18, faceH * 0.38, 12); ctx.fill(); ctx.stroke();
          }
          ctx.restore();
        } else if (fid === 'fx_cyberpunk_neon') {
          const g = ctx.createLinearGradient(0, 0, w, h);
          g.addColorStop(0, `rgba(0, 245, 212, ${0.22 + voicePower * 0.15})`);
          g.addColorStop(0.5, 'rgba(0, 0, 0, 0)');
          g.addColorStop(1, `rgba(236, 72, 153, ${0.28 + voicePower * 0.18})`);
          ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
        } else if (fid === 'fx_golden_hour') {
          const g = ctx.createRadialGradient(w * 0.85, h * 0.12, 20, w * 0.85, h * 0.12, Math.max(w, h) * 0.95);
          g.addColorStop(0, 'rgba(254, 240, 138, 0.38)');
          g.addColorStop(0.45, 'rgba(251, 146, 60, 0.20)');
          g.addColorStop(1, 'rgba(124, 45, 18, 0.08)');
          ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
        } else if (fid === 'fx_crt_arcade') {
          ctx.fillStyle = 'rgba(0, 0, 0, 0.2)';
          for (let y = 0; y < h; y += 3) ctx.fillRect(0, y, w, 1);
          ctx.strokeStyle = '#00f5d4'; ctx.lineWidth = 4; ctx.strokeRect(10, 10, w - 20, h - 20);
          ctx.fillStyle = '#facc15'; ctx.font = 'bold 16px monospace';
          ctx.fillText(`1UP  ${String(Math.floor(this.tick * 12)).padStart(6, '0')}   HI-SCORE 999990`, 24, 34);
        }
        ctx.restore();
        } // end activeAr

        // --- LAYER 3B: STACKABLE VIDEO FX OVERLAYS (when combined with Warp/3D Mesh/AR!) ---
        if (activeFx && activeFx !== activeAr) {
          ctx.save();
          ctx.globalAlpha = Math.max(0.28, inten);
          if (activeFx === 'fx_cyberpunk_neon') {
            const g = ctx.createLinearGradient(0, 0, w, h);
            g.addColorStop(0, `rgba(0, 245, 212, ${0.22 + voicePower * 0.15})`);
            g.addColorStop(0.5, 'rgba(0, 0, 0, 0)');
            g.addColorStop(1, `rgba(236, 72, 153, ${0.28 + voicePower * 0.18})`);
            ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
          } else if (activeFx === 'fx_golden_hour') {
            const g = ctx.createRadialGradient(w * 0.85, h * 0.12, 20, w * 0.85, h * 0.12, Math.max(w, h) * 0.95);
            g.addColorStop(0, 'rgba(254, 240, 138, 0.38)');
            g.addColorStop(0.45, 'rgba(251, 146, 60, 0.20)');
            g.addColorStop(1, 'rgba(124, 45, 18, 0.08)');
            ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
          } else if (activeFx === 'fx_crt_arcade') {
            ctx.fillStyle = 'rgba(0, 0, 0, 0.2)';
            for (let y = 0; y < h; y += 3) ctx.fillRect(0, y, w, 1);
            ctx.strokeStyle = '#00f5d4'; ctx.lineWidth = 4; ctx.strokeRect(10, 10, w - 20, h - 20);
          } else if (activeFx === 'rgb_frame') {
            const hue = (this.tick * 4) % 360;
            ctx.lineWidth = Math.max(8, Math.round((12 + voicePower * 16) * inten));
            ctx.strokeStyle = `hsl(${hue}, 95%, 58%)`; ctx.shadowColor = `hsl(${(hue + 60) % 360}, 95%, 58%)`; ctx.shadowBlur = 24 + voicePower * 20;
            ctx.strokeRect(8, 8, w - 16, h - 16);
          } else if (activeFx === 'vhs_retro') {
            ctx.fillStyle = 'rgba(0, 0, 0, 0.16)'; for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 1.5);
            ctx.fillStyle = '#f8fafc'; ctx.font = 'bold 16px monospace'; ctx.fillText('● REC  VHS 1998', 18, 30);
          } else if (activeFx === 'matrix_cam') {
            ctx.fillStyle = 'rgba(16, 185, 129, 0.55)'; ctx.font = 'bold 14px monospace';
            const spd = Math.round(6 + voicePower * 10);
            for (let x = 10; x < w; x += 26) {
              const y = ((this.tick * spd + x * 13) % (h + 40)) - 20;
              ctx.fillText(String.fromCharCode(0x30A0 + ((x + this.tick) % 64)), x, y);
            }
          }
          ctx.restore();
        }

        // --- LAYER 4: FOREGROUND PARTICLES (ALWAYS IN FRONT OF 3D MASKS & PROPS!) ---
        this.emitAndRenderParticles(ctx, w, h, triggers, anc);

        // --- OPTIONAL CHAT ATTRIBUTION PILL ("⚡ @Viewer → Filter") ---
        if (this.chatBanner && this.chatBanner.text && this.chatBanner.untilMs > Date.now()) {
          const remain = this.chatBanner.untilMs - Date.now();
          const alpha = clamp(remain / 600, 0, 1);
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.font = '700 14px Inter, system-ui, sans-serif';
          const tw = ctx.measureText(this.chatBanner.text).width;
          const bw = tw + 26;
          const bx = (w - bw) / 2;
          const by = h - 46;
          ctx.fillStyle = 'rgba(9, 11, 18, 0.82)';
          ctx.strokeStyle = 'rgba(168, 85, 247, 0.85)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.roundRect(bx, by, bw, 30, 15);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#f8fafc';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(this.chatBanner.text, w / 2, by + 15);
          ctx.restore();
        }

        // Optional Live 478-Point Landmark Debug Overlay (lets user visually verify exact eye/lip/nose/oval tracking!)
        if (state.showDebugMesh && anc.hasLandmarks) {
          ctx.save();
          const drawRing = (pts, col, closed = true) => {
            if (!pts || pts.length < 2) return;
            ctx.strokeStyle = col; ctx.lineWidth = 1.6;
            ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
            for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
            if (closed) ctx.closePath();
            ctx.stroke();
          };
          drawRing(anc.oval, 'rgba(0, 245, 212, 0.75)', true);
          drawRing(anc.leftEyeRing, '#38bdf8', true);
          drawRing(anc.rightEyeRing, '#38bdf8', true);
          drawRing(anc.lipsOuter, '#f472b6', true);
          drawRing(anc.leftBrow, '#facc15', false);
          drawRing(anc.rightBrow, '#facc15', false);
          ctx.fillStyle = '#34d399';
          [anc.leftEye, anc.rightEye, anc.noseTip, anc.mouthCenter, anc.forehead, anc.chin].forEach((pt) => {
            ctx.beginPath(); ctx.arc(pt.x, pt.y, 3.2, 0, Math.PI * 2); ctx.fill();
          });
          ctx.fillStyle = 'rgba(9, 11, 16, 0.75)';
          ctx.fillRect(10, 10, 315, 22);
          ctx.fillStyle = '#34d399'; ctx.font = 'bold 11px monospace';
          ctx.fillText(`478-PT OK | MUND:${Math.round(mouthPower * 100)}% LÄCHELN:${Math.round(smilePower * 100)}% BLINK:${Math.round(blinkPower * 100)}%`, 16, 25);
          ctx.restore();
        }
      }
    };

    return session;
  }

  const api = {
    FACE_FILTER_CATALOG,
    createSession
  };

  root.StreamPulseFaceAR = api;
  root.FACE_FILTER_CATALOG = FACE_FILTER_CATALOG;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
