#!/usr/bin/env node
/**
 * Erstellt für die aktuelle package.json-Version sicher einen neuen Git-Tag (vX.Y.Z)
 * ohne jemals bestehende Versions-Tags zu überschreiben, und pusht main + Tag auf GitHub.
 */
const { execFileSync } = require('child_process');
const path = require('path');
const pkg = require(path.join(__dirname, '..', 'package.json'));

const version = String(pkg.version || '').trim();
if (!/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(version)) {
  console.error(`Ungültige package.json Version: "${version}"`);
  process.exit(1);
}
const tag = `v${version}`;

function git(args, opts = {}) {
  return execFileSync('git', args, {
    cwd: path.join(__dirname, '..'),
    encoding: 'utf8',
    stdio: opts.inherit ? 'inherit' : ['ignore', 'pipe', 'pipe']
  });
}

// 1. Ensure working tree is clean
const status = git(['status', '--porcelain']).trim();
if (status) {
  console.error('Arbeitsverzeichnis ist nicht sauber. Bitte erst alle Änderungen committen:\n' + status);
  process.exit(1);
}

// 2. Refuse to overwrite an existing tag (old versions must always remain preserved!)
const existingLocal = git(['tag', '-l', tag]).trim();
if (existingLocal === tag) {
  console.error(`Tag ${tag} existiert bereits lokal! Bitte zuerst Version in package.json erhöhen, damit alte Versionen erhalten bleiben.`);
  process.exit(1);
}

const existingRemote = git(['ls-remote', '--tags', 'origin', `refs/tags/${tag}`]).trim();
if (existingRemote) {
  console.error(`Tag ${tag} existiert bereits auf GitHub! Bitte zuerst Version in package.json erhöhen, damit alte Versionen erhalten bleiben.`);
  process.exit(1);
}

// 3. Create annotated version tag and push main + tag
console.log(`Erstelle neuen Versions-Tag ${tag} für StreamPulse Studio ${version}...`);
git(['tag', '-a', tag, '-m', `StreamPulse Studio ${tag}`], { inherit: true });
git(['push', 'origin', 'main'], { inherit: true });
git(['push', 'origin', tag], { inherit: true });
console.log(`Fertig! Tag ${tag} gepusht — GitHub erstellt jetzt das Release und setzt Latest automatisch auf ${tag}.`);
