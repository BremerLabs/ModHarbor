'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { dependencyMatches } = require('./dependencies');
const { validateManifest } = require('./profiles');
const { stableModId } = require('./installer');
const { atomicJSON, validId, safeFile } = require('./files');
const { sameInstalled } = require('./nexus-downloads');
const { canonicalManifest } = require('./signing');

const LIMIT = 3 * 1024 * 1024;
const identity = mod => `${mod.source}:${mod.projectId || mod.id}`;
function itemFor(mod, gameId) { return { id: mod.projectId || mod.id, source: mod.source, gameId, name: mod.name, repository: mod.repository, icon: mod.icon, url: mod.url }; }

async function boundedManifest(file, { verifyPublication, expectedPublisherKey } = {}) {
  if (typeof file !== 'string' || !path.isAbsolute(file)) throw new Error('Kein gültiger gemeinsamer Profilpfad hinterlegt.');
  const handle = await fs.open(file, 'r');
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > LIMIT) throw new Error('Die geteilte Profildatei ist ungültig oder größer als 3 MiB.');
    const bytes = Buffer.alloc(LIMIT + 1); let offset = 0;
    while (offset < bytes.length) { const read = await handle.read(bytes, offset, bytes.length - offset, null); if (!read.bytesRead) break; offset += read.bytesRead; }
    if (offset > LIMIT) throw new Error('Die geteilte Profildatei überschreitet das Größenlimit.');
    let raw;
    try { raw = JSON.parse(bytes.subarray(0, offset).toString('utf8')); } catch { throw new Error('Die geteilte Profildatei enthält kein gültiges JSON.'); }
    if (verifyPublication) await verifyPublication(raw, expectedPublisherKey);
    const manifest = validateManifest(raw);
    if (!manifest.revision) throw new Error('Die Veröffentlichung besitzt keine Versionskennung. Bitte erneut veröffentlichen.');
    return manifest;
  } finally { await handle.close(); }
}

class Groups {
  constructor({ profiles, configs, catalog, installer, idle = async () => {}, onProgress = () => {}, verifyPublication, nexusDownloads, sharedArchives }) {
    this.profiles = profiles; this.configs = configs; this.catalog = catalog; this.installer = installer;
    this.idle = idle; this.onProgress = onProgress;
    this.verifyPublication = verifyPublication;
    this.nexusDownloads = nexusDownloads;
    this.sharedArchives=sharedArchives;
    this.automaticErrors = new Map();
  }

  emit(profile, phase, message) { this.onProgress({ profileId: profile.id, phase, message }); }

  async retireBackup(folder) {
    const stat = await fs.lstat(folder);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Ungültiger Profil-Sicherungsordner.');
    await fs.mkdir(this.profiles.trashRoot(), { recursive: true });
    await this.profiles.retire(folder);
    this.profiles.cleanupLater();
  }

