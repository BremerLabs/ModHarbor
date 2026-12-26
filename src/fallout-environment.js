'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
const {sha256,ensureNoSymlinks}=require('./safety'),f4se=require('./f4se');
async function runtime(game){
 if(game?.id!=='fallout4'||!path.isAbsolute(game.folder||''))throw Error('Fallout-Installation fehlt. Bitte „Spiele erkennen“ verwenden.');
 const file=await ensureNoSymlinks(game.folder,'Fallout4.exe',{allowMissing:false}),stat=await fs.lstat(file);
 if(!stat.isFile()||stat.size>256*1024**2)throw Error('Fallout4.exe ist keine unterstützte Spieldatei.');
 const bytes=await fs.readFile(file);return{version:f4se.peVersion(bytes),sha256:sha256(bytes)};
}
async function evidence({profile,game,dataDir}){
 const result={gameVersion:'',extenderVersion:'',runtimeEvidence:null,runtimeReason:'',extenderReason:''};
 try{const exe=await runtime(game);result.gameVersion=exe.version;result.runtimeEvidence={gameVersion:exe.version,gameSha256:exe.sha256};}catch(e){result.runtimeReason='Spielversion konnte nicht aus der verbundenen Fallout4.exe gelesen werden. '+(e.code?'Lesefehler ('+String(e.code).replace(/[^A-Z0-9_]/g,'')+').':e.message);return result;}
 const owners=(profile.mods||[]).filter(m=>m.enabled!==false&&m.files?.some(f=>(typeof f==='string'?f:f.path||'').toLowerCase()==='f4se_loader.exe'));
 if(!owners.length){result.extenderReason='Kein aktiver geprüfter F4SE-Loader im Profil.';return result;}
 try{
  const pin=owners.length===1?f4se.identify(owners[0].hashes?.sha256):null;if(!pin)throw Error('F4SE-Originalversion nicht bestätigt.');
  await require('./f4se-launch').check({profile,game,dataDir});
  result.extenderVersion=pin.version;result.runtimeEvidence.extenderVersion=pin.version;result.runtimeEvidence.extenderArchiveSha256=pin.sha256;
 }catch(e){result.extenderReason=e.code?'F4SE-Dateien konnten nicht vollständig geprüft werden ('+String(e.code).replace(/[^A-Z0-9_]/g,'')+').':e.message;}
 return result;
}
async function assertEvidence(options,expected){if(!expected)return;const actual=(await evidence(options)).runtimeEvidence;if(JSON.stringify(actual)!==JSON.stringify(expected))throw Error('Fallout-Spielversion oder F4SE-Dateien wurden seit der Auswahl verändert. Bitte die Installation erneut anpassen.');}
module.exports={runtime,evidence,assertEvidence};
