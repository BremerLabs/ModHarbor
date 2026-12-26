'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { validId, atomicJSON } = require('./files');
const { ensureNoSymlinks } = require('./safety');

const MAX_MANIFEST = 3 * 1024 * 1024;
const DOMAIN = 'ModHarbor shared profile signature v1\n';

function canonicalManifest(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Ungültiges Profil für die Signaturprüfung.');
  const active = new Set();
  let nodes = 0;
  const encode = (value, depth, top = false) => {
    if (++nodes > 100000 || depth > 30) throw new Error('Das Profil ist für eine Signaturprüfung zu komplex.');
    if (value === null || typeof value === 'boolean' || typeof value === 'string') return JSON.stringify(value);
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) throw new Error('Ungültiger Zahlenwert im Profil.');
      return JSON.stringify(value);
    }
    if (typeof value !== 'object') throw new Error('Das Profil enthält nicht unterstützte Werte.');
    if (active.has(value)) throw new Error('Das Profil enthält eine zyklische Struktur.');
    const proto = Object.getPrototypeOf(value);
    if (!Array.isArray(value) && proto !== Object.prototype && proto !== null) throw new Error('Das Profil enthält einen nicht unterstützten Objekttyp.');
    active.add(value);
    let result;
    if (Array.isArray(value)) {
      const parts = [];
      for (let i = 0; i < value.length; i++) {
        if (!Object.hasOwn(value, i)) throw new Error('Das Profil enthält eine unvollständige Liste.');
        parts.push(encode(value[i], depth + 1));
      }
      result = `[${parts.join(',')}]`;
    } else {
      const descriptors = Object.getOwnPropertyDescriptors(value);
      const keys = Object.keys(descriptors).filter(key => !(top && (key === 'signature' || key === 'publisherKey'))).sort();
      result = `{${keys.map(key => {
        const descriptor = descriptors[key];
        if (!Object.hasOwn(descriptor, 'value')) throw new Error('Berechnete Eigenschaften sind im Profil nicht erlaubt.');
        return `${JSON.stringify(key)}:${encode(descriptor.value, depth + 1)}`;
      }).join(',')}}`;
    }
    active.delete(value);
    if (Buffer.byteLength(result) > MAX_MANIFEST) throw new Error('Das Profil überschreitet die Signaturgrößenbegrenzung.');
    return result;
  };
  return encode(raw, 0, true);
}

function decodeBase64(value, maxBytes, label) {
  if (typeof value !== 'string' || !value || value.length > Math.ceil(maxBytes / 3) * 4
    || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) throw new Error(`Ungültige ${label}.`);
  const bytes = Buffer.from(value, 'base64');
  if (!bytes.length || bytes.length > maxBytes || bytes.toString('base64') !== value) throw new Error(`Ungültige ${label}.`);
  return bytes;
}

function publicKeyObject(encoded) {
  const bytes = decodeBase64(encoded, 128, 'Herausgeberkennung');
  let key;
  try { key = crypto.createPublicKey({ key: bytes, type: 'spki', format: 'der' }); }
  catch { throw new Error('Ungültiger öffentlicher Herausgeberschlüssel.'); }
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('Der Herausgeberschlüssel verwendet kein unterstütztes Signaturverfahren.');
  const normalized = key.export({ type: 'spki', format: 'der' }).toString('base64');
  if (normalized !== encoded) throw new Error('Der Herausgeberschlüssel ist nicht eindeutig codiert.');
  return key;
}

function signingBytes(manifest) { return Buffer.from(DOMAIN + canonicalManifest(manifest), 'utf8'); }

class ProfileSigning {
  constructor({ dataDir, encrypt, decrypt } = {}) {
    if (typeof dataDir !== 'string' || !path.isAbsolute(dataDir) || typeof encrypt !== 'function' || typeof decrypt !== 'function') {
      throw new Error('Für Profilsignaturen werden ein Datenordner und sichere Schlüsselverschlüsselung benötigt.');
    }
    this.dataDir = dataDir;
    this.encrypt = encrypt;
    this.decrypt = decrypt;
    this.pending = new Map();
  }

