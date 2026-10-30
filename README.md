# 🎮 Twitch Chat TTS & Übersetzer (Streamer Edition)

Ein leistungsstarkes, modernes Windows-Programm für Twitch-Streamer und Chat-Leser mit:
- 🔊 **Echtzeit-Text-to-Speech (TTS)** mit ultra-natürlichen Microsoft Edge KI-Stimmen (Katja, Conrad, Killian, Amala, Florian, etc.).
- 🌐 **Automatische Übersetzung ins Deutsche** (erkennt z.B. englische Chat-Nachrichten und übersetzt sie blitzschnell ins Deutsche – sowohl zum Vorlesen als auch im Chat-Fenster).
- 🎧 **Frei wählbare Audio-Ausgänge** (z.B. dein Gaming-Headset, damit nur du es hörst, oder ein *Virtual Audio Cable / Voicemeeter* für OBS).
- 🖥️ **Einstellbares Chat-Fenster / On-Screen Overlay** (Frei platzierbar, Always-on-Top, transparente Glass-Optik, einstellbare Schriftgröße & OBS Browser-Source Support).
- 🛡️ **Spam- und Bot-Schutz** (ignoriert Befehle wie `!points`, `!lurk` und schaltet Bots wie Nightbot stumm; einstellbare Maximallänge).

---

## 🚀 Schnellstart

Das Programm liegt im Ordner:
`C:\Users\benge\.gemini\antigravity\scratch\twitch-tts-reader`

### Starten mit einem Klick:
1. Mache einen Doppelklick auf die Datei **`Start-TwitchTTS.bat`**
   - Dies startet die native Desktop-App.
2. Alternativ: Doppelklick auf **`Start-Browser-Mode.bat`** (öffnet die App direkt im schlanken Microsoft Edge App-Fenster).

---

## 🎯 Funktionen & Bedienung

### 1. Twitch-Kanal verbinden
- Gib in das Eingabefeld oben einfach den Namen des Twitch-Kanals ein (z.B. deinen eigenen Kanal oder einen anderen Streamer).
- Klicke auf **Verbinden**.
- *Hinweis:* Du brauchst **keinen** Login oder Twitch-API-Schlüssel – das Tool liest den öffentlichen Chat direkt und anonym.

### 2. Audio-Ausgang wählen (z.B. Headset oder Virtual Cable)
- Im Dashboard findest du das Feld **Audio-Ausgang (Gerät)**.
- Wähle aus dem Dropdown-Menü genau das Gerät aus, über das die Stimme ausgegeben werden soll:
  - **Headset / Kopfhörer:** Nur du hörst das Vorlesen beim Zocken.
  - **CABLE Input / Voicemeeter / Line:** Für getrenntes Audio-Routing in OBS Studio.
  - **Standard-Audiogerät:** Normaler Windows-Sound.
- Klicke auf **🔊 Sound testen**, um die Ausgabe sofort auf dem gewählten Gerät zu überprüfen.

### 3. Automatische Übersetzung nach Deutsch
- **Aktiviert:** Erkennt fremdsprachige Nachrichten (z.B. Englisch) automatisch.
- **TTS-Modus:** Du kannst wählen, ob das englische Original oder die deutsche Übersetzung vorgelesen werden soll.
- **Anzeige:** Im Chat-Fenster und im Overlay wird das Original zusammen mit der deutschen Übersetzung angezeigt.

### 4. Text-To-Speech (Stimmen & Feineinstellung)
- **Stimmenauswahl:** Wähle zwischen den besten natürlichen Stimmen:
  - *Katja (Weiblich - Deutsch)*
  - *Conrad (Männlich - Deutsch)*
  - *Killian (Männlich - Deutsch)*
  - *Amala (Weiblich - Deutsch)*
  - *Florian (Männlich - Multilingual)*
  - *Seraphina (Weiblich - Multilingual)*
- **Regler:**
  - Lautstärke (0% bis 100%)
  - Sprechgeschwindigkeit (-30% bis +60%)
- **Filter:**
  - *Chatter-Name vorlesen:* z.B. *"Max sagt: Hallo"*
  - *Befehle ignorieren:* Überspringt Nachrichten mit `!`, `/`, `.`
  - *Bots stummschalten:* Filtert Nightbot, StreamElements, Streamlabs etc.
  - *Max-Länge:* Schneidet ellenlange Chat-Texte ab, um Vorlese-Spam zu verhindern.
- **Warteschlange:**
  - Bei schnellem Chat werden Nachrichten geordnet nacheinander vorgelesen.
  - Du hast jederzeit Buttons zum **Überspringen** oder **Leeren** der Queue.

### 5. Chat-Fenster & OBS Overlay
- **Separates Overlay-Fenster:**
  - Klicke auf **🖥️ Overlay-Fenster öffnen**.
  - Ein rahmenloses, schwebendes Fenster öffnet sich, das du frei auf deinem Bildschirm oder zweiten Monitor platzieren kannst.
- **OBS Studio Einbindung:**
  - Füge in OBS eine neue **Browser-Quelle** hinzu.
  - URL: `http://localhost:3333/overlay.html`
  - Breite: `400` / Höhe: `600`
  - Fertig! Der Chat erscheint transparent mit Animationen in deinem Stream.

---

## 🧪 Sofort-Test ohne Live-Chat
Klicke im Dashboard einfach auf den Button **💬 Test-Nachricht senden**. Das Programm generiert sofort eine simulierte englische oder deutsche Nachricht, übersetzt sie, zeigt sie im Overlay an und liest sie über das ausgewählte Audiogerät vor.