  async recover() {
    const journalsDir = path.join(this.profiles.dataDir, 'sync-journals');
    const journalFiles = await fs.readdir(journalsDir).catch(error => error.code === 'ENOENT' ? [] : Promise.reject(error));
    for (const filename of journalFiles.filter(name => name.endsWith('.json'))) {
      validId(filename.slice(0, -5));
      const file = path.join(journalsDir, filename);
      const journalStat = await fs.lstat(file);
      if (!journalStat.isFile() || journalStat.isSymbolicLink() || journalStat.size > 16384) throw new Error('Ein Gruppen-Wiederherstellungsprotokoll ist ungültig.');
      const journal = JSON.parse(await fs.readFile(file, 'utf8'));
      validId(journal.profileId); validId(journal.stagingId);
      if (journal.format !== 'modharbor-sync' || journal.schema !== 1 || filename !== `${journal.profileId}.json` || journal.profileId === journal.stagingId
        || (journal.kind !== undefined && !['group', 'local'].includes(journal.kind))
        || typeof journal.newRevision !== 'string' || !journal.newRevision
        || typeof journal.backupName !== 'string'
        || !new RegExp(`^${journal.profileId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.sync-backup-[a-f0-9-]{36}$`).test(journal.backupName)) {
        throw new Error('Ein Gruppen-Wiederherstellungsprotokoll ist ungültig. Bitte die Sicherungen prüfen.');
      }
      const originalDir = path.dirname(this.profiles.root(journal.profileId));
      const stagingDir = path.dirname(this.profiles.root(journal.stagingId));
      const backup = path.join(path.dirname(originalDir), journal.backupName);
      const exists = async target => fs.lstat(target).then(stat => { if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('Ungültiger Wiederherstellungsordner.'); return true; }, error => error.code === 'ENOENT' ? false : Promise.reject(error));
      const [hasOriginal, hasStage, hasBackup] = await Promise.all([exists(originalDir), exists(stagingDir), exists(backup)]);
      const indexed = await this.profiles.list();
      const current = indexed.find(p => p.id === journal.profileId);
      const stageRecord = indexed.find(p => p.id === journal.stagingId);
      if (stageRecord && stageRecord.syncStagingFor !== journal.profileId) throw new Error('Der temporäre Ordner gehört nicht zu diesem Gruppenupdate. Wiederherstellung angehalten.');
      const committed = journal.kind === 'local' ? current?.localCommitId === journal.newRevision : current?.subscription?.revision === journal.newRevision;
      if (committed) {
        if (!hasOriginal) throw new Error(`Das aktualisierte Gruppenprofil fehlt. Sicherung bitte prüfen: ${backup}`);
        if (hasBackup) await this.retireBackup(backup);
      } else if (hasBackup) {
        if (hasOriginal && hasStage) throw new Error(`Uneindeutiger Gruppen-Wiederherstellungszustand. Sicherung unverändert aufbewahrt: ${backup}`);
        if (hasOriginal) await fs.rename(originalDir, stagingDir);
        await fs.rename(backup, originalDir);
      } else if (!hasOriginal) throw new Error('Die Sicherung eines unterbrochenen Gruppenupdates fehlt.');
      if ((await this.profiles.list()).some(p => p.id === journal.stagingId)) await this.profiles.delete(journal.stagingId);
      else if (await exists(stagingDir)) await fs.rm(stagingDir, { recursive: true, force: true });
      await fs.rm(file, { force: true });
    }
  }

  async journalPending(profileId) {
    const file = path.join(this.profiles.dataDir, 'sync-journals', validId(profileId) + '.json');
    try { await fs.lstat(file); return true; }
    catch (error) { if (error.code === 'ENOENT') return false; throw error; }
  }

  async requireCleanJournal(profileId) {
    if (await this.journalPending(profileId)) throw new Error('Das Profil benötigt eine Wiederherstellung. Bitte ModHarbor neu starten.');
  }

  async discardUncommitted(profileId, stagingId, cause) {
    validId(profileId); validId(stagingId);
    if (profileId === stagingId) throw new Error('Das Originalprofil muss erhalten bleiben.');
    try {
      if (!await this.journalPending(profileId)) {
        const stage = (await this.profiles.list()).find(p => p.id === stagingId);
        if (!stage) return true;
        if (stage.cloneOf?.profileId === profileId || stage.syncStagingFor === profileId) {
          await this.profiles.delete(stagingId);
          return true;
        }
      }
    } catch { /* Leave uncertain state for recovery. */ }
    if (cause instanceof Error) cause.message += ' Die Profilkopie bleibt zur Prüfung erhalten. Bitte ModHarbor neu starten.';
    return false;
  }

