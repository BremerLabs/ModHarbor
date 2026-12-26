'use strict';
const fs = require('node:fs/promises');
const { createReadStream, constants } = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { safeFile, validId } = require('./files');
const { LIMITS, safeArchivePath, downloadToFile } = require('./safety');
const { bindingFor } = require('./games');

const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
const manifestHash = manifest => sha256(JSON.stringify(manifest));
const instruction = 'Bei Nexus mit deinem eigenen Konto anmelden. MANUAL DOWNLOAD wählen, danach bei einem kostenlosen Konto SLOW DOWNLOAD. ModHarbor übernimmt die Datei; kein API-Schlüssel und kein Verschieben von Dateien nötig.';
function cleanMessage(error) {
  return String(error?.message || error).replace(/https?:\/\/\S+/gi, '[Downloadadresse]').replace(/([?&](?:key|token|apikey|api_key)=)[^&\s]+/gi, '$1[entfernt]').slice(0, 1200);
}
function sameInstalled(profile, entry) {
  const mod = profile.mods.find(m => m.id === entry.spec.id);
  return !!mod && JSON.stringify(mod.dataLayout||null)===JSON.stringify(entry.spec.dataLayout||null) && (mod.assetPriority??0)===(entry.spec.assetPriority??0) && String(mod.versionId) === String(entry.version.id) && Object.entries(entry.spec.hashes || {}).every(([alg, expected]) => mod.hashes?.[alg]?.toLowerCase() === expected.toLowerCase());
}
function nexusHost(host) { return /(?:^|\.)nexusmods\.com$/i.test(host) || /(?:^|\.)nexus-cdn\.com$/i.test(host); }
async function hashFile(file) {
  const hash = crypto.createHash('sha256');
  for await (const part of createReadStream(file)) hash.update(part);
  return hash.digest('hex');
}
function alternativeFor(gameId, projectId) {
  // Provenance chain: Nexus27 -> author's GitHub -> this Thunderstore package.
  // It is an alternative listing, never an identity/version/hash substitution.
  if (gameId === 'supermarket' && projectId === '27') return { name: 'StockPlus beim Autor auf Thunderstore', url: 'https://thunderstore.io/c/supermarket-together/p/RB007/StockPlus/', note: 'Ohne Nexus-Anmeldung verfügbar. Der Herausgeber muss diese Quelle im eigenen Profil auswählen und neu teilen. Versionen können abweichen.' };
  return null;
}

class NexusDownloads {
  constructor({ dataDir, profiles, catalog, readPublication, downloadsDir, onProgress = () => {}, maxCacheBytes = 4 * 1024 ** 3 }) {
    Object.assign(this, { dataDir, profiles, catalog, readPublication, downloadsDir, onProgress, maxCacheBytes });
    this.directory = path.join(dataDir, 'nexus-cache');
    this.queues = new Map();
  }

  forget(profileId) { this.queues.delete(profileId); }
  retry(profileId) { if (profileId) this.forget(profileId); else this.queues.clear(); }
  async recover() {
    await fs.mkdir(this.directory, { recursive: true, mode: 0o700 });
    await safeFile(this.directory, 'check', true);
    const names = await fs.readdir(this.directory);
    if (names.length > 2000) throw new Error('Die lokale Nexus-Downloadablage enthält zu viele Dateien.');
    for (const name of names) if (/^[a-f0-9-]{36}\.part$/.test(name)) await fs.rm(await safeFile(this.directory, name));
  }
  matches(queue, profile, manifest) {
    return queue && profile.subscription && !profile.subscription.friendRemoved && queue.gameId === profile.gameId
      && queue.file === profile.subscription.file && queue.publisherKey === profile.subscription.publisherKey
      && queue.manifestHash === manifestHash(manifest);
  }
  waiting(profile, manifest) {
    const queue = this.queues.get(profile.id);
    if (!this.matches(queue, profile, manifest)) { this.forget(profile.id); return false; }
    return queue.status === 'blocked' || queue.requests.some(r => ['waiting', 'unsupported'].includes(r.status));
  }
  message(profileId) {
    const queue = this.queues.get(profileId);
    if (!queue) return '';
    if (queue.status === 'blocked') return queue.message || 'Nexus-Einrichtung angehalten. Ursache prüfen und erneut versuchen.';
    if (['ready', 'installing'].includes(queue.status)) return 'Alle Nexus-Dateien empfangen. Das Spiel beenden und das Profil synchronisieren, um die Einrichtung abzuschließen.';
    const remaining = queue.requests.filter(r => r.status === 'waiting').length;
    return `Nexus: ${remaining} Download${remaining === 1 ? '' : 's'} auf der Webseite bestätigen. Bereits installierte Mods bleiben erhalten.`;
  }
  list(profiles) {
    const allowed = new Set(profiles.filter(p => p.subscription && !p.subscription.friendRemoved && !p.syncStagingFor).map(p => p.id));
    for (const id of this.queues.keys()) if (!allowed.has(id)) this.forget(id);
    return [...this.queues.values()].map(q => ({ profileId: q.profileId, revision: q.revision, status: q.status,
      message: this.message(q.profileId), instruction, remaining: q.requests.filter(r => r.status === 'waiting').length,
      total: q.requests.length, items: q.requests.map(r => ({ requestId: r.requestId, name: r.spec.name, version: r.spec.version,
        fileName: r.version.fileName, status: r.status, reason: r.reason || '', alternative: alternativeFor(q.gameId, String(r.item.id)) })) }));
  }

