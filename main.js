const curseforgeAccess=require('./src/curseforge');
'use strict';
const {app,BrowserWindow,ipcMain,dialog,shell,safeStorage,session,clipboard}=require('electron');
const fs=require('node:fs/promises');const path=require('node:path');const crypto=require('node:crypto');const {spawn,execFile}=require('node:child_process');const {promisify}=require('node:util');
const {OnlineCore}=require('./src/online-core');const {OnlineSharing}=require('./src/online-sharing');
const {Friends}=require('./src/friends');const {LiveSync,CommittedState,MutationQueue}=require('./src/live-sync');
const {Sharing,invitationFor,parseInvitation}=require('./src/sharing');const {downloadHandler}=require('./src/browser-downloads');const {publicUrl}=require('./src/community');
const {branchChanges}=require('./src/dependencies');const {ArrangementService}=require('./src/arrangement-service');const {validateInstalled}=require('./src/compatibility');const {FalloutSettings}=require('./src/fallout');const {Catalog,sourcesForGames}=require('./src/catalog');const {Groups}=require('./src/groups');const {ProfileSigning}=require('./src/signing');const {Installer}=require('./src/installer');const {Profiles,validateManifest}=require('./src/profiles');const {Configs}=require('./src/configs');const {Deployment}=require('./src/deployment');const {atomicJSON,readJSON}=require('./src/files');
const {registry,requireGame,adapterFor,assertInstallable}=require('./src/games');const {GameLibrary}=require('./src/game-library');const {DownloadLibrary}=require('./src/download-library');
const {NexusDownloads,instruction:nexusInstruction}=require('./src/nexus-downloads');const {boundedManifest}=require('./src/groups');
const {AITools,scrub:aiScrub}=require('./src/ai-tools');const {AIAccess}=require('./src/ai-access');
const {Diagnostics}=require('./src/diagnostics');
const {Maps,directoryTree}=require('./src/maps');const {MapCatalog,mapSources,numeric}=require('./src/map-catalog');
const {isMinecraftRoot,sourceForInstance,resolveMinecraftLauncher,installedFabricProfile}=require('./src/minecraft-instances');
let maps,mapCatalog,minecraftVersions,foreignProfiles;
const {MinecraftVersions}=require('./src/minecraft-versions');const {ForeignProfiles}=require('./src/foreign-profiles');
const modioAccess=require('./src/modio-access');
const {linkFor,sourceInfo}=require('./src/legal-sources');
const {ModRights}=require('./src/mod-rights');const {SharedArchives}=require('./src/shared-archives');
let aiAccess,aiCommitQueued=false;const diagnosticEvents=[];
let modRights,sharedArchives;let nexusDownloads;const nexusWindows=new Map();
let nexusRequirements;const dependencyWindows=new Map();
let gameLibrary,downloadLibrary,falloutWizard,dataLayoutWizard,diagnostics;let windowMain,profiles,configs,catalog,installer,deployment,groups,arrangements,fallout,signing,sharing,online,onlineCore,friends,live,dataDir,state,activeProfileId=null;let working=false;const running=new Set(),remoteWindows=new Set();let downloadHistory=[];const committed=new CommittedState(),mutations=new MutationQueue();let syncMessages=[];
const execFileAsync=promisify(execFile);
const {resolveConfigLanguage,configStrings}=require('./src/config-language');
function configPresentation(){const preference=['system','de','en'].includes(state.configLanguage)?state.configLanguage:'system';const locale=app.getPreferredSystemLanguages?.()?.[0]||app.getLocale()||app.getSystemLocale?.();const info=resolveConfigLanguage({preference,systemLocale:locale});return{...info,strings:configStrings(info.language)};}
const sourcePolicy=require('./src/source-policy');
const publicSettings=()=>({scanRequired:state.scanRequired!==false,autoSync:state.autoSync!==false,nexusConnected:!!state.nexusKeyEncrypted,modioConnected:(state.modioVerification?.approvedUse===true&&modioAccess.connected(state)),modioKeyStored:!!state.modioKeyEncrypted,modioApiPath:state.modioApiPath||'',modioCheckedAt:(state.modioVerification?.approvedUse===true&&modioAccess.connected(state))?state.modioVerification.checkedAt:null,curseforgeConnected:state.curseforgeVerification?.approvedUse===true&&curseforgeAccess.connected(state),curseforgeKeyStored:!!state.curseforgeKeyEncrypted,guidedMode:state.guidedMode===true,configLanguage:configPresentation().preference,sharedFolder:state.sharedFolder||''});
const sendProgress=value=>{diagnosticEvents.push({at:new Date().toISOString(),phase:value.phase,message:aiScrub(value.message||''),profileId:value.profileId});if(diagnosticEvents.length>100)diagnosticEvents.shift();if(windowMain&&!windowMain.isDestroyed())windowMain.webContents.send('harbor:progress',value);};
const satisfactory=require('./src/satisfactory');
async function currentProfile(id){
 const profile=await profiles.get(id);
 return profile.gameId==='satisfactory'?satisfactory.withBuild(profile,gameById(profile.gameId)):profile;
}
const games=()=>registry.list();
const gameById=id=>{const g=games().find(g=>g.id===id);if(!g)throw new Error('Unbekanntes Spiel.');return g;};
const saveState=()=>atomicJSON(path.join(dataDir,'settings.json'),state);
function mapKey(provider){const value=state[provider+'KeyEncrypted'];if(!value)return '';try{return safeStorage.decryptString(Buffer.from(value,'base64'));}catch{throw new Error('Der gespeicherte Karten-API-Zugang kann nicht entschlüsselt werden. Bitte in den Einstellungen erneut eingeben.');}}
function nexusKey(){if(!state.nexusKeyEncrypted)return '';try{return safeStorage.decryptString(Buffer.from(state.nexusKeyEncrypted,'base64'));}catch{throw new Error('Der gespeicherte Nexus-Schlüssel kann nicht entschlüsselt werden. Bitte erneut eingeben.');}}
async function saveSettings(p){
 let next=structuredClone(state);let resetMaps=false,retryNexus=false;
 if(p.configLanguage!==undefined){if(!['system','de','en'].includes(p.configLanguage))throw new Error('Ungültige Config-Darstellungssprache.');next.configLanguage=p.configLanguage;}
 if(p.guidedMode!==undefined){if(typeof p.guidedMode!=='boolean')throw new Error('Ungültiger geführter Modus.');next.guidedMode=p.guidedMode;}
 if(p.modioGameId!==undefined)throw new Error('Die mod.io-Spiel-ID wird automatisch ermittelt. Bitte API-Pfad und API-Key verbinden.');
 if(p.modioKey!==undefined||p.modioApiPath!==undefined){
  if(p.modioKey!==''&&(p.confirmProviderUse!==true||p.confirmModioConsent!==true))throw Error('Bitte die zulässige Nutzung für mod.io bestätigen.');
  next=await modioAccess.prepare({state:next,payload:p,decrypt:()=>mapKey('modio'),encrypt:value=>{if(!safeStorage.isEncryptionAvailable())throw new Error('Sichere Schlüsselspeicherung ist nicht verfügbar.');return safeStorage.encryptString(value).toString('base64');},probe:access=>mapCatalog.probeModio(access)});resetMaps=true;
  if(next.modioVerification)next.modioVerification.approvedUse=true;
 }
 if(p.curseforgeKey!==undefined||p.curseforgeCheck===true){if(p.curseforgeKey!==''&&p.confirmProviderUse!==true)throw Error(sourcePolicy.cfNotice);next=await curseforgeAccess.prepare({state:next,payload:p,decrypt:()=>mapKey('curseforge'),encrypt:value=>{if(!safeStorage.isEncryptionAvailable())throw Error('Sichere Schlüsselspeicherung ist nicht verfügbar.');return safeStorage.encryptString(value).toString('base64');},probe:key=>catalog.curseforge.probe(key)});if(next.curseforgeVerification)next.curseforgeVerification.approvedUse=true;resetMaps=true;}
 for(const provider of ['nexus'])if(p[provider+'Key']!==undefined){const value=p[provider+'Key'];if(typeof value!=='string'||value.length>(provider==='nexus'?1000:4000)||/[\x00-\x1f]/.test(value))throw new Error('Ungültiger API-Schlüssel.');if(value.trim()){if(!safeStorage.isEncryptionAvailable())throw new Error('Sichere Schlüsselspeicherung ist nicht verfügbar.');next[provider+'KeyEncrypted']=safeStorage.encryptString(value.trim()).toString('base64');}else delete next[provider+'KeyEncrypted'];if(provider==='nexus')retryNexus=true;else resetMaps=true;}
 if(p.scanRequired!==undefined)next.scanRequired=!!p.scanRequired;if(p.autoSync!==undefined)next.autoSync=!!p.autoSync;
 await atomicJSON(path.join(dataDir,'settings.json'),next);state=next;
 if(resetMaps)mapCatalog.clear();if(retryNexus){nexusDownloads.retry();live?.request();}return publicSettings();
}
async function commitState(){
 const [contactState,all,mapEntries,downloadEntries,onlineState]=await Promise.all([
  friends.status().catch(e=>({name:'Spieler',contacts:[],error:e.message})),profiles.list(),
  Promise.all(['minecraft','houseflipper2'].map(async id=>[id,await maps.status(id)])),downloadLibrary.list(),online.status()]);
 // Send compact profile records to the UI. Full file manifests stay in Profiles.
 const visibleProfiles=all.filter(p=>!p.syncStagingFor).map(p=>{
  const mods=(p.mods||[]).map(m=>{
   const {files,...visible}=m;
   visible.hasLayeredAssets=p.gameId==='fallout4'&&(m.assetPriority!==undefined||(files||[]).some(f=>/^Data\/.+\.(?:dds|nif|tri|bgsm|bgem|wav|xwm|fuz|lip|hkx|kf|swf|gfx|png|jpg|jpeg|tga|strings|dlstrings|ilstrings)$/i.test(typeof f==='string'?f:f.path)));
   return visible;
  });
  return {...p,mods};
 });
 const value={legalSources:sourceInfo(),version:app.getVersion(),games:games(),profiles:visibleProfiles,settings:publicSettings(),configPresentation:configPresentation(),sources:sourcePolicy.sources(sourcesForGames(),publicSettings()),mapSources:Object.fromEntries(['minecraft','houseflipper2'].map(id=>[id,mapSources(id,publicSettings())])),maps:Object.fromEntries(mapEntries),downloads:[...downloadEntries,...downloadHistory].sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt))),nexusDownloads:nexusDownloads?.list(all)||[],sharedDownloads:sharedArchives?.list(all)||[],platform:process.platform,online:onlineState,friends:contactState,syncMessages,aiAccess:aiAccess?.status()||{mode:'off',running:false,port:39386,audit:[]}};
 if(committed.commit(value)&&windowMain&&!windowMain.isDestroyed())windowMain.webContents.send('harbor:stateChanged',{revision:committed.revision});
}
let publishTimer=null;
function schedulePublication(){if(!sharing||publishTimer)return;publishTimer=setTimeout(()=>{publishTimer=null;mutations.run(async()=>{working=true;try{await sharing.publishAll();await commitState();}finally{working=false;}}).catch(e=>sendProgress({phase:'error',message:'Automatische Freigabe wartet: '+e.message}));},1200);publishTimer.unref?.();}
function exclusive(fn,{publish=true}={}){return mutations.run(async()=>{working=true;try{const result=await fn();if(publish)schedulePublication();return result;}finally{try{if(friends){await gameLibrary.save();await commitState();}}finally{working=false;}}});}
async function reconcile(){return exclusive(async()=>{
 if(!onlineCore.deviceId&&(committed.get()?.online.enabled||committed.get()?.friends.contacts.length)){await online.restore();await friends.restore();}
 await friends.tick();
 for(const p of await profiles.list())if(p.subscription?.firstInstallRequested&&!p.subscription.revision&&!p.subscription.friendRemoved)await syncAll(p.id,true);
 if(state.autoSync!==false){const result=await syncAll(null,true);syncMessages=result.messages.filter(m=>m.error&& !/ENOENT/.test(m.message));}
 },{publish:false});}
async function isRunning(gameId){if(running.has(gameId))return true;if(process.platform!=='win32')return false;const g=gameById(gameId);if(!g.executable&&gameId!=='minecraft')return false;try{const {stdout}=await execFileAsync('tasklist.exe',['/FO','CSV','/NH'],{windowsHide:true,timeout:8000,maxBuffer:4*1024*1024});if(gameId==='satisfactory')return /"FactoryGame(?:Steam|EGS)(?:-Win64-Shipping)?\.exe"/i.test(stdout);return gameId==='minecraft'?/"javaw?\.exe"/i.test(stdout):stdout.toLowerCase().includes(`"${path.basename(g.executable).toLowerCase()}"`);}catch{throw new Error('Laufende Spiele konnten nicht geprüft werden. Aus Sicherheitsgründen bitte später erneut versuchen.');}}
async function idle(profile){if(await isRunning(profile.gameId))throw new Error('Das Spiel läuft. Änderungen werden erst nach dem Beenden angewendet.');}
 function itemFor(mod,gameId){return{id:mod.projectId||mod.id,source:mod.source,gameId,name:mod.name,repository:mod.repository,icon:mod.icon,url:mod.url,projectType:mod.projectType};}