  async commitLocal(profile, staging) {
    validId(profile.id); validId(staging.id);
    if (profile.id === staging.id) throw new Error('Ein Profil kann nicht durch sich selbst ersetzt werden.');
    await this.requireCleanJournal(profile.id);
    const original = await this.profiles.get(profile.id);
    const current = await this.profiles.get(staging.id);
    if (original.gameId !== current.gameId) throw new Error('Das vorbereitete Profil gehört zu einem anderen Spiel.');
    await this.idle(original);
    const originalDir = path.dirname(this.profiles.root(original.id));
    const stagingDir = path.dirname(this.profiles.root(current.id));
    const backup = `${originalDir}.sync-backup-${crypto.randomUUID()}`;
    const journalFile = path.join(this.profiles.dataDir, 'sync-journals', `${original.id}.json`);
    const commitId = crypto.randomUUID();
    let keepStaging = false;
    try {
      await this.profiles.mutate(all => { all.find(p => p.id === current.id).syncStagingFor = original.id; });
      await this.configs.restorePersonal(original.id, current.id);
      await atomicJSON(journalFile, { format: 'modharbor-sync', schema: 1, kind: 'local', profileId: original.id,
        stagingId: current.id, backupName: path.basename(backup), newRevision: commitId });
      await fs.rename(originalDir, backup);
      let movedStage = false; let replacement;
      try {
        await fs.rename(stagingDir, originalDir); movedStage = true;
        replacement = await this.profiles.mutate(all => {
          const at = all.findIndex(p => p.id === original.id);
          if (at < 0) throw new Error('Das Originalprofil wurde während der Installation entfernt.');
          // Keep publication/subscription/name metadata on the original identity;
          // only prepared content and its configuration state are replaced.
          const next = { ...all[at], gameVersion: current.gameVersion, loader: current.loader, loaderVersion: current.loaderVersion || '', mods: current.mods,
            personalConfigs: all[at].personalConfigs || [], localCommitId: commitId, updatedAt: new Date().toISOString() };
          all[at] = next;
          const temporary = all.findIndex(p => p.id === current.id);
          if (temporary >= 0) all.splice(temporary, 1);
          return next;
        });
      } catch (error) {
        try {
          if (movedStage) await fs.rename(originalDir, stagingDir);
          await fs.rename(backup, originalDir);
        } catch (rollbackError) {
          keepStaging = true;
          throw new Error(`Installation konnte nicht vollständig zurückgerollt werden. Sicherung unverändert aufbewahrt: ${backup}. Ursache: ${rollbackError.message}`);
        }
        throw error;
      }
      await this.retireBackup(backup).catch(() => {});
      await fs.rm(journalFile, { force: true }).catch(() => {});
      return replacement;
    } catch (error) {
      if (!keepStaging) {
        try { await this.profiles.delete(current.id); await fs.rm(journalFile, { force: true }); }
        catch {} // Startup recovery retains authority over incomplete cleanup.
      }
      throw error;
    }
  }

