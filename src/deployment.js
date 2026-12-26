'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { createReadStream } = require('node:fs');
const { atomicJSON, atomicBytes, readJSON, safeFile, validId, relativeFile } = require('./files');
const { safeArchivePath, sha256, ensureNoSymlinks } = require('./safety');
const {isGameId,assertInstallable}=require('./games');
const CONFIG = /\.(?:cfg|ini|toml|json|json5|jsonc|snbt|properties|txt|yaml|yml)$/i;
const CONFIG_LIMIT = 1024 * 1024;
const CONFIG_TOTAL = 2 * 1024 * 1024;
function fileStamp(stat) {
  return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':');
}
async function fileHash(file) {
  const hash = crypto.createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}
async function atomicNewFile(source, destination, expectedHash) {
  // Stream large BA2 archives through the filesystem instead of holding them
  // twice in Electron's memory. Publish only after content verification.
  const temporary = `${destination}.${crypto.randomUUID()}.tmp`;
  try {
    await fs.mkdir(path.dirname(destination), { recursive: true });
    await fs.copyFile(source, temporary, fs.constants.COPYFILE_EXCL);
    if (await fileHash(temporary) !== expectedHash) throw new Error('Die kopierte Moddatei stimmt nicht mehr mit der geprüften Quelle überein.');
    const handle = await fs.open(temporary, 'r+');
    try { await handle.sync(); } finally { await handle.close(); }
    // Both names are in the same folder. A hard link publishes verified bytes
    // without replacing a file that appeared after the collision check.
    try { await fs.link(temporary, destination); }
    catch (error) {
      if (!['EPERM','ENOTSUP','ENOSYS','EOPNOTSUPP','EINVAL'].includes(error.code)) throw error;
      // Some removable drives cannot create hard links. Never overwrite.
      await fs.copyFile(temporary, destination, fs.constants.COPYFILE_EXCL);
    }
  } finally {
    await fs.rm(temporary, { force: true }).catch(() => {});
  }
}
async function walk(root, prefix = '', result = [], checkedParent = false) {
  const folder = prefix ? checkedParent ? path.join(root, ...prefix.split('/')) : await safeFile(root, prefix) : root;
  const stat = await fs.lstat(folder);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Verknüpfte Dateien können nicht bereitgestellt werden.');
  for (const entry of await fs.readdir(folder, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) throw new Error('Verknüpfte Dateien können nicht bereitgestellt werden.');
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    safeArchivePath(relative);
    if (entry.isDirectory()) {
      if (relative.split('/').length > 15) throw new Error('Das Profil enthält zu tief verschachtelte Ordner.');
      await walk(root, relative, result, true);
    } else {
      if (!entry.isFile()) throw new Error('Besondere Dateien können nicht bereitgestellt werden.');
      result.push(relative);
      if (result.length > 10000) throw new Error('Das Profil enthält zu viele Dateien.');
    }
  }
  return result;
}

