'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {sha256,ensureNoSymlinks}=require('./safety');
const {PIN,identify,checkRuntime}=require('./f4se');
function binaryHashes(pin){return Object.freeze(Object.fromEntries(['f4se_loader.exe',`f4se_${pin.runtime.replace(/\./g,'_')}.dll`].map(p=>[p,pin.payload[p]])));}
const BINARIES=binaryHashes(PIN);
async function check({profile,game,dataDir,deployed=false}){
 const owners=(profile.mods||[]).filter(m=>m.enabled!==false&&m.files?.some(f=>(typeof f==='string'?f:f.path||'').toLowerCase()==='f4se_loader.exe'));
 if(!owners.length){if((profile.mods||[]).some(m=>m.enabled!==false&&m.files?.some(f=>/^Data\/F4SE\/Plugins\/.+\.dll$/i.test(typeof f==='string'?f:f.path||''))))throw Error('Dieses Profil enthält F4SE-Plugins, aber keinen aktiven F4SE-Loader. Bitte den zur Spielversion passenden Originaldownload im Profil einrichten.');return;}
 const pin=owners.length===1?identify(owners[0].hashes?.sha256):null;
 if(!pin)throw Error('Dieser F4SE-Loader ist noch nicht für den automatischen Start hinterlegt. Bitte den unterstützten Originaldownload im Profil einrichten.');
 if(!/^[a-zA-Z0-9_-]{1,80}$/.test(profile.id||''))throw Error('Ungültiges F4SE-Profil.');
 await checkRuntime(game,pin);
 const root=deployed?game.folder:path.join(dataDir,'profiles',profile.id,'files');
 for(const [relative,hash] of Object.entries(binaryHashes(pin))){
  const file=await ensureNoSymlinks(root,relative,{allowMissing:false});const stat=await fs.lstat(file);
  if(!stat.isFile()||stat.size>2*1024*1024||sha256(await fs.readFile(file))!==hash)throw Error('Eine F4SE-Startdatei fehlt oder wurde verändert. Bitte den Originaldownload erneut im Profil einrichten.');
 }
}
module.exports={check,BINARIES,binaryHashes};
