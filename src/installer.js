'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const AdmZip = require('adm-zip');
const zlib = require('node:zlib');
const { crc32 } = require('adm-zip/util');
const { publicUrl } = require('./community');
const { LIMITS, downloadToFile, verifyHashes, safeArchivePath, ensureNoSymlinks,
  sha256, fileHashes, scanWithDefender } = require('./safety');

const {isGameId,assertInstallable,adapterFor,registry}=require('./games');
const FORBIDDEN = /\.(?:exe|com|bat|cmd|ps1|psm1|vbs|vbe|jse|wsf|wsh|scr|msi|lnk|url|reg|hta)$/i;
const {limitsFor,supported,entriesFor}=require('./archive-formats');
const {checkMinecraftJar}=require('./minecraft-manifest');
const satisfactory=require('./satisfactory-package');
const assetLayers=require('./asset-layers');
const CONFIG = /(?:\.(?:cfg|ini|json|toml|yaml|yml|properties)$|^config\/.+\.(?:json5|jsonc|snbt|txt)$)/i;
const setup=require('./minecraft-setup');
const DOCUMENT = /(?:^|\/)(?:readme(?:\.[^/]*)?|changelog(?:\.[^/]*)?|license(?:\.[^/]*)?|licence(?:\.[^/]*)?|icon\.png|manifest\.json|\.git[^/]*)(?:\/|$)/i;
const MINECRAFT_PACK_FORBIDDEN = /\.(?:exe|com|bat|cmd|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|scr|msi|lnk|url|reg|hta|dll|so|dylib|sh|py|jar|class|html?|wasm)$/i;

function classifyMinecraft(entries, filename, profile={}) {
  const kind=minecraftKind(entries,filename,profile);
  if(kind==='mod-bundle')mapZipFiles(entries,{...profile,gameId:'minecraft'},{fileName:filename},{minecraftContent:kind});
  return kind;
}

