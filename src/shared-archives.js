'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const {createReadStream,createWriteStream,constants}=require('node:fs');
const {Transform}=require('node:stream');const {pipeline}=require('node:stream/promises');
const {safeFile}=require('./files');
const {LIMITS,ensureNoSymlinks}=require('./safety');
const {validateRights}=require('./mod-rights');
const {sameInstalled}=require('./nexus-downloads');
const {canonicalManifest}=require('./signing');
const MAX_PACK=512*1024*1024,MAX_FILES=64,MAX_CACHE=4*1024**3;
const FILE=/^mod-[a-f0-9]{64}\.(?:zip|jar|rar|7z)$/;
async function checksum(file){const hash=crypto.createHash('sha256');let size=0;for await(const chunk of createReadStream(file,{flags:constants.O_RDONLY|(constants.O_NOFOLLOW||0)})){size+=chunk.length;if(size>LIMITS.download)throw new Error('Originalarchiv überschreitet die Downloadgrenze.');hash.update(chunk);}return hash.digest('hex');}
async function boundedCopy(source,target,expected){
  let total=0;const hash=crypto.createHash('sha256');
  const bound=new Transform({transform(chunk,encoding,next){total+=chunk.length;if(total>LIMITS.download)return next(new Error('Originalarchiv überschreitet die Downloadgrenze.'));hash.update(chunk);next(null,chunk);}});
  try{await pipeline(createReadStream(source,{flags:constants.O_RDONLY|(constants.O_NOFOLLOW||0)}),bound,createWriteStream(target,{flags:'wx',mode:0o600}));if(!total||hash.digest('hex')!==expected)throw new Error('Originalarchiv und Mod-Prüfsumme widersprechen sich.');return total;}catch(e){await fs.rm(target,{force:true}).catch(()=>{});throw e;}
}
// SMOD is a ZIP. Keep the existing transport allowlist and signed original filename.
function archiveName(mod){
 const ext=path.extname(mod.fileName||'').toLowerCase();
 return 'mod-'+mod.hashes.sha256.toLowerCase()+(ext==='.smod'?'.zip':ext);
}
function descriptor(raw,mod,gameId){
  const rights=validateRights(mod.redistribution,mod,gameId);
  if(rights.status!=='allowed'||!raw||raw.schema!==1||raw.sha256!==rights.sha256||!Number.isSafeInteger(raw.bytes)||raw.bytes<=0||raw.bytes>LIMITS.download
    ||!/^.+\.(zip|jar|rar|7z|smod)$/i.test(mod.fileName||'')||!require('./archive-formats').supported(gameId,mod.fileName)||!['nexus','local'].includes(mod.source)||mod.source==='nexus'&&!/\.(zip|jar)$/i.test(mod.fileName||'')||/[\\/\x00-\x1f]/.test(mod.fileName)||(/\.jar$/i.test(mod.fileName)&&gameId!=='minecraft'))throw new Error('Keine gültige freigegebene Originaldatei.');
  return {schema:1,sha256:raw.sha256,bytes:raw.bytes};
}
class SharedArchives{
  constructor({dataDir,profiles,rights,getCore=()=>null,readPublication,downloadsDir,onProgress=()=>{}}){Object.assign(this,{dataDir,profiles,rights,getCore,readPublication,downloadsDir,onProgress});this.directory=path.join(dataDir,'original-archives');this.tasks=new Map();}
  async init(){
    await ensureNoSymlinks(this.dataDir,'original-archives');await fs.mkdir(this.directory,{recursive:true,mode:0o700});
    if(!this.initialized){const names=await fs.readdir(this.directory);if(names.length>2000)throw new Error('Die Originalarchivablage enthält zu viele Dateien.');for(const name of names)if(/^[a-f0-9-]{36}\.part$/.test(name))await fs.rm(await safeFile(this.directory,name));this.initialized=true;}
  }
  async file(mod){
    if(!/^[a-f0-9]{64}$/i.test(mod.hashes?.sha256||'')||!/\.(zip|jar|rar|7z|smod)$/i.test(mod.fileName||''))return null;
    await this.init();const file=await safeFile(this.directory,archiveName(mod),true),stat=await fs.lstat(file).catch(e=>{if(e.code==='ENOENT')return null;throw e;});
    if(!stat)return null;if(!stat.isFile()||stat.size>LIMITS.download||!stat.size)throw new Error('Die lokale Originalarchivablage ist ungültig.');
    if(await checksum(file)!==mod.hashes.sha256.toLowerCase())return null;return file;
  }
  async retain(mod,file){
    await this.init();const stat=await fs.lstat(file);if(!stat.isFile()||stat.isSymbolicLink()||!stat.size||stat.size>LIMITS.download)throw new Error('Ungültiges Originalarchiv.');
    if(await this.file(mod))return true;
    const entries=await fs.readdir(this.directory);if(entries.length>2000)throw new Error('Die Originalarchivablage ist voll.');
    let total=0;for(const name of entries){if(!FILE.test(name))continue;const p=await safeFile(this.directory,name),s=await fs.lstat(p);if(!s.isFile())throw new Error('Ungültige Originalarchivablage.');total+=s.size;}
    if(total+stat.size>MAX_CACHE)throw new Error('Die Originalarchivablage hat ihre Grenze von 4 GiB erreicht.');
    const tmp=await safeFile(this.directory,crypto.randomUUID()+'.part',true);
    try{await boundedCopy(file,tmp,mod.hashes.sha256.toLowerCase());await fs.rename(tmp,await safeFile(this.directory,archiveName(mod),true));}finally{await fs.rm(tmp,{force:true});}
    return true;
  }
  async obtain(mod){
    const own=await this.file(mod);if(own)return own;
    const candidates=[path.join(this.dataDir,'nexus-cache')];if(this.downloadsDir)candidates.push(this.downloadsDir);
    for(const dir of candidates){try{const name=dir===this.downloadsDir?mod.fileName:mod.hashes.sha256.toLowerCase()+(/\.jar$/i.test(mod.fileName)?'.jar':'.zip');const p=await safeFile(dir,name),s=await fs.lstat(p);if(s.isFile()&&s.size>0&&s.size<=LIMITS.download&&await checksum(p)===mod.hashes.sha256.toLowerCase()){await this.retain(mod,p);return this.file(mod);}}catch{/* Optional personal cache/Downloads lookup cannot block source downloads. */}}
    return null;
  }
  async decorate({record,archive}){
    record.redistribution=await this.rights.bound(record,record.gameId);
    if(['nexus','local'].includes(record.source))try{record.originalArchiveAvailable=await this.retain(record,archive);}catch{record.originalArchiveAvailable=false;}
  }
  async publish(profile,manifest,file){
    const core=this.getCore();if(profile.shared?.transport!=='online'||!core)return manifest;
    const names=[],originals=[];let total=0;
    for(const spec of manifest.mods){
      if(!['nexus','local'].includes(spec.source))continue;if(spec.source==='local'&&Number(profile.mods.find(m=>m.id===spec.id)?.bytes)>LIMITS.download)throw Error('„'+spec.name+'“: Direkter Dateiversand ist auf256MiB pro Originalarchiv begrenzt.');if(spec.source==='local'&&profile.mods.find(m=>m.id===spec.id)?.fomodSelection)throw Error('Eigene FOMOD-Mods benötigen noch eine reproduzierbare Auswahl bei Freunden und können derzeit nicht automatisch geteilt werden.');
      spec.redistribution=await this.rights.bound(spec,manifest.gameId);
      delete spec.sharedArchive;
      if(spec.redistribution.status!=='allowed'){if(spec.source==='local'){await core.allowArchives(profile.shared.groupId,[]);await fs.rm(await safeFile(core.folder(profile.shared.groupId),archiveName(spec),true),{force:true});throw Error('„'+spec.name+'“: Bitte unter Dateifreigabe die Erlaubnis zur Weitergabe dieses Originalarchivs hinterlegen.');}continue;}
      const original=await this.obtain(spec);if(!original){if(spec.source==='local')throw Error('„'+spec.name+'“: Originalarchiv fehlt. Bitte die eigene Mod erneut importieren.');continue;}
      const bytes=(await fs.stat(original)).size;
      if(total+bytes>MAX_PACK||names.length>=MAX_FILES){if(manifest.mods.some(m=>m.source==='local'))throw Error('Eigene Mods überschreiten zusammen mit den freigegebenen Archiven die Grenze von64 Dateien oder512MiB.');continue;} // Remaining mods retain their original-source download path.
      spec.sharedArchive=descriptor({schema:1,sha256:spec.hashes.sha256.toLowerCase(),bytes},spec,manifest.gameId);
      const name=archiveName(spec);names.push(name);originals.push({name,original,spec});total+=bytes;
    }
    const folder=core.folder(profile.shared.groupId);
    if(path.dirname(file)!==folder)throw new Error('Archivfreigabe gehört nicht zum internen Profilkanal.');
    for(const entry of originals){
      const dest=await safeFile(folder,entry.name,true);let valid=false;
      try{valid=(await fs.lstat(dest)).isFile()&&await checksum(dest)===entry.spec.sharedArchive.sha256;}catch(e){if(e.code!=='ENOENT')throw e;}
      if(!valid){const temp=await safeFile(folder,crypto.randomUUID()+'.part',true);try{await boundedCopy(entry.original,temp,entry.spec.sharedArchive.sha256);await fs.rename(temp,dest);}finally{await fs.rm(temp,{force:true});}}
    }
    return manifest;
  }
  async published(profile,manifest,file){
    const core=this.getCore();if(profile.shared?.transport!=='online'||!core)return;
    const folder=core.folder(profile.shared.groupId);if(path.dirname(file)!==folder)throw new Error('Falscher privater Profilkanal.');
    const names=[...new Set(manifest.mods.filter(m=>m.sharedArchive).map(m=>{descriptor(m.sharedArchive,m,manifest.gameId);return archiveName(m);}))];
    await core.allowArchives(profile.shared.groupId,names);
    // Only application-owned content-addressed originals are pruned. Never game/config files.
    for(const name of await fs.readdir(folder))if(FILE.test(name)&&!names.includes(name))await fs.rm(await safeFile(folder,name),{force:true});
  }
  retry(id){if(id)this.tasks.delete(id);else this.tasks.clear();}
  forget(id){this.tasks.delete(id);}
  fail(id,error){const task=this.tasks.get(id);if(task){task.status='blocked';task.message='Direkte Moddateien: Einrichtung angehalten. '+String(error.message||error).slice(0,900);}}
  waiting(profile,manifest){const task=this.tasks.get(profile.id);if(task?.fingerprint!==canonicalManifest(manifest)||task?.file!==profile.subscription?.file||task?.publisherKey!==profile.subscription?.publisherKey){this.tasks.delete(profile.id);return '';}return task?.status==='blocked'?task.message:'';}
  async prepare(profile,manifest,ordered){
    const selected=ordered.filter(e=>e.spec.sharedArchive),downloads=new Map();
    if(!selected.length){this.tasks.delete(profile.id);return {ready:true,downloads};}
    const core=this.getCore();if(profile.subscription?.transport!=='online'||!core||profile.subscription.friendRemoved)throw new Error('Die freigegebenen Archive benötigen eine aktive verifizierte Online-Freundschaft.');
    let total=0;for(const entry of selected){entry.spec.sharedArchive=descriptor(entry.spec.sharedArchive,entry.spec,manifest.gameId);total+=entry.spec.sharedArchive.bytes;}
    if(selected.length>MAX_FILES||total>MAX_PACK)throw new Error('Die direkte Archivfreigabe überschreitet das Gruppenlimit von 64 Dateien oder 512 MiB.');
    await core.allowArchives(profile.subscription.groupId,[...new Set(selected.map(e=>archiveName(e.spec)))]);
    const folder=core.folder(profile.subscription.groupId);if(path.dirname(profile.subscription.file)!==folder)throw new Error('Falscher privater Archivkanal.');
    const permitted=new Set(selected.map(e=>archiveName(e.spec)));
    for(const name of await fs.readdir(folder))if(FILE.test(name)&&!permitted.has(name))await fs.rm(await safeFile(folder,name),{force:true});
    let remaining=0;
    for(const entry of selected){
      if(sameInstalled(profile,entry))continue;
      const cached=await this.file(entry.spec);if(cached){if((await fs.stat(cached)).size!==entry.spec.sharedArchive.bytes)throw new Error('Archivgröße und signierte Freigabe widersprechen sich.');downloads.set(entry.spec.id,{filePath:cached});continue;}
      const file=await safeFile(folder,archiveName(entry.spec),true),stat=await fs.lstat(file).catch(e=>{if(e.code==='ENOENT')return null;throw e;});
      if(!stat){remaining++;continue;}
      if(!stat.isFile()||stat.size!==entry.spec.sharedArchive.bytes||await checksum(file)!==entry.spec.sharedArchive.sha256)throw new Error(`„${entry.spec.name}“: empfangenes Originalarchiv stimmt nicht mit der signierten Freigabe überein.`);
      await this.retain(entry.spec,file);downloads.set(entry.spec.id,{filePath:await this.file(entry.spec)});
    }
    const message=`${remaining} freigegebene Moddatei${remaining===1?' wird':'en werden'} direkt vom Herausgeber empfangen. Beide Launcher geöffnet lassen.`;
    this.tasks.set(profile.id,{profileId:profile.id,revision:manifest.revision,remaining,total:selected.length,message,status:remaining?'waiting':'installing',fingerprint:canonicalManifest(manifest),file:profile.subscription.file,publisherKey:profile.subscription.publisherKey});
    return {ready:remaining===0,downloads,message};
  }
  list(profiles){const ids=new Set(profiles.filter(p=>p.subscription&&!p.subscription.friendRemoved).map(p=>p.id));for(const id of this.tasks.keys())if(!ids.has(id))this.tasks.delete(id);return [...this.tasks.values()].filter(t=>t.status!=='installing').map(({profileId,revision,remaining,total,message,status})=>({profileId,revision,remaining,total,message,status}));}
}
module.exports={SharedArchives,descriptor,archiveName,checksum,FILE,MAX_PACK,MAX_FILES};
