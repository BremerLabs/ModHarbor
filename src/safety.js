'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const dns = require('node:dns/promises');
const https = require('node:https');
const net = require('node:net');
const crypto = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const { Transform, Readable } = require('node:stream');
const { createReadStream, createWriteStream, constants: fsConstants } = require('node:fs');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);
const LIMITS = Object.freeze({ download: 256 * 1024 * 1024, expanded: 512 * 1024 * 1024,
  entry: 128 * 1024 * 1024, entries: 10000, ratio: 200, timeout: 120000 });

function isPublicAddress(address) {
  let a = String(address).toLowerCase().replace(/^\[|\]$/g, '');
  if (a.startsWith('::ffff:')) {
    const rest = a.slice(7);
    if (net.isIP(rest) === 4) return isPublicAddress(rest);
    const parts = rest.split(':');
    if (parts.length === 2 && parts.every(x => /^[0-9a-f]{1,4}$/.test(x))) {
      const n = (parseInt(parts[0], 16) * 65536) + parseInt(parts[1], 16);
      return isPublicAddress([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.'));
    }
    return false;
  }
  if (net.isIP(a) === 4) {
    const [x, y, z] = a.split('.').map(Number);
    return !(x === 0 || x === 10 || x === 127 || x >= 224 || (x === 100 && y >= 64 && y <= 127)
      || (x === 169 && y === 254) || (x === 172 && y >= 16 && y <= 31)
      || (x === 192 && (y === 168 || y === 0 || (y === 88 && z === 99)))
      || (x === 198 && (y === 18 || y === 19 || (y === 51 && z === 100)))
      || (x === 203 && y === 0 && z === 113));
  }
  if (net.isIP(a) === 6) {
    // Only global unicast 2000::/3. Excludes loopback, link-local, ULA, multicast,
    // translation/tunnel ranges and documentation networks.
    if (!/^[23][0-9a-f]{0,3}:/.test(a)) return false;
    if (/^2001:(?:0:|db8:|10:|20:)/.test(a) || a.startsWith('2002:')) return false;
    return true;
  }
  return false;
}

async function validateRemoteUrl(value, { lookup = dns.lookup } = {}) {
  let url;
  try { url = new URL(value); } catch { throw new Error('Ungültige Downloadadresse.'); }
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) {
    throw new Error('Downloads benötigen eine öffentliche HTTPS-Adresse ohne Zugangsdaten.');
  }
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (host === 'localhost' || /\.(?:localhost|local|internal|home|lan)$/.test(host)) {
    throw new Error('Lokale Netzwerkadressen sind für Mod-Downloads gesperrt.');
  }
  let addresses;
  if (net.isIP(host)) addresses = [{ address: host, family: net.isIP(host) }];
  else {
    if (!host.includes('.')) throw new Error('Die Downloadadresse ist nicht öffentlich.');
    let timer;
    try { addresses = await Promise.race([lookup(host, { all: true, verbatim: true }),
      new Promise((_resolve, reject) => { timer = setTimeout(() => reject(new Error('DNS timeout')), 10000); })]); }
    catch { throw new Error('Der Downloadserver konnte nicht aufgelöst werden.'); }
    finally { clearTimeout(timer); }
  }
  if (!addresses.length || addresses.some(x => !isPublicAddress(x.address))) {
    throw new Error('Private oder reservierte Netzwerkadressen sind für Mod-Downloads gesperrt.');
  }
  return { url, addresses };
}

async function requestStream(value, { lookup, timeout = LIMITS.timeout, redirects = 5, checkUrl } = {}) {
  const started = Date.now();
  let current = value;
  for (let i = 0; i <= redirects; i++) {
    checkUrl?.(current);
    const { url, addresses } = await validateRemoteUrl(current, { lookup });
    const remaining = timeout - (Date.now() - started);
    if (remaining <= 0) throw new Error('Zeitüberschreitung beim Download.');
    const response = await new Promise((resolve, reject) => {
      const req = https.request(url, {
        method: 'GET', headers: { 'User-Agent': 'ModHarbor/'+require('../package.json').version+' (https://github.com/BremerLabs/ModHarbor)',
          Accept: 'application/octet-stream', 'Accept-Encoding': 'identity' },
        // Pin the verified DNS result for this request to prevent DNS rebinding.
        lookup: (_hostname, options, callback) => {
          if (options?.all) callback(null, addresses);
          else callback(null, addresses[0].address, addresses[0].family);
        }
      }, resolve);
      req.setTimeout(remaining, () => req.destroy(new Error('Zeitüberschreitung beim Download.')));
      req.on('error', reject);
      req.end();
    });
    if ([301, 302, 303, 307, 308].includes(response.statusCode)) {
      response.resume();
      if (!response.headers.location) throw new Error('Downloadserver lieferte eine ungültige Weiterleitung.');
      current = new URL(response.headers.location, url).href;
      continue;
    }
    if (response.statusCode !== 200) {
      response.resume();
      throw new Error(`Download fehlgeschlagen (HTTP ${response.statusCode}).`);
    }
    return { body: response, size: Number(response.headers['content-length']) || null, finalUrl: url.href };
  }
  throw new Error('Zu viele Weiterleitungen beim Download.');
}

async function downloadToFile(value, destination, { maxBytes = LIMITS.download,
  onProgress = () => {}, lookup, fetch: injectedFetch, timeout = LIMITS.timeout, checkUrl } = {}) {
  checkUrl?.(value);
  await validateRemoteUrl(value, { lookup });
  let result;
  if (injectedFetch) {
    // Test transport only; production uses the DNS-pinned native request above.
    const response = await injectedFetch(value, { redirect: 'error', signal: AbortSignal.timeout(timeout) });
    if (!response.ok) throw new Error(`Download fehlgeschlagen (HTTP ${response.status}).`);
    result = { body: response.body, size: Number(response.headers?.get('content-length')) || null,
      finalUrl: response.url || value };
    checkUrl?.(result.finalUrl);
    await validateRemoteUrl(result.finalUrl, { lookup });
  } else result = await requestStream(value, { lookup, timeout, checkUrl });
  if (result.size && result.size > maxBytes) {
    result.body?.destroy?.(); result.body?.cancel?.().catch?.(() => {});
    throw new Error('Die Datei überschreitet die Downloadgrößenbegrenzung.');
  }
  const hashes = Object.fromEntries(['sha256', 'sha512', 'sha1', 'md5'].map(x => [x, crypto.createHash(x)]));
  let bytes = 0;
  const meter = new Transform({ transform(chunk, _encoding, cb) {
    bytes += chunk.length;
    if (bytes > maxBytes) return cb(new Error('Die Datei überschreitet die Downloadgrößenbegrenzung.'));
    Object.values(hashes).forEach(h => h.update(chunk));
    onProgress({ bytes, total: result.size, percent: result.size ? Math.min(99, Math.floor(bytes / result.size * 100)) : undefined });
    cb(null, chunk);
  }});
  const timer = setTimeout(() => meter.destroy(new Error('Zeitüberschreitung beim Download.')), timeout);
  try {
    await fs.mkdir(path.dirname(destination), { recursive: true });
    const stream = result.body?.getReader ? Readable.fromWeb(result.body) : result.body;
    await pipeline(stream, meter, createWriteStream(destination, { flags: 'wx', mode: 0o600 }));
    if (!bytes) throw new Error('Der Download ist leer.');
    return { bytes, finalUrl: result.finalUrl,
      hashes: Object.fromEntries(Object.entries(hashes).map(([key, h]) => [key, h.digest('hex')])) };
  } catch (error) { await fs.rm(destination, { force: true }); throw error; }
  finally { clearTimeout(timer); }
}

function verifyHashes(actual, expected = {}) {
  const lengths = { sha256: 64, sha512: 128, sha1: 40, md5: 32 };
  let verified = false;
  for (const [key, value] of Object.entries(expected || {})) {
    const name = key.toLowerCase().replace(/-/g, '');
    if (!lengths[name]) continue;
    if (typeof value !== 'string' || !new RegExp(`^[a-f0-9]{${lengths[name]}}$`, 'i').test(value)) {
      throw new Error('Die Quelle liefert eine ungültige Prüfsumme.');
    }
    if (actual[name]?.toLowerCase() !== value.toLowerCase()) throw new Error('Prüfsumme stimmt nicht überein. Installation angehalten.');
    verified = true;
  }
  return verified;
}

function safeArchivePath(name) {
  if (typeof name !== 'string' || !name || name.length > 240 || /[\x00-\x1f]/.test(name)) {
    throw new Error('Das Archiv enthält einen ungültigen Dateinamen.');
  }
  const normalized = name.replace(/\\/g, '/');
  const parts = normalized.split('/');
  if (/^(?:\/|[a-z]:)/i.test(normalized) || parts.some(part => part === '..' || part === '.'
    || /[:<>"|?*]/.test(part) || /[. ]$/.test(part)
    || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))) {
    throw new Error('Das Archiv enthält einen unsicheren Dateipfad.');
  }
  return parts.filter(Boolean).join('/');
}

async function ensureNoSymlinks(base, relative, { allowMissing = true } = {}) {
  const safe = safeArchivePath(relative);
  let current = path.resolve(base);
  const rootStat = await fs.lstat(current).catch(e => e.code === 'ENOENT' ? null : Promise.reject(e));
  if (rootStat?.isSymbolicLink()) throw new Error('Symbolische Verknüpfungen sind im Profil nicht erlaubt.');
  for (const part of safe.split('/')) {
    current = path.join(current, part);
    try {
      const stat = await fs.lstat(current);
      if (stat.isSymbolicLink()) throw new Error('Symbolische Verknüpfungen sind im Profil nicht erlaubt.');
    } catch (error) { if (error.code === 'ENOENT' && allowMissing) continue; throw error; }
  }
  return current;
}

function sha256(buffer) { return crypto.createHash('sha256').update(buffer).digest('hex'); }

async function fileHashes(file, maxBytes = LIMITS.download) {
  const hashes = Object.fromEntries(['sha256', 'sha512', 'sha1', 'md5'].map(name => [name, crypto.createHash(name)]));
  let bytes = 0;
  for await (const chunk of createReadStream(file, { flags: fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW || 0) })) {
    bytes += chunk.length;
    if (bytes > maxBytes) throw new Error('Die Datei überschreitet die Downloadgrößenbegrenzung.');
    for (const hash of Object.values(hashes)) hash.update(chunk);
  }
  if (!bytes) throw new Error('Die Datei ist leer.');
  return { bytes, hashes: Object.fromEntries(Object.entries(hashes).map(([name, hash]) => [name, hash.digest('hex')])) };
}

