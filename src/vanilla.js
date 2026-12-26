'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {requireGame}=require('./games');
const {directory}=require('./game-library');
const {safeFile}=require('./files');
const {sha256}=require('./safety');

// Receives only a game resolved from our own registry, never IPC paths/commands.
async function vanillaTarget(game){
 const known=requireGame(game?.id);
 if(game.added!==true)throw new Error('Bitte das Spiel zuerst deiner Spielbibliothek hinzufügen.');
 if(game.executable!==known.executable||game.steamId!==known.steamId)throw new Error('Ungültiges Spiel-Startziel.');
 if(game.folder&&!await directory(game.folder))throw new Error('Der verbundene Spielordner ist nicht erreichbar oder verknüpft.');
 if(game.id==='satisfactory'){
  const info=await require('./satisfactory-game').inspectGame(game.folder);
  return {kind:'store',url:info.launchUrl};
 }
 if(game.id==='minecraft'){
  if(!game.folder)throw new Error('Bitte zuerst den tatsächlichen Minecraft-Instanzordner verbinden.');
  return {kind:'minecraft',folder:game.folder};
 }
 if(game.folder&&known.executable){
  let target,stat;
  try{target=await safeFile(game.folder,known.executable);stat=await fs.lstat(target);}
  catch(error){if(error.code==='ENOENT')throw new Error('Die Spiel-Startdatei '+known.executable+' wurde nicht gefunden. Bitte den richtigen Spielordner verbinden.');throw error;}
  if(!stat.isFile()||stat.isSymbolicLink())throw new Error('Die bekannte Spiel-Startdatei ist keine normale Datei.');
  return {kind:'local',target,folder:game.folder};
 }
 if(known.steamId&&(!game.platform||game.platform==='steam'))return {kind:'steam',url:'steam://run/'+known.steamId};
 throw new Error('Für dieses Spiel ist kein sicherer direkter Start eingerichtet. Bitte den Spielordner verbinden oder den vorhandenen Spiele-Client verwenden.');
}

async function prepareVanilla({game,deployment,fallout,isRunning}){
 if(await isRunning(game.id))throw new Error('Bitte das Spiel vor dem Vanilla-Start beenden.');
 const target=await vanillaTarget(game);
 const state=await deployment.state(game);
 if(game.id==='satisfactory')await require('./satisfactory').checkFolder(game,state);
 if(state){
  if(state.folder!==game.folder)throw new Error('Die aktive Mod-Bereitstellung gehört zu einem anderen Spielordner. Bitte zuerst den bisherigen Ordner verbinden und die Bereitstellung zurücknehmen.');
  // Validate *all* original backups before restoration can change any game file.
  const {backup}=deployment.paths(game);
  for(const entry of state.files.filter(f=>f.hadOriginal)){
   let bytes;
   try{bytes=await fs.readFile(await safeFile(backup,entry.path));}catch(error){if(error.code!=='ENOENT')throw error;}
   if(!bytes||sha256(bytes)!==entry.originalHash)throw new Error(`Die Originaldatei-Sicherung für „${entry.path}“ fehlt oder ist beschädigt. Vanilla-Start abgebrochen; bitte die Sicherung prüfen.`);
  }
 }
 await deployment.restore(game); // Existing config capture and guarded journal recovery.
 if(game.id==='fallout4')await fallout.restore();
 if(await isRunning(game.id))throw new Error('Das Spiel wurde inzwischen gestartet. Bitte beenden und Vanilla erneut anfordern.');
 return target;
}
module.exports={vanillaTarget,prepareVanilla};