async function resolveVersion(item,version,profile){const result=await catalog.versions({item,profile,versionId:version.id||version.versionId});const found=result.versions.find(v=>v.id===version.id||v.id===version.versionId);if(!found)throw new Error('Die gewählte Version ist bei der Quelle nicht mehr verfügbar.');if(found.compatible==='no')throw new Error(found.reason||'Die Version ist nicht kompatibel.');if(found.supported===false)throw Error('Das Dateiformat wird für dieses Spiel nicht unterstützt.');return found;}
async function installOne(profile,item,version,prepared){
 const resolved=prepared||version.nxmValidated?version:await catalog.resolveDownload({item,version});
 const installed=prepared?await installer.commitPrepared({profile,receipt:prepared}):await installer.install({profile,item,version:resolved});
 installed.projectId=installed.projectId||item.id;installed.versionId=installed.versionId||version.id;installed.gameId=profile.gameId;if(item.repository)installed.repository=item.repository;
 const current=await profiles.get(profile.id);await profiles.update(profile.id,{mods:[...current.mods.filter(m=>m.id!==installed.id),installed]});
 downloadHistory.unshift({id:crypto.randomUUID(),name:item.name,version:version.version,status:'checked',profileId:profile.id,modId:installed.id,gameId:profile.gameId,source:item.source,sha256:installed.hashes?.sha256,scan:installed.scan,createdAt:new Date().toISOString()});downloadHistory=downloadHistory.slice(0,100);await atomicJSON(path.join(dataDir,'downloads.json'),downloadHistory);return installed;
}
async function installPlan(profile,item,version){assertInstallable(profile.gameId);await idle(profile);await groups.requireCleanJournal(profile.id);const staging=await profiles.clone(profile.id,`${profile.name.slice(0,90)} · Installation`);try{const normalized=await catalog.refreshProfileDependencies(profile.gameId==='satisfactory'?await satisfactory.withBuild(staging,gameById(profile.gameId)):staging);
await profiles.update(staging.id,{mods:normalized.mods,...(profile.gameId==='satisfactory'?{gameVersion:normalized.gameVersion,loader:'sml',loaderVersion:''}:{})});if(profile.gameId==='minecraft')sendProgress({profileId:profile.id,phase:'prepare',message:'Passende Versionen und Pflichtdateien werden ermittelt …'});
const plan=await catalog.resolveInstallPlan({item,version,profile:normalized});if(profile.gameId==='minecraft')await require('./src/minecraft-setup').repairPlan(installer,normalized,plan);
if(branchChanges(normalized,plan).length)throw new Error('Dieser Versionswechsel benötigt eine Vorschau mit Sicherung. Bitte die Versionskombination prüfen und den Vorschlag bestätigen.');await require('./src/package-batch').applyBatch({profile:normalized,entries:plan,catalog,installer,profiles,commitStep:(current,step,receipt)=>installOne(current,step.item,step.version,receipt)});await idle(profile);if(profile.gameId==='steam-613100')await require('./src/houseflipper-install').ensureLoader({profile:await profiles.get(staging.id),game:gameById(profile.gameId),profiles,catalog,installOne});await finishProfileInstall(staging,item);validateInstalled(await profiles.get(staging.id));const applied=await groups.commitLocal(profile,await profiles.get(staging.id));downloadHistory=downloadHistory.map(d=>d.profileId===staging.id?{...d,profileId:profile.id,status:'installed'}:d);await atomicJSON(path.join(dataDir,'downloads.json'),downloadHistory).catch(()=>{});sendProgress({phase:'done',profileId:profile.id,message:'Einrichtung im Profil „'+profile.name+'“ abgeschlossen.'});return applied;}catch(e){downloadHistory=downloadHistory.map(d=>d.profileId===staging.id?{...d,status:'failed',message:'Profiländerung nicht abgeschlossen. '+e.message}:d);await atomicJSON(path.join(dataDir,'downloads.json'),downloadHistory).catch(()=>{});await groups.discardUncommitted(profile.id,staging.id,e);throw e;}}
async function finishProfileInstall(staging,selected){
 if(staging.gameId==='satisfactory')return satisfactory.verify(await profiles.get(staging.id),gameById(staging.gameId));
 if(staging.gameId!=='minecraft')return;
 await require('./src/minecraft-setup').complete({profile:await profiles.get(staging.id),profiles,installer,catalog,allowDownload:true,selected,
   progress:message=>sendProgress({profileId:staging.cloneOf?.profileId||staging.id,phase:'prepare',message})});
}
async function syncAll(profileId,automatic=false){return groups.syncAll(profileId,automatic);}
async function assertMinecraftFolder(folder){if(!await isMinecraftRoot(folder,directoryTree))throw Error('Dieser Ordner ist keine erkennbare Minecraft-Java-Instanz. Bitte den Ordner mit saves, versions oder options.txt wählen – nicht Downloads oder einen einzelnen mods-Ordner.');return folder;}
async function connectMinecraftFolder(folder,{added=true}={}){await assertMinecraftFolder(folder);const g=gameById('minecraft');state.games.minecraft={...(state.games.minecraft||{}),folder,executable:''};await saveState();await gameLibrary.add({...g,folder,added,detected:true});maps?.clearDiscovery();return gameById('minecraft');}
async function discoverMinecraftGame(){const found=await maps.discoverMinecraft(),g=gameById('minecraft');if(found.candidates.length===1&&found.complete&&!g.folder)await connectMinecraftFolder(found.candidates[0].instanceFolder,{added:g.added});else if(found.candidates.length&&!g.detected)await gameLibrary.add({...g,detected:true});return found;}
async function minecraftLauncherFor(folder){
 const found=await maps.discoverMinecraft();
 const source=sourceForInstance(folder,found.candidates);
 let hasXboxProtocol=false;
 if(source==='Minecraft Launcher'&&process.platform==='win32')try{await execFileAsync('reg.exe',['query','HKCR\\ms-xbl-6af6e7cc'],{windowsHide:true,timeout:3000,maxBuffer:16384});hasXboxProtocol=true;}catch{}
 return resolveMinecraftLauncher({source,homeDir:app.getPath('home'),appDataDir:app.getPath('appData'),programData:process.env.ProgramData,programFiles:process.env.ProgramFiles,programFilesX86:process.env['ProgramFiles(x86)'],localAppData:process.env.LOCALAPPDATA,hasXboxProtocol});
}
async function openMinecraftLauncher(launcher){if(launcher.kind==='url')await shell.openExternal(launcher.target);else{const error=await shell.openPath(launcher.target);if(error)throw new Error(launcher.name+' konnte nicht geöffnet werden: '+error);}}
async function chooseFolder(gameId){const g=gameById(gameId);const r=await dialog.showOpenDialog(windowMain,{title:g.id==='minecraft'?'Minecraft-Instanzordner auswählen (enthält saves, versions oder options.txt)':'Installationsordner von '+g.name,properties:['openDirectory']});if(r.canceled)return g;const folder=r.filePaths[0];
if(g.id==='satisfactory'){
 const active=await deployment.state(g);
 if(active&&!require('./src/satisfactory-game').samePath(active.folder,folder))throw Error('Bitte die bisherige Bereitstellung vor dem Ordnerwechsel zurücknehmen.');
 return gameLibrary.add({...g,folder,added:true,detected:true});
}
if(g.id==='minecraft')return connectMinecraftFolder(folder);if(g.executable&&!(await fs.stat(path.join(folder,g.executable)).catch(()=>null)))throw new Error(`In diesem Ordner wurde ${g.executable} nicht gefunden. Bitte den richtigen Spielordner wählen.`);state.games[g.id]={...(state.games[g.id]||{}),folder,executable:g.executable};await saveState();await gameLibrary.add({...g,folder,added:true});return gameById(g.id);}
async function detectGames(){
 sendProgress({phase:'start',message:'Installierte Spiele und Minecraft-Instanzen werden geprüft …'});
 const roots=new Set([process.env['ProgramFiles(x86)']&&path.join(process.env['ProgramFiles(x86)'],'Steam'),process.env.ProgramFiles&&path.join(process.env.ProgramFiles,'Steam')].filter(Boolean));
 if(process.platform==='win32')try{const {stdout}=await execFileAsync('reg.exe',['query','HKCU\\Software\\Valve\\Steam','/v','SteamPath'],{windowsHide:true,timeout:6000,maxBuffer:65536});const steam=stdout.match(/SteamPath\s+REG_SZ\s+([^\r\n]+)/i)?.[1]?.trim();if(steam&&path.isAbsolute(steam))roots.add(steam);}catch{}
 else for(const relative of ['.steam/steam','.local/share/Steam'])roots.add(path.join(app.getPath('home'),relative));
 const result=await gameLibrary.detect({steamRoots:[...roots],epicRoots:process.env.ProgramData?[path.join(process.env.ProgramData,'Epic','EpicGamesLauncher','Data','Manifests')]:[]});
 const minecraft=await discoverMinecraftGame();if(minecraft.candidates.length){result.found++;if(minecraft.candidates.length>1)result.warnings.push(`Minecraft: ${minecraft.candidates.length} Instanzen gefunden. Bitte die gewünschte Instanz im Minecraft-Bereich auswählen.`);}result.warnings.push(...minecraft.warnings);result.games=games();
 sendProgress({phase:'done',message:`${result.found} installierte Spiele gefunden.${minecraft.candidates.length?' Minecraft-Instanzen erkannt.':''}${result.warnings.length?' Hinweise in der Spieleansicht.':''}`});return result;
}
async function addGame(p){
 if(typeof p.name!=='string'||!p.name.trim()||p.name.length>200)throw new Error('Bitte einen Spielnamen eingeben.');
 const platform=p.platform||'manual';if(!['steam','epic','gog','xbox','other','manual'].includes(platform))throw new Error('Ungültiger Spiele-Client.');
 if(platform==='steam'||platform==='epic'){
  await detectGames();const wanted=require('./src/games').normalizeName(p.name),found=games().filter(g=>g.detected&&g.folder&&g.stores.includes(platform)&&require('./src/games').normalizeName(g.name)===wanted);
  if(found.length===1)return gameLibrary.add({...found[0],added:true,platform});
 }
 const r=await dialog.showOpenDialog(windowMain,{title:'Installationsordner von '+p.name,properties:['openDirectory']});if(r.canceled)return null;
 if(require('./src/games').normalizeName(p.name)==='satisfactory'){
  const active=await deployment.state(gameById('satisfactory'));
  if(active&&!require('./src/satisfactory-game').samePath(active.folder,r.filePaths[0]))throw Error('Bitte die bisherige Bereitstellung vor dem Ordnerwechsel zurücknehmen.');
 }
 return gameLibrary.manual({name:p.name.trim(),folder:r.filePaths[0],platform});
}
async function confirmFalloutSettings(review){
 if(await isRunning('fallout4'))throw Error('Bitte Fallout 4 zuerst beenden.');
 const result=await dialog.showMessageBox(windowMain,{type:'question',title:'Fallout-Einstellungen übernehmen',message:'Geänderte Fallout-Einstellungen behalten?',detail:'Außerhalb von ModHarbor geändert: '+review.files.join(', ')+'.\n\nVor dem Fortfahren werden die aktuellen Dateien und die bisherige Original-Sicherung separat gesichert. Deine geänderten Werte bleiben als neuer Ausgangspunkt erhalten. Unveränderte ModHarbor-Einträge werden regulär zurückgenommen.'+(review.mode==='activate'?'\n\nDanach werden diese Profil-Einträge vorbereitet:\n'+review.requirements.join('\n'):'\n\nDeine übernommenen Konfigurationswerte bleiben erhalten. Manuelle oder fremde Mod-Einträge werden dadurch nicht entfernt.'),buttons:['Abbrechen','Sichern und übernehmen'],defaultId:0,cancelId:0});
 if(result.response!==1)return false;
 if(await isRunning('fallout4'))throw Error('Fallout 4 wurde inzwischen gestartet. Bitte zuerst beenden.');
 return true;
}
async function launch(profileId){const p=await profiles.get(profileId);if(p.subscription?.transport==='online'&&!p.subscription.revision)throw new Error('Das Online-Profil ist noch nicht eingerichtet. Beide Launcher geöffnet lassen und die erste geprüfte Installation abwarten. Bei alten Profilcodes muss der Herausgeber deinen Rückcode einmal zulassen.');sendProgress({phase:'launch',profileId:p.id,message:'Spielstart wird vorbereitet …'});await idle(p);const g=gameById(p.gameId);if(adapterFor(g.id)==='browse'){if(!g.folder||!g.steamId)throw new Error('Für dieses Spiel ist noch kein direkter Start eingerichtet. Bitte den vorhandenen Spiele-Client verwenden.');await shell.openExternal('steam://run/'+g.steamId);return 'Spiel über Steam gestartet. Downloads aus der Ablage müssen nach Projektanleitung eingerichtet werden.';}let minecraftLauncher=null;if(g.id==='minecraft'){await assertMinecraftFolder(g.folder);minecraftLauncher=await minecraftLauncherFor(g.folder);if(minecraftLauncher.name==='Minecraft Launcher'&&p.loader==='fabric')minecraftLauncher.fabricProfile=await installedFabricProfile({folder:g.folder,gameVersion:p.gameVersion,loaderVersion:p.loaderVersion||''});
 const loaderVersion=minecraftLauncher.fabricProfile?.versionId.slice('fabric-loader-'.length,-(p.gameVersion.length+1))||p.loaderVersion;
 await require('./src/minecraft-setup').complete({profile:{...p,loaderVersion},profiles,installer,catalog,progress:message=>sendProgress({profileId:p.id,phase:'launch',message})});
}if(g.id==='fallout4')await require('./src/f4se-launch').check({profile:p,game:g,dataDir});if(g.id==='steam-613100')await require('./src/houseflipper-install').checkRuntime(g);await deployment.prepare(p,g,async existing=>(await dialog.showMessageBox(windowMain,{type:'question',buttons:['Abbrechen','Sichern und bereitstellen'],defaultId:0,cancelId:0,title:'Vorhandene Dateien sichern',message:`${existing.length} vorhandene Datei(en) werden vor der Bereitstellung gesichert.`,detail:existing.slice(0,12).join('\n')})).response===1);
 if(g.id==='fallout4'){sendProgress({phase:'launch',profileId:p.id,message:'Fallout-Einstellungen und Plugins werden geprüft …'});await fallout.activate(p);}
 if(g.id==='satisfactory'){
   const info=await satisfactory.verify(p,g);
   await shell.openExternal(info.launchUrl);
   return 'Satisfactory bereitgestellt. Start über '+(info.store==='steam'?'Steam':'Epic Games')+' angefordert.';
 }
 if(g.id==='minecraft'){await openMinecraftLauncher(minecraftLauncher);return `Mods im gewählten Instanzordner bereitgestellt. ${minecraftLauncher.name} geöffnet; ${minecraftLauncher.fabricProfile?'wähle dort '+minecraftLauncher.fabricProfile.profileName+' und klicke Spielen':'starte dort die zugehörige Instanz'}.`;}
 if(g.id==='fallout4')await require('./src/f4se-launch').check({profile:p,game:g,dataDir,deployed:true});
 const executable=p.gameId==='fallout4'&&p.mods.some(m=>m.enabled!==false&&m.files?.some(f=>(typeof f==='string'?f:f.path||'').toLowerCase()==='f4se_loader.exe'))?'f4se_loader.exe':g.executable;const target=path.join(g.folder,executable);if(!(await fs.stat(target).catch(()=>null)))throw new Error('Startdatei fehlt: '+executable);sendProgress({phase:'launch',profileId:p.id,message:'Spiel wird gestartet …'});const child=spawn(target,[],{cwd:g.folder,detached:false,windowsHide:false,stdio:'ignore',shell:false});running.add(g.id);child.once('error',e=>{running.delete(g.id);sendProgress({phase:'error',message:'Spielstart fehlgeschlagen: '+e.message});});child.once('exit',()=>captureAfterExit(g));return 'Spiel gestartet. Mod-Dateien können unter Installation wieder zurückgenommen werden.';}