// Reuse checks are read-only. Cache checked parent directories for this single
// pass, while checking every file itself and rechecking paths before writes.
async function checkedExistingFile(root, relative, directories) {
  relativeFile(relative);
  const parts = relative.split('/');
  let current = root;
  for (const part of parts.slice(0, -1)) {
    if (!directories.has(current)) directories.set(current, fs.lstat(current));
    const parent = await directories.get(current);
    if (!parent.isDirectory() || parent.isSymbolicLink()) throw new Error('Verknüpfte Ordner sind nicht erlaubt.');
    current = path.join(current, part);
  }
  if (!directories.has(current)) directories.set(current, fs.lstat(current));
  const parent = await directories.get(current);
  if (!parent.isDirectory() || parent.isSymbolicLink()) throw new Error('Verknüpfte Ordner sind nicht erlaubt.');
  const file = path.join(current, parts.at(-1));
  const stat = await fs.lstat(file, { bigint: true }).catch(error => error.code === 'ENOENT' ? null : Promise.reject(error));
  if (stat?.isSymbolicLink()) throw new Error('Verknüpfte Dateien sind nicht erlaubt.');
  return { file, stat };
}
function isConfig(gameId, relative) {
  return CONFIG.test(relative) && (gameId === 'minecraft' ? /^config\//i.test(relative) : /^BepInEx\/config\//i.test(relative));
}
async function configInventory(folder, gameId) {
  if(gameId==='satisfactory')return {paths:[],complete:true};
  const prefix = gameId === 'minecraft' ? 'config' : 'BepInEx/config';
  const result = []; let complete = true;
  const visit = async (relative, depth) => {
    if (depth > 10 || result.length >= 300) { complete = false; return; }
    let directory;
    try { directory = await safeFile(folder, relative); }
    catch (e) { if (e.code === 'ENOENT') return; throw e; }
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) throw new Error('Verknüpfte Konfigurationsdateien werden nicht übernommen.');
      const file = `${relative}/${entry.name}`; safeArchivePath(file);
      if (entry.isDirectory()) await visit(file, depth + 1);
      else if (entry.isFile() && CONFIG.test(file)) {
        result.push(file);
        if (result.length >= 300) { complete = false; return; }
      }
    }
  };
  await visit(prefix, 0);
  return { paths: result, complete };
}
function preserveExternalConfig(state, relative) {
  if (!isConfig(state.gameId, relative)) return;
  state.configBaseline ||= [];
  if (!state.configBaseline.includes(relative)) state.configBaseline.push(relative);
}
function validateState(raw, gameId) {
  if (!raw) return null;
  if (raw.schema !== 2 || raw.gameId !== gameId || typeof raw.folder !== 'string' || !path.isAbsolute(raw.folder)
    || !Array.isArray(raw.files) || raw.files.length > 10000) throw new Error('Die Bereitstellungsübersicht ist ungültig. Sicherungen vor Änderungen prüfen.');
  validId(raw.profileId);
  for (const entry of raw.files) {
    safeArchivePath(entry.path);
    if (!/^[a-f0-9]{64}$/.test(entry.hash || '') || (entry.hadOriginal && !/^[a-f0-9]{64}$/.test(entry.originalHash || ''))) throw new Error('Ungültige Prüfsumme in der Bereitstellungsübersicht.');
  }
  return raw;
}
class Deployment {
  constructor({ dataDir, profiles, onProgress = () => {} }) { this.dataDir = dataDir; this.profiles = profiles; this.onProgress = onProgress; }
  progress(profile, message) { this.onProgress({ phase: 'deploy', profileId: profile.id, message }); }
  async reuse(profile, game, files, current) {
    // A committed deployment without original-file collisions can be reused.
    // Configs are captured first, so game-side edits still reach the profile.
    if (!current || current.profileId !== profile.id || current.files.length > files.length
      || current.files.some(entry => !entry.applied || entry.hadOriginal)) return false;
    const fileNames = new Set(files.map(file => file.toLowerCase()));
    const byPath = new Map(current.files.map(entry => [entry.path.toLowerCase(), entry]));
    if (byPath.size !== current.files.length || fileNames.size !== files.length
      || current.files.some(entry => !fileNames.has(entry.path.toLowerCase()))) return false;
    const additions = files.filter(file => !byPath.has(file.toLowerCase()));
    const root = this.profiles.root(profile.id);
    let cursor = 0, verified = 0, changed = false, stampsChanged = false;
    const tracked = current.files.map(entry => entry.path);
    const sourceDirectories = new Map(), targetDirectories = new Map();
    this.progress(profile, `Bereits bereitgestellte Dateien werden geprüft (0/${tracked.length}) …`);
    const verify = async () => {
      while (!changed && cursor < tracked.length) {
        const relative = tracked[cursor++], entry = byPath.get(relative.toLowerCase());
        if (!entry || entry.path !== relative) { changed = true; break; }
        const [sourceEntry, targetEntry] = await Promise.all([
          checkedExistingFile(root, relative, sourceDirectories),
          checkedExistingFile(game.folder, relative, targetDirectories)
        ]);
        const source = sourceEntry.file, target = targetEntry.file;
        const sourceStat = sourceEntry.stat, targetStat = targetEntry.stat;
        if (!sourceStat.isFile() || !targetStat?.isFile()) { changed = true; break; }
        const sourceStamp = fileStamp(sourceStat), targetStamp = fileStamp(targetStat);
        if (entry.sourceStamp !== sourceStamp && await fileHash(source) !== entry.hash) { changed = true; break; }
        if (entry.targetStamp !== targetStamp && await fileHash(target) !== entry.hash) { changed = true; break; }
        if (entry.sourceStamp !== sourceStamp || entry.targetStamp !== targetStamp) {
          entry.sourceStamp = sourceStamp; entry.targetStamp = targetStamp; stampsChanged = true;
        }
        if (++verified % 250 === 0) this.progress(profile, `Bereits bereitgestellte Dateien werden geprüft (${verified}/${tracked.length}) …`);
      }
    };
    await Promise.all(Array.from({ length: Math.min(8, tracked.length) }, verify));
    if (changed) return false;
    for (const relative of additions) {
      const destination = await safeFile(game.folder, relative, true);
      if (await fs.lstat(destination).catch(error => error.code === 'ENOENT' ? null : Promise.reject(error))) return false;
    }
    const { stateFile } = this.paths(game);
    if (stampsChanged && !additions.length) await atomicJSON(stateFile, current);
    try {
      for (const [index, relative] of additions.entries()) {
        this.progress(profile, `Neue Moddateien werden bereitgestellt (${index + 1}/${additions.length}) …`);
        const source = await safeFile(root, relative);
        const destination = await safeFile(game.folder, relative, true);
        const sourceBefore = await fs.lstat(source, { bigint: true });
        if (!sourceBefore.isFile()) throw new Error('Eine neue Profildatei ist keine normale Datei.');
        const hash = await fileHash(source);
        const entry = { path: relative, hadOriginal: false, originalHash: null, hash, applied: false };
        current.files.push(entry); await atomicJSON(stateFile, current);
        await atomicNewFile(source, destination, hash);
        entry.applied = true;
        const sourceAfter = await fs.lstat(source, { bigint: true });
        if (fileStamp(sourceBefore) !== fileStamp(sourceAfter)) throw new Error('Eine Profildatei wurde während der Bereitstellung geändert.');
        entry.sourceStamp = fileStamp(sourceAfter);
        entry.targetStamp = fileStamp(await fs.lstat(destination, { bigint: true }));
        await atomicJSON(stateFile, current);
      }
    } catch (error) {
      // Only undo this batch. The previous deployment may still be in use.
      // An unpublished destination can belong to another application.
      const retained = [];
      try {
        for (const entry of current.files.slice(tracked.length)) {
          if (!entry.applied) {
            preserveExternalConfig(current, entry.path);
            continue;
          }
          const destination = await safeFile(game.folder, entry.path, true);
          const stat = await fs.lstat(destination).catch(e => e.code === 'ENOENT' ? null : Promise.reject(e));
          if (!stat) continue;
          if (!stat.isFile() || await fileHash(destination) !== entry.hash) {
            retained.push(entry);
            continue;
          }
          await fs.unlink(destination);
        }
        current.files.length = tracked.length;
        current.files.push(...retained);
        await atomicJSON(stateFile, current);
      } catch (recovery) {
        throw new Error(`${error.message} Wiederherstellung angehalten: ${recovery.message}`, { cause: error });
      }
      if (retained.length) throw new Error(`${error.message} ${retained.length} nachträglich geänderte Datei(en) bleiben erhalten.`, { cause: error });
      throw error;
    }
    this.progress(profile, additions.length?`${additions.length} neue Moddateien ergänzt; ${tracked.length} unveränderte Dateien beibehalten.`:`${tracked.length} unveränderte Dateien sind bereits bereitgestellt.`);
    return true;
  }
  paths(game) {
    if (!game || !isGameId(game.id)) throw new Error('Unbekanntes Spiel.');
    return { stateFile: path.join(this.dataDir, 'deployments', `${game.id}.json`), backup: path.join(this.dataDir, 'deployments', `${game.id}-backup`) };
  }
  async state(game) { const { stateFile } = this.paths(game); return validateState(await readJSON(stateFile, null), game.id); }
  async captureConfigs(game) {
    const state = await this.state(game);
    if (!state) return { captured: 0, skipped: [] };
    await this.profiles.get(state.profileId);
    const profileRoot = this.profiles.root(state.profileId);
    const inventory = await configInventory(state.folder, game.id);
    const baseline = new Set((state.configBaseline || []).map(p=>p.toLowerCase()));
    const { stateFile } = this.paths(game);
    let captured = 0, total = 0, stateChanged = false; const skipped = [];
    const deployedByPath = new Map(state.files.map(entry => [entry.path.toLowerCase(), entry]));
    for (const relative of inventory.paths) {
      const source = await safeFile(state.folder, relative), stat = await fs.stat(source);
      if (stat.size > CONFIG_LIMIT || total + stat.size > CONFIG_TOTAL) { skipped.push(relative); continue; }
      const data = await fs.readFile(source), contentHash = sha256(data);
      const deployed = deployedByPath.get(relative.toLowerCase());
      // Capture only actual game-side changes to this deployment. Unchanged
      // game files must not overwrite settings edited in the launcher meanwhile.
      if (deployed) {
        if (contentHash === deployed.hash || (!deployed.applied && contentHash !== deployed.hash)
          || (deployed.hadOriginal && contentHash === deployed.originalHash)) continue;
      } else if (!state.baselineComplete || baseline.has(relative.toLowerCase())) continue;
      let text;
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(data); } catch { skipped.push(relative); continue; }
      if (text.includes('\0')) { skipped.push(relative); continue; }
      if (/\.json$/i.test(relative)) { try { JSON.parse(text); } catch { skipped.push(relative); continue; } }
      total += data.length;
      const target = await safeFile(profileRoot, relative, true); let old = null;
      try { old = await fs.readFile(target); } catch (e) { if (e.code !== 'ENOENT') throw e; }
      if (!old || !old.equals(data)) {
        if (old) await atomicBytes(path.join(this.dataDir, 'config-backups', state.profileId, `${Date.now()}-${crypto.randomUUID()}-${path.basename(relative)}.bak`), old);
        await atomicBytes(target, data); captured++;
      }
      if (deployed && isConfig(game.id, deployed.path) && deployed.applied) {
        const nextHash = sha256(data);
        if (deployed.hash !== nextHash || !deployed.configCaptured) { deployed.hash = nextHash; deployed.configCaptured = true; stateChanged = true; }
      } else if (!deployed && state.baselineComplete && !baseline.has(relative.toLowerCase())) {
        const entry = { path: relative, hash: sha256(data), hadOriginal: false, originalHash: null, applied: true, generatedConfig: true, configCaptured: true };
        state.files.push(entry); deployedByPath.set(relative.toLowerCase(), entry); stateChanged = true;
      }
    }
    if (stateChanged) await atomicJSON(stateFile, state);
    return { captured, skipped };
  }
  async prepare(profile, game, confirm = async () => false) {
    assertInstallable(game?.id);
    if (profile.gameId !== game.id) throw new Error('Das Profil gehört zu einem anderen Spiel.');
    if (!game.folder) throw new Error('Bitte zuerst den Spiel- beziehungsweise Instanzordner auswählen.');
    const stat = await fs.lstat(game.folder);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Ungültiger Spielordner.');
    this.progress(profile, 'Profildateien werden für den Spielstart geprüft …');
    const { stateFile, backup } = this.paths(game);
    let old = await this.state(game);
    if (old && old.folder !== game.folder) throw new Error('Für dieses Spiel ist noch eine Bereitstellung in einem anderen Ordner aktiv. Zuerst im bisherigen Ordner zurücknehmen.');
    // Capture can create profile files. Inventory them before deciding between
    // reuse and replacement, or a fresh game config disappears for one launch.
    if (old?.profileId === profile.id) {
      await this.captureConfigs(game);
      old = await this.state(game);
    }
    const root = this.profiles.root(profile.id), files = await walk(root);
    if(game.id==='satisfactory'){
      const satisfactory=require('./satisfactory');
      await satisfactory.verify(profile,game);
      await satisfactory.checkFolder(game,old);
      await satisfactory.checkFiles(profile,root,files,fileHash);
    }
    if (await this.reuse(profile, game, files, old)) return { files: files.length, reused: true };
    // Confirmation precedes restore: cancellation leaves the active deployment intact.
    const existing = [];
    const oldByPath = new Map((old?.files || []).map(entry => [entry.path.toLowerCase(), entry]));
    for (const [index, relative] of files.entries()) {
      const destination = await safeFile(game.folder, relative, true);
      const oldEntry = oldByPath.get(relative.toLowerCase());
      const current = await fs.lstat(destination).catch(e => e.code === 'ENOENT' ? null : Promise.reject(e));
      if (current && !current.isFile()) throw new Error('Ein Installationspfad ist keine normale Datei.');
      // The active journal already records consent for these exact paths and
      // originals. Reusing that deployment (also after restart/profile change)
      // must not ask for the same backup again. New collisions still need consent.
      if (!oldEntry && current) existing.push(relative);
      if ((index + 1) % 250 === 0) this.progress(profile, `Spielordner wird auf Dateikonflikte geprüft (${index + 1}/${files.length}) …`);
    }
    if(game.id==='satisfactory'&&existing.length)throw Error('Eine andere Installation hat den Satisfactory-Modordner verändert.');
    if (existing.length && !await confirm(existing)) throw new Error('Bereitstellung abgebrochen. Bestehende Dateien wurden nicht überschrieben.');
    if (old) {
      this.progress(profile, 'Geänderte Profildateien werden sicher neu bereitgestellt …');
      // Check every original before restore changes any files. A damaged/missing
      // backup cannot be treated as permission to replace the active deployment.
      for (const entry of old.files.filter(file => file.hadOriginal)) {
        let original;
        try { original = await fs.readFile(await safeFile(backup, entry.path)); }
        catch (error) { if (error.code !== 'ENOENT') throw error; }
        if (!original || sha256(original) !== entry.originalHash) throw new Error(`Die Originaldatei-Sicherung für „${entry.path}“ fehlt oder ist beschädigt. Die Bereitstellung wurde nicht verändert.`);
      }
      await this.restore(game);
    }
    if (!files.length) return { files: 0 };
    const baseline = await configInventory(game.folder, game.id);
    await ensureNoSymlinks(this.dataDir, `deployments/${game.id}-backup`); await fs.mkdir(backup, { recursive: true });
    const state = { schema: 2, gameId: game.id, profileId: profile.id, folder: game.folder, files: [], configBaseline: baseline.paths, baselineComplete: baseline.complete, createdAt: new Date().toISOString() };
    await atomicJSON(stateFile, state);
    try {
      for (const relative of files) {
        const source = await safeFile(root, relative), destination = await safeFile(game.folder, relative, true), content = await fs.readFile(source); let original = null;
        try { original = await fs.readFile(destination); } catch (e) { if (e.code !== 'ENOENT') throw e; }
        if (original !== null && !existing.includes(relative) && !oldByPath.get(relative.toLowerCase())?.hadOriginal) {
          preserveExternalConfig(state, relative);
          await atomicJSON(stateFile, state);
          throw new Error('Eine neue Datei wurde inzwischen von einem anderen Programm angelegt.');
        }
        if (original !== null) await atomicBytes(await safeFile(backup, relative, true), original);
        const entry = { path: relative, hadOriginal: original !== null, originalHash: original === null ? null : sha256(original), hash: sha256(content), applied: false };
        state.files.push(entry); await atomicJSON(stateFile, state);
        // Atomic replacement means pending recovery sees original or mod hash, never partial copy.
        if (original !== null) await atomicBytes(destination, content);
        else {
          try { await atomicNewFile(source, destination, entry.hash); }
          catch (error) {
            state.files.pop();
            preserveExternalConfig(state, relative);
            await atomicJSON(stateFile, state);
            throw error;
          }
        }
        entry.applied = true; await atomicJSON(stateFile, state);
        if (state.files.length % 100 === 0) this.progress(profile, `Profildateien bereitgestellt (${state.files.length}/${files.length}) …`);
      }
      this.progress(profile, `${files.length} Profildateien sind bereitgestellt.`);
      return { files: files.length };
    } catch (error) {
      try { await this.restore(game); }
      catch (recovery) { throw new Error(`${error.message} Wiederherstellung angehalten: ${recovery.message}`); }
      throw error;
    }
  }
  async restore(game) {
    let state = await this.state(game);
    if (!state) return 'Keine aktive Bereitstellung.';
    const { stateFile, backup } = this.paths(game);
    await this.captureConfigs(game); state = await this.state(game); const changed = [];
    const restoreTotal = state.files.length;
    for (let index = restoreTotal - 1; index >= 0; index--) {
      const entry = state.files[index];
      const destination = await safeFile(state.folder, entry.path, true); let current = null;
      try { current = await fs.readFile(destination); } catch (e) { if (e.code !== 'ENOENT') throw e; }
      const hash = current === null ? null : sha256(current);
      const alreadyRestored = entry.hadOriginal ? hash === entry.originalHash : current === null;
      if (!alreadyRestored && current !== null && hash !== entry.hash) { changed.push(entry.path); continue; }
      if (!alreadyRestored) {
        if (entry.hadOriginal) {
          const original = await fs.readFile(await safeFile(backup, entry.path));
          if (sha256(original) !== entry.originalHash) throw new Error('Eine Originaldatei-Sicherung ist beschädigt. Wiederherstellung angehalten.');
          await atomicBytes(destination, original);
        } else await fs.rm(destination, { force: true });
      }
      state.files.splice(index, 1); await atomicJSON(stateFile, state);
      if ((restoreTotal - index) % 100 === 0) this.onProgress({ phase: 'deploy', profileId: state.profileId,
        message: `Bisherige Moddateien werden zurückgenommen (${restoreTotal - index}/${restoreTotal}) …` });
    }
    if (changed.length) throw new Error(`Bereitstellung teilweise zurückgenommen. ${changed.length} nachträglich geänderte Datei(en) bleiben erhalten. Sicherungen: ${backup}`);
    await fs.rm(stateFile, { force: true }); await fs.rm(backup, { recursive: true, force: true });
    return 'Mod-Dateien zurückgenommen; Originaldateien wiederhergestellt und Mod-Einstellungen im Profil gesichert.';
  }
}
module.exports = { Deployment, walk, configInventory, validateState, isConfig };
