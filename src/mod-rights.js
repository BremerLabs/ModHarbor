'use strict';
// Explicit publisher-reviewed evidence. No Nexus page scraping or session access.
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const {bindingFor}=require('./games');const {safeFile,atomicJSON}=require('./files');const {ensureNoSymlinks}=require('./safety');
const digest=value=>crypto.createHash('sha256').update(value).digest('hex');
const fields=['source','gameId','projectId','versionId','version','sha256','url','checkedAt','author','quote','notes','credits','reason','evidenceHash'];
function identity(item){const projectId=String(item.projectId||item.id||'');if(item.source==='local'){if(!projectId||projectId.length>300||/[\x00-\x1f\\/]/.test(projectId))return null;return{source:'local',gameId:item.gameId,projectId,url:''};}const domain=bindingFor(item.gameId,'nexus');if(item.source!=='nexus'||!domain||!/^\d{1,12}$/.test(projectId))return null;return{source:'nexus',gameId:item.gameId,projectId,url:`https://www.nexusmods.com/${domain}/mods/${projectId}`};}
function unknown(mod,gameId=mod.gameId,reason='Keine geprüfte Dateifreigabe hinterlegt. Der Herausgeber kann einen Freigabebeleg für diese Originaldatei speichern. Nexus-Webseiten werden nicht automatisch ausgelesen.'){
 return{schema:1,status:'unknown',scope:'original-archive',basis:'unverified',confirmed:false,source:String(mod.source||'local'),gameId,projectId:String(mod.projectId||mod.id||''),versionId:String(mod.versionId||''),version:String(mod.version||'').trim(),sha256:(mod.hashes?.sha256||'').toLowerCase(),url:identity({...mod,gameId})?.url||'',checkedAt:'',author:'',quote:'',notes:'',credits:'',reason,evidenceHash:''};
}
function evidenceHash(record){const body={schema:1,status:record.status,scope:record.scope,basis:record.basis,confirmed:record.confirmed};for(const f of fields)if(f!=='evidenceHash')body[f]=record[f];return digest(JSON.stringify(body));}
function validateRights(raw,mod,gameId){
 if(!raw||raw.schema!==1||!['allowed','denied','unknown'].includes(raw.status)||raw.scope!=='original-archive'||!['unverified','user-reviewed'].includes(raw.basis)||typeof raw.confirmed!=='boolean')throw new Error('Ungültiger Freigabebeleg.');
 const r={schema:1,status:raw.status,scope:raw.scope,basis:raw.basis,confirmed:raw.confirmed};
 for(const f of fields){if(typeof raw[f]!=='string'||raw[f].length>({notes:5000,credits:5000,quote:1500,reason:1200,author:200,version:300}[f]||2000)||/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(raw[f]))throw new Error('Ungültiger Text im Freigabebeleg.');r[f]=raw[f];}
 if(r.source!==mod.source||r.gameId!==gameId||r.projectId!==String(mod.projectId||mod.id)||r.versionId!==String(mod.versionId||'')||r.sha256!==(mod.hashes?.sha256||'').toLowerCase())throw new Error('Der Freigabebeleg gehört zu einer anderen Moddatei oder Version.');
 if(r.checkedAt&&!Number.isFinite(Date.parse(r.checkedAt))||r.sha256&&!/^[a-f0-9]{64}$/.test(r.sha256)||r.evidenceHash&&!/^[a-f0-9]{64}$/.test(r.evidenceHash))throw new Error('Ungültiger Zeitpunkt oder Dateibeleg.');
 const id=identity({...mod,gameId});if(r.url!==(id?.url||''))throw new Error('Der Beleg gehört zu einer anderen Originalquelle.');
 if(r.basis==='user-reviewed'){
  if(!id||!r.versionId||!r.checkedAt||!r.author.trim()||!r.quote.trim()||!/^[a-f0-9]{64}$/.test(r.sha256)||r.evidenceHash!==evidenceHash(r))throw new Error('Der hinterlegte Freigabebeleg ist unvollständig oder verändert.');
 }else if(r.status!=='unknown'||r.confirmed||r.evidenceHash)throw new Error('Keine bestätigte persönliche Prüfung hinterlegt.');
 if(r.status==='allowed'&&(r.basis!=='user-reviewed'||!r.confirmed))throw new Error('Die Prüfung der Weitergabe und ihrer Bedingungen muss ausdrücklich bestätigt werden.');
 if(Buffer.byteLength(JSON.stringify(r),'utf8')>32768)throw new Error('Der Freigabebeleg überschreitet das Größenlimit von 32 KiB.');
 return r;
}
class ModRights{
 constructor({dataDir}){if(!path.isAbsolute(dataDir||''))throw new Error('Privater Datenordner fehlt.');this.dataDir=dataDir;this.directory=path.join(dataDir,'mod-rights');}
 async init(){await ensureNoSymlinks(this.dataDir,'mod-rights');await fs.mkdir(this.directory,{recursive:true,mode:0o700});}
 key(mod,gameId){return digest(JSON.stringify([mod.source,gameId,String(mod.projectId||mod.id),String(mod.versionId||''),(mod.hashes?.sha256||'').toLowerCase()]));}
 project(item){const id=identity(item);return id?digest(JSON.stringify([id.source,id.gameId,id.projectId])):null;}
 async read(name){await this.init();const file=await safeFile(this.directory,name,true),stat=await fs.lstat(file).catch(e=>{if(e.code==='ENOENT')return null;throw e;});if(!stat)return null;if(!stat.isFile()||stat.size>32768)throw new Error('Gespeicherter Freigabebeleg ist beschädigt.');return JSON.parse(await fs.readFile(file,'utf8'));}
 async inspect(item){
  const project=this.project(item);if(!project)return unknown(item,item.gameId,'Für diese Quelle ist keine automatische Dateifreigabe bestätigt. Persönlicher Originaldownload bleibt möglich.');
  try{const raw=await this.read(project+'.latest.json');if(raw){const mod={source:item.source,projectId:String(item.projectId||item.id),versionId:raw.versionId,version:raw.version,hashes:{sha256:raw.sha256}};return validateRights(raw,mod,item.gameId);}}catch{return unknown(item,item.gameId,'Der gespeicherte Beleg konnte nicht bestätigt werden. Bitte für die konkrete Datei erneut hinterlegen.');}
  return unknown(item);
 }
 async bound(mod,gameId){
  if(!identity({...mod,gameId}))return unknown(mod,gameId,'Für diese Quelle ist keine automatische Dateifreigabe bestätigt. Persönlicher Originaldownload bleibt möglich.');
  try{const saved=await this.read(this.key(mod,gameId)+'.json');if(saved)return validateRights(saved,mod,gameId);}catch{return unknown(mod,gameId,'Der gespeicherte Beleg ist unvollständig oder passt nicht zu dieser Datei. Vor Dateiversand erneut prüfen.');}
  return unknown(mod,gameId);
 }
 async save(mod,gameId,claim){
  const id=identity({...mod,gameId});if(!id||!mod.versionId||!/^[a-f0-9]{64}$/i.test(mod.hashes?.sha256||''))throw new Error('Für diesen Beleg fehlen eine genaue Nexus- oder lokale Projekt-/Dateikennung oder die SHA256.');
  if(!claim||!['allowed','denied','unknown'].includes(claim.status))throw new Error('Bitte den Freigabestatus auswählen.');
  const record={...unknown(mod,gameId),...id,status:claim.status,basis:'user-reviewed',confirmed:claim.confirmed===true,checkedAt:new Date().toISOString()};
  for(const f of ['author','quote','notes','credits']){if(typeof claim[f]!=='string')throw new Error('Bitte Autor, Freigabetext und Bedingungen vollständig angeben.');record[f]=claim[f].trim();}
  if(!record.author||!record.quote)throw new Error('Autor und Freigabetext beziehungsweise Begründung fehlen.');
  if(/(?:password|passwd|api[_-]?key|authorization|cookie|secret|token)\s*[:=]/i.test([record.quote,record.notes,record.credits].join('\n')))throw new Error('Der Beleg enthält möglicherweise Zugangsdaten. Bitte nur Freigabetext, Bedingungen und Credits einfügen.');
  record.reason=claim.status==='allowed'?'Vom Herausgeber für diese konkrete Originaldatei als freigegeben hinterlegt. Der Herausgeber bestätigt, dass die Weitergabe erlaubt ist und die Bedingungen erfüllt sind. Keine automatische Rechtsprüfung.':claim.status==='denied'?'Vom Herausgeber laut Beleg nicht für direkten Dateiversand freigegeben. Eine gesetzliche Privatkopie-Ausnahme wurde hier nicht automatisch bewertet.':'Der Herausgeber hat die Dateifreigabe als ungeklärt hinterlegt. Originaldownload und Quelllisten bleiben möglich.';
  record.evidenceHash=evidenceHash(record);validateRights(record,mod,gameId);
  await this.init();const names=await fs.readdir(this.directory);if(names.length>4000)throw new Error('Die lokale Belegablage ist voll.');
  const name=this.key(mod,gameId)+'.json',target=await safeFile(this.directory,name,true),old=await fs.lstat(target).catch(e=>{if(e.code==='ENOENT')return null;throw e;});
  if(old){if(!old.isFile()||old.size>32768)throw new Error('Der vorhandene Beleg kann nicht sicher gesichert werden.');const backup=await ensureNoSymlinks(this.dataDir,'mod-rights-backups/'+this.key(mod,gameId)+'-'+crypto.randomUUID()+'.json');await fs.mkdir(path.dirname(backup),{recursive:true,mode:0o700});await fs.copyFile(target,backup,require('node:fs').constants.COPYFILE_EXCL);}
  await atomicJSON(target,record);await atomicJSON(await safeFile(this.directory,this.project({...mod,gameId})+'.latest.json',true),record);return record;
 }
}
module.exports={ModRights,validateRights,identity,unknown,evidenceHash};