async function launchVanilla(gameId){
 const g=gameById(gameId);
  if(g.id==='minecraft')await assertMinecraftFolder(g.folder);
 const target=await require('./src/vanilla').prepareVanilla({game:g,deployment,fallout,isRunning});
 if(target.kind==='minecraft'){
  return {status:'prepared',message:'Minecraft für Vanilla vorbereitet: ModHarbor-Mods wurden aus der Instanz zurückgenommen. Wähle im vorhandenen Minecraft-Launcher eine Vanilla-Installation ohne Forge, NeoForge, Fabric oder Quilt. Das Spiel wurde noch nicht gestartet.'};
 }
 if(target.kind==='steam'||target.kind==='store')await shell.openExternal(target.url);
 else await new Promise((resolve,reject)=>{
  const child=spawn(target.target,[],{cwd:target.folder,detached:false,windowsHide:false,stdio:'ignore',shell:false});
  running.add(g.id);child.once('spawn',resolve);
  child.once('error',error=>{running.delete(g.id);reject(new Error('Vanilla-Start fehlgeschlagen: '+error.message));});
  child.once('exit',()=>captureAfterExit(g));
 });
 return {status:'requested',message:'Vanilla-Start angefordert. Von ModHarbor bereitgestellte Mods wurden zurückgenommen; deine Profile bleiben erhalten.'};
}
function captureAfterExit(game){
 // Keep the game busy until this queued capture starts; no deployment or sharing
 // mutation can overlap the exit-time journal/config commit.
  return exclusive(async()=>{running.delete(game.id);return deployment.captureConfigs(game);})
  .catch(e=>sendProgress({phase:'error',message:'Konfiguration konnte nicht übernommen werden: '+e.message}));
}
function allowedWeb(url){try{const u=new URL(url);return u.protocol==='https:'&&!u.username&&!u.password&&!/^localhost$|\.(?:local|internal|lan|home)$/i.test(u.hostname)&&!require('node:net').isIP(u.hostname)&&u.hostname.includes('.')&&(!u.port||u.port==='443');}catch{return false;}}
async function importBrowserFile({filePath,filename,profile,pageUrl,chain,sourceId,sourceName,trustedNexus}) {
 return exclusive(async()=>{
  const current=await profiles.get(profile.id);
  if(current.gameId!==profile.gameId||current.subscription)throw new Error('Das Zielprofil wurde verändert. Bitte die Webansicht erneut öffnen.');
  if(trustedNexus?.check)await trustedNexus.check();
  if(trustedNexus&&require('./src/fallout-wizard').fingerprint(current)!==require('./src/fallout-wizard').fingerprint(trustedNexus.profile))throw Error('Das Zielprofil wurde während des Downloads verändert. Bitte erneut prüfen.');
  await idle(current);
  let metadata={originSource:sourceId};
  // Resolve identity only from canonical source metadata and its real download host.
  // If that cannot be proved, retain a clearly manual record, never invent updates.
  try{
   const u=new URL(pageUrl);const match=sourceId==='nexus'?u.pathname.match(/^\/(?:games\/)?([a-z0-9-]+)\/mods\/(\d+)/i):u.pathname.match(/^\/mods\/(\d+)/);
   const id=sourceId==='nexus'?match?.[2]:match?.[1];
   if(!trustedNexus&&id&&['nexus','gamebanana'].includes(sourceId)){
    const item=(await catalog.search({gameId:profile.gameId,source:sourceId,query:sourceId==='nexus'?`https://www.nexusmods.com/${match[1]}/mods/${id}`:id})).items[0];
    if(item){metadata={...metadata,icon:item.icon,url:item.url};const versions=(await catalog.versions({item,profile:current})).versions;
     const candidates=versions.filter(v=>(sourceId==='nexus'?require('./src/nexus-file-identity').matchesDownload(v,filename,chain,profile.gameId):v.fileName===filename)&&v.compatible!=='no'&&v.supported!==false);
     if(candidates.length===1){const version=candidates[0];const genuine=sourceId==='nexus'&&version.storagePath?require('./src/nexus-file-identity').matchesDownload(version,filename,chain,profile.gameId):chain.some(value=>{const url=new URL(value);if(sourceId==='gamebanana')return url.hostname==='gamebanana.com'&&url.pathname===`/dl/${version.id}`;return /(?:^|\.)nexusmods\.com$/i.test(url.hostname)&&decodeURIComponent(url.pathname).endsWith('/'+filename);});if(genuine)metadata={...metadata,item,version};}
    }
   }
  }catch{/* Preserve manual import with visible unknown compatibility. */}
  if(trustedNexus)metadata={originSource:'nexus',item:trustedNexus.item,version:trustedNexus.version};
  if(current.gameId==='fallout4'){const receipt=await downloadLibrary.store({gameId:current.gameId,profileId:current.id,filePath,fileName:filename,item:metadata.item||{name:filename,source:'local',sourceName,url:pageUrl},version:metadata.version||{},message:'Download geprüft. Einrichtung wird vorbereitet …'});if(trustedNexus?.dependencyCoverage==='unverified')await downloadLibrary.update(receipt.id,{dependencyCoverage:'unverified'});return installFalloutDownload(receipt.id,current.id,undefined,undefined,Boolean(trustedNexus));}
  if(current.gameId==='steam-613100'){
   const receipt=await downloadLibrary.store({gameId:current.gameId,profileId:current.id,filePath,fileName:filename,item:metadata.item||{name:filename,source:'local',sourceName,url:pageUrl},version:metadata.version||{},message:'Download geprüft. Automatische BepInEx-Einrichtung wird vorbereitet …'});
   return installHouseDownload(receipt.id,current.id);
  }
  if(adapterFor(current.gameId)==='browse')return downloadLibrary.store({gameId:current.gameId,profileId:current.id,filePath,fileName:filename,item:metadata.item||{name:filename,source:'local',sourceName,url:pageUrl},version:metadata.version||{}});
  await groups.requireCleanJournal(current.id);const staging=await profiles.clone(current.id,`${current.name.slice(0,90)} · Webdownload`);
  try{
   const record=staging.gameId==='satisfactory'?await satisfactory.importLocal({staging,game:gameById(staging.gameId),profiles,installer,catalog,args:{filePath,fileName:filename,metadata}}):await installer.importArchive({profile:staging,filePath,fileName:filename,metadata});
   await keepLocalEnabled(staging,current,record);
   await profiles.update(staging.id,{mods:[...staging.mods.filter(m=>m.id!==record.id),record]});
   await finishProfileInstall(staging);
   validateInstalled(await profiles.get(staging.id));await idle(current);const prepared=await profiles.get(staging.id);if(trustedNexus?.check)await trustedNexus.check();await groups.commitLocal(current,prepared);
   if(!trustedNexus?.check)downloadHistory.unshift({id:crypto.randomUUID(),name:record.name,version:record.version,status:'installed',profileId:current.id,modId:record.id,gameId:current.gameId,dependencyCoverage:record.dependencyCoverage,source:record.source,sha256:record.hashes.sha256,scan:record.scan,createdAt:new Date().toISOString()});downloadHistory=downloadHistory.slice(0,100);await atomicJSON(path.join(dataDir,'downloads.json'),downloadHistory).catch(()=>{});
   sendProgress({phase:'done',profileId:current.id,message:`${record.name} wurde geprüft und in „${current.name}“ eingerichtet.${record.enabled===false?' Die Mod bleibt deaktiviert.':''}${record.source==='local'?' Manueller Import: Version und automatische Updates nicht verifiziert.':''}`});
  }catch(e){await groups.discardUncommitted(current.id,staging.id,e);throw e;}
 });
}
const requirementContinuations=new Map();
async function installRequirement(token,target,stored){
 const {profile,item,version}=target;
 const receipt=await require('./src/nexus-receipts').verifyReceipt(downloadLibrary,profile,stored.id,{projectId:target.rowId,version,expectedHash:stored.sha256});
 if(target.dependencyCoverage==='unverified')await downloadLibrary.update(receipt.id,{dependencyCoverage:'unverified'});
 const check=async()=>{
  const {p}=await nexusRequirements.check(token);
  if(!nexusRequirements.sessions.has(token)||p.id!==profile.id)throw Error('Die Downloadliste wurde beendet.');
 };
 let result;
 if(profile.gameId==='fallout4'||profile.gameId==='steam-613100'){
  result=await exclusive(async()=>{await check();return profile.gameId==='fallout4'?installFalloutDownload(receipt.id,profile.id,undefined,undefined,true,undefined,check):installHouseDownload(receipt.id,profile.id,check);});
 }else if(adapterFor(profile.gameId)==='browse'){await check();result=receipt;}
 else{
  const filePath=await downloadLibrary.file(receipt.id);
  result=await importBrowserFile({profile,sourceId:'nexus',sourceName:'Nexus Mods',trustedNexus:{...target,check,version:{...version,hashes:{sha256:receipt.sha256}}},filePath,filename:receipt.fileName,pageUrl:target.pageUrl,chain:[]});
  await saveInstallStatus(receipt.id,'Im Profil „'+profile.name+'“ eingerichtet.');
 }
 await nexusRequirements.finishChecked(token,target,receipt);
 return result;
}
function continueRequirements(token,remote){
 if(requirementContinuations.has(token))return requirementContinuations.get(token);
 const task=(async()=>{for(let i=0;i<81;i++){const target=await exclusive(()=>nexusRequirements.resume(token));if(target.done){const window=remote||dependencyWindows.get(token);if(window&&!window.isDestroyed())window.close();const message=adapterFor(nexusRequirements.sessions.get(token)?.gameId)==='browse'?'Die geprüften Dateien liegen unter Downloads. Die Einrichtung erfolgt manuell.':target.dependencyCoverage==='unverified'?'Die bekannten ausgewählten Nexus-Dateien sind eingerichtet. Weitere Abhängigkeiten sind nicht vollständig geprüft.':'Alle gewählten Nexus-Dateien eingerichtet. Laufzeitkompatibilität bleibt ungeprüft.';
  const completed=nexusRequirements.sessions.get(token);
  if(completed){if(adapterFor(completed.gameId)==='browse')await nexusRequirements.drafts.remove(completed.profileId,completed.root);nexusRequirements.sessions.delete(token);}
  sendProgress({phase:'done',message});return{message};}
  if(target.receiptId){const checked=await exclusive(()=>nexusRequirements.authorizeReceipt(token));await installRequirement(token,checked,{id:checked.receiptId});continue;}
  if(target.dependencyCoverage==='checked'&&target.version.nexusApiFile&&target.version.supported!==false&&state.nexusKeyEncrypted){
   const version=await catalog.resolveDownload({item:target.item,version:target.version});
   if(version.downloadUrl&&!version.requiresWebsite){
    const checked=await nexusRequirements.authorizeDirect(token,target);
    sendProgress({phase:'download',profileId:target.profile.id,message:'Nexus lädt „'+target.item.name+'“ direkt …'});
    const receipt=await downloadLibrary.store({gameId:target.profile.gameId,profileId:target.profile.id,item:target.item,version,message:adapterFor(target.profile.gameId)==='browse'?'Download geprüft. Bitte nach Anleitung der Originalseite manuell einrichten.':'Nexus-Datei geprüft. Einrichtung wird vorbereitet …'});
    await installRequirement(token,await nexusRequirements.authorizeDirect(token,checked),receipt);
    continue;
   }
  }
  const window=remote&&!remote.isDestroyed()?remote:dependencyWindows.get(token);if(window&&!window.isDestroyed()){window.setTitle(target.item.name+' · Downloadliste für '+target.profile.name);if(window.webContents.getURL()!==target.pageUrl)await window.loadURL(target.pageUrl);else window.focus();return{message:'Nächste Nexus-Datei geöffnet.'};}
  return openSource({sourceId:'nexus',gameId:target.profile.gameId,profileId:target.profile.id,dependencyToken:token});
 }throw Error('Downloadliste überschreitet die Fortsetzungsgrenze.');})().catch(e=>{const window=remote||dependencyWindows.get(token);if(window&&!window.isDestroyed())window.close();sendProgress({phase:'waiting',message:e.message});return{message:e.message,pending:true};}).finally(()=>requirementContinuations.delete(token));requirementContinuations.set(token,task);return task;
}
async function continueReceivedRequirement(receiptId){if(receiptId)for(const token of nexusRequirements.pendingForReceipt(receiptId))await continueRequirements(token);}
async function mutateFalloutMods(profile,job){
  sendProgress({phase:'start',profileId:profile.id,message:`${profile.name}: Profiländerung wird vorbereitet …`});
 await groups.requireCleanJournal(profile.id);const staging=await profiles.clone(profile.id,profile.name.slice(0,90)+' · Dateiverwaltung');
  try{await job(staging);validateInstalled(await profiles.get(staging.id));await idle(profile);sendProgress({phase:'start',profileId:profile.id,message:`${profile.name}: geprüfte Dateien werden übernommen …`});const result=await groups.commitLocal(profile,await profiles.get(staging.id));sendProgress({phase:'done',profileId:profile.id,message:`${profile.name}: Profiländerung abgeschlossen.`});return result;}
 catch(error){await groups.discardUncommitted(profile.id,staging.id,error);throw error;}
}
async function installFalloutDownload(downloadId,profileId,fomod,dataLayout,reviewedQueue=false,reconfigureModId='',beforeCommit){
 const receipt=(await downloadLibrary.list()).find(r=>r.id===downloadId);if(!receipt||receipt.gameId!=='fallout4')throw Error('Kein Fallout-Download.');
  const current=await profiles.get(profileId||receipt.profileId);if(current.gameId!=='fallout4'||current.subscription)throw Error('Bitte ein persönliches Fallout-Profil wählen.');await idle(current);
  const reconfiguring=reconfigureModId?current.mods.find(mod=>mod.id===reconfigureModId):null;if(reconfigureModId&&(!reconfiguring?.fomodSelection||reconfiguring.hashes?.sha256!==receipt.sha256))throw Error('Die gespeicherte Mod passt nicht mehr zum Originalarchiv. Die Auswahl wurde nicht geändert.');
 if(!fomod&&!dataLayout&&current.mods.some(m=>m.enabled!==false&&m.hashes?.sha256===receipt.sha256)){await downloadLibrary.update(receipt.id,{status:'installed',message:'Diese Datei ist bereits im Profil eingerichtet.'});return {downloadId:receipt.id,message:'Bereits eingerichtet.'};}
 if(!fomod&&!dataLayout&&!reviewedQueue&&!(receipt.dependencyCoverage==='unverified'&&receipt.profileId===current.id)&&receipt.source==='nexus'){
  try{if(await nexusRequirements.requiresReview(current,receipt.projectId)){await nexusRequirements.sourceFromDownload(current.id,receipt.id);await downloadLibrary.update(receipt.id,{status:'downloaded',message:'Abhängigkeiten und Dateien gemeinsam prüfen. Der vorhandene Hauptdownload wird danach wiederverwendet.'});const request={phase:'requirements',mode:'requirements',needsSelection:true,selectionRequestId:crypto.randomUUID(),downloadId:receipt.id,profileId:current.id,message:'Nexus-Abhängigkeiten werden vor der Hauptmod eingerichtet.'};sendProgress(request);return request;}}catch(e){await downloadLibrary.update(receipt.id,{message:'Abhängigkeitsprüfung angehalten: '+e.message});throw e;}
 }
 await groups.requireCleanJournal(current.id);const file=await downloadLibrary.file(receipt.id),staging=await profiles.clone(current.id,current.name.slice(0,90)+' · Webdownload');
 try{
   const item=reconfiguring?{id:reconfiguring.projectId||reconfiguring.id,source:reconfiguring.source,gameId:'fallout4',name:reconfiguring.name,url:reconfiguring.url,icon:reconfiguring.icon,author:reconfiguring.author,originSource:reconfiguring.originSource}:{id:receipt.projectId||receipt.fileName.toLowerCase(),source:receipt.source||'local',gameId:'fallout4',name:receipt.name,url:receipt.url,icon:receipt.icon,author:receipt.author},version={id:reconfiguring?.versionId||receipt.versionId||receipt.sha256.slice(0,20),version:reconfiguring?.version||receipt.version,fileName:receipt.fileName,hashes:{sha256:receipt.sha256},compatible:reconfiguring?.compatible||'unknown',dependencies:reconfiguring?.dependencies||[]};
   const record=await require('./src/native-conflict').importWithNativeConflictReview({installer,profiles,profile:staging,filePath:file,fileName:receipt.fileName,metadata:{item,version,fomod,dataLayout,allowUnmodifiedConfigRemoval:Boolean(reconfigureModId)},review:async({owner,conflict})=>{
   if(windowMain&&!windowMain.isDestroyed()){if(windowMain.isMinimized())windowMain.restore();windowMain.show();windowMain.focus();}
   const choice=await dialog.showMessageBox(windowMain,{type:'question',title:'DLL-Konflikt im Profil',buttons:['Abbrechen','Bisherige Mod deaktivieren und fortfahren'],defaultId:0,cancelId:0,message:'Zwei Mods beanspruchen dieselbe Programmdatei.',detail:`${conflict.filePath}\n\nNeue Mod: ${conflict.incomingName}\nBisherige Mod: ${owner.name}\n\nWenn du fortfährst, wird die bisherige Mod im Profil vollständig deaktiviert. Ihre geprüften Dateien bleiben getrennt erhalten und können später wieder aktiviert werden, sofern dann kein Konflikt besteht. Beide DLLs werden nicht gleichzeitig aktiv oder zusammengeführt. Ob die neue Mod mit deiner Spielversion funktioniert, ist dadurch nicht bestätigt. Die Änderung wird erst zusammen mit der neuen Installation übernommen.`});
   return choice.response===1;
   }});if(reconfigureModId&&record.id!==reconfigureModId)throw Error('Die neue Auswahl gehört nicht zur installierten Mod.');if(reconfiguring)for(const field of ['redistribution','sharedArchive','originalArchiveAvailable','dependencyCoverage'])if(reconfiguring[field]!==undefined)record[field]=structuredClone(reconfiguring[field]);if(receipt.dependencyCoverage==='unverified')record.dependencyCoverage='unverified';await keepLocalEnabled(staging,current,record);const updated=await profiles.get(staging.id);await profiles.update(staging.id,{mods:[...updated.mods.filter(m=>m.id!==record.id),record]});
  validateInstalled(await profiles.get(staging.id));await idle(current);const prepared=await profiles.get(staging.id);if(beforeCommit)await beforeCommit();await groups.commitLocal(current,prepared);
   const disabled=record.enabled===false?' Die Mod bleibt deaktiviert.':'';const warning=await saveInstallStatus(receipt.id,reconfigureModId?'Auswahl im Profil „'+current.name+'“ aktualisiert.':'Im Profil „'+current.name+'“ eingerichtet.');sendProgress({phase:'done',profileId:current.id,message:record.name+(reconfigureModId?' wurde im Profil angepasst.':' wurde im Profil eingerichtet.')+disabled});return {downloadId:receipt.id,message:(reconfigureModId?'Installationsauswahl aktualisiert. Abgewählte Originaldateien wurden entfernt.':'Fallout-Mod im Profil eingerichtet.')+disabled+warning};
  }catch(error){await groups.discardUncommitted(current.id,staging.id,error);await downloadLibrary.update(receipt.id,{status:reconfigureModId?'installed':'downloaded',message:reconfigureModId?'Auswahl unverändert: '+error.message:error.code==='TOOL_CANCELLED'?'Werkzeug-Einrichtung noch nicht bestätigt. Originaldownload bleibt erhalten.':error.code==='INSTALL_CANCELLED'?'Dateivorrang noch nicht festgelegt. Bitte erneut einrichten und eine Vorrang-Option wählen.':error.code==='FALLOUT_LAYOUT_REQUIRED'?'Datenzuordnung erforderlich. Das Auswahlfenster öffnet sich automatisch.':error.code==='FOMOD_REQUIRED'?'Installationsauswahl erforderlich. Das Auswahlfenster öffnet sich automatisch; später unter Downloads erneut anpassbar.':'Noch nicht eingerichtet: '+error.message});
  if(error.code==='TOOL_CANCELLED'){sendProgress({phase:'waiting',profileId:current.id,message:'Werkzeug-Einrichtung nicht bestätigt. Der Originaldownload bleibt erhalten.'});return{downloadId:receipt.id,cancelled:true,message:'Werkzeug-Einrichtung noch nicht bestätigt.'};}
  if(error.code==='INSTALL_CANCELLED'){sendProgress({phase:'waiting',profileId:current.id,message:'Dateivorrang noch nicht festgelegt. Der Download bleibt für einen neuen Versuch erhalten.'});return{downloadId:receipt.id,cancelled:true,message:'Dateivorrang noch nicht festgelegt. Bitte beim erneuten Einrichten eine Vorrang-Option wählen.'};}
  if(error.code==='NATIVE_CONFLICT_CANCELLED'){sendProgress({phase:'waiting',profileId:current.id,message:'DLL-Konflikt nicht geändert. Der Download bleibt für einen neuen Versuch erhalten.'});return{downloadId:receipt.id,cancelled:true,message:'DLL-Konflikt nicht geändert. Der Download bleibt erhalten.'};}
  if(error.code==='FALLOUT_LAYOUT_REQUIRED'){const selectionRequestId=crypto.randomUUID();if(windowMain&&!windowMain.isDestroyed()){if(windowMain.isMinimized())windowMain.restore();windowMain.show();windowMain.focus();}sendProgress({phase:'layout',mode:'layout',selectionRequestId,downloadId:receipt.id,profileId:current.id,message:'Bitte den Datenordner innerhalb des Archivs auswählen.'});return{needsSelection:true,mode:'layout',selectionRequestId,downloadId:receipt.id,profileId:current.id,message:'Die Datenzuordnung benötigt deine Auswahl.'};}
  if(error.code==='FOMOD_REQUIRED'){const selectionRequestId=crypto.randomUUID();if(windowMain&&!windowMain.isDestroyed()){if(windowMain.isMinimized())windowMain.restore();windowMain.show();windowMain.focus();}sendProgress({phase:'fomod',selectionRequestId,downloadId:receipt.id,profileId:current.id,message:'Download geprüft. Bitte die Installationsoptionen wählen.'});return {needsSelection:true,selectionRequestId,downloadId:receipt.id,profileId:current.id,message:'Die Mod benötigt eine Installationsauswahl.'};}throw error;
 }
}
async function installHouseDownload(downloadId,profileId,beforeCommit){
 const receipt=(await downloadLibrary.list()).find(r=>r.id===downloadId);if(!receipt||receipt.gameId!=='steam-613100')throw Error('Kein House-Flipper-Download.');
 const current=await profiles.get(profileId||receipt.profileId);if(current.gameId!==receipt.gameId||current.subscription)throw Error('Bitte ein persönliches House-Flipper-Profil wählen.');await idle(current);
 const existing=current.mods.find(m=>m.hashes?.sha256===receipt.sha256&&m.enabled!==false);
 if(existing){await downloadLibrary.update(receipt.id,{status:'installed',message:'Diese Datei ist bereits im gewählten Profil eingerichtet.'});return {message:'Diese Datei ist bereits eingerichtet.',profile:current};}
 await groups.requireCleanJournal(current.id);const file=await downloadLibrary.file(receipt.id),staging=await profiles.clone(current.id,current.name.slice(0,90)+' · Webdownload');
 try{
  const item={id:receipt.projectId||receipt.fileName.toLowerCase(),source:receipt.source||'local',gameId:current.gameId,name:receipt.name,url:receipt.url,icon:receipt.icon,author:receipt.author},version={id:receipt.versionId||receipt.sha256.slice(0,20),version:receipt.version,fileName:receipt.fileName,hashes:{sha256:receipt.sha256},compatible:'unknown'};
  const record=await installer.importArchive({profile:staging,filePath:file,fileName:receipt.fileName,metadata:{item,version}});await keepLocalEnabled(staging,current,record);await profiles.update(staging.id,{mods:[...staging.mods.filter(m=>m.id!==record.id),record]});
  const loader=await require('./src/houseflipper-install').ensureLoader({profile:await profiles.get(staging.id),game:gameById(current.gameId),profiles,catalog,installOne});
  if(loader&&loader.id!==record.id){const next=await profiles.get(staging.id);await profiles.update(staging.id,{mods:next.mods.map(m=>m.id===record.id?{...m,dependencies:[...(m.dependencies||[]),{id:loader.projectId,source:loader.source,versionId:loader.versionId,type:'required'}]}:m)});}
  validateInstalled(await profiles.get(staging.id));await idle(current);const prepared=await profiles.get(staging.id);if(beforeCommit)await beforeCommit();const committed=await groups.commitLocal(current,prepared);
  downloadHistory=downloadHistory.map(d=>d.profileId===staging.id?{...d,profileId:current.id,status:'installed'}:d);const historyWarning=await atomicJSON(path.join(dataDir,'downloads.json'),downloadHistory).then(()=>'',()=>' Downloadverlauf konnte nicht gespeichert werden.');
  const disabled=record.enabled===false?' Die Mod bleibt deaktiviert.':'';const warning=await saveInstallStatus(receipt.id,'Im Profil „'+current.name+'“ eingerichtet.');
  sendProgress({phase:'done',profileId:current.id,message:receipt.name+' wurde geprüft und mit BepInEx im Profil eingerichtet.'+disabled});return {message:'House-Flipper-Mod und benötigter Loader sind im Profil eingerichtet.'+disabled+historyWarning+warning,profile:committed};
 }catch(error){
  await groups.discardUncommitted(current.id,staging.id,error);
  downloadHistory=downloadHistory.filter(d=>d.profileId!==staging.id);await atomicJSON(path.join(dataDir,'downloads.json'),downloadHistory).catch(()=>{});
  await downloadLibrary.update(receipt.id,{status:'downloaded',canInstall:error.code!=='HF_MANUAL_CONTENT',message:'Noch nicht eingerichtet: '+error.message});throw error;
 }
}
async function saveInstallStatus(id,message) {
 try { await downloadLibrary.update(id,{status:'installed',message}); return ''; }
 catch { return ' Der Downloadstatus konnte nicht gespeichert werden. Bitte vor einem neuen Versuch das Profil prüfen.'; }
}
async function keepLocalEnabled(staging,original,record){
 const old=original.mods.find(m=>m.id===record.id);if(old?.enabled===false&&record.enabled!==false){await installer.toggle({profile:staging,mod:record,enabled:false});record.enabled=false;}
}
async function importOwnArchive(p){
 const profile=await profiles.get(p.profileId);if(profile.subscription)throw Error('Bitte eine persönliche Profilkopie erstellen, um eigene Mods zu importieren.');await idle(profile);
 const prior=p.replaceModId?profile.mods.find(m=>m.id===p.replaceModId):null;
 if(p.replaceModId&&(!prior||prior.source!=='local'))throw Error('Nur eine vorhandene eigene Mod kann durch eine neue Datei ersetzt werden.');
  const picked=await dialog.showOpenDialog(windowMain,{title:prior?'Neue Datei für '+prior.name:profile.gameId==='minecraft'?'Minecraft-Mod, Shader, Ressourcenpaket oder Welt hinzufügen':'Eigene Mod oder Mod-Archiv hinzufügen',properties:['openFile'],filters:[{name:profile.gameId==='minecraft'?'Minecraft-JAR oder ZIP':'Mod-Dateien für dieses Spiel',extensions:['zip','jar','rar','7z','dll','smod'].filter(ext=>ext==='dll'?adapterFor(profile.gameId)==='bepinex':require('./src/archive-formats').supported(profile.gameId,'mod.'+ext))}]});if(picked.canceled)return 'Import abgebrochen.';
  const input=await require('./src/local-file').prepare(picked.filePaths[0],profile.gameId,dataDir);try{const file=input.file;let item=prior?{id:prior.projectId,source:'local',gameId:profile.gameId,name:prior.name,author:prior.author,icon:prior.icon}:undefined;
  let minecraftContent;
  if(profile.gameId==='minecraft'){
    const stat=await fs.lstat(file),limits=require('./src/archive-formats').limitsFor(profile.gameId);
    if(!stat.isFile()||stat.isSymbolicLink()||!stat.size||stat.size>limits.download)throw Error('Die Minecraft-Datei ist ungültig oder zu groß.');
    const entries=await require('./src/archive-formats').entriesFor(file,profile.gameId);
    minecraftContent=require('./src/installer').classifyMinecraft(entries,path.basename(file),profile);
    if(minecraftContent==='world'){
      if(prior)throw Error('Eine Welt kann keine vorhandene Profilmod ersetzen. Bitte „Eigene Mod hinzufügen“ ohne Mod-Auswahl verwenden.');
      const world=await maps.install({gameId:'minecraft',filePath:file});
      return {message:'Minecraft-Java-Welt unter Karten eingerichtet: '+world.name+'. Sie liegt im saves-Ordner der ausgewählten Instanz.'};
    }
    if(minecraftContent==='data-pack')throw Error('Datenpaket erkannt. Es muss einer bestimmten Welt zugeordnet werden; dieser Import kann noch keine Zielwelt auswählen.');
    if(prior&&prior.contentType&&prior.contentType!==minecraftContent)throw Error('Die neue Datei ist eine andere Minecraft-Inhaltsart. Bitte sie als neuen Inhalt hinzufügen.');
    if(!prior){const name=path.basename(file),id=minecraftContent+':'+name.toLowerCase();item={id,projectId:id,source:'local',gameId:'minecraft',name:name.replace(/\.(?:zip|jar)$/i,'')};}
  }
 if(['fallout4','steam-613100'].includes(profile.gameId)){
  const receipt=await downloadLibrary.store({gameId:profile.gameId,profileId:profile.id,filePath:file,...(item?{item}:{}),message:'Originaldatei geprüft. Einrichtung wird vorbereitet …'});
  return profile.gameId==='fallout4'?installFalloutDownload(receipt.id,profile.id):installHouseDownload(receipt.id,profile.id);
 }
 if(adapterFor(profile.gameId)==='browse'){if(prior)throw Error('Für dieses Spiel wird die Einrichtung eigener Mods noch nicht unterstützt.');return (await downloadLibrary.store({gameId:profile.gameId,profileId:profile.id,filePath:file})).message;}
 await groups.requireCleanJournal(profile.id);const staging=await profiles.clone(profile.id,profile.name.slice(0,90)+' · Eigene Mod');
 try{
   const args={filePath:file,...(item?{metadata:{item}}:{})};const record=staging.gameId==='satisfactory'?await satisfactory.importLocal({staging,game:gameById(staging.gameId),profiles,installer,catalog,args,prior}):await installer.importArchive({profile:staging,...args});
  await keepLocalEnabled(staging,profile,record);await profiles.update(staging.id,{mods:[...staging.mods.filter(m=>m.id!==record.id),record]});await finishProfileInstall(staging);validateInstalled(await profiles.get(staging.id));await idle(profile);await groups.commitLocal(profile,await profiles.get(staging.id));
   sendProgress({phase:'done',profileId:profile.id,message:record.name+' im Profil eingerichtet.'+(record.enabled===false?' Die Mod bleibt deaktiviert.':'')});const label=minecraftContent==='shader'?'Shaderpack':minecraftContent==='resource-pack'?'Ressourcenpaket':'Eigene Mod';
   return {message:label+' im Profil eingerichtet. '+(record.enabled===false?'Die Mod bleibt deaktiviert. ':'')+(minecraftContent==='shader'?'Zum Verwenden Iris oder einen passenden Shader-Loader installieren und den Shader im Spiel auswählen. ':minecraftContent==='resource-pack'?'Das Paket in Minecraft unter Ressourcenpakete aktivieren. ':'')+'Für Freunde unter Dateifreigabe die Erlaubnis zur Weitergabe bestätigen.',modId:record.id};
 }catch(e){await groups.discardUncommitted(profile.id,staging.id,e);throw e;}
 }finally{await input.cleanup();}
}
async function openNexusDownload({profileId,requestId}) {
 const existing=nexusWindows.get(profileId);
 if(existing&&!existing.remote.isDestroyed()){await existing.select(requestId);existing.remote.focus();return 'Nexus-Downloadfenster ist bereits geöffnet.';}
 const target=await nexusDownloads.request(profileId,requestId);
 return openSource({sourceId:'nexus',gameId:target.profile.gameId,profileId,url:target.pageUrl,downloadRequest:target.requestId});
}
function assertNexusVersion(version){
 if(version.supported===false)throw Error('Das Dateiformat dieser Nexus-Mod wird für dieses Spiel nicht unterstützt.');
 if(version.compatible==='no')throw Error(version.reason||'Diese Nexus-Version passt nicht zum Profil.');
}
async function handleGuidedNxm(value,profileId,requestId){
 return exclusive(async()=>{
  const target=await nexusDownloads.request(profileId,requestId),link=require('./src/nxm').parseNxm(value);
  if(link.gameId!==target.profile.gameId||link.modId!==String(target.item.id)||link.fileId!==String(target.version.id))throw new Error('Dieser Nexus-Link gehört nicht zur angezeigten Modpack-Datei.');
  assertNexusVersion(target.version);const key=nexusKey();if(!key)throw new Error(nexusInstruction);
  const params=new URLSearchParams({key:link.key,expires:link.expires});
  const links=await catalog.request(`https://api.nexusmods.com/v1/games/${link.domain}/mods/${link.modId}/files/${link.fileId}/download_link.json?${params}`,{headers:{apikey:key,'Application-Name':'ModHarbor','Application-Version':app.getVersion()}});
  if(!links[0]?.URI)throw new Error('Nexus hat keinen Downloadlink geliefert. Bitte MANUAL DOWNLOAD auf der Webseite verwenden.');
  await nexusDownloads.receiveAuthorizedLink({profileId,requestId,url:links[0].URI});
  return syncAll(profileId);
 });
}
async function openSource({sourceId,gameId,url:requestedUrl,profileId,downloadRequest,dependencyToken,kind='mods'}) {
 const isMap=kind==='maps';if(!['maps','mods'].includes(kind))throw new Error('Ungültige Inhaltsart.');
 const source=isMap?mapSources(gameId,publicSettings()).find(s=>s.id===sourceId):sourcesForGames().find(s=>s.id===sourceId&&s.games.includes(gameId));if(!source)throw new Error('Quelle ist für dieses Spiel nicht verfügbar.');
 const sourceUrl=isMap?source.url:source.urls[gameId];
 // Steam subscriptions are managed outside our profile installer. Resolve only
 // this maintained target, never a renderer-provided external address.
 if(source.mode==='external'){
  if(source.id!=='steamworkshop'||gameId!=='steam-613100'||sourceUrl!=='https://steamcommunity.com/app/613100/workshop/')throw new Error('Unbekannte externe Spielquelle.');
  await shell.openExternal(sourceUrl);return 'House-Flipper-Workshop im Standardbrowser geöffnet. Inhalt abonnieren; Steam übernimmt Download und Einrichtung.';
 }
 const all=await profiles.list();let profile=isMap?{id:'map-'+gameId,gameId,name:gameById(gameId).name+' · Karten',kind:'maps'}:profileId?await profiles.get(profileId):all.find(p=>p.id===activeProfileId&&p.gameId===gameId);
 if(!profile&&all.filter(p=>p.gameId===gameId).length===1)profile=all.find(p=>p.gameId===gameId);
 if(profile&&profile.gameId!==gameId)throw new Error('Das Zielprofil gehört zu einem anderen Spiel.');
 let dependencyTarget=dependencyToken?await nexusRequirements.target(dependencyToken):null;
 if(dependencyTarget&&(sourceId!=='nexus'||dependencyTarget.done||dependencyTarget.profile.id!==profile?.id))throw Error('Ungültige Downloadliste.');
 let guidedRequest=downloadRequest?await nexusDownloads.request(profile.id,downloadRequest):null;
 if(guidedRequest&&sourceId!=='nexus')throw new Error('Ungültige Quelle für den Nexus-Assistenten.');
 const remote=new BrowserWindow({width:1240,height:850,title:`${source.name} → ${profile?.name||'ohne Zielprofil'} · ModHarbor`,autoHideMenuBar:true,webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true,webviewTag:false,partition:'persist:modharbor-web'}});
 remoteWindows.add(remote);remote.on('closed',()=>remoteWindows.delete(remote));
 if(dependencyToken){dependencyWindows.set(dependencyToken,remote);remote.on('closed',()=>{if(dependencyWindows.get(dependencyToken)===remote)dependencyWindows.delete(dependencyToken);});}

 if(guidedRequest){nexusWindows.set(profile.id,{remote,select:async requestId=>{const target=await nexusDownloads.request(profile.id,requestId);guidedRequest=target;remote.setTitle(`${target.spec.name} ${target.spec.version} · Nexus-Download für ${profile.name}`);await remote.loadURL(target.pageUrl);}});remote.on('closed',()=>{if(nexusWindows.get(profile.id)?.remote===remote)nexusWindows.delete(profile.id);});}
 const showError=e=>{sendProgress({phase:'error',message:e.message});dialog.showMessageBox(remote.isDestroyed()?windowMain:remote,{type:'error',message:e.message}).catch(()=>{});};
 if(!isMap&&!dependencyToken&&!guidedRequest&&profile&&!profile.subscription){
  const menu=require('electron').Menu.buildFromTemplate([{label:'In ModHarbor öffnen',accelerator:'Ctrl+Shift+M',click:async()=>{
   try{
    const url=remote.webContents.getURL();
    const item=await sourcePolicy.resolveProject(catalog,gameId,url);
    const current=await currentProfile(profile.id);
    if(remote.isDestroyed()||url!==remote.webContents.getURL()||current.gameId!==gameId||current.subscription)throw Error('Die Seite oder das Profil hat sich geändert. Bitte erneut prüfen.');
    if(windowMain.isMinimized())windowMain.restore();
    windowMain.show();windowMain.focus();
    sendProgress({phase:'project',profileId:current.id,item,message:'Projekt in ModHarbor geöffnet.'});
   }catch(e){showError(e);}
  }}]);
  const updateMenu=()=>{menu.items[0].enabled=!!sourcePolicy.projectLink(remote.webContents.getURL(),gameId);};
  remote.setMenu(menu);remote.setAutoHideMenuBar(false);remote.setMenuBarVisibility(true);
  remote.webContents.on('did-navigate',updateMenu);remote.webContents.on('did-navigate-in-page',updateMenu);updateMenu();
 }
 const advanceNexus=async()=>{
  if(remote.isDestroyed())return;
  let next;
  try{next=await nexusDownloads.request(profile.id);}catch{next=null;}
  if(next){guidedRequest=next;remote.setTitle(`${next.spec.name} ${next.spec.version} · Nexus-Download für ${profile.name}`);await remote.loadURL(next.pageUrl);}
  else{remote.close();if(windowMain&&!windowMain.isDestroyed())windowMain.focus();}
 };
 const nxm=async url=>{if(dependencyToken)throw Error('In dieser Downloadliste bitte MANUAL DOWNLOAD und SLOW DOWNLOAD verwenden.');if(!profile)throw new Error('Bitte zuerst ein Zielprofil erstellen und die Webansicht erneut öffnen.');if(guidedRequest){await handleGuidedNxm(url,profile.id,guidedRequest.requestId);await advanceNexus();return;}return handleNxm(url,gameId,profile.id);};
 const ses=remote.webContents.session;ses.setPermissionRequestHandler((_wc,_perm,cb)=>cb(false));ses.setPermissionCheckHandler(()=>false);
 remote.webContents.setWindowOpenHandler(({url})=>{if(url.startsWith('nxm:'))nxm(url).catch(showError);else if(allowedWeb(url))remote.loadURL(url).catch(showError);return{action:'deny'};});
 const navigate=(event,url)=>{if(url.startsWith('nxm:')){event.preventDefault();nxm(url).catch(showError);}else if(!allowedWeb(url))event.preventDefault();};
 remote.webContents.on('will-navigate',navigate);remote.webContents.on('will-redirect',navigate);
 const directory=path.join(dataDir,'browser-downloads');await fs.mkdir(directory,{recursive:true});
 const handler=downloadHandler({webContents:remote.webContents,profile,directory,kind:isMap?'maps':'mods',onProgress:sendProgress,onError:showError,
  allowSubscribed:!!guidedRequest,maxConcurrent:guidedRequest||dependencyToken?1:Infinity,
  authorize:dependencyToken?args=>nexusRequirements.authorize(dependencyToken,args):guidedRequest?args=>nexusDownloads.authorize({...args,profileId:profile.id,requestId:guidedRequest.requestId}):undefined,
  confirm:async({filename,profile:p})=>isMap?((await dialog.showMessageBox(remote,{type:'question',buttons:['Abbrechen','Karte prüfen und einrichten'],defaultId:0,cancelId:0,message:`„${filename}“ als Karte für ${gameById(gameId).name} einrichten?`,detail:'Die Originaldatei wird geprüft und als neue Karte angelegt. Vorhandene Welten bleiben erhalten. Die Funktion im Spiel ist nicht verifiziert.'})).response===1):!!guidedRequest||!!dependencyToken||((await dialog.showMessageBox(remote,{type:'question',buttons:['Abbrechen',adapterFor(p.gameId)==='browse'?'Prüfen und ablegen':'Prüfen und einrichten'],defaultId:1,cancelId:0,message:`„${filename}“ in „${p.name}“ einrichten?`,detail:adapterFor(p.gameId)==='browse'?'Die Datei bleibt nach Archivprüfung und Virenscan in der ModHarbor-Downloadablage. Für dieses Spiel ist die automatische Einrichtung noch nicht unterstützt.':'Der Download bleibt in dieser Web-Sitzung. Nach Archivprüfung und Virenscan wird er automatisch dem angezeigten Profil hinzugefügt. Kompatibilitätsangaben können fehlen.'})).response===1),
  importFile:async args=>{if(dependencyToken){const target=await nexusRequirements.target(dependencyToken);await nexusRequirements.authorize(dependencyToken,args);const receipt=await downloadLibrary.store({gameId:target.profile.gameId,profileId:target.profile.id,item:target.item,version:target.version,filePath:args.filePath,fileName:args.filename,message:adapterFor(target.profile.gameId)==='browse'?'Download geprüft. Bitte nach Anleitung der Originalseite manuell einrichten.':'Nexus-Datei geprüft. Einrichtung wird vorbereitet …'});const result=await installRequirement(dependencyToken,target,receipt);try{await continueRequirements(dependencyToken,remote);}catch(e){sendProgress({phase:'waiting',profileId:profile.id,message:e.message});if(!remote.isDestroyed())remote.close();}return result;}if(isMap)return exclusive(()=>maps.install({gameId,filePath:args.filePath,filename:args.filename,source:sourceId,url:publicUrl(args.pageUrl)||sourceUrl}));if(!guidedRequest){const result=await importBrowserFile({...args,sourceId,sourceName:source.name});if(result?.mode==='requirements'&&!remote.isDestroyed())remote.close();return result;}await exclusive(async()=>{await nexusDownloads.receive({...args,...args.authorization});return syncAll(profile.id);});await advanceNexus();}});
 ses.on('will-download',handler);remote.on('closed',()=>ses.removeListener('will-download',handler));
 const initial=dependencyTarget?dependencyTarget.pageUrl:requestedUrl&&allowedWeb(requestedUrl)&&new URL(requestedUrl).hostname===new URL(sourceUrl).hostname?requestedUrl:sourceUrl;
 if(guidedRequest)remote.setTitle(`${guidedRequest.spec.name} ${guidedRequest.spec.version} · Nexus-Download für ${profile.name}`);
 await remote.loadURL(initial);return isMap?'Kartenquelle geöffnet. Unterstützte Originaldownloads werden geprüft und als neue Karte im ausgewählten Spiel eingerichtet.':guidedRequest?nexusInstruction:adapterFor(gameId)==='browse'?'Webansicht geöffnet. Unterstützte Downloads werden nach Bestätigung geprüft und in der ModHarbor-Downloadablage gespeichert.':'Webansicht geöffnet. Unterstützte Downloads werden nach Bestätigung geprüft und im angezeigten Zielprofil eingerichtet.';
}

