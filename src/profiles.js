'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { publicUrl } = require('./community');
const {validId,relativeFile,atomicJSON,readJSON,safeFile} = require('./files');
const {isGameId,requireGame,assertInstallable}=require('./games');
const {validateRights}=require('./mod-rights');
const {descriptor}=require('./shared-archives');
function cleanString(v,max=120) { if(typeof v!=='string'||v.length>max||/[\x00-\x1f]/.test(v))throw new Error('Ungültiger Textwert.'); return v.trim(); }
function profileFingerprint(p) {return crypto.createHash('sha256').update(JSON.stringify({gameId:p.gameId,gameVersion:p.gameVersion,loader:p.loader,loaderVersion:p.loaderVersion,mods:p.mods,personalConfigs:p.personalConfigs||[]})).digest('hex');}
function validateSpec(mod,gameId=mod?.gameId) {
  if(!mod || typeof mod!=='object'||!['thunderstore','modrinth','nexus','github','gamebanana','vintagestory','curseforge','ficsit','local'].includes(mod.source))throw new Error('Unbekannte Mod-Quelle im Profil.');
  if(mod.source==='ficsit'&&gameId!=='satisfactory'||gameId==='satisfactory'&&!['local','ficsit'].includes(mod.source))throw Error('Mod-Quelle und Spiel passen nicht zusammen.');
  const result={};
  for(const field of ['id','source','projectId','versionId','name','author','version','repository','fileName','gameId'])if(mod[field]!==undefined)result[field]=cleanString(String(mod[field]),field==='name'?200:300);
  if(mod.projectType!==undefined){if(gameId!=='minecraft'||!['mod','shader','resourcepack'].includes(mod.projectType))throw Error('Ungültige Minecraft-Inhaltsart.');result.projectType=mod.projectType;}
  if(!result.id||!result.version||!result.name)throw new Error('Unvollständiger Mod-Eintrag.');
  result.enabled=mod.enabled!==false;
  for(const field of ['icon','url'])if(mod[field]){const url=publicUrl(mod[field]);if(url)result[field]=url;}
  if(mod.hashes && typeof mod.hashes==='object') {result.hashes={}; for(const alg of ['sha256','sha512','sha1'])if(typeof mod.hashes[alg]==='string'&&/^[a-f0-9]{40,128}$/i.test(mod.hashes[alg]))result.hashes[alg]=mod.hashes[alg];}
  if(mod.dataLayout!==undefined){if(gameId!=='fallout4'||!result.hashes?.sha256)throw Error('Datenzuordnung benötigt eine genaue Fallout-Original-Prüfsumme.');result.dataLayout=require('./data-layout').validate(mod.dataLayout,result.hashes.sha256);}
  if(mod.assetPriority!==undefined){if(gameId!=='fallout4')throw Error('Dateivorrang ist nur für Fallout unterstützt.');result.assetPriority=require('./asset-layers').priority(mod.assetPriority);}
  if(mod.redistribution)result.redistribution=validateRights(mod.redistribution,result,gameId);
  if(mod.sharedArchive)result.sharedArchive=descriptor(mod.sharedArchive,result,gameId);
  return result;
}
function validateManifest(raw) {
  if(!raw||raw.format!=='modharbor-profile'||raw.schema!==1||!isGameId(raw.gameId))throw new Error('Keine unterstützte ModHarbor-Profildatei.');
  if(!Array.isArray(raw.mods)||raw.mods.length>500)throw new Error('Ungültige Mod-Liste (höchstens 500).');
  const m={format:raw.format,schema:1,name:cleanString(raw.name),gameId:raw.gameId,gameVersion:cleanString(raw.gameVersion||'',60),loader:cleanString(raw.loader||'',40),revision:cleanString(raw.revision||'',80),mods:raw.mods.map(mod=>validateSpec(mod,raw.gameId)),configs:[]};
  if(raw.loaderVersion!==undefined)m.loaderVersion=cleanString(raw.loaderVersion,60);
  if(!m.name)throw new Error('Profilname fehlt.');
  if(raw.configs!==undefined&&!Array.isArray(raw.configs))throw new Error('Ungültige Konfigurationen.');
  let total=0;for(const c of raw.configs||[]) {relativeFile(c.path); if(!/^(BepInEx\/config\/|config\/)/.test(c.path)||typeof c.text!=='string')throw new Error('Nur Konfigurationsdateien können geteilt werden.'); total+=Buffer.byteLength(c.text); if(total>2*1024*1024||m.configs.length>=100)throw new Error('Geteilte Konfiguration ist zu groß.');if(/["']?(?:password|passwd|api[_-]?key|token|secret|authorization)["']?\s*[:=]/i.test(c.text))throw new Error('Konfiguration enthält möglicherweise Zugangsdaten und kann nicht geteilt werden.');m.configs.push({path:c.path,text:c.text});}
  const keys=new Set();for(const mod of m.mods) {if(keys.has(mod.id))throw new Error('Doppelte Mod im Profil.');keys.add(mod.id);}
  return m;
}
class Profiles {
  constructor(dataDir) {this.dataDir=dataDir;this.index=path.join(dataDir,'profiles.json');this.queue=Promise.resolve();this.loaded=null;this.current=null;}
  root(id) {return path.join(this.dataDir,'profiles',validId(id),'files');}
  async load(){if(!this.loaded)this.loaded=readJSON(this.index,[]).then(async all=>{if(!Array.isArray(all))throw new Error('Der gespeicherte Profilindex ist beschädigt.');for(const p of all)p.gameId=require('./satisfactory-game').canonicalGameId(p.gameId);this.current=structuredClone(all);await this.recoverPending(all);this.cleanupLater();}).catch(e=>{this.loaded=null;throw e;});await this.loaded;}
  // One launcher instance owns the index. Publish only committed copies and
  // serialize mutations from the last successful write, never a stale disk image.
  // Text/config files still read their actual bytes and retain external edits.
  async list(){await this.load();return structuredClone(this.current);}
  async get(id){validId(id);await this.load();const p=this.current.find(p=>p.id===id);if(!p)throw new Error('Profil nicht gefunden.');return structuredClone(p);}
  async mutate(fn){const job=this.queue.then(async()=>{await this.load();const all=structuredClone(this.current);const result=await fn(all);await atomicJSON(this.index,all);this.current=all;return structuredClone(result);});this.queue=job.catch(()=>{});return job;}
  async create({gameId,name,gameVersion='',loader='',loaderVersion=''}){requireGame(gameId);name=cleanString(name||'Mein Profil');if(!name)throw new Error('Bitte einen Profilnamen eingeben.');const p={id:crypto.randomUUID(),gameId,name,gameVersion:cleanString(gameVersion,60),loader:cleanString(loader,40),loaderVersion:cleanString(loaderVersion,60),mods:[],createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),autoSync:true};await fs.mkdir(this.root(p.id),{recursive:true});await this.mutate(a=>{a.push(p);return p;});return p;}
  async update(id,patch){return this.mutate(a=>{const p=a.find(p=>p.id===validId(id));if(!p)throw new Error('Profil nicht gefunden.');for(const k of ['name','gameVersion','loader','loaderVersion'])if(patch[k]!==undefined)p[k]=cleanString(patch[k],k==='name'?120:60);if(patch.autoSync!==undefined)p.autoSync=!!patch.autoSync;if(patch.mods)p.mods=patch.mods;if(patch.shared)p.shared=patch.shared;if(patch.subscription)p.subscription=patch.subscription;if(patch.personalConfigs)p.personalConfigs=patch.personalConfigs;if(patch.cloneOf)p.cloneOf=patch.cloneOf;p.updatedAt=new Date().toISOString();return p;});}
  async clone(id,name){const old=await this.get(id),p=await this.create({...old,name:name||`${old.name.slice(0,100)} – Kopie`});const source=path.dirname(this.root(id));try{await fs.cp(source,path.dirname(this.root(p.id)),{recursive:true,dereference:false,filter:async src=>{const relative=path.relative(source,src);if(relative==='install.lock'||relative==='staging'||relative.startsWith('staging'+path.sep))return false;if((await fs.lstat(src)).isSymbolicLink())throw new Error('Profile mit symbolischen Verknüpfungen können nicht kopiert werden.');return true;}});return this.update(p.id,{mods:structuredClone(old.mods),personalConfigs:structuredClone(old.personalConfigs||[]),cloneOf:{profileId:old.id,sourceFingerprint:profileFingerprint(old),createdAt:new Date().toISOString()}});}catch(e){await this.delete(p.id).catch(()=>{});throw e;}}

  trashRoot(){return path.join(this.dataDir,'profile-trash');}
  async park(folder,id){const trash=this.trashRoot(),destination=path.join(trash,`pending-${validId(id)}-${crypto.randomUUID()}`);await fs.mkdir(trash,{recursive:true});await fs.rename(folder,destination);return destination;}
  async parkMerge(folder,sourceId,copyId){const trash=this.trashRoot(),destination=path.join(trash,`merge-${validId(sourceId)}-${validId(copyId)}-${crypto.randomUUID()}`);await fs.mkdir(trash,{recursive:true});await fs.rename(folder,destination);return destination;}
  async retire(parked){const target=path.join(this.trashRoot(),`trash-${crypto.randomUUID()}`);await fs.rename(parked,target);return target;}
  async recoverPending(all=this.current||[]){const root=this.trashRoot();for(const name of await fs.readdir(root).catch(()=>[])){
    const merge=/^merge-([a-f0-9-]{36})-([a-f0-9-]{36})-([a-f0-9-]{36})$/.exec(name);
    if(merge){const [,sourceId,copyId]=merge,parked=path.join(root,name),source=path.dirname(this.root(sourceId)),copy=path.dirname(this.root(copyId));if(all.some(p=>p.id===copyId)){
      if(await fs.lstat(source).catch(()=>null)){if(await fs.lstat(copy).catch(()=>null))throw new Error('Unterbrochene Profilfusion benötigt eine manuelle Prüfung.');await fs.rename(source,copy);}
      await fs.rename(parked,source);
    }else if(all.some(p=>p.id===sourceId)&&await fs.lstat(source).catch(()=>null))await this.retire(parked);
    else throw new Error('Unterbrochene Profilfusion benötigt eine manuelle Prüfung.');continue;}
    const match=/^pending-([a-zA-Z0-9_-]{1,100})-([a-f0-9-]{36})$/.exec(name);if(!match)continue;const parked=path.join(root,name),original=path.dirname(this.root(match[1]));if(!await fs.lstat(original).catch(()=>null)&&all.some(p=>p.id===match[1]))await fs.rename(parked,original);else await this.retire(parked);}}
  async cleanTrash(){const root=this.trashRoot();for(const name of await fs.readdir(root).catch(()=>[])){if(!/^trash-[a-f0-9-]{36}$/.test(name))continue;const target=path.resolve(root,name);if(path.dirname(target)!==path.resolve(root))continue;const stat=await fs.lstat(target).catch(()=>null);if(stat?.isDirectory()&&!stat.isSymbolicLink())await fs.rm(target,{recursive:true,force:true}).catch(()=>{});}}
  cleanupLater(){setTimeout(()=>this.cleanTrash().catch(()=>{}),1000).unref?.();}
  async delete(id){await this.get(id);const folder=path.dirname(this.root(id)),parked=await this.park(folder,id);try{await this.mutate(a=>{const i=a.findIndex(p=>p.id===id);if(i<0)throw new Error('Profil nicht gefunden.');a.splice(i,1);});}catch(e){await fs.rename(parked,folder).catch(()=>{});throw e;}await this.retire(parked).catch(()=>{});this.cleanupLater();return this.list();}
  async mergePreview(copyId,sourceId){const copy=await this.get(copyId);const targetId=sourceId||copy.cloneOf?.profileId;if(!targetId||targetId===copy.id)throw new Error('Bitte das ursprüngliche Profil auswählen.');const source=await this.get(targetId);if(copy.gameId!==source.gameId||source.subscription||copy.shared||copy.subscription)throw new Error('Diese Profile können nicht fusioniert werden.');if(copy.cloneOf&&copy.cloneOf.profileId!==source.id)throw new Error('Die Kopie gehört zu einem anderen Ursprungsprofil.');const tracked=!!copy.cloneOf,sourceChanged=tracked&&copy.cloneOf.sourceFingerprint!==profileFingerprint(source);return{copyId:copy.id,copyName:copy.name,sourceId:source.id,sourceName:source.name,tracked,sourceChanged,sourceMods:source.mods.length,copyMods:copy.mods.length,warning:sourceChanged?'Das Ursprungsprofil wurde seit der Kopie verändert. Fusionieren ist aus Sicherheitsgründen angehalten.':tracked?'Die Kopie ersetzt den Mod- und Konfigurationsstand des Ursprungsprofils.':'Bei dieser älteren Kopie ist der ursprüngliche Stand nicht gespeichert. Die gewählte Zielversion wird vollständig ersetzt.'};}
  async mergeClone(copyId,sourceId){const preview=await this.mergePreview(copyId,sourceId);if(preview.sourceChanged)throw new Error(preview.warning);const source=await this.get(preview.sourceId),copy=await this.get(copyId);const originalDir=path.dirname(this.root(source.id)),copyDir=path.dirname(this.root(copy.id));const parked=await this.parkMerge(originalDir,source.id,copy.id);let moved=false;try{await fs.rename(copyDir,originalDir);moved=true;await this.mutate(all=>{const target=all.find(p=>p.id===source.id),index=all.findIndex(p=>p.id===copy.id);if(!target||index<0)throw new Error('Profil wurde zwischenzeitlich verändert.');for(const field of ['gameVersion','loader','loaderVersion','mods','personalConfigs'])target[field]=structuredClone(copy[field]??(field==='mods'||field==='personalConfigs'?[]:''));target.updatedAt=new Date().toISOString();all.splice(index,1);return target;});}catch(e){if(moved)await fs.rename(originalDir,copyDir).catch(()=>{});await fs.rename(parked,originalDir).catch(()=>{});throw e;}await this.retire(parked).catch(()=>{});this.cleanupLater();return this.get(source.id);}
  async manifest(id){const p=await this.get(id);return validateManifest({format:'modharbor-profile',schema:1,name:p.name,gameId:p.gameId,gameVersion:p.gameVersion,loader:p.loader,...(p.loaderVersion?{loaderVersion:p.loaderVersion}:{}),revision:crypto.randomUUID(),mods:p.mods.map(m=>validateSpec(m,p.gameId)),configs:[]});}
  async writeManifest(id,file,configs=[]){const m=await this.manifest(id);m.configs=configs;m.revision=crypto.randomUUID();validateManifest(m);await atomicJSON(file,m);return m;}
  async importManifest(raw,subscriptionFile){const m=validateManifest(raw);assertInstallable(m.gameId);const p=await this.create(m);p.pendingMods=m.mods;p.pendingConfigs=m.configs;if(subscriptionFile)p.subscription={file:subscriptionFile,revision:''};await this.mutate(a=>{a[a.findIndex(x=>x.id===p.id)]=p;return p;});return p;}
}
module.exports={Profiles,validateManifest,validateSpec};
