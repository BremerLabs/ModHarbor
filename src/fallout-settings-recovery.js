'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const {ensureNoSymlinks,sha256}=require('./safety');
const {atomicBytes}=require('./files');
const LIMIT=1024*1024;
const names=['plugins.txt','Fallout4Custom.ini'];
async function read(file,limit=LIMIT){
 const root=path.parse(file).root;
 if(!root)throw Error('Ungültiger Fallout-Einstellungspfad.');
 await ensureNoSymlinks(root,path.relative(root,file));
 const stat=await fs.lstat(file).catch(e=>e.code==='ENOENT'?null:Promise.reject(e));
 if(!stat)return null;
 if(!stat.isFile()||stat.isSymbolicLink()||stat.size>limit)throw Error('Fallout-Einstellungen können nicht sicher gelesen werden.');
 const bytes=await fs.readFile(file);if(bytes.length>limit)throw Error('Fallout-Einstellungsdatei ist zu groß.');return bytes;
}
const digest=bytes=>bytes===null?null:sha256(bytes);
function original(c){
 if(c.original===null){if(c.originalHash!==null)throw Error('Fallout-Sicherungsdatei ist ungültig.');return null;}
 if(typeof c.original!=='string'||c.original.length>Math.ceil(LIMIT/3)*4)throw Error('Fallout-Sicherungsdatei ist ungültig.');
 const bytes=Buffer.from(c.original,'base64');
 if(bytes.toString('base64')!==c.original||digest(bytes)!==c.originalHash)throw Error('Fallout-Sicherungsprüfsumme stimmt nicht.');return bytes;
}
async function inspect(owner){
 const raw=await read(owner.journal,6*LIMIT);if(raw===null)return null;
 let journal;try{journal=JSON.parse(raw);}catch{throw Error('Fallout-Sicherungsdatei ist ungültig.');}
 if(journal.schema!==1||!Array.isArray(journal.changes)||journal.changes.length>2)throw Error('Fallout-Sicherungsdatei ist ungültig.');
 const indices=new Set(),changes=[];
 for(const c of journal.changes){
  if(![0,1].includes(c.index)||indices.has(c.index)||!/^[a-f0-9]{64}$/.test(c.hash||''))throw Error('Fallout-Sicherungsdatei ist ungültig.');
  indices.add(c.index);const before=original(c),current=await read(owner.targets[c.index]);
  changes.push({index:c.index,before,current,originalHash:digest(before),managedHash:c.hash,currentHash:digest(current)});
 }
 return {raw,hash:digest(raw),changes};
}
async function unchanged(owner,snapshot,expected){
 if(digest(await read(owner.journal,6*LIMIT))!==snapshot.hash)throw Error('Die Fallout-Sicherung wurde inzwischen geändert. Bitte erneut versuchen.');
 for(const c of snapshot.changes){const value=await read(owner.targets[c.index]);if(digest(value)!==(expected?expected.get(c.index):c.currentHash))throw Error('Fallout-Einstellungen wurden inzwischen erneut geändert. Bitte erneut versuchen.');}
}
async function writeBackup(file,bytes){
 const handle=await fs.open(file,'wx',0o600);try{await handle.writeFile(bytes);await handle.sync();}finally{await handle.close();}
 if(sha256(await fs.readFile(file))!==sha256(bytes))throw Error('Fallout-Einstellungssicherung konnte nicht geprüft werden.');
}
async function backup(owner,snapshot){
 const base=await ensureNoSymlinks(owner.dataDir,'fallout-settings-backups');await fs.mkdir(base,{recursive:true,mode:0o700});
 const id=crypto.randomUUID(),pending=path.join(base,'.pending-'+id),complete=path.join(base,id);await fs.mkdir(pending,{mode:0o700});
 try{
  await writeBackup(path.join(pending,'original-journal.json'),snapshot.raw);
  for(const c of snapshot.changes)if(c.current!==null)await writeBackup(path.join(pending,names[c.index]),c.current);
  await writeBackup(path.join(pending,'info.json'),Buffer.from(JSON.stringify({schema:1,createdAt:new Date().toISOString(),journalSha256:snapshot.hash,files:snapshot.changes.map(c=>({name:names[c.index],sha256:c.currentHash,originalHash:c.originalHash}))},null,2)));
  await fs.rename(pending,complete);return complete;
 }catch(e){await fs.rm(pending,{recursive:true,force:true}).catch(()=>{});throw e;}
}
async function restore(owner,{allowReview=true,mode='restore',requirements=[]}={}){
 const s=await inspect(owner);if(!s)return;
 const conflicts=s.changes.filter(c=>c.currentHash!==c.originalHash&&c.currentHash!==c.managedHash);
 if(conflicts.length){
  const error=Error('Fallout-Einstellungen wurden außerhalb des Launchers geändert und bleiben erhalten. Betroffen: '+conflicts.map(c=>names[c.index]).join(', ')+'. Die Original-Sicherung bleibt gespeichert.');error.code='FALLOUT_SETTINGS_CONFLICT';
  if(!allowReview||typeof owner.confirmConflict!=='function')throw error;
  const accepted=await owner.confirmConflict({mode,files:conflicts.map(c=>names[c.index]),requirements});
  if(accepted!==true)throw Error('Fallout-Start oder Wiederherstellung abgebrochen. Deine Einstellungen und Sicherungen bleiben erhalten.');
  await unchanged(owner,s);await backup(owner,s);await unchanged(owner,s);
 }
 await unchanged(owner,s);
 const expected=new Map(s.changes.map(c=>[c.index,c.currentHash]));
 for(const c of s.changes){
  if(conflicts.includes(c)||c.currentHash===c.originalHash)continue;
  await unchanged(owner,s,expected);
  if(c.before===null)await fs.rm(owner.targets[c.index],{force:true});else await atomicBytes(owner.targets[c.index],c.before);
  expected.set(c.index,c.originalHash);
 }
 await unchanged(owner,s,expected);
 await fs.rm(owner.journal,{force:true});
}
function text(bytes){
 if(bytes===null)return {value:'',encoding:'utf8',bom:Buffer.alloc(0)};
 if(bytes[0]===255&&bytes[1]===254){if(bytes.length%2)throw Error('Ungültige UTF-16-Fallout-Einstellung.');return {value:bytes.subarray(2).toString('utf16le'),encoding:'utf16le',bom:Buffer.from([255,254])};}
 const bom=bytes.subarray(0,3).equals(Buffer.from([239,187,191]));
 try{return {value:new TextDecoder('utf-8',{fatal:true}).decode(bom?bytes.subarray(3):bytes),encoding:'utf8',bom:bom?Buffer.from([239,187,191]):Buffer.alloc(0)};}
 catch{throw Error('Die Zeichenkodierung der Fallout-Einstellungen wird nicht unterstützt. Die Datei bleibt erhalten.');}
}
module.exports={read,restore,text};
