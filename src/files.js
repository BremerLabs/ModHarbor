'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const {atomicBytes} = require('./atomic-write');
function validId(id) { if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(id)) throw new Error('Ungültige Profil-ID.'); return id; }
function relativeFile(value) {
  if (typeof value !== 'string' || !value || value.length > 500 || /[\x00-\x1f]/.test(value) || value.includes('\\') || value.includes(':')) throw new Error('Ungültiger Dateipfad.');
  if (path.posix.isAbsolute(value) || value.split('/').some(s => s === '..' || s === '.' || !s)) throw new Error('Dateipfad außerhalb des Profils.');
  return value;
}
async function safeFile(root, relative, allowMissing = false) {
  relativeFile(relative); const absolute = path.join(root, ...relative.split('/'));
  const rootStat = await fs.lstat(root).catch(e => { if (allowMissing && e.code === 'ENOENT') return null; throw e; });
  if (rootStat?.isSymbolicLink()) throw new Error('Verknüpfte Ordner sind nicht erlaubt.');
  let current = root;
  for (const part of relative.split('/')) { current = path.join(current, part); const st = await fs.lstat(current).catch(e => { if (allowMissing && e.code === 'ENOENT') return null; throw e; }); if(st?.isSymbolicLink()) throw new Error('Verknüpfte Dateien sind nicht erlaubt.'); }
  return absolute;
}
async function atomicJSON(file, value) {
  return atomicBytes(file, JSON.stringify(value, null, 2));
}
async function readJSON(file, fallback) { try { return JSON.parse(await fs.readFile(file,'utf8')); } catch(e) { if(e.code === 'ENOENT') return fallback; throw new Error(`Datei konnte nicht gelesen werden: ${path.basename(file)} (${e.message})`); } }
async function digest(file) { const data = await fs.readFile(file); return crypto.createHash('sha256').update(data).digest('hex'); }
module.exports={validId,relativeFile,safeFile,atomicJSON,atomicBytes,readJSON,digest};
