'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { findArrangement, releaseSnapshot } = require('./arrangements');
const { validateInstalled } = require('./compatibility');
const { refreshThunderDependencies, retainExplicitConstraints } = require('./dependencies');

const digest = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const sameRelease = (mod, entry) => mod.source === entry.item.source && String(mod.projectId || mod.id) === String(entry.item.id)
  && String(mod.versionId) === String(entry.version.id);

// Capture profile/config state without disclosing contents. Binary ownership is
// also verified by Installer when replaced; file metadata detects outside edits.
async function profileSnapshot(profiles, profile) {
  const root = path.dirname(profiles.root(profile.id)), entries = [];
  async function walk(directory, relative = '') {
    for (const entry of (await fs.readdir(directory, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      if (!relative && ['staging', 'install.lock'].includes(entry.name)) continue;
      const rel = relative ? `${relative}/${entry.name}` : entry.name, file = path.join(directory, entry.name);
      const stat = await fs.lstat(file);
      if (stat.isSymbolicLink()) throw new Error('Ein Profil mit Verknüpfungen kann nicht für einen Versionswechsel vorbereitet werden.');
      if (stat.isDirectory()) await walk(file, rel);
      else if (stat.isFile()) {
        if (entries.length >= 50000) throw new Error('Das Profil ist für eine zuverlässige Änderungsvorschau zu umfangreich.');
        const configHash = /\.(?:cfg|ini|json|toml|yaml|yml|properties)$/i.test(entry.name) && stat.size <= 512 * 1024
          ? crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex') : '';
        entries.push([rel, stat.size, stat.mtimeMs, configHash]);
      } else throw new Error('Das Profil enthält eine nicht unterstützte besondere Datei.');
    }
  }
  await walk(root);
  return digest({ profile, entries });
}

class ArrangementService {
  constructor({ catalog, profiles, installer, groups, installOne, installBatch, idle = async () => {}, onProgress = () => {}, onTransaction = async () => {},
    now = () => Date.now(), maxAgeMs = 10 * 60 * 1000, bounds } = {}) {
    Object.assign(this, { catalog, profiles, installer, groups, installOne, installBatch, idle, onProgress, onTransaction, now, maxAgeMs, bounds });
    this.pending = new Map();
  }
  async preview({ profileId, item, version }) {
    const profile = await this.profiles.get(profileId);
    if (profile.subscription) return { status: 'unsupported', summary: 'Dieses Profil folgt der Gruppe. Der Verwalter kann eine neue Kombination veröffentlichen; für eigene Änderungen zuerst eine persönliche Kopie erstellen.', notes: [] };
    if (item.gameId !== profile.gameId) throw new Error('Die Mod gehört zu einem anderen Spiel.');
    if (typeof version?.id !== 'string' || !version.id) throw new Error('Die zu prüfende Version fehlt.');
    const snapshot = await profileSnapshot(this.profiles, profile);
    const result = await findArrangement(this.catalog, { item, version, profile, bounds: this.bounds });
    const { plan, selected, ...publicResult } = result;
    if (result.status !== 'ready') return publicResult;
    const token = crypto.randomUUID();
    for (const [id, value] of this.pending) if (this.now() - value.createdAt > this.maxAgeMs) this.pending.delete(id);
    while (this.pending.size >= 20) this.pending.delete(this.pending.keys().next().value);
    this.pending.set(token, { profileId, snapshot, selected, plan, createdAt: this.now() });
    return { ...publicResult, token, notes: [...publicResult.notes,
      'Vor dem Anwenden wird eine unabhängige Sicherung deines bisherigen Profils einschließlich Konfiguration erstellt.'] };
  }
  async apply({ profileId, token }) {
    const proposal = typeof token === 'string' && this.pending.get(token);
    if (!proposal || proposal.profileId !== profileId) throw new Error('Der Vorschlag ist ungültig oder wurde bereits verwendet. Bitte erneut prüfen.');
    this.pending.delete(token);
    if (this.now() - proposal.createdAt > this.maxAgeMs) throw new Error('Die Vorschau ist abgelaufen. Bitte die Versionskombination erneut prüfen.');
    let profile = await this.profiles.get(profileId);
    if (profile.subscription) throw new Error('Abonnierte Gruppenprofile können nicht eigenständig angepasst werden.');
    const unchanged = async () => {
      const current = await this.profiles.get(profileId);
      if (await profileSnapshot(this.profiles, current) !== proposal.snapshot) throw new Error('Das Profil oder seine Dateien wurden seit der Vorschau verändert. Bitte erneut prüfen.');
      return current;
    };
    await unchanged(); await this.idle(profile);
    this.onProgress({ phase: 'check', message: 'Veröffentlichte Versionsangaben werden erneut geprüft …', profileId });
    const data = await this.catalog.thunderPackages(profile.gameId, { refresh: true });
    if (data.stale) throw new Error('Die Quelle ist nicht aktuell erreichbar. Die Vorschau wird erst nach einer erfolgreichen neuen Prüfung angewendet.');
    const normalized = refreshThunderDependencies(profile, data.items);
    const currentEntries = [];
    for (const oldEntry of proposal.selected) {
      const pkg = data.items.find(pkg => (pkg.full_name || `${pkg.owner}-${pkg.name}`) === oldEntry.item.id);
      const freshItem = pkg ? this.catalog.thunderItem(pkg, profile.gameId) : oldEntry.item;
      const { versions } = pkg ? await this.catalog.versions({ item: freshItem, profile, checkProfile: false }) : { versions: [] };
      const raw = versions.find(value => String(value.id) === String(oldEntry.version.id));
      const canonical = raw && retainExplicitConstraints(normalized, freshItem, raw);
      if (!canonical && oldEntry.version.retainedOnly && oldEntry.retained && profile.mods.some(mod => sameRelease(mod, oldEntry))) { currentEntries.push(oldEntry); continue; }
      const fresh = canonical && { item: freshItem, version: canonical, retained: oldEntry.retained };
      if (!fresh || digest(releaseSnapshot(fresh)) !== digest(releaseSnapshot(oldEntry))) throw new Error(`Die Quelldaten für „${oldEntry.item.name}“ wurden seit der Vorschau geändert. Bitte erneut prüfen.`);
      currentEntries.push(fresh);
    }
    const future = [...normalized.mods.filter(mod => mod.enabled !== false && mod.source !== 'thunderstore'),
      ...currentEntries.map(entry => ({ ...entry.version, source: entry.item.source, projectId: entry.item.id,
        versionId: entry.version.id, name: entry.item.name, enabled: true }))];
    validateInstalled({ ...normalized, mods: future });
    profile = await unchanged();
    if (!proposal.plan.length) return { profile, backup: null, message: 'Die Auswahl benötigt keine Änderung.' };
    let backup, staging, committed = false, commitAttempted = false;
    try {
      backup = await this.profiles.clone(profile.id, `${profile.name.slice(0, 70)} · Sicherung vor Versionswechsel`);
      staging = await this.profiles.clone(profile.id, `${profile.name.slice(0, 80)} · Vorbereitung`);
      await this.profiles.update(staging.id, { mods: normalized.mods.map(mod => {
        const kept = currentEntries.find(entry => sameRelease(mod, entry));
        return kept ? { ...mod, dependencies: kept.version.dependencies || [] } : mod;
      }) });
      if(this.installBatch){await this.installBatch({profile:await this.profiles.get(staging.id),entries:proposal.plan.map(e=>currentEntries.find(f=>f.item.id===e.item.id)),catalog:this.catalog,installer:this.installer,profiles:this.profiles,allowBridges:false,reviewBranches:false,commitStep:(current,e,receipt)=>this.installOne(current,e.item,e.version,receipt)});}
      else {
      for (const entry of proposal.plan) {
        let prepared = await this.profiles.get(staging.id);
        const existing = prepared.mods.find(mod => mod.source === entry.item.source && String(mod.projectId || mod.id) === String(entry.item.id));
        let added = existing;
        if (!existing || String(existing.versionId) !== String(entry.version.id)) {
          const fresh = currentEntries.find(candidate => candidate.item.id === entry.item.id);
          added = await this.installOne(prepared, fresh.item, fresh.version);
        }
        if (added.enabled === false) {
          prepared = await this.profiles.get(staging.id);
          await this.installer.toggle({ profile: prepared, mod: added, enabled: true });
          await this.profiles.update(staging.id, { mods: prepared.mods.map(mod => mod.id === added.id ? { ...mod, enabled: true } : mod) });
        }
      }
      }
      await unchanged(); await this.idle(profile);
      const prepared = await this.profiles.get(staging.id); validateInstalled(prepared);
      commitAttempted = true;
      const applied = await this.groups.commitLocal(profile, prepared); committed = true;
      await this.onTransaction({ stagingId: staging.id, profileId, success: true }).catch(() => {});
      return { profile: applied, backup: { id: backup.id, name: backup.name },
        message: `Versionskombination angewendet. Dein vorheriges Profil ist als „${backup.name}“ gesichert.` };
    } catch (error) {
      if (!committed) {
        const journal = path.join(this.profiles.dataDir, 'sync-journals', `${profileId}.json`);
        const recoveryPending = commitAttempted && await fs.lstat(journal).then(() => true, error => error.code !== 'ENOENT');
        if (!recoveryPending) {
          if (staging) await this.profiles.delete(staging.id).catch(() => {});
          if (backup) await this.profiles.delete(backup.id).catch(() => {});
        }
        if (staging) await this.onTransaction({ stagingId: staging.id, profileId, success: false }).catch(() => {});
        if (recoveryPending) error.message += ' Die Sicherungsprofile bleiben für die Wiederherstellung beim nächsten Start erhalten.';
      }
      throw error;
    }
  }
}

module.exports = { ArrangementService, profileSnapshot };
