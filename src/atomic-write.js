'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const {setTimeout: sleep} = require('node:timers/promises');

// Eight bounded extra attempts: 4.24 seconds of scheduled, non-blocking waits.
const RETRY_DELAYS = Object.freeze([40, 80, 160, 320, 640, 1000, 1000, 1000]);
const WINDOWS_RENAME_ERRORS = new Set(['EPERM', 'EACCES', 'EBUSY']);

function writeError(file, cause) {
  const error = new Error(`Die Datei „${path.basename(file)}“ konnte nicht gespeichert werden (${cause.code}). Windows verweigert den Zugriff oder die Datei ist gesperrt. ModHarbor vollständig schließen und erneut starten. Bleibt der Fehler bestehen, müssen Dateisperren beziehungsweise Zugriffsrechte geprüft werden. Die vorhandene Datei wird nicht gelöscht.`, {cause});
  for (const key of ['code', 'errno', 'syscall', 'path', 'dest']) if (cause[key] !== undefined) error[key] = cause[key];
  return error;
}

// Options are an internal test seam, never exposed through IPC or settings.
function createAtomicWriter({io = fs, platform = process.platform, wait = sleep} = {}) {
  const pending = new Map();
  async function stamp(file) {
    try {
      const s = await io.lstat(file, {bigint: true});
      return [s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs, s.mode].join(':');
    } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  }
  async function replace(file, bytes) {
    const temporary = `${file}.${crypto.randomUUID()}.tmp`;
    let handle, owned = false;
    try {
      await io.mkdir(path.dirname(file), {recursive: true});
      handle = await io.open(temporary, 'wx', 0o600); owned = true;
      await handle.writeFile(bytes); await handle.sync();
      await handle.close(); handle = null;
      // Refuse a retry over a destination another writer changed while waiting.
      const original = platform === 'win32' ? await stamp(file) : null;
      for (let attempt = 0; ; attempt++) {
        try { await io.rename(temporary, file); owned = false; return; }
        catch (error) {
          if (platform !== 'win32' || !WINDOWS_RENAME_ERRORS.has(error.code) || attempt === RETRY_DELAYS.length) throw error;
          await wait(RETRY_DELAYS[attempt]);
          if (await stamp(file) !== original) {
            const changed = new Error(`Die Datei „${path.basename(file)}“ wurde während des Speicherns außerhalb dieses Vorgangs verändert. Der Dateiaustausch wurde angehalten. Bitte erneut versuchen.`, {cause: error});
            changed.code = 'ESTALE'; throw changed;
          }
        }
      }
    } catch (error) {
      if (platform === 'win32' && WINDOWS_RENAME_ERRORS.has(error.code)) throw writeError(file, error);
      throw error;
    } finally {
      if (handle) await handle.close().catch(() => {});
      // Only our exclusive temporary file may be removed; never unlink the target
      // or change permissions to force replacement. Cleanup cannot mask failure.
      if (owned) await io.rm(temporary, {force: true}).catch(() => {});
    }
  }
  return function atomicBytes(file, content) {
    const absolute = path.resolve(file), key = platform === 'win32' ? absolute.toLowerCase() : absolute;
    // Snapshot now: queued callers must not mutate the bytes being committed.
    const bytes = Buffer.from(content);
    const previous = pending.get(key) || Promise.resolve();
    const job = previous.catch(() => {}).then(() => replace(absolute, bytes));
    pending.set(key, job);
    const clear = () => { if (pending.get(key) === job) pending.delete(key); };
    job.then(clear, clear);
    return job;
  };
}

const atomicBytes = createAtomicWriter();
module.exports = {atomicBytes, createAtomicWriter, RETRY_DELAYS};