async function handleNxm(value,expectedGame,expectedProfileId){return exclusive(async()=>{const link=require('./src/nxm').parseNxm(value);if(expectedGame&&link.gameId!==expectedGame)throw new Error('Der Download gehört zu einem anderen Spiel.');const key=nexusKey();if(!key)throw new Error('Bitte zuerst deinen eigenen Nexus-API-Schlüssel in den Einstellungen hinterlegen.');const all=await profiles.list(),profile=expectedProfileId?all.find(p=>p.id===expectedProfileId&&p.gameId===link.gameId):all.find(p=>p.id===activeProfileId&&p.gameId===link.gameId);if(!profile)throw new Error('Bitte zuerst ein Profil für dieses Spiel anlegen.');if(profile.subscription)throw new Error('Bitte eine persönliche Profilkopie erstellen, um Nexus-Dateien selbst hinzuzufügen.');await idle(profile);const item={id:link.modId,source:'nexus',gameId:link.gameId,name:'Nexus Mod '+link.modId};const list=await catalog.versions({item,profile});const version=list.versions.find(v=>v.id===link.fileId);if(!version)throw new Error('Diese Nexus-Dateiversion ist nicht verfügbar.');assertNexusVersion(version);const params=new URLSearchParams({key:link.key,expires:link.expires});const links=await catalog.request(`https://api.nexusmods.com/v1/games/${link.domain}/mods/${link.modId}/files/${link.fileId}/download_link.json?${params}`,{headers:{apikey:key,'Application-Name':'ModHarbor','Application-Version':app.getVersion()}});if(!links[0]?.URI)throw new Error('Nexus hat keinen Downloadlink geliefert.');const confirm=await dialog.showMessageBox(windowMain,{type:'question',buttons:['Abbrechen','Herunterladen und prüfen'],defaultId:0,cancelId:0,message:`Nexus-Datei „${version.name}“ in „${profile.name}“ installieren?`,detail:'Kompatibilität ist nicht verifiziert. Die Datei wird vor der Installation geprüft.'});if(confirm.response!==1)return;if(adapterFor(profile.gameId)==='browse')await downloadLibrary.store({gameId:profile.gameId,profileId:profile.id,item,version:{...version,downloadUrl:links[0].URI}});else await installPlan(profile,item,{...version,downloadUrl:links[0].URI,nxmValidated:true});sendProgress({phase:'done',message:adapterFor(profile.gameId)==='browse'?'Nexus-Datei geprüft in der Downloadablage gespeichert.':'Nexus-Datei im Profil eingerichtet.'});});}

