const https = require('https');
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const pkg = require('../package.json');
const settingsManager = require('./settings-manager');

class UpdateManager extends EventEmitter {
  constructor() {
    super();
    this.currentVersion = pkg.version || '2.4.0';
    this.cachedUpdate = null;
    this.downloading = false;
    this.downloadProgress = 0;
    this.downloadedFilePath = null;
    this.broadcastFn = null;
    this.quitCallback = null;
  }

  setBroadcast(fn) {
    this.broadcastFn = fn;
  }

  setQuitCallback(fn) {
    this.quitCallback = fn;
  }

  broadcast(type, data) {
    if (typeof this.broadcastFn === 'function') {
      try {
        this.broadcastFn(type, data);
      } catch (e) {
        console.error('UpdateManager broadcast error:', e.message);
      }
    }
  }

  compareVersions(v1, v2) {
    const p1 = (v1 || '').replace(/^v/i, '').split('.').map((x) => parseInt(x, 10) || 0);
    const p2 = (v2 || '').replace(/^v/i, '').split('.').map((x) => parseInt(x, 10) || 0);
    for (let i = 0; i < Math.max(p1.length, p2.length); i++) {
      const num1 = p1[i] || 0;
      const num2 = p2[i] || 0;
      if (num1 > num2) return 1;
      if (num1 < num2) return -1;
    }
    return 0;
  }

  getStatus() {
    return {
      currentVersion: this.currentVersion,
      cachedUpdate: this.cachedUpdate,
      downloading: this.downloading,
      downloadProgress: this.downloadProgress,
      downloadedFilePath: this.downloadedFilePath
    };
  }

  async checkForUpdates(force = false) {
    const settings = settingsManager.get();
    const repo = (settings.updateRepo || '').trim();
    const customUrl = (settings.customUpdateUrl || '').trim();

    // 1. Check custom JSON URL if specified
    if (customUrl) {
      return this.checkCustomUrl(customUrl);
    }

    // 2. Check GitHub Releases if repo configured
    if (repo && repo.includes('/')) {
      return this.checkGitHubReleases(repo);
    }

    // 3. Fallback when no remote source configured
    const res = {
      ok: true,
      configured: false,
      currentVersion: this.currentVersion,
      updateAvailable: false,
      message: 'Keine Update-Quelle (GitHub-Repository oder JSON-URL) konfiguriert.'
    };
    this.cachedUpdate = res;
    return res;
  }

  checkGitHubReleases(repo, redirectDepth = 0, overrideUrl = '') {
    return new Promise((resolve) => {
      let options;
      if (overrideUrl) {
        try {
          const u = new URL(overrideUrl);
          options = {
            hostname: u.hostname,
            path: u.pathname + u.search,
            headers: {
              'User-Agent': `StreamPulse-Studio-Updater/${this.currentVersion}`,
              'Accept': 'application/vnd.github.v3+json'
            }
          };
        } catch (err) {
          return resolve({ ok: false, configured: true, currentVersion: this.currentVersion, updateAvailable: false, error: err.message });
        }
      } else {
        const parts = repo.split('/');
        const owner = parts[0].trim();
        const name = parts[1].trim();
        options = {
          hostname: 'api.github.com',
          path: `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/releases/latest`,
          headers: {
            'User-Agent': `StreamPulse-Studio-Updater/${this.currentVersion}`,
            'Accept': 'application/vnd.github.v3+json'
          }
        };
      }

      const req = https.get(options, (res) => {
        // Follow GitHub HTTP 301/302/307/308 redirects (e.g. after repository rename!)
        if ([301, 302, 307, 308].includes(res.statusCode) && res.headers.location && redirectDepth < 4) {
          res.resume();
          const nextUrl = res.headers.location.startsWith('http')
            ? res.headers.location
            : `https://api.github.com${res.headers.location}`;
          return this.checkGitHubReleases(repo, redirectDepth + 1, nextUrl).then(resolve);
        }

        if (res.statusCode === 404) {
          const resObj = {
            ok: false,
            configured: true,
            currentVersion: this.currentVersion,
            updateAvailable: false,
            error: `GitHub Repository oder Release '${repo}' wurde nicht gefunden (404).`
          };
          this.cachedUpdate = resObj;
          return resolve(resObj);
        }

        if (res.statusCode !== 200) {
          const resObj = {
            ok: false,
            configured: true,
            currentVersion: this.currentVersion,
            updateAvailable: false,
            error: `GitHub API Fehler: HTTP ${res.statusCode}`
          };
          this.cachedUpdate = resObj;
          return resolve(resObj);
        }

        let body = '';
        res.on('data', (c) => (body += c));
        res.on('end', () => {
          try {
            const release = JSON.parse(body);
            const latestTag = release.tag_name || release.name || '';
            const latestVer = latestTag.replace(/^v/i, '').trim();
            const isNewer = this.compareVersions(latestVer, this.currentVersion) > 0;

            let downloadUrl = '';
            let assetName = '';
            let assetSize = 0;

            if (Array.isArray(release.assets)) {
              const exeAssets = release.assets.filter(
                (a) => a.name && a.name.toLowerCase().endsWith('.exe')
              );
              const installer =
                exeAssets.find((a) => /setup-\d/i.test(a.name)) ||
                exeAssets.find((a) => a.name.toLowerCase().includes('setup')) ||
                exeAssets[0];

              if (installer) {
                downloadUrl = installer.browser_download_url;
                assetName = installer.name;
                assetSize = installer.size;
              }
            }

            const resObj = {
              ok: true,
              configured: true,
              currentVersion: this.currentVersion,
              latestVersion: latestVer,
              updateAvailable: isNewer,
              releaseName: release.name || latestTag,
              releaseNotes: release.body || '',
              publishedAt: release.published_at,
              downloadUrl: downloadUrl || '',
              assetName,
              assetSize,
              htmlUrl: release.html_url
            };

            this.cachedUpdate = resObj;
            if (isNewer) {
              this.broadcast('updateAvailable', resObj);
            }
            resolve(resObj);
          } catch (err) {
            resolve({
              ok: false,
              configured: true,
              currentVersion: this.currentVersion,
              updateAvailable: false,
              error: 'Fehler beim Parsen der GitHub Release-Daten: ' + err.message
            });
          }
        });
      });

      req.on('error', (err) => {
        resolve({
          ok: false,
          configured: true,
          currentVersion: this.currentVersion,
          updateAvailable: false,
          error: 'Verbindungsfehler zur Update-Quelle: ' + err.message
        });
      });

      req.setTimeout(8000, () => {
        req.destroy();
        resolve({
          ok: false,
          configured: true,
          currentVersion: this.currentVersion,
          updateAvailable: false,
          error: 'Zeitüberschreitung beim Suchen nach Updates.'
        });
      });
    });
  }