  async key(profileId) {
    validId(profileId);
    const prior = this.pending.get(profileId) || Promise.resolve();
    const job = prior.catch(() => {}).then(async () => {
      const relative = `publisher-keys/${profileId}.json`;
      const file = await ensureNoSymlinks(this.dataDir, relative);
      let stored;
      try {
        const stat = await fs.lstat(file);
        if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 65536) throw new Error('Ungültige Herausgeberschlüsseldatei.');
        stored = JSON.parse(await fs.readFile(file, 'utf8'));
      } catch (error) {
        if (error.code !== 'ENOENT') throw new Error('Der Herausgeberschlüssel konnte nicht gelesen werden. Bitte die ursprüngliche Schlüsseldatei erhalten.');
      }
      if (stored) {
        if (stored.schema !== 1 || stored.profileId !== profileId) throw new Error('Die Herausgeberschlüsseldatei gehört nicht zu diesem Profil.');
        publicKeyObject(stored.publisherKey);
        const encrypted = decodeBase64(stored.encryptedPrivateKey, 32768, 'verschlüsselte Schlüsseldatei');
        let pem, key;
        try {
          pem = await this.decrypt(encrypted);
          if (typeof pem !== 'string' || pem.length > 8192) throw new Error('Ungültiger Schlüsselinhalt');
          key = crypto.createPrivateKey(pem);
        } catch { throw new Error('Der Herausgeberschlüssel kann auf diesem Windows-Konto nicht entschlüsselt werden.'); }
        if (key.asymmetricKeyType !== 'ed25519' || crypto.createPublicKey(key).export({ type: 'spki', format: 'der' }).toString('base64') !== stored.publisherKey) {
          throw new Error('Der Herausgeberschlüssel ist beschädigt oder wurde verändert.');
        }
        return { privateKey: key, publisherKey: stored.publisherKey };
      }
      const generated = crypto.generateKeyPairSync('ed25519');
      const pem = generated.privateKey.export({ type: 'pkcs8', format: 'pem' });
      let encrypted;
      try { encrypted = await this.encrypt(pem); }
      catch { throw new Error('Sichere Verschlüsselung des Herausgeberschlüssels ist nicht verfügbar.'); }
      if (!Buffer.isBuffer(encrypted) || !encrypted.length || encrypted.length > 32768 || encrypted.equals(Buffer.from(pem))) {
        throw new Error('Der Herausgeberschlüssel wurde nicht sicher verschlüsselt und wird nicht gespeichert.');
      }
      const publisherKey = generated.publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
      await atomicJSON(file, { schema: 1, profileId, publisherKey,
        encryptedPrivateKey: encrypted.toString('base64'), createdAt: new Date().toISOString() });
      return { privateKey: generated.privateKey, publisherKey };
    });
    this.pending.set(profileId, job);
    try { return await job; }
    finally { if (this.pending.get(profileId) === job) this.pending.delete(profileId); }
  }

  async sign(profileId, manifest) {
    // Snapshot before asynchronous key I/O so caller mutation cannot cause an
    // envelope whose returned content differs from its signed content.
    const canonical = canonicalManifest(manifest);
    const snapshot = JSON.parse(canonical);
    const bytes = Buffer.from(DOMAIN + canonical, 'utf8');
    const { privateKey, publisherKey } = await this.key(profileId);
    const signature = crypto.sign(null, bytes, privateKey).toString('base64');
    // Only the public key and signature travel with the shared manifest.
    return { ...snapshot, publisherKey, signature };
  }

  verify(raw, expectedPublisherKey) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || typeof raw.publisherKey !== 'string' || typeof raw.signature !== 'string') {
      throw new Error('Das Gruppenprofil besitzt keine gültige Herausgebersignatur. Unsignierte Dateien können nur manuell importiert werden.');
    }
    if (expectedPublisherKey !== undefined && expectedPublisherKey !== null) {
      publicKeyObject(expectedPublisherKey);
      if (raw.publisherKey !== expectedPublisherKey) throw new Error('Der Herausgeberschlüssel des Gruppenprofils hat sich geändert. Automatische Aktualisierung angehalten.');
    }
    const publicKey = publicKeyObject(raw.publisherKey);
    const signature = decodeBase64(raw.signature, 64, 'Profilsignatur');
    if (signature.length !== 64 || !crypto.verify(null, signingBytes(raw), publicKey, signature)) {
      throw new Error('Die Profilsignatur ist ungültig. Die Veröffentlichung wurde verändert oder ist beschädigt.');
    }
    return raw.publisherKey;
  }
}

module.exports = { ProfileSigning, canonicalManifest, signingBytes };
