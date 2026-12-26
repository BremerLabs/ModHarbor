'use strict';
const fs=require('node:fs/promises');

const {inspectGame}=require('./satisfactory-game');
const {safeFile}=require('./files');
const {applyBatch}=require('./package-batch');
const {validateInstalled}=require('./compatibility');

async function settings(game){
 const {build}=await inspectGame(game?.folder);
 return {gameVersion:build,loader:'sml',loaderVersion:''};
}
async function withBuild(profile,game){
 if(profile.gameId!=='satisfactory')return profile;
 return {...profile,...await settings(game)};
}
async function verify(profile,game){
 const info=await inspectGame(game?.folder);
 validateInstalled(profile);
 require('./satisfactory-package').assertProfile(profile,info);
 return info;
}
// Only the current deployment journal confers ownership. Even an unrelated
// SMM plugin could load in this profile. Never move or overwrite such files.
async function checkFolder(game,state){
 const mods=await safeFile(game.folder,'FactoryGame/Mods',true);
 try{await fs.lstat(mods);}catch(e){if(e.code==='ENOENT')return;throw e;}
 const files=await require('./deployment').walk(mods);
 const owned=new Set(state?.folder===game.folder?state.files.map(f=>f.path.toLowerCase()):[]);
 const foreign=files.find(f=>!owned.has('factorygame/mods/'+f.toLowerCase()));
 if(foreign)throw Error('Im Satisfactory-Modordner liegen fremde Dateien, z. B. „'+foreign.slice(0,160)+'“. Bitte über den bisherigen Mod-Manager deaktivieren. ModHarbor lässt sie unverändert.');
}
async function checkFiles(profile,root,files,hashFile){
 const expected=new Map();
 for(const mod of profile.mods.filter(m=>m.enabled!==false)){
   const ref=mod.satisfactory?.reference;
   if(!ref||!mod.files?.length)throw Error('Satisfactory-Mod ohne geprüfte Paketdateien. Bitte erneut einrichten.');
   for(const f of mod.files){
     if(!f.path?.startsWith('FactoryGame/Mods/'+ref+'/')||!f.sha256||expected.has(f.path))
       throw Error('Die Satisfactory-Dateizuordnung ist nicht eindeutig.');
     expected.set(f.path,f.sha256);
   }
 }
 if(files.length!==expected.size)throw Error('Zusätzliche oder fehlende Dateien im Satisfactory-Profil. Bitte die Installation prüfen.');
 for(const file of files){
   if(!expected.has(file)||await hashFile(await safeFile(root,file))!==expected.get(file))
     throw Error('Geänderte Profildatei „'+file+'“. Bitte die Mod vor dem Start erneut einrichten.');
 }
}
async function importLocal({staging,game,profiles,installer,catalog,args,prior}){
 const profile=await withBuild(staging,game);
 await profiles.update(staging.id,await settings(game));
 const receipt=await installer.prepareImport({...args,profile});
 try{
   if(prior&&prior.satisfactory?.reference!==receipt.record.satisfactory?.reference)
     throw Error('Die gewählte Datei gehört zu einer anderen Satisfactory-Mod.');
   const entries=await require('./ficsit').resolveLocalPlan(catalog,receipt.record,profile);
   if(entries.length)await applyBatch({profile,entries,catalog,installer,profiles,allowBridges:false,validateFinal:false});
   const current=await profiles.get(profile.id);
   const record=await installer.commitPrepared({profile:current,receipt});
   staging.mods=current.mods;
   return record;
 }finally{installer.forgetPrepared(receipt);}
}
module.exports={settings,withBuild,verify,checkFolder,checkFiles,importLocal};