  checkCustomUrl(urlStr) {
    return new Promise((resolve) => {
      try {
        const client = urlStr.startsWith('https') ? https : http;
        const req = client.get(
          urlStr,
          { headers: { 'User-Agent': `TwitchChatTTS-Updater/${this.currentVersion}` } },
          (res) => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
              return this.checkCustomUrl(res.headers.location).then(resolve);
            }
            if (res.statusCode !== 200) {
              return resolve({
                ok: false,
                configured: true,
                currentVersion: this.currentVersion,
                updateAvailable: false,
                error: `HTTP Fehler: ${res.statusCode}`
              });
            }

            let body = '';
            res.on('data', (c) => (body += c));
            res.on('end', () => {
              try {
                const data = JSON.parse(body);
                const latestVer = (data.version || '').replace(/^v/i, '').trim();
                const isNewer = this.compareVersions(latestVer, this.currentVersion) > 0;

                const resObj = {
                  ok: true,
                  configured: true,
                  currentVersion: this.currentVersion,
                  latestVersion: latestVer,
                  updateAvailable: isNewer,
                  releaseName: data.name || `Version ${latestVer}`,
                  releaseNotes: data.notes || data.releaseNotes || '',
                  downloadUrl: data.downloadUrl || data.url || '',
                  assetName: data.assetName || 'Twitch Chat TTS Setup.exe',
                  assetSize: data.size || 0
                };

                this.cachedUpdate = resObj;
                if (isNewer) {
                  this.broadcast('updateAvailable', resObj);
                }
                resolve(resObj);
              } catch (e) {
                resolve({ ok: false, error: 'Ungültiges Update-JSON: ' + e.message });
              }
            });
          }
        );

        req.on('error', (err) => resolve({ ok: false, error: err.message }));
        req.setTimeout(8000, () => {
          req.destroy();
          resolve({ ok: false, error: 'Zeitüberschreitung beim Update-Check' });
        });
      } catch (err) {
        resolve({ ok: false, error: err.message });
      }
    });
  }

  // DOWNLOAD AND INSTALLATION
  async downloadUpdate(downloadUrl = null, targetPath = null) {
    if (this.downloading) {
      const err = new Error('Ein Download läuft bereits.');
      this.broadcast('updateError', { error: err.message });
      throw err;
    }

    let finalUrl = downloadUrl || (this.cachedUpdate && this.cachedUpdate.downloadUrl);
    if (!finalUrl || typeof finalUrl !== 'string' || !finalUrl.startsWith('http')) {
      try {
        const freshCheck = await this.checkForUpdates(true);
        if (freshCheck && freshCheck.downloadUrl) {
          finalUrl = freshCheck.downloadUrl;
        }
      } catch (e) {
        // ignore check error here, handled below
      }
    }

    if (!finalUrl || typeof finalUrl !== 'string' || !finalUrl.startsWith('http')) {
      const err = new Error('Keine gültige Download-URL (.exe) für dieses Release gefunden.');
      this.broadcast('updateError', { error: err.message });
      throw err;
    }

    const savePath =
      targetPath ||
      path.join(os.tmpdir(), `StreamPulse-Studio-Setup-${Date.now()}.exe`);

    this.downloading = true;
    this.downloadProgress = 0;
    this.downloadedFilePath = null;

    return new Promise((resolve, reject) => {
      this.downloadFileWithRedirects(finalUrl, savePath, (progress) => {
        this.downloadProgress = progress.percent;
        this.broadcast('updateProgress', progress);
      })
        .then(() => {
          let statSize = 0;
          try {
            statSize = fs.statSync(savePath).size;
          } catch (e) {}
          if (statSize < 102400) {
            try { fs.unlinkSync(savePath); } catch (e) {}
            throw new Error('Heruntergeladene Datei ist unvollständig oder keine gültige Setup-Datei.');
          }
          this.downloading = false;
          this.downloadProgress = 100;
          this.downloadedFilePath = savePath;
          this.broadcast('updateReady', {
            filePath: savePath,
            version: this.cachedUpdate ? this.cachedUpdate.latestVersion : 'latest'
          });
          resolve({ ok: true, filePath: savePath });
        })
        .catch((err) => {
          this.downloading = false;
          this.downloadProgress = 0;
          this.broadcast('updateError', { error: err.message });
          reject(err);
        });
    });
  }

  downloadFileWithRedirects(urlStr, destPath, onProgress, redirectCount = 0) {
    if (redirectCount > 8) {
      return Promise.reject(new Error('Zu viele Weiterleitungen'));
    }

    return new Promise((resolve, reject) => {
      const client = urlStr.startsWith('https') ? https : http;
      const parsedUrl = new URL(urlStr);
      const options = {
        protocol: parsedUrl.protocol,
        hostname: parsedUrl.hostname,
        port: parsedUrl.port,
        path: parsedUrl.pathname + parsedUrl.search,
        headers: {
          'User-Agent': `TwitchChatTTS-Updater/${this.currentVersion}`,
          'Accept': '*/*'
        }
      };

      const req = client.get(options, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          const redirectUrl = new URL(res.headers.location, urlStr).toString();
          return this.downloadFileWithRedirects(
            redirectUrl,
            destPath,
            onProgress,
            redirectCount + 1
          )
            .then(resolve)
            .catch(reject);
        }

        if (res.statusCode !== 200) {
          return reject(
            new Error(`Download fehlgeschlagen mit HTTP ${res.statusCode}`)
          );
        }

        const totalBytes = parseInt(res.headers['content-length'] || '0', 10);
        let transferredBytes = 0;
        const fileStream = fs.createWriteStream(destPath);

        res.on('data', (chunk) => {
          transferredBytes += chunk.length;
          const percent =
            totalBytes > 0
              ? Math.round((transferredBytes / totalBytes) * 100)
              : 0;
          if (onProgress) {
            onProgress({
              percent,
              transferred: transferredBytes,
              total: totalBytes
            });
          }
        });

        res.pipe(fileStream);

        fileStream.on('finish', () => {
          fileStream.close(() => resolve(destPath));
        });

        fileStream.on('error', (err) => {
          fs.unlink(destPath, () => {});
          reject(err);
        });
      });

      req.on('error', (err) => reject(err));
    });
  }

  applyUpdate(installerPath = null, silent = true) {
    const file = installerPath || this.downloadedFilePath;
    if (!file || !fs.existsSync(file)) {
      throw new Error('Keine heruntergeladene Installationsdatei gefunden.');
    }

    // Flush and backup all settings synchronously before update kills current process
    try {
      settingsManager.save();
      const setPath = settingsManager.getSettingsFilePath();
      if (setPath && fs.existsSync(setPath)) {
        const preUpdateBackup = path.join(path.dirname(setPath), 'settings.pre-update.json');
        fs.copyFileSync(setPath, preUpdateBackup);
        console.log('[UpdateManager] Settings gesichert vor Update:', preUpdateBackup);
      }
    } catch (saveErr) {
      console.warn('[UpdateManager] Konnte Settings vor Update nicht sichern:', saveErr.message);
    }

    try {
      // Launch installer cleanly & directly (NO hidden %TEMP% .bat dropper, NO cmd.exe / taskkill /F, NO UTF-8/CP850 umlaut bugs!)
      // NSIS oneClick installer handles closing/upgrading cleanly and preserves Windows SmartScreen visibility.
      const args = silent ? ['/S'] : [];
      const child = spawn(file, args, {
        detached: true,
        stdio: 'ignore',
        windowsHide: Boolean(silent)
      });
      child.unref();

      if (typeof this.quitCallback === 'function') {
        setTimeout(this.quitCallback, 350);
      } else {
        setTimeout(() => process.exit(0), 350);
      }
      return { ok: true };
    } catch (err) {
      throw new Error('Konnte Installationsdatei nicht ausführen: ' + err.message);
    }
  }
}

module.exports = new UpdateManager();