  async cacheFile(entry) {
    const hash = entry.spec.hashes?.sha256?.toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(hash || '')) return null;
    const extension = path.extname(entry.version.fileName||'').toLowerCase();
    const file = await safeFile(this.directory, hash + extension, true);
    const stat = await fs.lstat(file).catch(e => { if (e.code === 'ENOENT') return null; throw e; });
    if (!stat) return null;
    if (!stat.isFile() || stat.isSymbolicLink() || !stat.size || stat.size > LIMITS.download) throw new Error('Die lokale Nexus-Downloadablage ist ungültig.');
    if (await hashFile(file) !== hash) {
      await fs.rm(file);
      return null; // Re-download from the original source; never use modified bytes.
    }
    return file;
  }

  async existingFile(entry) {
    if (!this.downloadsDir || !/^[a-f0-9]{64}$/i.test(entry.spec.hashes?.sha256 || '')) return null;
    try {
      const filename = safeArchivePath(entry.version.fileName);
      if (filename.includes('/')) return null;
      const file = await safeFile(this.downloadsDir, filename, true);
      const stat = await fs.lstat(file);
      if (!stat.isFile() || stat.isSymbolicLink() || !stat.size || stat.size > LIMITS.download) return null;
      return (await hashFile(file)).toLowerCase() === entry.spec.hashes.sha256.toLowerCase() ? file : null;
    } catch {
      // Optional convenience lookup must not block the real website workflow
      // when Windows redirects/protects Downloads. Never follow its symlinks.
      return null;
    }
  }

  async prepare(profile, manifest, ordered) {
    const missing = ordered.filter(e => e.item.source === 'nexus' && !sameInstalled(profile, e));
    if (!missing.length) { this.forget(profile.id); return { ready: true, downloads: new Map() }; }
    const previous = this.queues.get(profile.id), requests = [], downloads = new Map();
    const same = this.matches(previous, profile, manifest);
    for (const entry of missing) {
      const old = same && previous.requests.find(r => r.spec.id === entry.spec.id && String(r.version.id) === String(entry.version.id));
      const request = { ...entry, requestId: old?.requestId || crypto.randomUUID(), status: 'waiting', reason: '' };
      let filename;
      try { filename = safeArchivePath(entry.version.fileName); if (filename.includes('/')) filename = ''; } catch { filename = ''; }
      const oversized = Number(entry.version.fileSize) > LIMITS.download;
      const supported = filename && !oversized && entry.version.supported !== false && (/\.(zip|jar)$/i.test(filename)||profile.gameId==='steam-613100'&&/\.rar$/i.test(filename))
        && (!/\.jar$/i.test(filename) || profile.gameId === 'minecraft');
      if (!supported) {
        request.status = 'unsupported'; request.reason = oversized ? 'Diese Datei überschreitet die aktuelle Downloadgrenze von 256 MiB. Der Launcher kann sie noch nicht automatisch einrichten.' : 'Dieses Dateiformat kann ModHarbor noch nicht automatisch einrichten. Der Herausgeber muss eine unterstützte ZIP-/JAR-Datei verwenden.';
      } else {
        const cached = await this.cacheFile(entry) || await this.existingFile(entry);
        if (cached) { request.status = 'downloaded'; downloads.set(entry.spec.id, { filePath: cached }); }
        else {
          try {
            const version = await this.catalog.resolveDownload({ item: entry.item, version: entry.version });
            if (!version.downloadUrl || version.requiresWebsite) throw Object.assign(new Error('Website-Bestätigung erforderlich.'),{website:true});
            request.status = 'automatic'; downloads.set(entry.spec.id, { version });
          } catch(error) {
            if(!error.website)throw error;
            if (!/^[a-f0-9]{64}$/i.test(entry.spec.hashes?.sha256 || '')) {
              request.status = 'unsupported'; request.reason = 'Die veröffentlichte SHA256-Prüfsumme fehlt. Der Herausgeber muss diese Mod erneut über ModHarbor einrichten und das Profil neu teilen.';
            }
          }
        }
      }
      requests.push(request);
    }
    const ready = requests.every(r => ['automatic', 'downloaded'].includes(r.status));
    const queue = { profileId: profile.id, gameId: profile.gameId, file: profile.subscription.file,
      publisherKey: profile.subscription.publisherKey, revision: manifest.revision, manifestHash: manifestHash(manifest),
      requests, status: ready ? 'installing' : requests.some(r => r.status === 'unsupported') ? 'blocked' : 'waiting' };
    if (queue.status === 'blocked') queue.message = requests.find(r => r.status === 'unsupported').reason;
    this.queues.set(profile.id, queue);
    return { ready, downloads };
  }

  fail(profileId, error) {
    const queue = this.queues.get(profileId);
    if (queue) { queue.status = 'blocked'; queue.message = 'Einrichtung angehalten: ' + cleanMessage(error); }
  }

  async request(profileId, requestId) {
    validId(profileId);
    const profile = await this.profiles.get(profileId), queue = this.queues.get(profileId);
    const manifest = await this.readPublication(profile);
    if (!this.matches(queue, profile, manifest)) {
      this.forget(profileId);
      throw new Error('Das geteilte Profil oder die Freigabe wurde geändert. Bitte im Launcher erneut synchronisieren.');
    }
    const entry = requestId ? queue.requests.find(r => r.requestId === requestId) : queue.requests.find(r => r.status === 'waiting');
    if (!entry || entry.status !== 'waiting') throw new Error('Dieser Nexus-Download wird aktuell nicht benötigt. Bitte die aktuelle Warteliste verwenden.');
    const domain = bindingFor(profile.gameId, 'nexus');
    if (!/^[a-z0-9-]+$/.test(domain || '') || !/^\d{1,12}$/.test(String(entry.item.id)) || !/^\d{1,12}$/.test(String(entry.version.id))) throw new Error('Ungültige Nexus-Dateikennung.');
    return { profile, ...entry, pageUrl: `https://www.nexusmods.com/${domain}/mods/${entry.item.id}?tab=files&file_id=${entry.version.id}` };
  }

  async authorize({ profileId, requestId, filename, pageUrl, chain }) {
    const entry = await this.request(profileId, requestId);
    const name = safeArchivePath(filename);
    if (name.includes('/') || name !== entry.version.fileName) throw new Error(`Falsche Nexus-Datei. Bitte genau „${entry.version.fileName}“ herunterladen.`);
    let page;
    try { page = new URL(pageUrl); } catch { throw new Error('Die Nexus-Dateiseite konnte nicht geprüft werden.'); }
    const domain = bindingFor(entry.profile.gameId, 'nexus');
    if (page.protocol !== 'https:' || !['www.nexusmods.com', 'nexusmods.com', 'next.nexusmods.com'].includes(page.hostname)
      || !new RegExp(`^/(?:games/)?${domain}/mods/${entry.item.id}/?$`).test(page.pathname)) throw new Error('Bitte den Download auf der im Launcher geöffneten Nexus-Modseite starten.');
    if (!Array.isArray(chain) || !chain.length || !chain.every(value => { try { const u = new URL(value); return u.protocol === 'https:' && !u.username && !u.password && (!u.port || u.port === '443') && nexusHost(u.hostname); } catch { return false; } })) throw new Error('Der Download stammt nicht aus einer bestätigten Nexus-Downloadquelle.');
    return { profileId, requestId };
  }

  async reserveSpace(bytes) {
    await fs.mkdir(this.directory, { recursive: true, mode: 0o700 });
    await safeFile(this.directory, 'check', true);
    const names = await fs.readdir(this.directory);
    if (names.length > 2000) throw new Error('Die lokale Nexus-Downloadablage enthält zu viele Dateien.');
    const protectedHashes = new Set([...this.queues.values()].flatMap(q => q.requests.map(r => r.spec.hashes?.sha256?.toLowerCase())));
    const files = [];
    for (const name of names) if (/^[a-f0-9]{64}\.(zip|jar|rar)$/.test(name)) {
      const file = await safeFile(this.directory, name);
      const stat = await fs.lstat(file);
      if (!stat.isFile()) throw new Error('Ungültige Datei in der Nexus-Downloadablage.');
      files.push({ name, file, bytes: stat.size, mtime: stat.mtimeMs });
    }
    let total = files.reduce((n, f) => n + f.bytes, 0);
    for (const file of files.sort((a, b) => a.mtime - b.mtime)) {
      if (total + bytes <= this.maxCacheBytes) break;
      if (protectedHashes.has(file.name.slice(0, 64))) continue;
      await fs.rm(file.file); total -= file.bytes;
    }
    if (total + bytes > this.maxCacheBytes) throw new Error('Die lokale Nexus-Downloadablage ist voll. Bitte zunächst andere wartende Modpacks fertig einrichten.');
  }

  async store({ profileId, requestId, filePath }) {
    const entry = await this.request(profileId, requestId);
    const expected = entry.spec.hashes?.sha256?.toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(expected || '')) throw new Error('Die veröffentlichte SHA256-Prüfsumme fehlt.');
    const stat = await fs.lstat(filePath);
    if (!stat.isFile() || stat.isSymbolicLink() || !stat.size || stat.size > LIMITS.download) throw new Error('Die heruntergeladene Nexus-Datei ist ungültig oder zu groß.');
    const previous = await this.cacheFile(entry);
    if (!previous) {
      await this.reserveSpace(stat.size);
      const temporary = await safeFile(this.directory, crypto.randomUUID() + '.part', true);
      try {
        await fs.copyFile(filePath, temporary, constants.COPYFILE_EXCL);
        if (await hashFile(temporary) !== expected) throw new Error('Die Datei stimmt nicht mit der Prüfsumme des geteilten Modpacks überein. Bitte die angezeigte Dateiversion herunterladen.');
        // The friend may have revoked/replaced the publication during transfer.
        await this.request(profileId, requestId);
        const destination = await safeFile(this.directory, expected + path.extname(entry.version.fileName).toLowerCase(), true);
        await fs.rename(temporary, destination);
      } finally { await fs.rm(temporary, { force: true }); }
    }
    await this.request(profileId, requestId);
    const queue = this.queues.get(profileId);
    queue.requests.find(r => r.requestId === requestId).status = 'downloaded';
    if (!queue.requests.some(r => ['waiting', 'unsupported'].includes(r.status))) queue.status = 'ready';
    this.onProgress({ phase: 'download', profileId, message: `${entry.spec.name}: passende Datei empfangen. Prüfung und Einrichtung folgen, sobald alle Downloads vorhanden sind.` });
    return { profileId, requestId };
  }

  async receive(args) { await this.authorize(args); return this.store(args); }

  async receiveAuthorizedLink({ profileId, requestId, url, fetch, lookup }) {
    const entry = await this.request(profileId, requestId);
    require('./source-policy').nexusUrl(url);
    await fs.mkdir(this.directory, { recursive: true, mode: 0o700 });
    const temporary = await safeFile(this.directory, crypto.randomUUID() + '.part', true);
    try {
      await downloadToFile(url, temporary, { fetch, lookup, checkUrl:require('./source-policy').nexusUrl, onProgress: p => this.onProgress({ phase: 'download', profileId, message: `${entry.spec.name} wird heruntergeladen …`, percent: p.percent }) });
      return await this.store({ profileId, requestId, filePath: temporary });
    } finally { await fs.rm(temporary, { force: true }); }
  }
}
module.exports = { NexusDownloads, sameInstalled, manifestHash, instruction, alternativeFor };