async function scanWithDefender(target, { platform = process.platform, execute = execFileAsync,
  environment = process.env, exists = async p => fs.access(p).then(() => true, () => false) } = {}) {
  if (platform !== 'win32') return { status: 'unavailable', engine: 'Microsoft Defender',
    message: 'Microsoft Defender ist in dieser Umgebung nicht verfügbar.' };
  const programData = environment.ProgramData || 'C:\\ProgramData';
  const candidates = [];
  const platformDir = path.win32.join(programData, 'Microsoft', 'Windows Defender', 'Platform');
  try {
    const directories = await fs.readdir(platformDir);
    directories.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    for (const directory of directories) if (/^[\d.\-]+$/.test(directory)) candidates.push(path.win32.join(platformDir, directory, 'MpCmdRun.exe'));
  } catch { /* fall back to the installed Windows Defender directory */ }
  candidates.push(path.win32.join(environment.ProgramFiles || 'C:\\Program Files', 'Windows Defender', 'MpCmdRun.exe'));
  const executable = await (async () => { for (const file of candidates) if (await exists(file)) return file; return null; })();
  if (!executable) return { status: 'unavailable', engine: 'Microsoft Defender', message: 'Microsoft Defender wurde nicht gefunden.' };
  // -DisableRemediation: retain the staged file for controlled handling. Exit 2
  // means a threat was found OR scan errors: always block, never call this clean.
  try {
    const result = await execute(executable, ['-Scan', '-ScanType', '3', '-File', target, '-DisableRemediation'],
      { windowsHide: true, timeout: 180000, maxBuffer: 1024 * 1024, shell: false });
    const output = `${result.stdout || ''}\n${result.stderr || ''}`;
    if (/0x[89a-f][0-9a-f]{7}|failed|failure|fehler|not supported|not running|deaktiviert/i.test(output)) {
      return { status: 'error', engine: 'Microsoft Defender', message: 'Die Virenprüfung wurde nicht erfolgreich abgeschlossen.' };
    }
    return { status: 'no-threat-detected', engine: 'Microsoft Defender', checkedAt: new Date().toISOString(),
      message: 'Keine Bedrohung erkannt. Dies ist keine Sicherheitsgarantie.' };
  } catch (error) {
    return { status: Number(error.code) === 2 ? 'blocked' : 'error', engine: 'Microsoft Defender',
      message: Number(error.code) === 2 ? 'Bedrohung oder Scanfehler gemeldet. Installation angehalten.' : 'Virenprüfung fehlgeschlagen oder nicht verfügbar.' };
  }
}

module.exports = { LIMITS, isPublicAddress, validateRemoteUrl, downloadToFile, requestStream,
  verifyHashes, safeArchivePath, ensureNoSymlinks, sha256, fileHashes, scanWithDefender };