  async preflight(profile, manifest) {
    if (manifest.gameId !== profile.gameId) throw new Error('Die Veröffentlichung gehört zu einem anderen Spiel.');
    // The installed Minecraft runtime is managed by the user's existing launcher.
    // Changing a metadata field cannot safely upgrade or downgrade that runtime.
    if (profile.gameId === 'minecraft' && ((profile.gameVersion && manifest.gameVersion && profile.gameVersion !== manifest.gameVersion)
      || (profile.loader && manifest.loader && profile.loader.toLowerCase() !== manifest.loader.toLowerCase())
      || (profile.loaderVersion && manifest.loaderVersion && profile.loaderVersion !== manifest.loaderVersion))) {
      throw new Error('Das Gruppenprofil verlangt eine andere Minecraft-Version, einen anderen Loader oder Loader-Build. Bitte zuerst eine passende Spielinstanz einrichten; der Launcher ändert Spiel und Loader nicht automatisch.');
    }
    const target = { ...profile, gameVersion: manifest.gameVersion, loader: manifest.loader, loaderVersion: manifest.loaderVersion || '', mods: [] };
    const entries = []; const byProject = new Map(); const byVersion = new Map();
    for (const spec of manifest.mods) {
      if(spec.source==='local'&&(profile.subscription?.transport!=='online'||!this.sharedArchives||!spec.sharedArchive))throw Error('Eigene Moddateien benötigen eine vollständige signierte Online-Freigabe und das Originalarchiv.');
      if (!spec.projectId || !spec.versionId) throw new Error(`„${spec.name}“ besitzt keine genaue Projekt- und Versionskennung.`);
      const key = identity(spec);
      if (byProject.has(key)) throw new Error('Die Veröffentlichung enthält mehrere Versionen derselben Mod.');
      const item = itemFor(spec, profile.gameId);
      const result=spec.source==='local'?{versions:[{id:spec.versionId,version:spec.version,source:'local',projectId:spec.projectId,fileName:spec.fileName,hashes:spec.hashes,fileSize:spec.sharedArchive.bytes,compatible:'unknown',reason:'Eigene Mod: Laufzeitkompatibilität und Abhängigkeiten nicht verifiziert.',dependencies:[]}]}:await this.catalog.versions({item,profile:target,checkProfile:false,versionId:spec.versionId});
      const version = result.versions.find(v => String(v.id) === String(spec.versionId));
      if (!version) throw new Error(`Die veröffentlichte Version von „${spec.name}“ ist nicht mehr verfügbar.`);
      if (String(version.version || version.name || 'Unbekannt').trim() !== String(spec.version)) throw new Error(`Versionskennung und Versionsnummer von „${spec.name}“ widersprechen sich.`);
      if (version.compatible === 'no') throw new Error(`${spec.name}: ${version.reason || 'nicht kompatibel mit dem Gruppenprofil'}`);
      if (spec.id !== stableModId(item, version)) throw new Error(`Die Projektkennung von „${spec.name}“ stimmt nicht mit der Veröffentlichung überein.`);
      if(spec.sharedArchive&&version.fileSize&&Number(version.fileSize)!==spec.sharedArchive.bytes)throw new Error(`Die Archivgröße von „${spec.name}“ stimmt nicht mit der Originalquelle überein.`);
      // An exported hash pins bytes, not just a reusable version label. Source
      // hashes are checked now; the actual downloaded bytes are checked below.
      for (const [algorithm, expected] of Object.entries(spec.hashes || {})) {
        const sourceHash = version.hashes?.[algorithm];
        if (sourceHash && sourceHash.toLowerCase() !== expected.toLowerCase()) throw new Error(`Die veröffentlichte Prüfsumme von „${spec.name}“ stimmt nicht mehr mit der Quelle überein.`);
      }
      const entry = { spec, item, version: { ...version, hashes: { ...(version.hashes || {}), ...(spec.hashes || {}) } } };
      entries.push(entry); byProject.set(key, entry);
      byVersion.set(`${spec.source}:${spec.versionId}`, entry);
    }
    const dependencyFor = dep => {
      if (dep.id) return byProject.get(`${dep.source}:${dep.id}`);
      if (dep.versionId) return byVersion.get(`${dep.source}:${dep.versionId}`);
      return undefined;
    };
    const edges = new Map();
    for (const entry of entries) {
      const needs = [];
      if (entry.spec.enabled !== false) for (const dep of entry.version.dependencies || []) {
        if (!['required', 'incompatible'].includes(dep.type)) continue;
        const related = dependencyFor(dep);
        if (dep.type === 'incompatible') {
          if (related && related.spec.enabled !== false && (!dep.versionId || related.spec.versionId === dep.versionId)
            && (!dep.version || related.spec.version === dep.version)) throw new Error(`„${entry.spec.name}“ ist laut Metadaten nicht mit „${related.spec.name}“ vereinbar.`);
          continue;
        }
        if (!related || related.spec.enabled === false) throw new Error(`Das Gruppenprofil enthält die erforderliche aktive Zusatzmod für „${entry.spec.name}“ nicht (${dep.id || dep.versionId || 'unbekannt'}).`);
        if (!dependencyMatches(related.spec, dep)) throw new Error(`Die festgelegte Version von „${related.spec.name}“ erfüllt die Anforderungen von „${entry.spec.name}“ nicht.`);
        needs.push(related);
      }
      edges.set(identity(entry.spec), needs);
    }
    const ordered = []; const visiting = new Set(); const done = new Set();
    const visit = entry => {
      const key = identity(entry.spec);
      if (done.has(key)) return;
      if (visiting.has(key)) throw new Error('Zyklische Abhängigkeit im Gruppenprofil. Die Veröffentlichung muss korrigiert werden.');
      visiting.add(key);
      for (const dep of edges.get(key) || []) visit(dep);
      visiting.delete(key); done.add(key); ordered.push(entry);
    };
    entries.forEach(visit);
    return ordered;
  }

