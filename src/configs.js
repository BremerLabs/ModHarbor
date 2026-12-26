'use strict';
const fs=require('node:fs/promises');const path=require('node:path');const {safeFile}=require('./files');
 const ALLOWED=/\.(?:cfg|ini|toml|json|json5|jsonc|properties|txt|yaml|yml|snbt)$/i;
const crypto=require('node:crypto');
const {parseConfig,applyConfigChanges,validateConfigUpdate}=require('./config-values');

class Configs{constructor(profiles){this.profiles=profiles;}
 async list(profileId){const root=this.profiles.root(profileId);await this.profiles.get(profileId);const result=[];const visit=async(dir,prefix='')=>{for(const e of await fs.readdir(dir,{withFileTypes:true}).catch(()=>[])){if(e.isSymbolicLink())continue;const rel=prefix+e.name;if(e.isDirectory()){if(rel.split('/').length<10)await visit(path.join(dir,e.name),rel+'/');}else if(ALLOWED.test(rel)&&!rel.startsWith('.')){const st=await fs.stat(path.join(dir,e.name));if(st.size<=1024*1024&&!['manifest.json','package.json'].includes(e.name))result.push({path:rel,size:st.size});}if(result.length>=500)return;}};await visit(root);return result;}
async read(profileId,relative){await this.profiles.get(profileId);if(!ALLOWED.test(relative))throw new Error('Dieser Dateityp kann nicht bearbeitet werden.');const file=await safeFile(this.profiles.root(profileId),relative);const st=await fs.stat(file);if(st.size>1024*1024)throw new Error('Datei ist zu groß.');const text=await fs.readFile(file,'utf8');if(text.includes('\0'))throw new Error('Binärdatei kann nicht bearbeitet werden.');return{path:relative,text,fields:parseConfig(text,{format:path.extname(relative).slice(1)}),format:path.extname(relative).slice(1),hash:crypto.createHash('sha256').update(text).digest('hex')};}
async save(profileId,relative,text,{expectedHash,validate=true}={}){await this.profiles.get(profileId);if(typeof text!=='string'||Buffer.byteLength(text)>1024*1024||text.includes('\0'))throw new Error('Ungültiger Dateiinhalt.');if(!ALLOWED.test(relative))throw new Error('Unzulässiger Dateityp.');if(/\.json$/i.test(relative))try{JSON.parse(text);}catch(e){throw new Error('Ungültiges JSON: '+e.message);}const file=await safeFile(this.profiles.root(profileId),relative);const original=await fs.readFile(file,'utf8');if(expectedHash!==undefined&&(typeof expectedHash!=='string'||!/^[a-f0-9]{64}$/.test(expectedHash)||crypto.createHash('sha256').update(original).digest('hex')!==expectedHash))throw new Error('Die Datei wurde inzwischen geändert. Bitte neu laden, bevor du speicherst.');if(validate)validateConfigUpdate(original,text,{format:path.extname(relative).slice(1)});const backupRoot=path.join(this.profiles.dataDir,'config-backups',profileId);await fs.mkdir(backupRoot,{recursive:true});await fs.copyFile(file,path.join(backupRoot,`${Date.now()}-${crypto.randomUUID()}-${path.basename(file)}.bak`));const tmp=file+'.'+crypto.randomUUID()+'.modharbor-tmp';try{await fs.writeFile(tmp,text,{mode:0o600,flag:'wx'});await fs.rename(tmp,file);}finally{await fs.rm(tmp,{force:true}).catch(()=>{});}return 'Einstellungen gespeichert. Die vorherige Datei wurde gesichert.';}
async shared(profileId){const result=[],profile=await this.profiles.get(profileId),personal=new Set((profile.personalConfigs||[]).map(p=>p.toLowerCase()));for(const c of await this.list(profileId)){if(personal.has(c.path.toLowerCase()))continue;if(!/^(BepInEx\/config\/|config\/)/.test(c.path))continue;const {text}=await this.read(profileId,c.path);if(!/["']?(?:password|passwd|api[_-]?key|token|secret|authorization)["']?\s*[:=]/i.test(text))result.push({path:c.path,text});}return result;}
// Staged mod archives can contain a new default even when the user explicitly
// kept the unchanged old default personal. The original profile owns that choice.
async restorePersonal(sourceId,targetId){
 const restored=[];if(sourceId===targetId)throw new Error('Persönliche Einstellungen benötigen ein getrenntes Zielprofil.');
 const source=await this.profiles.get(sourceId);await this.profiles.get(targetId);
 const requested=[...new Map((source.personalConfigs||[]).map(p=>[p.toLowerCase(),p])).values()];
 const listing=requested.length?await this.list(sourceId):[];
 // The explicit personal choice owns the restore set. An incomplete UI listing
 // must never silently authorize replacing an omitted personal file by defaults.
 for(const declared of requested){
  const relative=listing.find(e=>e.path.toLowerCase()===declared.toLowerCase())?.path||declared;
  if(!ALLOWED.test(relative))throw new Error('Eine persönliche Konfiguration besitzt einen unzulässigen Dateityp.');
  const from=await safeFile(this.profiles.root(sourceId),relative),to=await safeFile(this.profiles.root(targetId),relative,true);
  const st=await fs.lstat(from);if(!st.isFile()||st.size>1024*1024)throw new Error('Eine persönliche Konfiguration fehlt oder ist zu groß. Das Profil bleibt unverändert.');
  const bytes=await fs.readFile(from);if(bytes.length>1024*1024)throw new Error('Eine persönliche Konfiguration ist zu groß. Das Profil bleibt unverändert.');
  await fs.mkdir(path.dirname(to),{recursive:true});const tmp=to+'.'+crypto.randomUUID()+'.modharbor-tmp';
  restored.push({path:relative,hash:crypto.createHash('sha256').update(bytes).digest('hex')});
  try{await fs.writeFile(tmp,bytes,{mode:0o600,flag:'wx'});await fs.rename(tmp,to);}finally{await fs.rm(tmp,{force:true}).catch(()=>{});}
 }
 await this.profiles.update(targetId,{personalConfigs:[...(source.personalConfigs||[])]});return restored;
}
async applyShared(profileId,configs){const p=await this.profiles.get(profileId),personal=new Set((p.personalConfigs||[]).map(v=>v.toLowerCase()));for(const c of configs){if(personal.has(c.path.toLowerCase()))continue;const root=this.profiles.root(profileId);const file=await safeFile(root,c.path,true);await fs.mkdir(path.dirname(file),{recursive:true});const old=await fs.readFile(file,'utf8').catch(()=>null);if(old!==null)await this.save(profileId,c.path,c.text,{validate:false});else await fs.writeFile(file,c.text,{mode:0o600});}}
}
module.exports={Configs,parseConfig,applyConfigChanges,validateConfigUpdate};