function requestAIStateCommit(){
 if(aiCommitQueued)return;aiCommitQueued=true;
 mutations.run(()=>commitState()).catch(()=>{}).finally(()=>{aiCommitQueued=false;});
}
const handlers={
  'diagnostics.report':p=>diagnostics.report(p.profileId),
  'diagnostics.liveStart':p=>diagnostics.start(p.profileId),
  'diagnostics.liveStop':p=>diagnostics.stop(p?.profileId),
  'diagnostics.liveStatus':()=>diagnostics.status(),
  'diagnostics.export':async p=>{
    await profiles.get(p.profileId);
    const format=p.choosePath!==false&&p.format==='zip'?'zip':'json';
    let destination;
    if(p.choosePath!==false){
      const selected=await dialog.showSaveDialog(windowMain,{
        title:format==='zip'?'Bereinigtes Diagnosepaket speichern':'Diagnosebericht als JSON speichern',
        defaultPath:path.join(app.getPath('documents'),'ModHarbor-Diagnose-'+new Date().toISOString().replace(/[:.]/g,'-')+'.'+format),
        filters:[{name:format.toUpperCase(),extensions:[format]}]});
      if(selected.canceled||!selected.filePath)return{cancelled:true};
      destination=selected.filePath;
    }
    const result=await diagnostics.export(p.profileId,destination,format);
    return{message:format==='zip'?'Diagnosepaket gespeichert.':'Diagnosebericht gespeichert.',path:result.path,report:result.report};
  },
  'diagnostics.aiCopy':p=>exclusive(async()=>{const original=await profiles.get(p.profileId);await idle(original);const names=new Set((await profiles.list()).map(item=>item.name));const base=original.name.replace(/(?:\s*\(\d+\))?\s*[–-]\s*KI$/i,'').slice(0,95);let name=`${base} – KI`,number=2;while(names.has(name)){name=`${base.slice(0,87)} (${number++}) – KI`;}const clone=await profiles.clone(original.id,name);return{sourceProfileId:original.id,profile:clone,message:'Unabhängige KI-Kopie erstellt. Änderungen an der Kopie berühren das Originalprofil nicht.'};}),
 'legal.open':async p=>{await shell.openExternal(linkFor(p?.id));return 'Quellenseite im Browser geöffnet.';},
 'ai.status':()=>aiAccess.status(),
 'ai.configure':p=>aiAccess.configure(p),
 'ai.rotate':()=>aiAccess.configure({mode:aiAccess.mode},true),
 'ai.copyConnection':async()=>{await clipboard.writeText(aiAccess.connectionConfig());return{message:'MCP-Konfiguration kopiert. Nur in deine eigene KI-Anwendung einfügen; sie enthält den lokalen Zugriffsschlüssel.'};},
 'ai.help':async()=>{await shell.openExternal('https://learn.chatgpt.com/docs/extend/mcp');return 'Verbindungsanleitung geöffnet.';},
 'bootstrap':async()=>committed.get(),
 'bootstrap.revision':async()=>committed.revision,
 'clipboard.copyCode':async p=>{const code=p?.text;if(typeof code!=='string'||code.length>4000||!(/^(?:MH1|MH2|MHF2|MHC3|MHF3)\.[A-Za-z0-9_-]+$/.test(code)||/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(code)))throw new Error('Ungültiger Code für die Zwischenablage.');clipboard.writeText(code);return{message:'Code kopiert.'};},
 'settings.save':p=>exclusive(()=>saveSettings(p)),
 'game.addSource':p=>exclusive(()=>gameLibrary.addSource(p.gameId,{name:p.name,url:p.url})),
 'game.open':p=>exclusive(async()=>{const g=gameById(p.gameId);if(!['houseflipper2','steam-613100'].includes(g.id)||!g.added)throw new Error('Dieses Spiel wird über den vorhandenen Profilstart oder Spiele-Client geöffnet.');if(g.steamId&&(!g.platform||g.platform==='steam')){await shell.openExternal('steam://run/'+g.steamId);return 'Spielstart über Steam angefordert.';}if(!g.folder||!g.executable)throw new Error('Bitte das Spiel über deinen Spiele-Client starten.');const target=path.join(g.folder,g.executable);if(!(await fs.stat(target).catch(()=>null))?.isFile())throw new Error('Die bekannte Spiel-Startdatei wurde nicht gefunden.');const child=spawn(target,[],{cwd:g.folder,shell:false,stdio:'ignore'});running.add(g.id);child.once('exit',()=>running.delete(g.id));child.once('error',e=>{running.delete(g.id);sendProgress({phase:'error',message:'Spielstart fehlgeschlagen: '+e.message});});return 'Spielstart angefordert.';}),
 'game.select':p=>exclusive(()=>gameLibrary.select(p.gameId,p.added)),
 'maps.apiHelp':async p=>{const url={modio:'https://mod.io/me/access',curseforge:'https://console.curseforge.com/'}[p.provider];if(!url)throw new Error('Unbekannter API-Anbieter.');await shell.openExternal(url);return 'API-Zugangsseite geöffnet.';},
 'maps.status':p=>maps.status(p.gameId),
 'maps.refresh':p=>mutations.run(async()=>{maps.clearDiscovery();await commitState();return maps.status(p.gameId);}),
 'maps.search':p=>mapCatalog.search({gameId:p.gameId,source:p.source,query:p.query}),
 'maps.chooseTarget':p=>exclusive(async()=>{const current=await maps.status(p.gameId);const r=await dialog.showOpenDialog(windowMain,{title:p.gameId==='minecraft'?'saves-Ordner der verbundenen Minecraft-Instanz':'Sandbox Houses-Ordner des gewünschten HF2-Spielstands',defaultPath:current.folder||current.candidates[0]?.folder,properties:['openDirectory','createDirectory']});return r.canceled?null:maps.choose(p.gameId,r.filePaths[0]);}),
 'maps.selectTarget':p=>exclusive(()=>maps.select(p.gameId,p.candidateId)),
 'maps.addSource':p=>exclusive(()=>gameLibrary.addMapSource(p.gameId,{name:p.name,url:p.url})),
 'maps.import':p=>exclusive(async()=>{gameById(p.gameId);const r=await dialog.showOpenDialog(windowMain,{title:'Karte importieren',properties:['openFile'],filters:[{name:'Kartenarchiv',extensions:p.gameId==='houseflipper2'?['zip','house']:['zip']}]});if(r.canceled)return{cancelled:true};return maps.install({gameId:p.gameId,filePath:r.filePaths[0]});}),
 'maps.install':p=>exclusive(async()=>{const canonical=await mapCatalog.resolve(p);return maps.install({gameId:p.gameId,...canonical});}),
 'maps.openFolder':async p=>{const folder=await maps.target(p.gameId,{create:true});await directoryTree(folder);await shell.openPath(folder);return 'Kartenordner geöffnet.';},
 'game.add':p=>exclusive(()=>addGame(p)),'game.sources':p=>exclusive(()=>gameLibrary.resolveSources(p.gameId,{force:true})),
 'game.chooseFolder':p=>exclusive(()=>chooseFolder(p.gameId)),'game.selectMinecraftInstance':p=>exclusive(async()=>{if(typeof p.candidateId!=='string')throw new Error('Ungültige Instanz.');const candidate=(await maps.candidates('minecraft')).find(x=>x.id===p.candidateId);if(!candidate)throw new Error('Minecraft-Instanz nicht mehr gefunden. Bitte die Suche aktualisieren.');return connectMinecraftFolder(candidate.instanceFolder);}),
 'game.detect':()=>exclusive(detectGames),'game.launch':p=>exclusive(()=>launch(p.profileId)),'game.launchVanilla':p=>exclusive(()=>launchVanilla(p.gameId)),
 'game.restore':p=>exclusive(async()=>{const g=gameById(p.gameId);if(g.id==='minecraft')await assertMinecraftFolder(g.folder);if(await isRunning(g.id))throw new Error('Bitte das Spiel zuerst beenden.');const result=await deployment.restore(g);if(g.id==='fallout4')await fallout.restore();return result;}),
 'catalog.artwork':async p=>catalog.artwork({profile:await profiles.get(p.profileId)}),
 'minecraft.versions':p=>minecraftVersions.get(p),'catalog.details':p=>catalog.details(p.item),
 'profile.import.prepare':async()=>{const r=await dialog.showOpenDialog(windowMain,{title:'Profil aus anderem Launcher importieren',properties:['openFile'],filters:[{name:'Modpack oder Profil',extensions:['json','zip','mrpack','r2z','r2x']}]});if(r.canceled)return null;return foreignProfiles.prepare(r.filePaths[0]);},
 'profile.import.code.prepare':p=>foreignProfiles.prepareCode(p.code),
  'profile.import.curseforge-code.prepare':p=>{if(!publicSettings().curseforgeConnected)throw Error(sourcePolicy.cfNotice);return foreignProfiles.prepareCurseForgeCode(p.code);},
 'profile.import.commit':p=>exclusive(async()=>{const profile=await foreignProfiles.commit(p);await gameLibrary.select(profile.gameId,true);return profile;}),
 'profile.thunderstore.preview':p=>foreignProfiles.prepareShare(p.profileId),
 'profile.thunderstore.createCode':p=>foreignProfiles.createShare(p.token),
  'profile.curseforge.preview':p=>foreignProfiles.prepareCurseForgeShare(p.profileId),
  'profile.curseforge.export':async p=>{const r=await dialog.showSaveDialog(windowMain,{defaultPath:'CurseForge-'+new Date().toISOString().slice(0,10)+'.zip',filters:[{name:'CurseForge-Modpack',extensions:['zip']}]});if(r.canceled)return null;return foreignProfiles.exportCurseForgeShare(p.token,r.filePath);},
 'catalog.rights':p=>modRights.inspect(p.item),
 'requirements.draft.get':p=>nexusRequirements.drafts.get(p.profileId,p.projectId),
 'requirements.draft.save':p=>nexusRequirements.drafts.save(p.profileId,p.projectId,p.selections,p.position),
 'requirements.download':p=>exclusive(()=>nexusRequirements.sourceFromDownload(p.profileId,p.id)),
 'requirements.preview':p=>exclusive(async()=>{const profile=await profiles.get(p.profileId);if(adapterFor(profile.gameId)!=='browse')await idle(profile);return nexusRequirements.preview(profile.id,p.projectId,p.versionId,p.selections,p.downloadId);}),
 'requirements.startBrowser':p=>exclusive(()=>nexusRequirements.startBrowser(p.token,p.choices,p.confirmed,p.acknowledgeExcluded,p.acknowledgeUnverified)),
 'requirements.start':p=>exclusive(()=>nexusRequirements.start(p.token,p.choices,p.confirmed,p.acknowledgeExcluded)),
 'requirements.list':async()=>[...nexusRequirements.list(),...await nexusRequirements.restorable()],
 'requirements.edit':p=>exclusive(async()=>{const result=await nexusRequirements.edit(p.token);const w=dependencyWindows.get(p.token);if(w&&!w.isDestroyed())w.close();return result;}),
 'requirements.draft.remove':p=>nexusRequirements.drafts.remove(p.profileId,p.projectId),
 'requirements.open':p=>continueRequirements(p.token),
 'requirements.cancel':async p=>{const w=dependencyWindows.get(p.token);if(w&&!w.isDestroyed())w.close();return nexusRequirements.cancel(p.token);},
 'requirements.external':async p=>{const {s}=await nexusRequirements.check(p.token);const row=s.graph.manual[p.index];if(!row?.url)throw Error('Kein öffentlicher Link verfügbar.');await require('./src/safety').validateRemoteUrl(row.url);await shell.openExternal(row.url);return 'Externe Voraussetzung geöffnet. Keine automatische Installation.';},
 'catalog.search':async p=>{if(p.gameId==='satisfactory')p={...p,gameVersion:gameById(p.gameId).build,loader:'sml'};const profile=p.profileId?await currentProfile(p.profileId):null;if(profile&&profile.gameId!==p.gameId)throw Error('Profil gehört zu einem anderen Spiel.');if(/^https?:\/\//i.test(String(p.query||'').trim()))return {items:[await sourcePolicy.resolveProject(catalog,p.gameId,p.query.trim())],warnings:[],projectLink:true};const options=profile?{...p,gameVersion:profile.gameVersion,loader:profile.loader,loaderVersion:profile.loaderVersion,profileFilter:true}:p;return options.mode==='smart'?catalog.smartSearch(options):catalog.search(options);},'catalog.versions':async p=>{const profile=await currentProfile(p.profileId);const [result,redistribution]=await Promise.all([catalog.versions({item:p.item,profile}),modRights.inspect(p.item)]);return {...result,redistribution};},
 'mod.rights':async p=>{const profile=await profiles.get(p.profileId),mod=profile.mods.find(m=>m.id===p.modId);if(!mod)throw new Error('Mod nicht gefunden.');return mod.redistribution||modRights.bound(mod,profile.gameId);},
 'mod.rights.set':p=>exclusive(async()=>{const profile=await profiles.get(p.profileId),mod=profile.mods.find(m=>m.id===p.modId);if(!mod)throw new Error('Mod nicht gefunden.');if(profile.subscription)throw new Error('Der Herausgeber verwaltet die Freigabebelege dieses Gruppenprofils.');if(String(p.expectedVersionId)!==String(mod.versionId)||(typeof p.expectedSha256!=='string')||p.expectedSha256.toLowerCase()!==mod.hashes?.sha256?.toLowerCase())throw new Error('Die Moddatei wurde inzwischen geändert. Bitte den Beleg für die aktuelle Datei neu öffnen.');const redistribution=await modRights.save(mod,profile.gameId,p.claim);const current=await profiles.get(profile.id);await profiles.update(profile.id,{mods:current.mods.map(m=>m.id===mod.id?{...m,redistribution}:m)});return redistribution;}),
 'source.open':p=>openSource({sourceId:p.sourceId,gameId:p.gameId,url:p.url,profileId:p.profileId,kind:p.kind||'mods'}),
 'nexus.openDownload':p=>exclusive(()=>openNexusDownload(p)),
 'profile.create':p=>exclusive(async()=>{if(p.gameId==='satisfactory')p={...p,...await satisfactory.settings(gameById(p.gameId))};const profile=await profiles.create(p);await gameLibrary.select(profile.gameId,true);return profile;}),'profile.update':p=>exclusive(async()=>{const profile=await profiles.get(p.profileId);await idle(profile);if(profile.subscription?.friendRemoved&&p.autoSync)throw new Error('Die Freundschaft wurde entfernt. Für weitere Updates erneut als Freunde verbinden und das Profil neu annehmen.');if(profile.subscription&&((p.gameVersion!==undefined&&p.gameVersion!==profile.gameVersion)||(p.loader!==undefined&&p.loader!==profile.loader)||(p.loaderVersion!==undefined&&p.loaderVersion!==(profile.loaderVersion||''))))throw new Error('Spielversion und Loader werden im Gruppenprofil vom Verwalter festgelegt.');if(profile.gameId==='satisfactory'&&!profile.subscription)p={...p,...await satisfactory.settings(gameById(profile.gameId))};return profiles.update(p.profileId,{name:p.name,gameVersion:p.gameVersion,loader:p.loader,loaderVersion:p.loaderVersion,autoSync:p.autoSync});}),
  'profile.clone':p=>exclusive(async()=>{sendProgress({phase:'start',message:'Profilkopie wird angelegt …',profileId:p.profileId});const result=await profiles.clone(p.profileId,p.name);sendProgress({phase:'done',message:'Profilkopie bereit.',profileId:result.id});return result;}),
  'profile.mergePreview':p=>profiles.mergePreview(p.copyId,p.sourceId),
  'profile.merge':p=>exclusive(async()=>{const preview=await profiles.mergePreview(p.copyId,p.sourceId),copy=await profiles.get(preview.copyId),source=await profiles.get(preview.sourceId);await idle(source);const deployed=await deployment.state(gameById(source.gameId));if(deployed&&[copy.id,source.id].includes(deployed.profileId)){await deployment.restore(gameById(source.gameId));if(source.gameId==='fallout4')await fallout.restore();}sendProgress({phase:'start',message:`${copy.name} wird mit ${source.name} fusioniert …`,profileId:source.id});const result=await profiles.mergeClone(copy.id,source.id);await downloadLibrary.reassignProfile(copy.id,source.id).catch(e=>sendProgress({phase:'error',message:'Downloadzuordnung konnte nicht aktualisiert werden: '+e.message}));downloadHistory=downloadHistory.map(d=>d.profileId===copy.id?{...d,profileId:source.id}:d);await atomicJSON(path.join(dataDir,'downloads.json'),downloadHistory).catch(()=>{});nexusDownloads.forget(copy.id);sendProgress({phase:'done',message:`${source.name} wurde aus der Kopie aktualisiert.`,profileId:source.id});return result;}),
  'profile.delete':p=>exclusive(async()=>{const profile=await profiles.get(p.profileId);await idle(profile);sendProgress({phase:'start',message:`${profile.name}: Verbindungen und aktive Dateien werden geprüft …`,profileId:profile.id});await online.detach(profile.id);nexusDownloads.forget(profile.id);const deployed=await readJSON(path.join(dataDir,'deployments',profile.gameId+'.json'),null);if(deployed?.profileId===profile.id){sendProgress({phase:'start',message:'Aktive Spieldateien werden sicher zurückgenommen …',profileId:profile.id});await deployment.restore(gameById(profile.gameId));if(profile.gameId==='fallout4')await fallout.restore();}sendProgress({phase:'start',message:'Profil wird aus der Liste entfernt; Dateiaufräumen läuft danach weiter …',profileId:profile.id});const result=await profiles.delete(p.profileId);sendProgress({phase:'done',message:'Profil entfernt.',profileId:profile.id});return result;}),
 'profile.export':async p=>{const profile=await profiles.get(p.profileId),r=await dialog.showSaveDialog(windowMain,{defaultPath:profile.name.replace(/[^a-z0-9äöüß _-]/gi,'')+'.modharbor.json',filters:[{name:'ModHarbor-Profil',extensions:['json']}]});if(r.canceled)return 'Export abgebrochen.';await profiles.writeManifest(p.profileId,r.filePath,await configs.shared(p.profileId));return 'Profil exportiert. Persönliche Zugangsdaten und lokale Spielpfade wurden nicht übernommen.';},
 'profile.import':()=>exclusive(async()=>{const r=await dialog.showOpenDialog(windowMain,{properties:['openFile'],filters:[{name:'ModHarbor-Profil',extensions:['json']}]});if(r.canceled)return null;const stat=await fs.stat(r.filePaths[0]);if(stat.size>3*1024*1024)throw new Error('Profildatei ist zu groß.');const raw=JSON.parse(await fs.readFile(r.filePaths[0],'utf8'));if(raw.signature||raw.publisherKey)signing.verify(raw);const profile=await profiles.importManifest(raw,r.filePaths[0]);try{const manualGroups=new Groups({profiles,configs,catalog,installer,idle,onProgress:sendProgress});await manualGroups.syncProfile(profile);return await profiles.mutate(all=>{const current=all.find(p=>p.id===profile.id);delete current.subscription;delete current.pendingMods;delete current.pendingConfigs;return current;});}catch(e){await profiles.delete(profile.id).catch(()=>{});throw e;}}),
 'online.status':async()=>committed.get().online,
 'friends.status':async()=>committed.get().friends,
 'friends.invite':p=>exclusive(()=>friends.invite(p.name)),
 'friends.join':p=>exclusive(()=>friends.join(p.code,p.name)),
 'friends.request':p=>exclusive(()=>friends.request(p.code,p.name)),
 'friends.approve':p=>exclusive(()=>friends.approve(p.code)),
 'friends.approveRequest':p=>exclusive(()=>friends.approveRequest(p.friendId)),
 'friends.rejectRequest':p=>exclusive(()=>friends.rejectRequest(p.friendId)),
 'friends.code':p=>friends.code(p.friendId),
 'friends.rename':p=>exclusive(()=>friends.rename(p.name)),
 'friends.remove':p=>exclusive(()=>friends.remove(p.friendId)),
 'friends.share':p=>exclusive(()=>friends.share(p.profileId,p.friendIds)),
 'friends.accept':p=>exclusive(async()=>{const result=await friends.accept(p.friendId,p.offerId);live?.request();return result;}),
 'online.share':p=>exclusive(()=>online.share(p.profileId)),
 'online.invitation':async p=>({invitation:await online.invitation(p.profileId),online:true}),
 'online.join':p=>exclusive(()=>online.join(p.invitation)),
 'online.friendCode':async p=>({friendCode:await online.friendCode(p.profileId)}),
 'online.allowFriend':p=>exclusive(()=>online.allowFriend(p.profileId,p.code)),
 'online.removeFriend':p=>exclusive(()=>online.removeFriend(p.profileId,p.deviceId)),
 'online.retry':()=>exclusive(async()=>{await online.restore();await friends.restore();live?.request();return 'Internetverbindung erneut gestartet.';}),
 'sharing.folder':()=>exclusive(async()=>{const r=await dialog.showOpenDialog(windowMain,{title:'Einmalig: gemeinsamen ModHarbor-Ordner wählen (Netzwerk oder vorhandener Sync-Dienst)',defaultPath:state.sharedFolder||undefined,properties:['openDirectory','createDirectory']});if(r.canceled)return null;state.sharedFolder=r.filePaths[0];await saveState();return{folder:state.sharedFolder,message:'Gemeinsamer Ordner gespeichert. Er wird für alle neuen Freigaben verwendet.'};}),
 'profile.publish':p=>exclusive(async()=>{const profile=await profiles.get(p.profileId);if(!profile.shared?.file&&!state.sharedFolder){const r=await dialog.showOpenDialog(windowMain,{title:'Einmalig: gemeinsamen Ordner für alle Freigaben wählen',properties:['openDirectory','createDirectory']});if(r.canceled)return null;state.sharedFolder=r.filePaths[0];await saveState();}return sharing.publish(p.profileId,{folder:state.sharedFolder});}),
 'profile.invitation':async p=>{const profile=await profiles.get(p.profileId);return{invitation:profile.shared?.transport==='online'?await online.invitation(p.profileId):invitationFor(profile)};},
 'profile.sharing':p=>exclusive(async()=>{const profile=await profiles.get(p.profileId);if(!profile.shared||profile.subscription)throw new Error('Dieses Profil hat keine eigene Freigabe.');return profiles.update(profile.id,{shared:{...profile.shared,autoPublish:!!p.autoPublish}});}),
 'profile.subscribe':p=>exclusive(async()=>{
  let file,expectedPublisherKey;
  if(p.invitation){const invitation=parseInvitation(p.invitation);if(p.gameId&&invitation.gameId!==p.gameId)throw new Error('Die Einladung gehört zu einem anderen Spiel.');if(!state.sharedFolder){const r=await dialog.showOpenDialog(windowMain,{title:'Gemeinsamen ModHarbor-Ordner auf deinem PC auswählen',properties:['openDirectory']});if(r.canceled)return null;state.sharedFolder=r.filePaths[0];await saveState();}file=path.join(state.sharedFolder,invitation.file);expectedPublisherKey=invitation.publisherKey;}
  else{const r=await dialog.showOpenDialog(windowMain,{title:'Einmalig: freigegebenes Profil abonnieren',defaultPath:state.sharedFolder||undefined,properties:['openFile'],filters:[{name:'Geteiltes Profil',extensions:['json']}]});if(r.canceled)return null;file=r.filePaths[0];}
  const stat=await fs.stat(file).catch(e=>{if(e.code==='ENOENT')throw new Error('Das freigegebene Profil ist in deinem gemeinsamen Ordner noch nicht angekommen. Ordner/Synchronisierungsdienst prüfen und erneut beitreten.');throw e;});if(!stat.isFile()||stat.size>3*1024*1024)throw new Error('Profildatei ist ungültig oder zu groß.');
  const raw=JSON.parse(await fs.readFile(file,'utf8'));if(p.gameId&&raw.gameId!==p.gameId)throw new Error('Die Datei gehört zu einem anderen Spiel.');
  const publisherKey=signing.verify(raw,expectedPublisherKey),manifest=validateManifest(raw),fingerprint=crypto.createHash('sha256').update(publisherKey).digest('hex').slice(0,24);
  const confirm=await dialog.showMessageBox(windowMain,{type:'question',buttons:['Abbrechen','Beitreten und aktuell halten'],defaultId:1,cancelId:0,message:`„${manifest.name}“ beitreten?`,detail:`Mods und freigegebene Einstellungen folgen automatisch. Herausgeberkennung: ${fingerprint}. Änderungen werden nur bei beendetem Spiel und nach Prüfung installiert.`});if(confirm.response!==1)return null;
  const duplicate=(await profiles.list()).find(profile=>profile.subscription?.file===file&&profile.subscription?.publisherKey===publisherKey);if(duplicate)return duplicate;
  const profile=await profiles.importManifest(raw,file),subscribed=await profiles.update(profile.id,{subscription:{...profile.subscription,publisherKey}});
  try{await groups.syncProfile(subscribed);}catch(e){sendProgress({phase:'error',message:'Profil abonniert; erste Synchronisierung wartet: '+e.message});}return profiles.get(profile.id);
 }),
 'profile.sync':p=>exclusive(async()=>{nexusDownloads.retry(p.profileId);sharedArchives.retry(p.profileId);return syncAll(p.profileId);}),
 'profile.mods':async p=>(await profiles.get(p.profileId)).mods,
 'mod.plan':p=>arrangements.preview(p),
 'mod.applyPlan':p=>exclusive(()=>arrangements.apply(p)),
 'mod.install':p=>exclusive(async()=>{const profile=await currentProfile(p.profileId);if(profile.subscription)throw new Error('Dieses Profil folgt der Gruppe. Bitte eine persönliche Kopie erstellen, um Mod-Versionen selbst zu ändern.');if(p.item.gameId!==profile.gameId)throw new Error('Mod gehört zu einem anderen Spiel.');const version=await resolveVersion(p.item,p.version,profile);const existing=profile.mods.find(m=>m.source===p.item.source&&String(m.projectId)===String(p.item.id)&&String(m.versionId)===String(version.id));if(existing&&!(profile.gameId==='minecraft'&&p.repair===true))return{message:existing.enabled===false?'Diese Version ist im Profil deaktiviert. Bitte unter Mods aktivieren.':'Diese Version ist bereits im Profil eingerichtet.',profile};if(version.requiresReview)throw new Error('Dieser Versionswechsel benötigt eine Vorschau mit Sicherung. Bitte die Versionskombination prüfen und den Vorschlag bestätigen.');if(adapterFor(profile.gameId)==='browse'){const resolved=await catalog.resolveDownload({item:p.item,version});const record=await downloadLibrary.store({gameId:profile.gameId,profileId:profile.id,item:p.item,version:resolved});return{message:record.message,download:record};}const applied=await installPlan(profile,p.item,version);
 if(profile.gameId==='minecraft'){
   const changes=applied.mods.filter(m=>m.enabled!==false&&!profile.mods.some(old=>old.id===m.id&&old.enabled!==false&&old.versionId===m.versionId&&old.installedAt===m.installedAt));
   const extras=changes.filter(m=>m.source!==p.item.source||m.projectId!==p.item.id);
   const settings=changes.flatMap(m=>m.files||[]).filter(f=>/^config\//i.test(f.path)).length;
   return{message:'Einrichtung abgeschlossen.'+(extras.length?' Zusätzlich eingerichtet oder aktiviert: '+extras.map(m=>m.name).slice(0,5).join(', ')+(extras.length>5?' …':'.'):'')+(settings?' Einstellungen im Profil: '+settings+'.':''),profile:applied};
 }
 return{message:'Mod und benötigte Abhängigkeiten im Profil eingerichtet.',profile:applied};}),
 'mod.checkUpdates':async p=>{const profile=await currentProfile(p.profileId);if(profile.subscription)return{items:[],warnings:['Dieses Profil folgt einer veröffentlichten Zusammenstellung. Bitte Gruppenprofil synchronisieren; Versionsänderungen veröffentlicht der Verwalter.']};const items=[],warnings=[];for(const mod of profile.mods){if(mod.source==='local'){warnings.push(mod.name+': manuelle Quelle, keine automatische Versionsprüfung.');continue;}try{const item=itemFor(mod,profile.gameId);const result=await catalog.versions({item,profile,publicOnly:true});const version=profile.gameId==='satisfactory'?result.versions.find(v=>v.compatible==='yes'&&v.supported!==false&&require('./src/ficsit').satisfies(v.version,'>'+mod.version)):result.versions.find(v=>v.compatible==='yes')||result.versions.find(v=>v.compatible!=='no');if(version&&String(version.id)!==String(mod.versionId))items.push({item,version,installedVersion:mod.version});}catch(e){warnings.push(mod.name+': '+e.message);}}return{items,warnings};},
 'mod.priority':p=>exclusive(async()=>{const profile=await profiles.get(p.profileId);await idle(profile);if(profile.subscription)throw Error('Bitte eine persönliche Profilkopie erstellen, um den Dateivorrang zu ändern.');const mod=profile.mods.find(m=>m.id===p.modId);if(!mod||profile.gameId!=='fallout4')throw Error('Keine unterstützte Fallout-Mod.');const answer=await dialog.showMessageBox(windowMain,{type:'question',buttons:['Abbrechen','Diese Mod bevorzugen','Andere Mods bevorzugen'],defaultId:0,cancelId:0,message:'Dateivorrang für „'+mod.name+'“ ändern',detail:'Höherer Vorrang gewinnt bei gemeinsamen unterstützten Spieldateien. Gesicherte Originalversionen und die übrigen Dateien bleiben erhalten. Der Vorrang wird mit dem Profil geteilt.'});if(answer.response===0)return{message:'Dateivorrang unverändert.'};const values=profile.mods.filter(m=>m.id!==mod.id).map(m=>require('./src/asset-layers').rank(m)),assetPriority=answer.response===1?Math.max(0,...values)+1:Math.min(0,...values)-1;await mutateFalloutMods(profile,async staging=>{const record=await installer.setAssetPriority({profile:staging,mod,assetPriority});await profiles.update(staging.id,{mods:staging.mods.map(m=>m.id===record.id?record:m)});});return{message:'Dateivorrang gespeichert.'};}),
 'mod.remove':p=>exclusive(async()=>{const profile=await profiles.get(p.profileId);await idle(profile);const mod=profile.mods.find(m=>m.id===p.modId);if(!mod)throw new Error('Mod nicht gefunden.');if(profile.subscription)throw new Error('Bitte eine persönliche Profilkopie erstellen, um Gruppenmods zu entfernen.');const remaining=profile.mods.filter(m=>m.id!==mod.id);validateInstalled({...profile,mods:remaining});if(profile.gameId==='fallout4')return mutateFalloutMods(profile,async staging=>{await installer.remove({profile:staging,mod});await profiles.update(staging.id,{mods:staging.mods.filter(m=>m.id!==mod.id)});});await installer.remove({profile,mod});return profiles.update(profile.id,{mods:remaining});}),
 'mod.toggle':p=>exclusive(async()=>{const profile=await profiles.get(p.profileId);await idle(profile);const mod=profile.mods.find(m=>m.id===p.modId);if(!mod)throw new Error('Mod nicht gefunden.');if(profile.subscription)throw new Error('Bitte eine persönliche Profilkopie erstellen, um Gruppenmods umzuschalten.');const changed=profile.mods.map(m=>m.id===mod.id?{...m,enabled:!!p.enabled}:m);validateInstalled({...profile,mods:changed});if(profile.gameId==='satisfactory'&&p.enabled)await satisfactory.verify({...profile,mods:changed},gameById(profile.gameId));if(profile.gameId==='fallout4')return mutateFalloutMods(profile,async staging=>{const record=await installer.toggle({profile:staging,mod,enabled:!!p.enabled});await profiles.update(staging.id,{mods:staging.mods.map(m=>m.id===mod.id?record:m)});});await installer.toggle({profile,mod,enabled:!!p.enabled});return profiles.update(profile.id,{mods:changed});}),
  'mod.fomod.begin':p=>exclusive(async()=>{const profile=await profiles.get(p.profileId);if(profile.gameId!=='fallout4'||profile.subscription)throw Error('Die Installationsauswahl kann nur in einem persönlichen Fallout-Profil geändert werden.');const mod=profile.mods.find(m=>m.id===p.modId);if(!mod?.fomodSelection||!mod.hashes?.sha256)throw Error('Für diese Mod ist keine frühere FOMOD-Auswahl gespeichert.');const receipts=(await downloadLibrary.list()).filter(r=>r.gameId==='fallout4'&&r.sha256===mod.hashes.sha256);if(!receipts.length)throw Error('Das Originalarchiv ist nicht mehr in Downloads. Importiere dieselbe Originaldatei erneut, um die Installationsauswahl zu ändern.');let error;for(const receipt of receipts){try{return await falloutWizard.begin(receipt.id,profile.id,{modId:mod.id});}catch(e){error=e;}}throw error;},{publish:false}),
  'mod.fomod.apply':p=>exclusive(async()=>{const pending=await falloutWizard.check(p.token);if(!pending.modId)throw Error('Dies ist keine nachträgliche Mod-Auswahl.');await idle(await profiles.get(pending.profileId));const checked=await falloutWizard.consume(p.token,p.choices,p.acknowledgeMissing===true);return installFalloutDownload(checked.downloadId,checked.profileId,checked.fomod,undefined,true,checked.modId);}),
 'config.list':p=>configs.list(p.profileId),'config.read':async p=>({...await configs.read(p.profileId,p.path),personal:((await profiles.get(p.profileId)).personalConfigs||[]).includes(p.path)}),'config.personal':p=>exclusive(async()=>{await configs.read(p.profileId,p.path);const profile=await profiles.get(p.profileId);const values=new Set(profile.personalConfigs||[]);p.personal?values.add(p.path):values.delete(p.path);await profiles.update(profile.id,{personalConfigs:[...values]});return 'Persönliche Einstellung gespeichert.';}),'config.save':p=>exclusive(async()=>{await idle(await profiles.get(p.profileId));const message=await configs.save(p.profileId,p.path,p.text,{expectedHash:p.expectedHash});return{message,hash:crypto.createHash('sha256').update(p.text).digest('hex')};}),
 'config.openFolder':async p=>{await profiles.get(p.profileId);await shell.openPath(profiles.root(p.profileId));return 'Profilordner geöffnet.';},
 'download.install':async p=>{const result=await exclusive(async()=>{const d=(await downloadLibrary.list()).find(x=>x.id===p.id);return d?.gameId==='fallout4'?installFalloutDownload(p.id,p.profileId):installHouseDownload(p.id,p.profileId);});if(!result.needsSelection)await continueReceivedRequirement(result.downloadId);return result;},
  'download.remove':p=>exclusive(async()=>{if(typeof p.id!=='string')throw new Error('Ungültiger Download.');sendProgress({phase:'start',message:'Download wird aus der Liste entfernt …'});if(p.id.startsWith('download-'))await downloadLibrary.remove(p.id);else{const before=downloadHistory.length;downloadHistory=downloadHistory.filter(d=>d.id!==p.id);if(downloadHistory.length===before)throw new Error('Download nicht gefunden.');await atomicJSON(path.join(dataDir,'downloads.json'),downloadHistory);}sendProgress({phase:'done',message:'Download entfernt. Die Dateien werden im Hintergrund aufgeräumt.'});return{message:'Download entfernt.'};}),
 'download.layout.begin':p=>exclusive(()=>dataLayoutWizard.begin(p.id,p.profileId)),
 'download.layout.preview':p=>exclusive(()=>dataLayoutWizard.preview(p.token,p.rootId)),
 'download.layout.apply':async p=>{const result=await exclusive(async()=>{const value=await dataLayoutWizard.consume(p.token,p.rootId,p.confirmed,p.acknowledgeExcluded);return installFalloutDownload(value.downloadId,value.profileId,undefined,value.dataLayout);});await continueReceivedRequirement(result.downloadId);return result;},
 'download.layout.cancel':p=>dataLayoutWizard.cancel(p.token),
  'download.fomod.begin':p=>exclusive(()=>falloutWizard.begin(p.id,p.profileId),{publish:false}),
  'download.fomod.preview':p=>exclusive(()=>falloutWizard.preview(p.token,p.choices),{publish:false}),
 'download.fomod.apply':async p=>{const result=await exclusive(async()=>{const checked=await falloutWizard.consume(p.token,p.choices,p.acknowledgeMissing===true);return installFalloutDownload(checked.downloadId,checked.profileId,checked.fomod);});await continueReceivedRequirement(result.downloadId);return result;},
 'download.fomod.cancel':p=>falloutWizard.cancel(p.token),
 'download.import':p=>exclusive(()=>importOwnArchive(p)),
 'download.openFolder':async p=>{const file=await downloadLibrary.file(p.id);shell.showItemInFolder(file);return 'Downloadordner geöffnet.';},
 'downloads.list':async()=>[...await downloadLibrary.list(),...downloadHistory]
};
async function repairMinecraftFolder(){
 const g=gameById('minecraft');
 if(!g.folder)return;
 let valid=false;try{valid=await isMinecraftRoot(g.folder,directoryTree);}catch{}
 if(valid)return;
 state.games.minecraft={...(state.games.minecraft||{}),folder:''};
 await gameLibrary.add({...g,folder:'',detected:false});
 await saveState();
 sendProgress({phase:'error',message:'Der bisherige Minecraft-Zielordner ist keine gültige Instanz. Die Verbindung wurde aufgehoben; bitte eine erkannte Instanz auswählen.'});
}
async function init(){sendProgress({phase:'start',message:'Profile und Spiele werden geladen …'});dataDir=app.getPath('userData');state=await readJSON(path.join(dataDir,'settings.json'),{games:{},scanRequired:true,autoSync:true});state.games=state.games||{};downloadHistory=await readJSON(path.join(dataDir,'downloads.json'),[]);profiles=new Profiles(dataDir);configs=new Configs(profiles);catalog=new Catalog({cacheDir:path.join(dataDir,'catalog-cache'),getNexusKey:nexusKey,getCurseForgeKey:()=>publicSettings().curseforgeConnected?mapKey('curseforge'):''});nexusRequirements=new (require('./src/nexus-requirements').NexusRequirements)({catalog,profiles,downloads:{list:()=>downloadLibrary.list(),file:id=>downloadLibrary.file(id)}});gameLibrary=new GameLibrary({dataDir,catalog});await gameLibrary.load(state.games,(await profiles.list()).map(p=>p.gameId));await gameLibrary.autoDetectSatisfactory({
 steamRoots:[process.env['ProgramFiles(x86)'],process.env.ProgramFiles].filter(Boolean).map(root=>path.join(root,'Steam')),
 epicRoots:process.env.ProgramData?[path.join(process.env.ProgramData,'Epic','EpicGamesLauncher','Data','Manifests')]:[]
}).catch(()=>sendProgress({phase:'warn',message:'Satisfactory konnte nicht automatisch verbunden werden. Bitte den Spielordner auswählen.'}));
await repairMinecraftFolder();sendProgress({phase:'start',message:'Spielbibliothek geladen · Karten und Quellen werden vorbereitet …'});minecraftVersions=new MinecraftVersions(catalog);maps=new Maps({dataDir,homeDir:app.getPath('home'),appDataDir:app.getPath('appData'),documentsDir:app.getPath('documents'),assertIdle:async gameId=>{if(await isRunning(gameId))throw new Error('Bitte das Spiel vor dem Kartenimport beenden.');},onProgress:sendProgress,scanRequired:()=>state.scanRequired!==false});await maps.init();sendProgress({phase:'start',message:'Karten bereit · Downloads und Mod-Prüfung werden vorbereitet …'});mapCatalog=new MapCatalog({catalog,getStatus:publicSettings,getAccess:provider=>({modioKey:provider==='modio'&&publicSettings().modioConnected?mapKey('modio'):'',modioGameId:state.modioGameId,modioApiPath:state.modioApiPath,curseforgeKey:provider==='curseforge'&&publicSettings().curseforgeConnected?mapKey('curseforge'):''})});downloadLibrary=new DownloadLibrary({dataDir,onProgress:sendProgress,scanRequired:()=>state.scanRequired!==false,decorateRecord:async({record})=>{record.redistribution=await modRights.bound(record,record.gameId);}});falloutWizard=new (require('./src/fallout-wizard').FalloutWizard)({profiles,downloads:downloadLibrary,game:gameById});dataLayoutWizard=new (require('./src/data-layout-wizard').DataLayoutWizard)({profiles,downloads:downloadLibrary});modRights=new ModRights({dataDir});sharedArchives=new SharedArchives({dataDir,profiles,rights:modRights,getCore:()=>onlineCore,downloadsDir:app.getPath('downloads'),onProgress:sendProgress});installer=new Installer({dataDir,getGame:gameById,onProgress:sendProgress,reviewTool:async tool=>{if(windowMain&&!windowMain.isDestroyed()){if(windowMain.isMinimized())windowMain.restore();windowMain.show();windowMain.focus();}return(await dialog.showMessageBox(windowMain,{type:'question',title:'Spielwerkzeug einrichten',buttons:['Abbrechen','Werkzeugdateien speichern'],defaultId:0,cancelId:0,message:'BodySlide / Outfit Studio enthält Windows-Programme.',detail:'Diese Dateien werden ausschließlich im Profil unter Data/Tools/BodySlide gespeichert und beim Spielstart verwaltet bereitgestellt. ModHarbor führt keines dieser Programme aus. Prüfergebnis: '+(tool.scanStatus==='no-threat-detected'?'Keine Bedrohung erkannt':'Virenprüfung nicht vollständig verfügbar')+'. Echtheit und Laufzeitkompatibilität sind damit nicht garantiert. Bestätige nur einen Originaldownload, dessen Herausgeber du vertraust.\n\nZielprofil: '+tool.profileName+'\nQuelle: '+(tool.url||'Lokale Datei / Herkunft nicht bestätigt')+'\nArchiv-SHA256: '+tool.archiveSha256+'\n'+tool.programs.slice(0,20).map(p=>p.path+' — '+p.sha256).join('\n')})).response===1;},reviewAssetConflict:async({name,conflicts,toolConfiguration})=>{if(windowMain&&!windowMain.isDestroyed()){if(windowMain.isMinimized())windowMain.restore();windowMain.show();windowMain.focus();}const lines=[...new Set(conflicts.map(c=>c.path+' — '+c.mod))];const answer=await dialog.showMessageBox(windowMain,{type:'question',buttons:['Noch nicht einrichten','Neue Mod bevorzugen','Bisherige Mods bevorzugen'],defaultId:0,cancelId:0,title:toolConfiguration?'BodySlide-Dateien auswählen':'Dateivorrang auswählen',message:(toolConfiguration?'BodySlide-Dateivorrang für „':'Dateivorrang für „')+name+'“ wählen',detail:(toolConfiguration?'Die Mods liefern unterschiedliche BodySlide-Dateien. Wähle bewusst, welche vollständige Datei gelten soll. Inhalte werden nicht zusammengeführt. Beide Originaldateien bleiben gesichert. Die Auswahl gilt auch für andere gemeinsame Dateien derselben Mod.\n\n':'')+'Bitte eine der beiden Vorrang-Optionen anklicken. „Noch nicht einrichten“ oder Escape beendet die Auswahl ohne Installation. Diese Mods enthalten gemeinsame Spieldateien. Beide Originalversionen bleiben gesichert; beim Deaktivieren oder Entfernen wird die nächste aktive Version wiederhergestellt. Der Vorrang gilt auch gegenüber deaktivierten Mods und wird im Profil geteilt. Dies bestätigt keine Laufzeitkompatibilität.\n\n'+lines.slice(0,30).join('\n')+(lines.length>30?'\n… und '+(lines.length-30)+' weitere Konflikte.':'')});return answer.response===1?'incoming':answer.response===2?'existing':'cancel';},scanRequired:()=>state.scanRequired!==false,decorateRecord:args=>sharedArchives.decorate(args)});deployment=new Deployment({dataDir,profiles,onProgress:sendProgress});signing=new ProfileSigning({dataDir,encrypt:value=>{if(!safeStorage.isEncryptionAvailable())throw new Error('Sichere Schlüsselverschlüsselung ist nicht verfügbar.');return safeStorage.encryptString(value);},decrypt:value=>safeStorage.decryptString(value)});nexusDownloads=new NexusDownloads({dataDir,profiles,catalog,downloadsDir:app.getPath('downloads'),onProgress:sendProgress,readPublication:p=>boundedManifest(p.subscription?.file,{verifyPublication:(raw,key)=>signing.verify(raw,key),expectedPublisherKey:p.subscription?.publisherKey})});await Promise.all([nexusDownloads.recover(),sharedArchives.init()]);sendProgress({phase:'start',message:'Downloads geprüft · Profile werden wiederhergestellt …'});groups=new Groups({profiles,configs,catalog,installer,idle,onProgress:sendProgress,verifyPublication:(raw,key)=>signing.verify(raw,key),nexusDownloads,sharedArchives});await groups.recover();sendProgress({phase:'start',message:'Profile bereit · Freigaben und Verbindung werden vorbereitet …'});sharing=new Sharing({profiles,configs,signing,idle,capture:p=>deployment.captureConfigs(gameById(p.gameId)),onProgress:sendProgress,getInvitation:p=>p.shared?.transport==='online'?online.invitation(p.id):invitationFor(p),sharedArchives});onlineCore=new OnlineCore({dataDir,resourcesPath:process.resourcesPath,packaged:app.isPackaged,onError:message=>{if(online)online.error=message;}});online=new OnlineSharing({profiles,sharing,signing,core:onlineCore,idle,onProgress:sendProgress,encrypt:value=>{if(!safeStorage.isEncryptionAvailable())throw new Error('Sichere Einladungsspeicherung ist nicht verfügbar.');return safeStorage.encryptString(value);},decrypt:value=>safeStorage.decryptString(value)});friends=new Friends({profiles,online,signing,core:onlineCore,encrypt:value=>{if(!safeStorage.isEncryptionAvailable())throw new Error('Sichere Freundesspeicherung ist nicht verfügbar.');return safeStorage.encryptString(value);},decrypt:value=>safeStorage.decryptString(value)});arrangements=new ArrangementService({catalog,profiles,installer,groups,installOne,installBatch:args=>require('./src/package-batch').applyBatch(args),idle,onProgress:sendProgress,onTransaction:async({stagingId,profileId,success})=>{downloadHistory=downloadHistory.map(d=>d.profileId===stagingId?{...d,profileId:success?profileId:d.profileId,status:success?'installed':'failed',...(success?{}:{message:'Profiländerung zurückgenommen.'})}:d);await atomicJSON(path.join(dataDir,'downloads.json'),downloadHistory);}});fallout=new FalloutSettings({dataDir,documentsDir:app.getPath('documents'),localAppData:process.env.LOCALAPPDATA||path.join(dataDir,'local-compat'),confirmConflict:confirmFalloutSettings});
  sendProgress({phase:'start',message:'Oberfläche wird geöffnet …'});
  diagnostics=new Diagnostics({profiles,deployment,gameById,isRunning,dataDir,documentsDir:app.getPath('documents'),localAppData:process.env.LOCALAPPDATA||path.join(dataDir,'local-compat'),version:app.getVersion()});
  const aiTools=new AITools({invoke:(action,payload)=>handlers[action](payload),snapshot:()=>committed.get(),mode:()=>aiAccess?.mode||'off',diagnostics:()=>diagnosticEvents,
  confirm:async(title,detail)=>(await dialog.showMessageBox(windowMain,{type:'question',title,message:title,detail:String(detail).slice(0,16000),buttons:['Abbrechen','Bestätigen'],defaultId:0,cancelId:0})).response===1});
 aiAccess=new AIAccess({dataDir,tools:aiTools,version:app.getVersion(),onChange:requestAIStateCommit,
  encrypt:value=>{if(!safeStorage.isEncryptionAvailable())throw new Error('Sichere Schlüsselspeicherung ist nicht verfügbar.');return safeStorage.encryptString(value);},decrypt:value=>safeStorage.decryptString(value)});
 foreignProfiles=new ForeignProfiles({profiles,configs,catalog,installer,verify:raw=>signing.verify(raw),onProgress:sendProgress,scanRequired:()=>state.scanRequired!==false});await foreignProfiles.recover();
 ipcMain.handle('harbor:invoke',async(event,action,payload={})=>{if(event.sender!==windowMain?.webContents||event.senderFrame!==windowMain.webContents.mainFrame||event.sender.getURL()!==require('node:url').pathToFileURL(path.join(__dirname,'index.html')).href)throw new Error('Nicht erlaubter Zugriff.');if(typeof action!=='string'||!Object.hasOwn(handlers,action)||!payload||typeof payload!=='object'||Array.isArray(payload))throw new Error('Ungültiger Auftrag.');if(payload.profileId)activeProfileId=payload.profileId;try{return await handlers[action](payload);}catch(e){throw new Error(String(e.message||e).replace(/([?&](?:key|token|apikey|api_key)=)[^&\s]+/gi,'$1[entfernt]'));}});
 await commitState();
 await windowMain.loadFile(path.join(__dirname,'index.html'));
 await aiAccess.init();requestAIStateCommit();exclusive(discoverMinecraftGame).catch(e=>sendProgress({phase:'error',message:'Minecraft-Instanzen konnten nicht automatisch erkannt werden: '+e.message}));
 live=new LiveSync({core:onlineCore,reconcile,canRun:()=>!working&&!mutations.pending,onError:e=>sendProgress({phase:'error',message:'Automatische Aktualisierung wartet: '+e.message})});
 exclusive(async()=>{await online.restore();await friends.restore();}).catch(e=>{online.error=e.message;sendProgress({phase:'error',message:'Internetverbindung wartet: '+e.message});}).finally(()=>live.start());
}
let stoppingOnline=false;app.on('before-quit',event=>{live?.stop();diagnostics?.stop();if(aiAccess){aiAccess.mode='off';aiAccess.stop().catch(()=>{});}if(onlineCore?.child&&!stoppingOnline){event.preventDefault();stoppingOnline=true;onlineCore.stop().finally(()=>app.quit());}});
async function showStartup(){windowMain=new BrowserWindow({width:1400,height:920,minWidth:980,minHeight:700,backgroundColor:'#08090c',title:'ModHarbor',autoHideMenuBar:true,icon:path.join(__dirname,'assets/icon.png'),webPreferences:{preload:path.join(__dirname,'preload.js'),contextIsolation:true,nodeIntegration:false,sandbox:true,webviewTag:false}});windowMain.webContents.setWindowOpenHandler(()=>({action:'deny'}));windowMain.webContents.on('will-navigate',e=>e.preventDefault());windowMain.webContents.session.setPermissionRequestHandler((_wc,_perm,cb)=>cb(false));await windowMain.loadFile(path.join(__dirname,'startup.html'));}
if(!app.requestSingleInstanceLock())app.quit();else{app.on('second-instance',()=>{if(windowMain){if(windowMain.isMinimized())windowMain.restore();windowMain.focus();}});app.whenReady().then(async()=>{await showStartup();await init();}).catch(async e=>{await dialog.showMessageBox({type:'error',message:'ModHarbor konnte nicht gestartet werden.',detail:String(e.message||e)});app.quit();});app.on('window-all-closed',()=>app.quit());}
