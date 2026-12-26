'use strict';
const {isGameId,assertInstallable}=require('./games');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { atomicJSON, safeFile } = require('./files');
const { validateManifest } = require('./profiles');
const { canonicalManifest } = require('./signing');
const { validateInstalled } = require('./compatibility');

function invitationFor(profile) {
  const shared = profile.shared;
  if (!shared?.file || !shared.publisherKey) throw new Error('Dieses Profil wurde noch nicht freigegeben.');
  return 'MH1.' + Buffer.from(JSON.stringify({ file: path.basename(shared.file), gameId: profile.gameId, publisherKey: shared.publisherKey })).toString('base64url');
}
function parseInvitation(value) {
  if (typeof value !== 'string' || value.length > 1500 || !/^MH1\.[A-Za-z0-9_-]+$/.test(value.trim())) throw new Error('Ungültiger ModHarbor-Einladungscode.');
  let data;
  try { data = JSON.parse(Buffer.from(value.trim().slice(4), 'base64url').toString('utf8')); } catch { throw new Error('Einladungscode konnte nicht gelesen werden.'); }
  if (!/^[a-zA-Z0-9_-]{1,100}\.modharbor\.json$/.test(data.file || '') || !isGameId(data.gameId)) throw new Error('Die Einladung enthält einen ungültigen Profilverweis.');
  let key;
  try { key = crypto.createPublicKey({ key: Buffer.from(data.publisherKey, 'base64'), type: 'spki', format: 'der' }); } catch { throw new Error('Die Einladung enthält keine gültige Herausgeberkennung.'); }
  if (key.asymmetricKeyType !== 'ed25519' || key.export({ type: 'spki', format: 'der' }).toString('base64') !== data.publisherKey) throw new Error('Ungültige Herausgeberkennung in der Einladung.');
  return { file: data.file, gameId: data.gameId, publisherKey: data.publisherKey };
}

class Sharing {
  constructor({ profiles, configs, signing, idle, capture = async () => {}, onProgress = () => {}, getInvitation = invitationFor, sharedArchives }) {
    Object.assign(this, { profiles, configs, signing, idle, capture, onProgress });
    this.errors = new Map();
    this.getInvitation = getInvitation;
    this.sharedArchives=sharedArchives;
  }
  async publish(id, { folder, automatic = false } = {}) {
    let profile = await this.profiles.get(id);
    assertInstallable(profile.gameId);
    if (profile.subscription) throw new Error('Abonnierte Profile werden vom ursprünglichen Verwalter freigegeben. Bitte eine persönliche Kopie anlegen.');
    if (automatic && (!profile.shared || profile.shared.autoPublish === false)) return null;
    await this.idle(profile);
    const file = profile.shared?.file || (folder && path.join(folder, `${profile.id}.modharbor.json`));
    if (!file || !path.isAbsolute(file)) throw new Error('Bitte einmal den gemeinsamen Ordner für eure Freigaben auswählen.');
    if(profile.mods.some(m=>m.source==='local')&&(profile.shared?.transport!=='online'||!this.sharedArchives))throw Error('Eigene Moddateien ohne Katalogkennung können nur über die Online-Freigabe mit Freunden geteilt werden.');
    validateInstalled(profile);
    await this.capture(profile);
    const unsigned = await this.profiles.manifest(id);
    unsigned.configs = await this.configs.shared(id);
    if(this.sharedArchives)await this.sharedArchives.publish(profile,unsigned,file);
    for(const m of unsigned.mods)if(m.source==='local'&&!m.sharedArchive)throw Error('Eigene Moddatei konnte nicht vollständig für Freunde vorbereitet werden.');
    validateManifest(unsigned);
    const contentHash = crypto.createHash('sha256').update(canonicalManifest({ ...unsigned, revision: '' })).digest('hex');
    // Avoid revision storms; verify the transport still contains our actual signed
    // publication rather than trusting the metadata of a missing/replaced file.
    {
      try {
        const target = await safeFile(path.dirname(file), path.basename(file));
        const stat = await fs.stat(target);
        if (stat.size <= 3 * 1024 * 1024) {
          const existing = JSON.parse(await fs.readFile(target, 'utf8'));
          if (!profile.shared) throw new Error('Bereits vorhandene Freigabe');
          this.signing.verify(existing, profile.shared.publisherKey);
          if (existing.revision !== profile.shared.revision) throw new Error('Freigabestand wurde außerhalb dieser Anwendung verändert.');
          if (profile.shared.contentHash === contentHash && crypto.createHash('sha256').update(canonicalManifest({ ...existing, revision: '' })).digest('hex') === contentHash) {
            await this.sharedArchives?.published(profile,unsigned,file);
            return { profile, unchanged: true, invitation: await this.getInvitation(profile), file, message: 'Freigabe ist aktuell. Änderungen werden automatisch veröffentlicht.' };
          }
        } else throw new Error('Freigabe zu groß.');
      } catch (e) { if (e.code !== 'ENOENT') throw new Error('Die vorhandene Freigabe wurde verändert oder kann nicht geprüft werden. Bitte den gemeinsamen Ordner prüfen.'); }
    }
    await fs.mkdir(path.dirname(file), { recursive: true });
    await safeFile(path.dirname(file), path.basename(file), true);
    const manifest = await this.signing.sign(id, unsigned);
    await atomicJSON(file, manifest);
    profile = await this.profiles.update(id, { shared: { ...profile.shared, file, revision: manifest.revision, publisherKey: manifest.publisherKey, contentHash, autoPublish: profile.shared?.autoPublish !== false, publishedAt: new Date().toISOString() } });
    await this.sharedArchives?.published(profile,manifest,file);
    this.errors.delete(id);
    this.onProgress({ phase: 'done', profileId: id, message: `${profile.name}: Änderungen für Freunde freigegeben.` });
    return { profile, invitation: await this.getInvitation(profile), file, message: 'Profil freigegeben. Änderungen werden automatisch veröffentlicht, solange ModHarbor läuft und das Spiel beendet ist.' };
  }
  async publishAll() {
    for (const profile of await this.profiles.list()) {
      if (!profile.shared || profile.shared.autoPublish === false || profile.subscription) continue;
      try { await this.publish(profile.id, { automatic: true }); this.errors.delete(profile.id); }
      catch (e) {
        // A failed upload must not turn an already committed local installation
        // into an apparent failure. Leave the last signed publication intact.
        if (this.errors.get(profile.id) !== e.message) this.onProgress({ phase: 'error', profileId: profile.id, message: `${profile.name}: automatische Freigabe wartet. ${e.message}` });
        this.errors.set(profile.id, e.message);
      }
    }
  }
}
module.exports = { Sharing, invitationFor, parseInvitation };