function minecraftMods(entries) {
  return entries.filter(e=>setup.configPath(e.relative)||(!DOCUMENT.test(e.relative)&&!/(?:^|\/)__MACOSX\//i.test(e.relative)));
}

function readMinecraftMod({entry,relative},profile) {
  const data=entry.getData();
  if(data.length!==entry.header.size)throw Error('Eine Minecraft-JAR ist beschädigt.');
  checkMinecraftJar(validateZip(data,LIMITS,{caseSensitivePaths:true}),relative,profile);
  return data;
}

// During installation mapZipFiles validates each nested JAR as it reads it.
function minecraftKind(entries, filename, profile) {
  const files=entries.filter(e=>!/(?:^|\/)__MACOSX\//i.test(e.relative));
  const paths=files.map(e=>e.relative.toLowerCase());
  if(!files.length)throw Error('Das Minecraft-Archiv enthält keine Dateien.');
  if(/\.jar$/i.test(filename)){
    checkMinecraftJar(files,filename,profile);
    return 'mod';
  }
  const world=paths.some(p=>/(?:^|\/)level\.dat$/.test(p));
  const metadata=files.find(e=>e.relative.toLowerCase()==='pack.mcmeta');
  const assets=paths.some(p=>p.startsWith('assets/'));
  const data=paths.some(p=>p.startsWith('data/'));
  const shaders=paths.some(p=>/^shaders\/.+\.(?:fsh|vsh|gsh|csh)$/.test(p)||p==='shaders/shaders.properties');
  if(paths.includes('modrinth.index.json')||paths.includes('manifest.json')&&files.some(f=>f.relative==='manifest.json'&&f.entry.header.size<3*1024**2&&/["']manifestType["']\s*:\s*["']minecraftModpack["']/i.test(f.entry.getData().toString('utf8'))))
    throw Error('Dieses Minecraft-Modpack bitte unter „Profile & Freunde“ als Profildatei importieren, damit Modliste und Einstellungen vollständig übernommen werden.');
  const bundle=minecraftMods(files);
  const mods=bundle.length>0&&bundle.every(e=>setup.configPath(e.relative)||(/\.jar$/i.test(e.relative)&&!/^(?:(?:client-)?overrides\/)?config\//i.test(e.relative)));
  const kinds=[world,Boolean(metadata&&assets),Boolean(metadata&&data),shaders,mods].filter(Boolean).length;
  if(kinds>1)throw Error('Das Minecraft-Archiv enthält mehrere Inhaltsarten. Bitte Welten, Shader, Ressourcen- und Datenpakete getrennt importieren.');
  if(world)return 'world';
  if(metadata){
    if(metadata.entry.header.size>1024*1024)throw Error('pack.mcmeta ist ungewöhnlich groß. Import angehalten.');
    let parsed;try{const bytes=metadata.entry.getData();if(bytes.length!==metadata.entry.header.size)throw Error();parsed=JSON.parse(bytes.toString('utf8'));}catch{throw Error('pack.mcmeta ist keine gültige JSON-Datei.');}
    if(!parsed||typeof parsed!=='object'||!parsed.pack||typeof parsed.pack!=='object')throw Error('pack.mcmeta enthält keine gültige Paketbeschreibung.');
  }
  if(metadata&&(assets||data)||shaders){
    if(files.some(e=>MINECRAFT_PACK_FORBIDDEN.test(e.relative)))throw Error('Das Minecraft-Paket enthält Programmdateien oder Skripte und wird nicht automatisch eingerichtet.');
    return shaders?'shader':assets?'resource-pack':'data-pack';
  }
  if(mods)return 'mod-bundle';
  throw Error('Minecraft-Inhalt nicht eindeutig erkannt. Unterstützt werden Mod-JARs, ZIPs mit Mod-JARs, Shaderpacks, Ressourcenpakete und Java-Welten. Datenpakete benötigen eine Zielwelt.');
}

function profileId(profile) {
  if (!profile || !/^[a-zA-Z0-9_-]{1,80}$/.test(profile.id || '') || !isGameId(profile.gameId)) {
    throw new Error('Ungültiges Spielprofil.');
  }
  return profile.id;
}

function stableModId(item, version) {
  const source = String(item.source || version.source || 'local');
  const project = String(version.projectId || item.projectId || item.id || '');
  if (!project || project.length > 500 || source.length > 50) throw new Error('Die Mod hat keine gültige Projektkennung.');
  return `mod-${sha256(Buffer.from(`${source}:${project}`)).slice(0, 24)}`;
}

function validateZip(buffer, limits = LIMITS, {caseSensitivePaths=false} = {}) {
  let zip;
  try { zip = new AdmZip(buffer); } catch { throw new Error('Das ZIP-Archiv konnte nicht gelesen werden.'); }
  const entries = zip.getEntries();
  if (!entries.length || entries.length > limits.entries) throw new Error('Das Archiv ist leer oder enthält zu viele Dateien.');
  let expanded = 0;
  const seen = new Set();
  const result = [];
  for (const entry of entries) {
    const relative = safeArchivePath(entry.entryName);
    const unixType = (entry.attr >>> 16) & 0xf000;
    if (unixType === 0xa000 || (unixType !== 0 && unixType !== 0x8000 && unixType !== 0x4000)) {
      throw new Error('Verknüpfungen und besondere Dateien sind in Mod-Archiven nicht erlaubt.');
    }
    if (entry.header.flags & 1) throw new Error('Verschlüsselte Archive können nicht geprüft und installiert werden.');
    if (entry.isDirectory) continue;
    // Minecraft JARs remain intact and use case-sensitive Java resource names.
    // Archives extracted onto Windows keep the case-insensitive collision check.
    const key = caseSensitivePaths ? relative : relative.toLowerCase();
    if (seen.has(key)) throw new Error('Das Archiv enthält doppelte Dateipfade.');
    seen.add(key);
    expanded += entry.header.size;
    const mib=n=>(n/1024**2).toLocaleString('de-DE',{maximumFractionDigits:1})+' MiB';
    if(!Number.isSafeInteger(entry.header.size)||entry.header.size<0)throw Error('Ungültige Dateigröße im Archiv: „'+relative+'“.');
    if(entry.header.size>limits.entry)throw Error('Entpackgrenzen: Die Datei „'+relative+'“ ist '+mib(entry.header.size)+' groß. Erlaubt sind höchstens '+mib(limits.entry)+' pro Datei. Installation angehalten.');
    if(expanded>limits.expanded)throw Error('Entpackgrenzen: Zusammen sind die entpackten Dateien '+mib(expanded)+' groß. Erlaubt sind höchstens '+mib(limits.expanded)+'. Installation angehalten.');
    if(entry.header.size>1024*1024&&entry.header.size/Math.max(1,entry.header.compressedSize)>limits.ratio){
      if(limits.checkedHighRatio!==true)throw Error('Entpackgrenzen: Die Datei „'+relative+'“ überschreitet das erlaubte Kompressionsverhältnis von '+limits.ratio+':1. Installation angehalten.');
      // A high ratio alone is not a bomb. Bound the *actual* decoded output,
      // then verify both the declared size and the ZIP checksum before use.
      const original=entry.getCompressedData.bind(entry),size=entry.header.size,compressedSize=entry.header.compressedSize,method=entry.header.method,crc=entry.header.crc>>>0;
      entry.getData=()=>{
        try{
          const compressed=original();
          if(compressed.length!==compressedSize||!compressed.length||![0,8].includes(method))throw Error('Ungültiger ZIP-Eintrag.');
          const data=method===0?compressed:zlib.inflateRawSync(compressed,{maxOutputLength:size});
          if(data.length!==size||(crc32(data)>>>0)!==crc)throw Error('Größe oder Prüfsumme stimmt nicht.');
          return data;
        }catch{throw Error('Entpackgrenzen: Die Datei „'+relative+'“ konnte nicht innerhalb der geprüften Größe entpackt werden. Installation angehalten.');}
      };
    }
    result.push({ entry, relative });
  }
  return result;
}

// Strip only a chain of shared enclosing folders. Stop as soon as a
// conventional Fallout data root is reached; never strip each variant separately.
function unwrapFalloutPackage(entries) {
  for(const e of entries)safeArchivePath(e.relative);
  let paths=entries.filter(e=>!DOCUMENT.test(e.relative)).map(e=>e.relative),prefix='';
  const dataRoot=/^(?:data|textures|meshes|scripts|materials|sound|music|interface|f4se|mcm|vis|strings|lodsettings)\/|^tools\/bodyslide\//i;
  while(paths.length&&paths.every(p=>p.includes('/'))&&!paths.some(p=>dataRoot.test(p))){
    const first=paths[0].split('/')[0];
    if(!paths.every(p=>p.split('/')[0].toLowerCase()===first.toLowerCase()))break;
    prefix+=first+'/';paths=paths.map(p=>p.slice(first.length+1));
  }
  if(!prefix)return entries;
  return entries.map(e=>e.relative.toLowerCase().startsWith(prefix.toLowerCase())?{...e,relative:e.relative.slice(prefix.length)}:e);
}

function mapZipFiles(entries, profile, item, {unwrapPackageRoot=false,fomodSelected=false,archiveData,minecraftContent}={}) {
  assertInstallable(profile.gameId);
  if(profile.gameId==='satisfactory')return satisfactory.inspect(entries,profile,item).mapped;
  if(profile.gameId==='steam-613100')return require('./houseflipper-install').mapHouseFiles(entries,item);
  if (profile.gameId === 'minecraft') {
    const kind=minecraftContent||minecraftKind(entries,item.fileName||item.name||'archive.zip',profile);
    if(kind==='world')throw Error('Minecraft-Welten bitte über „Eigene Mod hinzufügen“ oder „Karte importieren“ einrichten.');
    if(kind==='data-pack')throw Error('Dieses Datenpaket gehört in eine bestimmte Minecraft-Welt. Bitte die Zielwelt auswählen; ein allgemeiner Profilimport wäre falsch.');
    if(kind==='shader'||kind==='resource-pack'){
      if(!Buffer.isBuffer(archiveData))throw Error('Die Originaldatei des Minecraft-Pakets fehlt.');
      const name=safeArchivePath(path.posix.basename(item.fileName||item.name||'paket.zip'));
      if(!/\.zip$/i.test(name))throw Error('Shader- und Ressourcenpakete müssen als ZIP vorliegen.');
      return [{path:(kind==='shader'?'shaderpacks/':'resourcepacks/')+name,data:archiveData}];
    }
    const content = minecraftMods(entries).filter(e=>!setup.configPath(e.relative));
    const configs=setup.defaults(entries);
    if ((!content.length&&!configs.length) || content.some(e => !/\.jar$/i.test(e.relative))) throw new Error('Dieses Minecraft-ZIP ist kein eindeutiges Paket aus Mod-JARs und Einstellungen.');
    const names = new Set();
    return configs.concat(content.map(({ entry, relative }) => {
      const name = path.posix.basename(relative);
      if (names.has(name.toLowerCase())) throw new Error('Doppelte Minecraft-JAR im Archiv.');
      names.add(name.toLowerCase());
      const data = readMinecraftMod({entry,relative},profile);
      return { path: `mods/${safeArchivePath(name)}`, data };
    }));
  }
  if(profile.gameId==='fallout4'){if(require('./fomod').parse(entries))throw Error('Dieses Fallout-Archiv enthält einen FOMOD-Auswahlinstaller. Bitte die Installationsauswahl verwenden.');entries=require('./fomod').passiveEntries(entries);}
  if (adapterFor(profile.gameId)==='bepinex' && entries.some(x => /(?:^|\/)[^/]+_Data\//i.test(x.relative) || /(?:^|\/)[^/]+\.assets$/i.test(x.relative))) {
    throw new Error('Dieses Archiv ersetzt Unity-Spieldateien. Der Zielpfad ist nicht sicher als BepInEx-Mod erkennbar; bitte die Projektanleitung für eine manuelle Einrichtung verwenden.');
  }
  if(profile.gameId==='fallout4'&&unwrapPackageRoot)entries=unwrapFalloutPackage(entries);
  const explicitDataRoot=profile.gameId==='fallout4'&&!fomodSelected?require('./data-layout').explicitRoot(entries):null;
  if(explicitDataRoot){const prefix=explicitDataRoot+'/';entries=entries.filter(e=>e.relative.toLowerCase().startsWith(prefix.toLowerCase())).map(e=>({...e,relative:'Data/'+e.relative.slice(prefix.length)}));}
  const slug = String(item.name || 'Mod').replace(/[^a-z0-9_.-]/gi, '_').slice(0, 70) || 'Mod';
  const mapped = [];
  const seen = new Set();
  for (const { entry, relative: original } of entries) {
    if (DOCUMENT.test(original)&&!fomodSelected&&!explicitDataRoot) continue;
    let relative = fomodSelected?safeArchivePath(original):original;
    if (FORBIDDEN.test(relative)) throw new Error('Das Mod-Archiv enthält einen ausführbaren Installer oder ein Startskript. Automatische Installation angehalten.');
    if (profile.gameId === 'fallout4') {
      const dataAt = relative.toLowerCase().indexOf('data/');
      if (dataAt === 0 || (!fomodSelected && !explicitDataRoot && !unwrapPackageRoot && dataAt > 0 && relative[dataAt - 1] === '/')) relative = relative.slice(dataAt + 5);
      if (/^(?:textures|meshes|scripts|materials|sound|music|interface|f4se|vis|strings|lodsettings)\//i.test(relative)
        || /^mcm\/(?:config|settings)\/.+\.(?:json|ini|cfg|txt|xml|swf|png|jpg|jpeg|dds|tga|svg)$/i.test(relative)
        || /^tools\/bodyslide\/.+\.(?:xml|osp|osd|bsd|nif|tri|dds|png|jpg|jpeg|tga|obj|txt|json|ini|cfg)$/i.test(relative)
        || /^[^/]+\.(?:esp|esm|esl|ba2|bsa)$/i.test(relative)
        || (fomodSelected===true||Boolean(explicitDataRoot))&&!/^tools(?:\/|$)/i.test(relative)&&/\.(?:xml|json|ini|cfg|toml|yaml|yml|txt|nif|tri|dds|png|jpg|jpeg|tga|bmp|svg|swf|hkx|xsd)$/i.test(relative)
        || fomodSelected===true&&/^[^/]+\.dll$/i.test(relative)) relative = `Data/${relative}`;
      else {if(fomodSelected)throw Error(`Nicht unterstütztes FOMOD-Datenziel: „${original}“. Diese Datei benötigt eine unterstützte Installationsstruktur.`);const error=new Error(`Der Installationspfad für „${original}“ ist nicht eindeutig. Bitte den Datenordner im Archiv auswählen.`);error.code='FALLOUT_LAYOUT_REQUIRED';throw error;}
    } else {
      // Official BepInEx pack puts loader files under BepInExPack/.
      const roots=['BepInExPack',...(registry.get(profile.gameId)?.packRoots||[])];
      const prefix=roots.find(root=>relative.toLowerCase().startsWith(root.toLowerCase()+'/'));
      if(prefix)relative=relative.slice(prefix.length+1);
      // Official Windows loader packs can include Linux helper scripts; do not
      // install or run those on Windows, and never classify them as plugins.
      if(prefix&&/^(?:start_game_bepinex\.sh|start_server_bepinex\.sh|start_game_bepinex\.sh\.in)$/i.test(relative))continue;
      if (/^(?:BepInEx|doorstop_libs|dotnet)\//i.test(relative)
        || /^(?:winhttp\.dll|version\.dll|doorstop_config\.ini|\.doorstop_version)$/i.test(relative)) {
        // Preserve explicit profile-root loader layout.
      } else if (/^plugins\//i.test(relative)) relative = `BepInEx/${relative}`;
      else if (/^config\//i.test(relative)) relative = `BepInEx/${relative}`;
      else if (/^patchers\//i.test(relative)) relative = `BepInEx/${relative}`;
      else if (/\.(?:cfg|ini)$/i.test(relative) && !relative.includes('/')) relative = `BepInEx/config/${relative}`;
      else relative = `BepInEx/plugins/${slug}/${relative}`;
    }
    relative = safeArchivePath(relative);
    if (seen.has(relative.toLowerCase())) throw new Error('Mehrere Archivdateien würden denselben Installationspfad überschreiben.');
    seen.add(relative.toLowerCase());
    let buffer;
    try { buffer = entry.getData(); } catch { throw new Error('Eine Archivdatei ist beschädigt oder hat eine ungültige Prüfsumme.'); }
    if (buffer.length !== entry.header.size || buffer.length > limitsFor(profile.gameId).entry) throw new Error('Ungültige entpackte Dateigröße.');
    mapped.push({ path: relative, data: buffer });
  }
  if (!mapped.length) throw new Error('Dieses Archiv enthält keine unterstützten Mod-Dateien.');
  return mapped;
}

async function writeAtomic(file, value) {
  const temporary = `${file}.${crypto.randomUUID()}.tmp`;
  await fs.mkdir(path.dirname(file), { recursive: true });
  try { await fs.writeFile(temporary, value, { mode: 0o600 }); await fs.rename(temporary, file); }
  finally { await fs.rm(temporary, { force: true }); }
}

async function readManifest(file) {
  let text;
  try { text = await fs.readFile(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return { schema: 1, mods: {}, retainedConfigs: {} }; throw e; }
  let manifest;
  try { manifest = JSON.parse(text); } catch { throw new Error('Die Installationsübersicht ist beschädigt. Vor Änderungen bitte die Sicherung prüfen.'); }
  if (![1,2,3,4,5,6,7,8].includes(manifest.schema) || (manifest.schema>=2&&manifest.assetLayers!==1) || (manifest.schema>=3&&manifest.toolConfigLayers!==1) || (manifest.schema>=4&&manifest.bodySlideResourceLayers!==1) || (manifest.schema>=5&&manifest.f4seConfigLayers!==1) || (manifest.schema>=6&&manifest.aafXmlLayers!==1) || (manifest.schema>=7&&manifest.pluginLayers!==1) || (manifest.schema>=8&&manifest.scriptLayers!==1) || !manifest.mods || typeof manifest.mods !== 'object' || Array.isArray(manifest.mods)) throw new Error('Ungültige Installationsübersicht.');
  for (const [id, mod] of Object.entries(manifest.mods)) {
    if (!/^mod-[a-f0-9]{24}$/.test(id) || !Array.isArray(mod.files)) throw new Error('Ungültige Installationsübersicht.');
    if(mod.toolConfigPriorityReviewed!==undefined&&mod.toolConfigPriorityReviewed!==true)throw Error('Ungültige Werkzeug-Konfigurationsentscheidung.');
    if(mod.bodySlideResourcePriorityReviewed!==undefined&&mod.bodySlideResourcePriorityReviewed!==true)throw Error('Ungültige BodySlide-Dateientscheidung.');
    if(mod.f4seConfigPriorityReviewed!==undefined&&mod.f4seConfigPriorityReviewed!==true)throw Error('Ungültige F4SE-Konfigurationsentscheidung.');
    for (const file of mod.files) {
      safeArchivePath(file.path);
      if (!/^[a-f0-9]{64}$/.test(file.sha256 || '')) throw new Error('Ungültige Datei-Prüfsumme in der Installationsübersicht.');
    }
  }
  if (manifest.retainedConfigs !== undefined && (!manifest.retainedConfigs || typeof manifest.retainedConfigs !== 'object' || Array.isArray(manifest.retainedConfigs))) throw new Error('Ungültige Konfigurationssicherung.');
  for (const [relative, config] of Object.entries(manifest.retainedConfigs || {})) {
    safeArchivePath(relative);
    if (!CONFIG.test(relative) || !/^mod-[a-f0-9]{24}$/.test(config.modId || '')
      || typeof config.backup !== 'string' || !config.backup.startsWith(`retained-configs/${config.modId}/`)
      || !/^[a-f0-9]{64}$/.test(config.sha256 || '')) throw new Error('Ungültige Konfigurationssicherung.');
    safeArchivePath(config.backup);
  }
  if(manifest.assetLayers!==undefined&&manifest.assetLayers!==1)throw Error('Unbekannte Mod-Dateiverwaltung.');
  if(manifest.toolConfigLayers!==undefined&&manifest.toolConfigLayers!==1)throw Error('Unbekannte Werkzeug-Konfigurationsverwaltung.');
  if(manifest.bodySlideResourceLayers!==undefined&&manifest.bodySlideResourceLayers!==1)throw Error('Unbekannte BodySlide-Dateiverwaltung.');
  if(manifest.f4seConfigLayers!==undefined&&manifest.f4seConfigLayers!==1)throw Error('Unbekannte F4SE-Konfigurationsverwaltung.');
  if(manifest.aafXmlLayers!==undefined&&manifest.aafXmlLayers!==1)throw Error('Unbekannte AAF-XML-Dateiverwaltung.');
  if(manifest.pluginLayers!==undefined&&manifest.pluginLayers!==1)throw Error('Unbekannte Fallout-Plugin-Dateiverwaltung.');
  if(manifest.scriptLayers!==undefined&&manifest.scriptLayers!==1)throw Error('Unbekannte Fallout-Skript-Dateiverwaltung.');
  for(const m of Object.values(manifest.mods))assetLayers.rank(m);
  manifest.retainedConfigs ||= {};
  return manifest;
}

async function recoverTransactions(paths) {
  const recoveryRoot = path.join(paths.base, 'recovery');
  let transactions;
  try { transactions = await fs.readdir(recoveryRoot); } catch (e) { if (e.code === 'ENOENT') return; throw e; }
  for (const name of transactions) {
    if (!/^[a-f0-9-]{36}$/.test(name)) throw new Error('Unbekannte Wiederherstellungsdatei im Profil.');
    const directory = await ensureNoSymlinks(paths.base, `recovery/${name}`, { allowMissing: false });
    let journal;
    try { journal = JSON.parse(await fs.readFile(path.join(directory, 'journal.json'), 'utf8')); }
    catch (e) { if (e.code === 'ENOENT') { await fs.rm(directory, { recursive: true, force: true }); continue; } throw new Error('Eine unterbrochene Installation muss manuell aus der Profilsicherung wiederhergestellt werden.'); }
    if (journal.schema !== 1 || !Array.isArray(journal.files) || journal.files.length > (journal.root==='profile'?4:1)*LIMITS.entries
      || !(journal.root === 'profile' || journal.root === 'files' || /^disabled\/mod-[a-f0-9]{24}$/.test(journal.root))) throw new Error('Ungültiges Wiederherstellungsprotokoll.');
    const filesRoot = journal.root==='profile'?paths.base:await ensureNoSymlinks(paths.base, journal.root);
    // Validate every current and backup file before changing any of them. A user
    // edit after the interruption must not be overwritten by recovery.
    const operations = [];
    for (const file of journal.files) {
      if(journal.root==='profile'&&!/^(?:files\/|disabled\/mod-[a-f0-9]{24}\/)/.test(file.path))throw Error('Ungültiger Profil-Wiederherstellungspfad.');
      const target = await ensureNoSymlinks(filesRoot, file.path);
      let current;
      try { current = await fs.readFile(target); } catch (e) { if (e.code !== 'ENOENT') throw e; }
      const currentHash = current ? sha256(current) : null;
      if (current && currentHash !== file.after && currentHash !== file.before) throw new Error(`Wiederherstellung angehalten: „${file.path}“ wurde nach dem Abbruch verändert.`);
      let before = null;
      if (file.hadBefore) {
        const backup = await ensureNoSymlinks(directory, `before/${file.path}`, { allowMissing: false });
        before = await fs.readFile(backup);
        if (sha256(before) !== file.before) throw new Error('Die Wiederherstellungssicherung ist beschädigt.');
      }
      operations.push({ target, before });
    }
    for (const operation of operations.reverse()) {
      if (operation.before === null) await fs.rm(operation.target, { force: true });
      else await writeAtomic(operation.target, operation.before);
    }
    if (journal.hadManifest) {
      const backupManifest = await ensureNoSymlinks(directory, 'manifest-before.json', { allowMissing: false });
      await writeAtomic(paths.manifest, await fs.readFile(backupManifest));
    } else await fs.rm(paths.manifest, { force: true });
    await fs.rm(directory, { recursive: true, force: true });
  }
}

async function applyTransaction(paths, filesRoot, changes, manifest) {
  if(changes.length>(filesRoot===paths.base?4:1)*LIMITS.entries)throw Error('Die Änderung enthält zu viele Dateischritte. Das Profil bleibt erhalten.');
  const directory = path.join(paths.base, 'recovery', crypto.randomUUID());
  await fs.mkdir(directory, { recursive: true });
  const journal = { schema: 1, root: filesRoot===paths.base?'profile':path.relative(paths.base, filesRoot).split(path.sep).join('/'), files: [], hadManifest: false };
  try {
    try { await fs.copyFile(paths.manifest, path.join(directory, 'manifest-before.json')); journal.hadManifest = true; }
    catch (e) { if (e.code !== 'ENOENT') throw e; }
    for (const change of changes) {
      if (change.before !== null) {
        const backup = await ensureNoSymlinks(directory, `before/${change.path}`);
        await fs.mkdir(path.dirname(backup), { recursive: true });
        await fs.writeFile(backup, change.before, { flag: 'wx', mode: 0o600 });
      }
      journal.files.push({ path: change.path, hadBefore: change.before !== null,
        before: change.before === null ? null : sha256(change.before), after: change.data === null ? null : sha256(change.data) });
    }
    await writeAtomic(path.join(directory, 'journal.json'), JSON.stringify(journal));
  } catch (error) { await fs.rm(directory, { recursive: true, force: true }); throw error; }
  try {
    for (const change of changes) {
      const target = await ensureNoSymlinks(filesRoot, change.path);
      await fs.mkdir(path.dirname(target), { recursive: true });
      if (change.data === null) await fs.rm(target, { force: true });
      else await writeAtomic(target, change.data);
    }
    await writeAtomic(paths.manifest, JSON.stringify(manifest, null, 2));
    await fs.rm(directory, { recursive: true, force: true });
  } catch (error) {
    try { await recoverTransactions(paths); }
    catch { throw new Error('Installation fehlgeschlagen; die Wiederherstellung war unvollständig. Sicherungen im Profilordner recovery behalten und Profil vor dem Spielstart prüfen.'); }
    throw error;
  }
}

class Installer {
  constructor({ dataDir, onProgress = () => {}, scanRequired = true, fetch, lookup, scanner = scanWithDefender, decorateRecord, getGame, reviewAssetConflict, reviewTool } = {}) {
    if (!dataDir || !path.isAbsolute(dataDir)) throw new Error('Ein absoluter Datenordner wird benötigt.');
    this.dataDir = dataDir; this.onProgress = onProgress; this.scanRequired = scanRequired;
    this.fetch = fetch; this.lookup = lookup; this.scanner = scanner; this.decorateRecord=decorateRecord;
    this.getGame=getGame;this.reviewAssetConflict=reviewAssetConflict;this.reviewTool=reviewTool;
    this.pending = new Map(); this.prepared=new WeakMap();
  }

  paths(profile) {
    const id = profileId(profile);
    const base = path.join(this.dataDir, 'profiles', id);
    return { base, files: path.join(base, 'files'), manifest: path.join(base, 'install-manifest.json') };
  }

  async locked(profile, fn) {
    const id = profileId(profile);
    const prior = this.pending.get(id) || Promise.resolve();
    const task = prior.catch(() => {}).then(async () => {
      const paths = this.paths(profile);
      await ensureNoSymlinks(this.dataDir, `profiles/${id}`);
      await fs.mkdir(paths.base, { recursive: true });
      const lockPath = path.join(paths.base, 'install.lock');
      let lock;
      try { lock = await fs.open(lockPath, 'wx', 0o600); }
      catch (e) {
        if (e.code !== 'EEXIST') throw e;
        let stale = false;
        try {
          const metadata = JSON.parse(await fs.readFile(lockPath, 'utf8'));
          if (Number.isSafeInteger(metadata.pid) && metadata.pid > 0 && metadata.pid !== process.pid) {
            try { process.kill(metadata.pid, 0); } catch (error) { stale = error.code === 'ESRCH'; }
          }
        } catch { /* A lock of unknown origin must not be removed automatically. */ }
        if (!stale) throw new Error('Für dieses Profil läuft bereits eine Installation. Nach einem Absturz muss die Sperrdatei install.lock geprüft werden.');
        await fs.rm(lockPath); lock = await fs.open(lockPath, 'wx', 0o600);
      }
      await lock.writeFile(JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }));
      try { await recoverTransactions(paths); return await fn(paths); }
      finally { await lock.close(); await fs.rm(lockPath, { force: true }); }
    });
    this.pending.set(id, task);
    try { return await task; } finally { if (this.pending.get(id) === task) this.pending.delete(id); }
  }

  emit(profile, phase, message, percent) { this.onProgress({ profileId: profile.id, phase, message, percent }); }

  async satisfactoryTarget(profile){
    if(!this.getGame)return {build:profile.gameVersion,store:profile.store};
    const game=await this.getGame(profile.gameId);
    const target=await require('./satisfactory-game').inspectGame(game?.folder);
    if(target.build!==String(profile.gameVersion))throw Error('Der Satisfactory-Build hat sich geändert. Bitte zuerst die Profilversion prüfen.');
    return target;
  }

  async install({ profile, item, version, prepareOnly=false, assetPriority, dataLayout }) {
    profileId(profile); assertInstallable(profile.gameId);
    if (!item || !version || typeof version.downloadUrl !== 'string') throw new Error('Für diese Version ist kein direkter Download verfügbar. Bitte den Download auf der Quellseite bestätigen.');
    if (item.gameId && item.gameId !== profile.gameId) throw new Error('Diese Mod gehört zu einem anderen Spiel.');
    if (version.compatible === 'no') throw new Error(version.reason || 'Diese Mod-Version ist mit dem Profil nicht kompatibel.');
    const id = stableModId(item, version);
    const filename = path.basename(String(version.fileName || ''));
    const checkUrl=profile.gameId==='satisfactory'?satisfactory.downloadGuard(item,version):item.source==='nexus'?require('./source-policy').nexusUrl:null;
    if(checkUrl&&(safeArchivePath(filename)!==filename||filename!==version.fileName))throw Error('Ungültiger Dateiname der Quelle.');
    if(profile.gameId==='minecraft'&&(filename!==version.fileName||safeArchivePath(filename)!==filename||filename.includes('/')))throw Error('Ungültiger Minecraft-Dateiname der Quelle.');
    if (!supported(profile.gameId,filename)) throw new Error('Automatisch unterstützt werden derzeit ZIP-Archive und Minecraft-JAR-Dateien. Andere Formate benötigen einen manuellen Import.');
    return this.locked(profile, async paths => {
      const stage = path.join(paths.base, 'staging', crypto.randomUUID());
      await fs.mkdir(stage, { recursive: true });
      const archive = path.join(stage, filename);
      try {
        this.emit(profile, 'download', `${item.name || 'Mod'} wird heruntergeladen …`, 0);
        if(profile.gameId==='minecraft'&&['modrinth','curseforge'].includes(item.source)){
          const h=version.hashes||{};
          if(!(/^[a-f0-9]{128}$/i.test(h.sha512||'')||/^[a-f0-9]{64}$/i.test(h.sha256||'')||
              item.source==='curseforge'&&/^[a-f0-9]{40}$/i.test(h.sha1||'')))
            throw Error('Für „'+item.name+'“ fehlt die Prüfsumme der Quelle. Der automatische Download wurde angehalten.');
        }
        const download = await downloadToFile(version.downloadUrl, archive, { fetch: this.fetch, lookup: this.lookup, checkUrl,
          maxBytes:limitsFor(profile.gameId).download,timeout:limitsFor(profile.gameId).timeout, onProgress: p => this.emit(profile, 'download', `${item.name || 'Mod'} wird heruntergeladen …`, p.percent) });
        const integrityVerified = verifyHashes(download.hashes, version.hashes);
        if(item.source==='nexus')require('./source-policy').checkNexusFile(version,profile.gameId,download.finalUrl,download.bytes);
        if(profile.gameId==='satisfactory'&&(version.fileSize??version.size)!=null&&Number(version.fileSize??version.size)!==download.bytes)throw Error('Die FICSIT-Dateigröße stimmt nicht mit der Quelle überein.');
        return await this.prepareAndCommit({ profile, item, version, id, archive, stage, paths,
          hashes: download.hashes, integrityVerified, bytes: download.bytes, prepareOnly, assetPriority, dataLayout });
      } finally { await fs.rm(stage, { recursive: true, force: true }); }
    });
  }

  async importArchive({ profile, filePath, fileName, metadata = {}, prepareOnly=false }) {
    profileId(profile); assertInstallable(profile.gameId);
    if (!path.isAbsolute(filePath || '')) throw new Error('Ungültiger Importpfad.');
    const stat = await fs.lstat(filePath);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > limitsFor(profile.gameId).download) throw new Error('Die Importdatei ist ungültig oder zu groß.');
    const filename = fileName ? safeArchivePath(fileName) : path.basename(filePath);
    if(profile.gameId==='satisfactory'&&safeArchivePath(filename)!==filename)throw Error('Ungültiger Satisfactory-Dateiname.');
    if (filename.includes('/')) throw new Error('Ungültiger Importname.');
    if (!supported(profile.gameId,filename)) throw new Error('Bitte eine ZIP- oder Minecraft-JAR-Datei auswählen.');
    return this.locked(profile, async paths => {
      const stage = path.join(paths.base, 'staging', crypto.randomUUID());
      await fs.mkdir(stage, { recursive: true });
      const archive = path.join(stage, filename);
      try {
        await fs.copyFile(filePath, archive, fs.constants?.COPYFILE_EXCL || 1);
        const { bytes, hashes } = await fileHashes(archive, limitsFor(profile.gameId).download);
        const hash = hashes.sha256;
        const item = metadata.item || { id: filename.toLowerCase(), projectId: filename.toLowerCase(), name: filename.replace(/\.(zip|jar)$/i, ''), source: 'local', gameId: profile.gameId, icon: publicUrl(metadata.icon), url: publicUrl(metadata.url), originSource: metadata.originSource };
        const version = metadata.version || { id: hash.slice(0, 20), version: 'Manueller Import', fileName: filename, compatible: 'unknown' };
        if (item.gameId !== profile.gameId || version.compatible === 'no') throw new Error('Die heruntergeladene Mod passt nicht zu diesem Profil.');
        const integrityVerified = verifyHashes(hashes, version.hashes);
        return await this.prepareAndCommit({ profile, item, version, id: stableModId(item, version), archive, stage,
           paths, hashes, integrityVerified, bytes, fomod:metadata.fomod, assetPriority:metadata.assetPriority, dataLayout:metadata.dataLayout, allowUnmodifiedConfigRemoval:metadata.allowUnmodifiedConfigRemoval===true, prepareOnly });
      } finally { await fs.rm(stage, { recursive: true, force: true }); }
    });
  }

  async prepareAndCommit({ profile, item, version, id, archive, stage, paths, hashes, integrityVerified, bytes, fomod, assetPriority, dataLayout, allowUnmodifiedConfigRemoval=false, prepareOnly=false }) {
    this.emit(profile, 'scan', 'Archiv und Dateiliste werden geprüft …');
    const [observed, initialEntries] = await Promise.all([
      fileHashes(archive, limitsFor(profile.gameId).download), entriesFor(archive,profile.gameId)
    ]);
    if (observed.bytes !== bytes || observed.hashes.sha256 !== hashes.sha256) throw new Error('Das Archiv wurde nach der Prüfung verändert.');
    const archiveData = profile.gameId==='minecraft' ? await fs.readFile(archive) : null;
    let entries = initialEntries;
    const minecraftContent=profile.gameId==='minecraft'?minecraftKind(entries,path.basename(archive),profile):null;
    if(profile.gameId==='minecraft'&&item.source==='curseforge'&&!['mod','mod-bundle'].includes(minecraftContent))
      throw Error('Die CurseForge-Datei enthält keine erkennbare Minecraft-Mod oder Mod-Konfiguration.');
    if(item.source==='modrinth'&&item.projectType&&({mod:['mod','mod-bundle'],shader:['shader'],resourcepack:['resource-pack']}[item.projectType]||[]).includes(minecraftContent)===false)
      throw Error('Die heruntergeladene Datei passt nicht zur bei Modrinth angegebenen Minecraft-Inhaltsart.');
    let f4seMapped,f4sePin;
    if(profile.gameId==='fallout4'){const f4se=require('./f4se'),hash=observed.hashes.sha256;f4sePin=f4se.identify(hash);f4seMapped=f4se.mapArchive(entries,hash);}
    if(f4seMapped)await require('./f4se').checkRuntime(await this.getGame?.(profile.gameId),f4sePin);
    let fomodSelection;
    if(profile.gameId==='fallout4'){const model=require('./fomod').parse(entries);if(model){if(!fomod){const error=Error('FOMOD-Auswahl erforderlich. Bitte unter Downloads die Installation anpassen.');error.code='FOMOD_REQUIRED';throw error;}await require('./fallout-environment').assertEvidence({profile,game:await this.getGame?.(profile.gameId),dataDir:this.dataDir},fomod.context?.runtimeEvidence);const evaluated=require('./fomod').evaluate(model,fomod.choices,fomod.context);entries=require('./fomod').selectedEntries(model,evaluated,{acknowledgeMissing:fomod.acknowledgeMissing===true});fomodSelection={choices:fomod.choices,xmlHash:model.xmlHash};}else entries=require('./fomod').passiveEntries(entries);}
    const metadataOnly=require('./metadata-package').metadataPackage(entries,profile,item,version);
    if(dataLayout){if(profile.gameId!=='fallout4'||fomodSelection||f4seMapped||metadataOnly)throw Error('Diese Datenzuordnung gilt nur für normale Fallout-Pakete ohne eigenen Installer.');dataLayout=require('./data-layout').validate(dataLayout,hashes.sha256);}
    const tool=profile.gameId==='fallout4'&&!f4seMapped&&!dataLayout?require('./bodytool').plan(unwrapFalloutPackage(entries)):null;
    let mapped,sml,targetGame;
    if(profile.gameId==='satisfactory'){
      targetGame=await this.satisfactoryTarget(profile);
      if(item.source==='ficsit'&&(!integrityVerified||!/^[a-f0-9]{64}$/i.test(version.hashes?.sha256||'')))throw Error('Die FICSIT-Prüfsumme fehlt.');
      sml=satisfactory.inspect(entries,profile,item,version,targetGame.store);
      mapped=sml.mapped;
      if(item.source==='local'){
        item={...item,name:sml.name,id:sml.info.reference,projectId:sml.info.reference};
        version={...version,version:sml.version,projectId:sml.info.reference};
        id=stableModId(item,version);
      }
    }else if(tool)mapped=tool.files;
    else if(metadataOnly)mapped=[];
    else if(f4seMapped){if(dataLayout)throw Error('F4SE benötigt seine geprüfte Originalstruktur.');mapped=f4seMapped;}
    else if (/\.jar$/i.test(archive)) {
      if (profile.gameId !== 'minecraft') throw new Error('JAR-Mods sind nur für Minecraft unterstützt.');
      mapped = [{ path: `mods/${safeArchivePath(path.basename(archive))}`, data: archiveData }, ...setup.defaults(entries,true)];
    } else if(dataLayout){if(profile.gameId!=='fallout4'||fomodSelection)throw Error('Diese Datenzuordnung gilt nur für normale Fallout-Pakete.');dataLayout=require('./data-layout').validate(dataLayout,hashes.sha256);mapped=require('./data-layout').plan(entries,dataLayout.root).mapped;}
    else mapped = mapZipFiles(entries, profile, {...item,fileName:path.basename(archive)}, {unwrapPackageRoot:profile.gameId==='fallout4'&&!fomodSelection,fomodSelected:Boolean(fomodSelection),archiveData,minecraftContent});
    if(profile.gameId==='minecraft'&&minecraftContent==='mod-bundle'&&!mapped.some(f=>/^mods\//i.test(f.path))){
      const old=(await readManifest(paths.manifest)).mods[id];
      if(old?.files.some(f=>/^mods\//i.test(f.path)))throw Error('Eine reine Konfiguration kann keine installierte Mod ersetzen.');
    }
    const unpacked = path.join(stage, 'checked-files');
    for (const [index, file] of mapped.entries()) {
      const target = await ensureNoSymlinks(unpacked, file.path);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, file.data, { flag: 'wx', mode: 0o600 });
      if ((index + 1) % 50 === 0 || index + 1 === mapped.length) this.emit(profile, 'scan', `Moddateien vorbereitet (${index + 1}/${mapped.length}) …`);
    }
    this.emit(profile, 'scan', 'Dateien werden vor der Installation geprüft …');
    const scan = await this.scanner(stage);
    if (!scan || !['no-threat-detected', 'unavailable', 'error', 'blocked'].includes(scan.status)) throw new Error('Die Virenprüfung lieferte kein gültiges Ergebnis.');
    if (scan.status === 'blocked' || scan.status === 'error') throw new Error(scan.message || 'Virenprüfung fehlgeschlagen. Installation angehalten.');
    const required = typeof this.scanRequired === 'function' ? this.scanRequired() : this.scanRequired;
    if (required && scan.status !== 'no-threat-detected') throw new Error('Virenprüfung nicht verfügbar. Installation angehalten. Microsoft Defender aktivieren oder in den Einstellungen ungeprüfte Installationen ausdrücklich erlauben.');
    if(tool){if(!this.reviewTool)throw Error('Dieses Werkzeug enthält Windows-Programme. Eine ausdrückliche Werkzeugbestätigung ist erforderlich.');const approved=await this.reviewTool({profileName:profile.name,name:item.name||'BodySlide-Werkzeug',archiveSha256:hashes.sha256,source:item.source||'local',url:publicUrl(item.url),programs:tool.programs,scanStatus:scan.status});if(approved!==true){const error=Error('Werkzeug-Einrichtung abgebrochen. Der Originaldownload bleibt erhalten.');error.code='TOOL_CANCELLED';throw error;}if(sha256(await fs.readFile(archive))!==hashes.sha256)throw Error('Das Werkzeugarchiv wurde nach der Prüfung verändert.');}
    const record = { id, source: item.source || version.source || 'local', gameId: profile.gameId,
      projectId: String(version.projectId || item.projectId || item.id), author:String(item.author||'').slice(0,200), name: String(item.name || 'Mod').slice(0, 200),
      icon: publicUrl(item.icon), url: publicUrl(item.url), ...(item.originSource ? { originSource: String(item.originSource).slice(0, 40) } : {}),
      version: String(version.version || version.name || 'Unbekannt'), versionId: String(version.id || ''),
      fileName: version.fileName || path.basename(archive), hashes,
      integrityVerified, scan, compatible: version.compatible || 'unknown', enabled: true,
      dependencies: Array.isArray(version.dependencies) ? version.dependencies : [], bytes,
      installedAt: new Date().toISOString(), files: [] };
    if(minecraftContent)record.contentType=minecraftContent;
    if(sml){
      record.satisfactory=sml.info;record.dependencies=sml.info.dependencies;
      if(!prepareOnly)satisfactory.assertProfile({...profile,mods:[...(profile.mods||[]).filter(m=>m.id!==record.id),record]},targetGame);
    }
    if(item.projectType&&profile.gameId==='minecraft')record.projectType=item.projectType;
    if(tool)record.toolReview={kind:'bodyslide',basis:'user-reviewed',archiveSha256:hashes.sha256,programs:tool.programs};if(dataLayout)record.dataLayout=dataLayout;
    if(assetPriority!==undefined){if(profile.gameId!=='fallout4')throw Error('Dateivorrang ist nur für Fallout-Spieldateien unterstützt.');record.assetPriority=assetLayers.priority(assetPriority);}
    if(fomodSelection)record.fomodSelection=fomodSelection;
    if(metadataOnly)record.metadataOnly=true;
    if(this.decorateRecord)await this.decorateRecord({record,item,version,archive});
    if(prepareOnly){const receipt=Object.freeze({record:Object.freeze(JSON.parse(JSON.stringify(record))),files:Object.freeze(mapped.map(f=>Object.freeze({path:f.path,sha256:sha256(f.data),size:f.data.length})))});this.prepared.set(receipt,{profileId:profile.id,record:JSON.parse(JSON.stringify(record)),mapped,contextEvidence:fomod?.context?.runtimeEvidence?JSON.parse(JSON.stringify(fomod.context.runtimeEvidence)):null});return receipt;}
    this.emit(profile, 'install', `${record.name} wird ins Profil installiert …`);
    if(fomod?.context?.runtimeEvidence)await require('./fallout-environment').assertEvidence({profile,game:await this.getGame?.(profile.gameId),dataDir:this.dataDir},fomod.context.runtimeEvidence);

    if(f4seMapped)await require('./f4se').checkRuntime(await this.getGame?.(profile.gameId),f4sePin);
    await this.commitFiles(paths, record, mapped, {allowUnmodifiedConfigRemoval});
    this.emit(profile, 'prepare', 'Dateien für '+record.name+' vorbereitet. Profilprüfung folgt.');
    return record;
  }

  async prepareInstall(args){return this.install({...args,prepareOnly:true});}
  async prepareImport(args){return this.importArchive({...args,prepareOnly:true});}
  forgetPrepared(receipt){this.prepared.delete(receipt);}
  preparedFor(profile,receipt){const p=this.prepared.get(receipt);if(!p||p.profileId!==profile.id)throw Error('Ungültige oder verbrauchte Paketvorbereitung.');return p;}
  async releaseObsolete({profile,receipt}){
    const p=this.preparedFor(profile,receipt);
    return this.locked(profile,async paths=>{
      const manifest=await readManifest(paths.manifest),old=manifest.mods[p.record.id];if(!old)return null;
      const incoming=new Set(p.mapped.map(f=>f.path.toLowerCase()));
      const retained=old.files.filter(f=>incoming.has(f.path.toLowerCase())||CONFIG.test(f.path)||profile.gameId==='fallout4'&&assetLayers.isAsset(f.path));
      if(retained.length===old.files.length)return null;
      const root=old.enabled===false?path.join(paths.base,'disabled',old.id):paths.files,mapped=[];
      for(const f of retained){const data=profile.gameId==='fallout4'&&manifest.assetLayers===1&&assetLayers.isAsset(f.path)&&(!assetLayers.isToolConfig(f.path)||manifest.toolConfigLayers===1)&&(!assetLayers.isBodySlideResource(f.path)||manifest.bodySlideResourceLayers===1)&&(!assetLayers.isF4SEConfig(f.path)||manifest.f4seConfigLayers===1)&&(!assetLayers.isAafXml(f.path)||manifest.aafXmlLayers===1)&&(!assetLayers.isPlugin(f.path)||manifest.pluginLayers===1)&&(!assetLayers.isScript(f.path)||manifest.scriptLayers===1)?await assetLayers.cached(paths,f):await fs.readFile(await ensureNoSymlinks(root,f.path,{allowMissing:false}));mapped.push({path:f.path,data,preservedConfig:CONFIG.test(f.path)});}
      const interim={...old,files:[]};await this.commitFiles(paths,interim,mapped);return interim;
    });
  }
  async commitPrepared({profile,receipt}){
    const p=this.preparedFor(profile,receipt);this.prepared.delete(receipt);
    return this.locked(profile,async paths=>{
      const record=JSON.parse(JSON.stringify(p.record)),mapped=[...p.mapped];
      if(profile.gameId==='satisfactory'){
        const target=await this.satisfactoryTarget(profile);
        satisfactory.assertTarget(record.satisfactory,target.build,target.store);
      }
      const manifest=await readManifest(paths.manifest),old=manifest.mods[record.id];
      const root=old?.enabled===false?path.join(paths.base,'disabled',record.id):paths.files;
      for(const f of old?.files||[])if(CONFIG.test(f.path)&&!mapped.some(x=>x.path.toLowerCase()===f.path.toLowerCase())){
        const file=await ensureNoSymlinks(root,f.path,{allowMissing:false}),data=await fs.readFile(file);if(data.length>LIMITS.entry)throw Error('Konfiguration ist zu groß.');mapped.push({path:f.path,data,preservedConfig:true});
      }
      const pin=profile.gameId==='fallout4'&&require('./f4se').identify(record.hashes.sha256);if(pin)await require('./f4se').checkRuntime(await this.getGame?.(profile.gameId),pin);
      if(p.contextEvidence)await require('./fallout-environment').assertEvidence({profile,game:await this.getGame?.(profile.gameId),dataDir:this.dataDir},p.contextEvidence);
      await this.commitFiles(paths,record,mapped);this.emit(profile,'prepare','Dateien für '+record.name+' vorbereitet. Profilprüfung folgt.');return record;
    });
  }

  async commitFiles(paths, record, mapped, {allowUnmodifiedConfigRemoval=false}={}) {
    await ensureNoSymlinks(paths.base, 'files');
    await fs.mkdir(paths.files, { recursive: true });
    const manifest = await readManifest(paths.manifest);
    const old = manifest.mods[record.id];
    record.enabled = old?.enabled !== false;
    const filesRoot = record.enabled ? paths.files : path.join(paths.base, 'disabled', record.id);
    const layered=record.gameId==='fallout4';
    const layer=layered?await assetLayers.install({paths,manifest,record,mapped,review:this.reviewAssetConflict,write:writeAtomic}):null;
    if(layer)mapped=layer.mapped;
    const ownership = new Map();
    for (const [id, mod] of Object.entries(manifest.mods)) if (mod.enabled !== false) for (const file of mod.files) ownership.set(file.path.toLowerCase(), { id, file, enabled: true });
    const oldByPath = new Map((old?.files || []).map(file => [file.path.toLowerCase(), file]));
    const changes = [];
    for (let file of mapped) {
      let restoredConfig = false;
      const retained = manifest.retainedConfigs[file.path.toLowerCase()];
      if (CONFIG.test(file.path) && retained?.modId === record.id) {
        const backup = await ensureNoSymlinks(paths.base, retained.backup, { allowMissing: false });
        const data = await fs.readFile(backup);
        if (sha256(data) !== retained.sha256) throw new Error('Eine gespeicherte persönliche Konfiguration ist beschädigt.');
        file = { ...file, data };
        restoredConfig = true;
        delete manifest.retainedConfigs[file.path.toLowerCase()];
      }
      const target = await ensureNoSymlinks(filesRoot, file.path);
      const owner = ownership.get(file.path.toLowerCase());
      if (owner && owner.id !== record.id && owner.enabled !== false && record.enabled) {
        const conflict = new Error(`Dateikonflikt: „${file.path}“ wird von „${record.name}“ (${record.projectId}) und „${manifest.mods[owner.id].name}“ (${manifest.mods[owner.id].projectId}) beansprucht.`);
        if (record.gameId === 'fallout4' && /\.(?:dll|exe)$/i.test(file.path)) {
          conflict.code = 'NATIVE_FILE_CONFLICT';
          conflict.ownerId = owner.id;
          conflict.filePath = file.path;
          conflict.incomingName = record.name;
        }
        throw conflict;
      }
      let existing = null;
      try { existing = await fs.readFile(target); } catch (e) { if (e.code !== 'ENOENT') throw e; }
      if(record.gameId==='minecraft'&&setup.configPath(file.path)&&existing){
        // A pre-existing personal file stays unowned. Never claim or replace it.
        const previous=oldByPath.get(file.path.toLowerCase());
        if(previous)record.files.push({path:file.path,sha256:sha256(existing),size:existing.length,
          ...((previous.preservedConfig||previous.sha256!==sha256(existing))?{preservedConfig:true}:{})});
        continue; // existing defaults remain intact
      }
      if (existing && !oldByPath.has(file.path.toLowerCase())) throw new Error(`Die vorhandene Datei „${file.path}“ wird nicht überschrieben.`);
      if (existing && sha256(existing) !== oldByPath.get(file.path.toLowerCase()).sha256) {
        if (CONFIG.test(file.path)) {
          record.files.push({ path: file.path, sha256: sha256(existing), size: existing.length, preservedConfig: true });
          continue;
        }
        throw new Error(`„${file.path}“ wurde außerhalb des Launchers verändert. Update angehalten.`);
      }
      changes.push({ path: file.path, data: file.data, before: existing });
      record.files.push({ path: file.path, sha256: sha256(file.data), size: file.data.length,
        ...((restoredConfig||file.preservedConfig||oldByPath.get(file.path.toLowerCase())?.preservedConfig) ? { preservedConfig: true } : {}) });
    }
    const incoming = new Set(record.files.map(x => x.path.toLowerCase()));
    for (const file of old?.files || []) {
      if (incoming.has(file.path.toLowerCase())||layered&&assetLayers.isAsset(file.path)) continue;
      const target = await ensureNoSymlinks(filesRoot, file.path);
      let before;
      try { before = await fs.readFile(target); } catch (e) { if (e.code === 'ENOENT') continue; throw e; }
      if (sha256(before) !== file.sha256 || CONFIG.test(file.path)&&!allowUnmodifiedConfigRemoval) {
        throw new Error(`Das Update würde die veränderte oder konfigurierte Datei „${file.path}“ entfernen. Bitte diese zuerst sichern.`);
      }
      changes.push({ path: file.path, data: null, before });
    }
    manifest.mods[record.id] = record;
    if(layer){const prefix=record.enabled?'files/':'disabled/'+record.id+'/';await applyTransaction(paths,paths.base,[...changes.map(c=>({...c,path:prefix+c.path})),...await layer.finish()],manifest);await assetLayers.gc(paths,manifest);}
    else await applyTransaction(paths, filesRoot, changes, manifest);
  }

  async remove({ profile, mod }) {
    return this.locked(profile, async paths => {
      const manifest = await readManifest(paths.manifest);
      const owned = manifest.mods[mod?.id];
      if (!owned) throw new Error('Die Mod ist in diesem Profil nicht installiert.');
      const base = owned.enabled === false ? path.join(paths.base, 'disabled', mod.id) : paths.files;
      const changes = [];
      const layered=profile.gameId==='fallout4',assetChanges=layered?await assetLayers.mutate({paths,manifest,id:mod.id,remove:true,write:writeAtomic}):[];
      for (const file of owned.files) {
        if(layered&&assetLayers.isAsset(file.path))continue;
        const target = await ensureNoSymlinks(base, file.path);
        let data;
        try { data = await fs.readFile(target); } catch (e) { if (e.code === 'ENOENT') continue; throw e; }
        const changed = sha256(data) !== file.sha256;
        if (changed && !CONFIG.test(file.path)) throw new Error(`„${file.path}“ wurde geändert. Bitte vor dem Entfernen sichern.`);
        if (CONFIG.test(file.path) && (changed || file.preservedConfig)) {
          const backupRelative = `retained-configs/${mod.id}/${file.path}`;
          const backup = await ensureNoSymlinks(paths.base, backupRelative);
          await writeAtomic(backup, data);
          manifest.retainedConfigs[file.path.toLowerCase()] = { modId: mod.id, backup: backupRelative,
            sha256: sha256(data), path: file.path };
        }
        changes.push({ path: file.path, data: null, before: data });
      }
      delete manifest.mods[mod.id];
      if(layered){const prefix=owned.enabled===false?'disabled/'+mod.id+'/':'files/';await applyTransaction(paths,paths.base,[...changes.map(c=>({...c,path:prefix+c.path})),...assetChanges],manifest);await assetLayers.gc(paths,manifest);}
      else await applyTransaction(paths, base, changes, manifest);
      return { removed: true, id: mod.id };
    });
  }

  async setAssetPriority({profile,mod,assetPriority}) {
    if(profile.gameId!=='fallout4')throw Error('Dateivorrang ist nur für Fallout unterstützt.');
    assetLayers.priority(assetPriority);return this.locked(profile,async paths=>{const manifest=await readManifest(paths.manifest),record=manifest.mods[mod?.id];if(!record||!record.files.some(f=>assetLayers.isAsset(f.path)))throw Error('Diese Mod besitzt keine unterstützten Spieldateien.');const changes=await assetLayers.mutate({paths,manifest,id:record.id,assetPriority,write:writeAtomic});await applyTransaction(paths,paths.base,changes,manifest);await assetLayers.gc(paths,manifest);return record;});
  }

  async toggle({ profile, mod, enabled }) {
    if (typeof enabled !== 'boolean') throw new Error('Ungültiger Aktivierungsstatus.');
    return this.locked(profile, async paths => {
      const manifest = await readManifest(paths.manifest);
      const record = manifest.mods[mod?.id];
      if (!record) throw new Error('Die Mod ist in diesem Profil nicht installiert.');
      if (record.enabled === enabled) return record;
      if(profile.gameId==='fallout4'){
        const assetChanges=await assetLayers.mutate({paths,manifest,id:mod.id,enabled,write:writeAtomic}),changes=[...assetChanges];
        for(const f of record.files.filter(f=>!assetLayers.isAsset(f.path))){const from=(enabled?'disabled/'+record.id+'/':'files/')+f.path,to=(enabled?'files/':'disabled/'+record.id+'/')+f.path;
          const source=await ensureNoSymlinks(paths.base,from,{allowMissing:false}),dest=await ensureNoSymlinks(paths.base,to),data=await fs.readFile(source);
          if(await fs.lstat(dest).then(()=>true,e=>e.code==='ENOENT'?false:Promise.reject(e)))throw Error('„'+f.path+'“ kann wegen einer vorhandenen Datei nicht verschoben werden.');
          if(sha256(data)!==f.sha256&&!CONFIG.test(f.path))throw Error('„'+f.path+'“ wurde verändert. Aktivierung angehalten.');
          changes.push({path:from,before:data,data:null},{path:to,before:null,data});
        }
        await applyTransaction(paths,paths.base,changes,manifest);await assetLayers.gc(paths,manifest);return record;
      }
      const disabled = path.join(paths.base, 'disabled', mod.id);
      const from = enabled ? disabled : paths.files;
      const to = enabled ? paths.files : disabled;
      const moves = [];
      for (const file of record.files) {
        const source = await ensureNoSymlinks(from, file.path, { allowMissing: false });
        const destination = await ensureNoSymlinks(to, file.path);
        if (await fs.lstat(destination).then(() => true, e => e.code === 'ENOENT' ? false : Promise.reject(e))) {
          throw new Error(`„${file.path}“ kann wegen einer vorhandenen Datei nicht verschoben werden.`);
        }
        const data = await fs.readFile(source);
        // Personal config changes can travel with a toggled mod. Other modified
        // files are not moved/activated silently.
        if (sha256(data) !== file.sha256 && !CONFIG.test(file.path)) throw new Error(`„${file.path}“ wurde verändert. Aktivierung angehalten.`);
        moves.push({ source, destination });
      }
      const moved = [];
      try {
        for (const move of moves) { await fs.mkdir(path.dirname(move.destination), { recursive: true }); await fs.rename(move.source, move.destination); moved.push(move); }
        record.enabled = enabled;
        await writeAtomic(paths.manifest, JSON.stringify(manifest, null, 2));
      } catch (error) {
        for (const move of moved.reverse()) { await fs.mkdir(path.dirname(move.source), { recursive: true }); await fs.rename(move.destination, move.source); }
        throw error;
      }
      return record;
    });
  }
}

module.exports = { Installer, validateZip, classifyMinecraft, mapZipFiles, profileId, stableModId, readManifest, writeAtomic,
  recoverTransactions, applyTransaction };