  async syncProfile(profile) {
    if (!profile.subscription?.file) throw new Error('Dieses Profil hat kein Gruppenabonnement.');
    await this.idle(profile);
    let manifest;
    try { manifest = await boundedManifest(profile.subscription.file, { verifyPublication: this.verifyPublication, expectedPublisherKey: profile.subscription.publisherKey }); }
    catch (e) { if (e.code === 'ENOENT' && profile.subscription.transport === 'online') return 'Online-Profil noch nicht empfangen. Beide Launcher öffnen und den Freundscode beim Herausgeber zulassen.'; throw e; }
    if (manifest.gameId !== profile.gameId) throw new Error('Die Veröffentlichung gehört zu einem anderen Spiel.');
    if (manifest.revision === profile.subscription.revision) { this.nexusDownloads?.forget(profile.id);this.sharedArchives?.forget(profile.id); return 'Bereits aktuell.'; }
    const archiveBlock=this.sharedArchives?.waiting(profile,manifest);if(archiveBlock)return archiveBlock;
    if (!manifest.mods.some(m=>m.sharedArchive)&&this.nexusDownloads?.waiting(profile, manifest)) return this.nexusDownloads.message(profile.id);
    this.emit(profile, 'sync', `Prüfe veröffentlichte Versionen für ${profile.name} …`);
    // All remote versions, dependencies and conflicts are resolved before a
    // staging profile is created or any installed file can be changed.
    const ordered = await this.preflight(profile, manifest);
    const shared=this.sharedArchives?await this.sharedArchives.prepare(profile,manifest,ordered):{ready:true,downloads:new Map()};
    if(!shared.ready){this.emit(profile,'waiting',shared.message);return shared.message;}
    const originalEntries=ordered.filter(e=>!e.spec.sharedArchive||!this.sharedArchives);
    const prepared = this.nexusDownloads ? await this.nexusDownloads.prepare(profile, manifest, originalEntries) : { ready: true, downloads: new Map() };
    for(const [id,download] of shared.downloads)prepared.downloads.set(id,download);
    if (!prepared.ready) {
      const message = this.nexusDownloads.message(profile.id);
      this.emit(profile, 'waiting', message);
      return message;
    }
    await this.requireCleanJournal(profile.id);
    const localHash=crypto.createHash('sha256').update(JSON.stringify(await this.profiles.get(profile.id))).digest('hex');
    const staging = await this.profiles.clone(profile.id, `${profile.name.slice(0, 96)} · Synchronisierung`);
    const originalDir = path.dirname(this.profiles.root(profile.id));
    const stagingDir = path.dirname(this.profiles.root(staging.id));
    const backup = `${originalDir}.sync-backup-${crypto.randomUUID()}`;
    const journalFile = path.join(this.profiles.dataDir, 'sync-journals', `${profile.id}.json`);
    let keepStaging = false;
    try {
      await this.profiles.mutate(all => {
        const staged = all.find(p => p.id === staging.id);
        if (!staged) throw new Error('Temporäres Gruppenprofil fehlt.');
        staged.syncStagingFor = profile.id;
      });
      await atomicJSON(journalFile, { format: 'modharbor-sync', schema: 1, profileId: profile.id,
        stagingId: staging.id, backupName: path.basename(backup), newRevision: manifest.revision });
      let current = await this.profiles.update(staging.id, { gameVersion: manifest.gameVersion, loader: manifest.loader, loaderVersion: manifest.loaderVersion || '' });
      const wanted = new Set(ordered.map(e => e.spec.id));
      for (const old of [...current.mods]) if (!wanted.has(old.id)) {
        await this.installer.remove({ profile: current, mod: old });
        current = await this.profiles.update(current.id, { mods: current.mods.filter(m => m.id !== old.id) });
      }
      if(this.installer.prepareInstall){
        const needed=ordered.filter(e=>!sameInstalled(current,e));
        await require('./package-batch').applyBatch({profile:current,entries:needed.map(e=>({...e,enabled:e.spec.enabled,force:true})),catalog:this.catalog,installer:this.installer,profiles:this.profiles,allowBridges:false,reviewBranches:false,validateFinal:false,
          prepareStep:async e=>{const download=prepared.downloads.get(e.spec.id);return download?.filePath?this.installer.prepareImport({profile:current,filePath:download.filePath,fileName:e.version.fileName,metadata:{item:e.item,version:e.version,...(profile.gameId==='fallout4'?{assetPriority:e.spec.assetPriority??0,...(e.spec.dataLayout?{dataLayout:e.spec.dataLayout}:{})}:{})}}):this.installer.prepareInstall({profile:current,item:e.item,version:download?.version||await this.catalog.resolveDownload({item:e.item,version:e.version}),...(profile.gameId==='fallout4'?{assetPriority:e.spec.assetPriority??0,...(e.spec.dataLayout?{dataLayout:e.spec.dataLayout}:{})}:{})});},
          onRecord:async(record,e)=>{if(e.spec.redistribution)record.redistribution=e.spec.redistribution;if(e.item.repository)record.repository=e.item.repository;delete record.downloadUrl;}});
        current=await this.profiles.get(staging.id);
      }
      for (const entry of ordered) {
        current = await this.profiles.get(staging.id);
        let record = current.mods.find(m => m.id === entry.spec.id);
        if (!sameInstalled(current, entry)) {
          // Resolve short-lived/private URLs only at installation time. The
          // installer stores identity/hashes, never private download URLs.
          const download = prepared.downloads.get(entry.spec.id);
          if (download?.filePath) {
            record = await this.installer.importArchive({ profile: current, filePath: download.filePath,
              fileName: entry.version.fileName, metadata: { item: entry.item, version: entry.version,...(profile.gameId==='fallout4'?{assetPriority:entry.spec.assetPriority??0,...(entry.spec.dataLayout?{dataLayout:entry.spec.dataLayout}:{})}:{}) } });
          } else {
            const version = download?.version || await this.catalog.resolveDownload({ item: entry.item, version: entry.version });
            record = await this.installer.install({ profile: current, item: entry.item, version,...(profile.gameId==='fallout4'?{assetPriority:entry.spec.assetPriority??0,...(entry.spec.dataLayout?{dataLayout:entry.spec.dataLayout}:{})}:{}) });
          }
          record.projectId = entry.item.id; record.versionId = entry.version.id; record.gameId = profile.gameId;
          if(entry.spec.redistribution)record.redistribution=entry.spec.redistribution;
          if (entry.item.repository) record.repository = entry.item.repository;
          delete record.downloadUrl;
          current = await this.profiles.update(current.id, { mods: [...current.mods.filter(m => m.id !== record.id), record] });
        }
        if(entry.spec.redistribution&&JSON.stringify(record.redistribution)!==JSON.stringify(entry.spec.redistribution)){
          record={...record,redistribution:entry.spec.redistribution};
          current=await this.profiles.update(current.id,{mods:current.mods.map(m=>m.id===record.id?record:m)});
        }
        if (record.enabled !== entry.spec.enabled) {
          await this.installer.toggle({ profile: current, mod: record, enabled: entry.spec.enabled });
          current = await this.profiles.update(current.id, { mods: current.mods.map(m => m.id === record.id ? { ...m, enabled: entry.spec.enabled } : m) });
        }
      }
      if(profile.gameId==='satisfactory'){
        const game=await this.installer.getGame?.(profile.gameId);
        await require('./satisfactory').verify(await this.profiles.get(staging.id),game);
      }
      const personalFiles=await this.configs.restorePersonal(profile.id, staging.id);
      await this.configs.applyShared(staging.id, manifest.configs);
      current = await this.profiles.get(staging.id);
      await this.idle(profile);
      const latest=await boundedManifest(profile.subscription.file,{verifyPublication:this.verifyPublication,expectedPublisherKey:profile.subscription.publisherKey});
      if(canonicalManifest(latest)!==canonicalManifest(manifest))throw new Error('Die Freigabe wurde während der Einrichtung geändert. Der bisherige Profilstand bleibt erhalten; bitte erneut synchronisieren.');
      const active=await this.profiles.get(profile.id);
      if(active.subscription?.friendRemoved||active.subscription?.file!==profile.subscription.file||active.subscription?.publisherKey!==profile.subscription.publisherKey)throw new Error('Die Freigabe wurde während der Einrichtung beendet.');
      if(crypto.createHash('sha256').update(JSON.stringify(active)).digest('hex')!==localHash)throw new Error('Das lokale Profil wurde während der Einrichtung geändert. Persönliche Dateien bleiben erhalten; bitte erneut synchronisieren.');
      for(const saved of personalFiles||[]){for(const id of [profile.id,staging.id]){const file=await safeFile(this.profiles.root(id),saved.path);if((await fs.stat(file)).size>1024*1024||crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex')!==saved.hash)throw new Error('Eine persönliche Konfiguration wurde während der Einrichtung geändert. Die neue Eingabe bleibt erhalten; bitte erneut synchronisieren.');}}
      await fs.rename(originalDir, backup);
      let movedStage = false;
      try {
        await fs.rename(stagingDir, originalDir); movedStage = true;
        await this.profiles.mutate(all => {
          const at = all.findIndex(p => p.id === profile.id);
          if (at < 0) throw new Error('Das abonnierte Profil wurde während der Synchronisierung entfernt.');
          if(crypto.createHash('sha256').update(JSON.stringify(all[at])).digest('hex')!==localHash)throw new Error('Das lokale Profil wurde vor dem Commit geändert. Die Installation wird zurückgenommen.');
          const replacement = { ...all[at], gameVersion: manifest.gameVersion, loader: manifest.loader, loaderVersion: manifest.loaderVersion || '', mods: current.mods,
            personalConfigs: all[at].personalConfigs || [],
            subscription: { ...all[at].subscription, file: profile.subscription.file, revision: manifest.revision }, updatedAt: new Date().toISOString() };
          delete replacement.pendingMods; delete replacement.pendingConfigs;
          all[at] = replacement;
          const temporary = all.findIndex(p => p.id === staging.id);
          if (temporary >= 0) all.splice(temporary, 1);
          return replacement;
        });
      } catch (error) {
        try {
          if (movedStage) await fs.rename(originalDir, stagingDir);
          await fs.rename(backup, originalDir);
        } catch (rollbackError) {
          keepStaging = true;
          throw new Error(`Synchronisierung konnte nicht vollständig zurückgerollt werden. Sicherung unverändert aufbewahrt: ${backup}. Ursache: ${rollbackError.message}`);
        }
        throw error;
      }
      await this.retireBackup(backup).catch(() => {});
      await fs.rm(journalFile, { force: true }).catch(() => {});
      this.nexusDownloads?.forget(profile.id);
      this.sharedArchives?.forget(profile.id);
      this.emit(profile, 'done', `Gruppenprofil „${profile.name}“ aktualisiert.`);
      return 'Gruppenprofil aktualisiert.';
    } catch (error) {
      this.nexusDownloads?.fail(profile.id, error);
      this.sharedArchives?.fail(profile.id,error);
      if (!keepStaging) {
        try { await this.profiles.delete(staging.id); await fs.rm(journalFile, { force: true }); }
        catch {} // Leave the journal for explicit startup recovery if cleanup fails.
      }
      throw error;
    }
  }

  async syncAll(profileId, automatic = false) {
    const messages = [];
    for (const profile of await this.profiles.list()) {
      if (!profile.subscription || profile.subscription.friendRemoved || (profileId && profile.id !== profileId) || (automatic && !profile.autoSync)) continue;
      try {
        if (automatic) {
          // Do not re-run canonical checks or emit a fake completion every few
          // seconds for a profile which is already at this signed revision.
          const manifest=await boundedManifest(profile.subscription.file,{verifyPublication:this.verifyPublication,expectedPublisherKey:profile.subscription.publisherKey});
          if(manifest.revision===profile.subscription.revision){this.automaticErrors.delete(profile.id);continue;}
          if(manifest.mods.some(m=>m.source==='nexus')){
            const message='Nexus benötigt deine Aktion. Bitte das Profil über „Erneut prüfen“ oder „Synchronisieren“ aktualisieren.';
            if(this.automaticErrors.get(profile.id)!==message){messages.push({profileId:profile.id,message,error:true});this.automaticErrors.set(profile.id,message);}
            continue;
          }
        }
        const message = await this.syncProfile(profile);
        this.automaticErrors.delete(profile.id);
        messages.push({ profileId: profile.id, message });
        if (message === 'Bereits aktuell.') this.emit(profile, 'done', `${profile.name}: bereits aktuell.`);
      } catch (error) {
        if(automatic&&error.code==='ENOENT'&&profile.subscription.transport==='online'){
          messages.push({profileId:profile.id,message:'Online-Profil noch nicht empfangen. Beide Launcher geöffnet lassen.'});continue;
        }
        messages.push({ profileId: profile.id, message: error.message, error: true });
        if(!automatic||this.automaticErrors.get(profile.id)!==error.message){
          // Missing first transport file is an ordinary waiting state.
          if(!(automatic&&error.code==='ENOENT'&&profile.subscription.transport==='online'))this.emit(profile, 'error', `${profile.name}: ${error.message}`);
          this.automaticErrors.set(profile.id,error.message);
        }
      }
    }
    return { profiles: await this.profiles.list(), messages };
  }
}

module.exports = { Groups, boundedManifest };
