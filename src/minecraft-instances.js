'use strict';
// Read-only discovery in known launcher locations; no drive crawl or account files.
const fs=require('node:fs/promises'),path=require('node:path');
const MAX=100,MAX_JSON=2*1024*1024;
const label=v=>typeof v==='string'?v.replace(/[\x00-\x1f]/g,' ').slice(0,180):'';
async function isMinecraftRoot(folder,validateDirectory){
  if(typeof folder!=='string'||!path.isAbsolute(folder)||/[\x00-\x1f]/.test(folder)||/^(?:mods|config|saves|resourcepacks|shaderpacks)$/i.test(path.basename(folder)))return false;
  try{await validateDirectory(path.resolve(folder));}catch(e){if(e.code==='ENOENT')return false;throw e;}
  for(const name of ['saves','versions']){
    const child=path.join(folder,name),stat=await fs.lstat(child).catch(e=>e.code==='ENOENT'?null:Promise.reject(e));
    if(stat){await validateDirectory(child);return true;}
  }
  for(const name of ['options.txt','minecraftinstance.json','launcher_profiles.json','launcher_profiles_microsoft_store.json']){
    const stat=await fs.lstat(path.join(folder,name)).catch(e=>e.code==='ENOENT'?null:Promise.reject(e));
    if(stat?.isFile()&&!stat.isSymbolicLink())return true;
  }
  if(/^(?:\.minecraft|minecraft)$/i.test(path.basename(folder))){
    const stat=await fs.lstat(path.join(path.dirname(folder),'instance.cfg')).catch(e=>e.code==='ENOENT'?null:Promise.reject(e));
    if(stat?.isFile()&&!stat.isSymbolicLink())return true;
  }
  return false;
}
async function discoverMinecraft({homeDir,appDataDir,validateDirectory}){
 if(typeof homeDir!=='string'||!path.isAbsolute(homeDir))return{candidates:[],complete:true,warnings:[]};
 const rows=new Map(),warnings=[];let complete=true;
 const home=homeDir,roaming=appDataDir||path.join(home,'AppData','Roaming');
 const deadline=Date.now()+3000;
 const budget=()=>{if(Date.now()>deadline){complete=false;throw Error('Zeitlimit');}};
 const json=async file=>{const st=await fs.lstat(file).catch(e=>e.code==='ENOENT'?null:Promise.reject(e));if(!st)return null;if(st.isSymbolicLink()||!st.isFile())throw Error('Verknüpfte Installationsliste');const s=st;if(s.size>MAX_JSON)throw Error('Datei zu groß');const text=await fs.readFile(file,'utf8');if(Buffer.byteLength(text)>MAX_JSON)throw Error('Datei zu groß');return JSON.parse(text.replace(/^\uFEFF/,''));};
 async function dir(folder){budget();await validateDirectory(folder);return true;}
  async function add(folder,name,source){
  budget();if(typeof folder!=='string'||!path.isAbsolute(folder)||/[\x00-\x1f]/.test(folder)||/^(?:mods|config|saves)$/i.test(path.basename(folder)))return;
  folder=path.resolve(folder);
  try{
    if(!await isMinecraftRoot(folder,dir))return;
   const saves=path.join(folder,'saves'),key=process.platform==='win32'?folder.toLowerCase():folder;
   if(!rows.has(key)&&rows.size<MAX)rows.set(key,{instanceFolder:folder,folder:saves,name:label(name)||path.basename(folder),source});else if(!rows.has(key))complete=false;
  }catch(e){if(e.code!=='ENOENT'){warnings.push('Ein Minecraft-Instanzpfad konnte nicht sicher geprüft werden.');if(!/Verknüpf|Junction/.test(e.message))complete=false;}}
 }
 const standards=[...new Set([path.join(roaming,'.minecraft'),path.join(home,'.minecraft')])];
 for(const root of standards){
  try{await dir(root);}catch(e){if(e.code!=='ENOENT')complete=false;continue;}
  await add(root,'Minecraft · Standardinstallation','Minecraft Launcher');
  for(const filename of ['launcher_profiles.json','launcher_profiles_microsoft_store.json']){
   try{budget();const data=await json(path.join(root,filename));if(data===null)continue;if(!data||typeof data.profiles!=='object'||Array.isArray(data.profiles)||!data.profiles)throw Error('Profilverzeichnis ungültig');const values=Object.values(data.profiles);if(values.length>MAX)complete=false;
    // Only the two non-secret installation fields are consumed, never accounts.
    for(const p of values.slice(0,MAX))if(p&&typeof p.gameDir==='string')await add(p.gameDir,'Minecraft · '+(label(p.name)||path.basename(p.gameDir)),'Minecraft Launcher');
   }catch{complete=false;warnings.push('Eine Minecraft-Installationsliste ist beschädigt, zu groß oder nicht lesbar. Bitte die gewünschte Instanz auswählen.');}
  }
 }
 async function children(root,kind){
  try{await dir(root);const entries=(await fs.readdir(root,{withFileTypes:true})).filter(e=>e.isDirectory()&&!e.isSymbolicLink()).sort((a,b)=>a.name.localeCompare(b.name));if(entries.length>MAX){complete=false;warnings.push('Die Instanzerkennung ist auf 100 Ordner pro Launcher begrenzt.');}
   for(const e of entries.slice(0,MAX)){
    budget();const instance=path.join(root,e.name);
     if(kind==='CurseForge'){
      await add(instance,'CurseForge · '+e.name,kind);
     }else{
     // Prism's instance metadata identifies the instance, not a runtime command.
      for(const n of ['.minecraft','minecraft'])await add(path.join(instance,n),'Prism · '+e.name,kind);
    }
   }
  }catch(e){if(e.code!=='ENOENT'){complete=false;warnings.push('Ein Launcher-Instanzverzeichnis konnte nicht vollständig gelesen werden.');}}
 }
 for(const r of [...new Set([path.join(home,'curseforge','minecraft','Instances'),path.join(home,'Documents','curseforge','minecraft','Instances')])])await children(r,'CurseForge');
 for(const r of [...new Set([path.join(roaming,'PrismLauncher','instances'),path.join(home,'.local','share','PrismLauncher','instances')])])await children(r,'Prism Launcher');
 return{candidates:[...rows.values()],complete,warnings:[...new Set(warnings)]};
}
function sourceForInstance(folder,candidates=[]){
 const resolved=path.resolve(folder),key=process.platform==='win32'?resolved.toLowerCase():resolved;
 const known=candidates.find(c=>(process.platform==='win32'?path.resolve(c.instanceFolder).toLowerCase():path.resolve(c.instanceFolder))===key);
 if(known)return known.source;
 if(/[\\/]curseforge[\\/]minecraft[\\/]instances[\\/]/i.test(resolved))return 'CurseForge';
 if(/[\\/]prismlauncher[\\/]instances[\\/]/i.test(resolved))return 'Prism Launcher';
 return 'Minecraft Launcher';
}
async function firstFile(paths){
 for(const candidate of paths.filter(Boolean)){
  const stat=await fs.lstat(candidate).catch(e=>e.code==='ENOENT'?null:Promise.reject(e));
  if(stat?.isFile()&&!stat.isSymbolicLink())return candidate;
 }
 return '';
}
async function resolveMinecraftLauncher({source,homeDir,appDataDir,programData,programFiles,programFilesX86,localAppData,hasXboxProtocol=false}){
 if(process.platform!=='win32')throw new Error('Der automatische Minecraft-Launcher-Start ist in dieser Version nur unter Windows verfügbar.');
 const roaming=appDataDir||path.join(homeDir,'AppData','Roaming');
 const shortcuts=[path.join(roaming,'Microsoft','Windows','Start Menu','Programs'),programData&&path.join(programData,'Microsoft','Windows','Start Menu','Programs')].filter(Boolean);
 if(source==='CurseForge'){
  const file=await firstFile(shortcuts.map(root=>path.join(root,'CurseForge.lnk')));
  if(!file)throw new Error('CurseForge wurde nicht als installierter Launcher gefunden. Bitte CurseForge installieren oder diese Instanz dort selbst starten.');
  return{kind:'file',target:file,name:'CurseForge'};
 }
 if(source==='Prism Launcher'){
  const file=await firstFile([...shortcuts.map(root=>path.join(root,'Prism Launcher.lnk')),localAppData&&path.join(localAppData,'Programs','PrismLauncher','prismlauncher.exe'),programFiles&&path.join(programFiles,'PrismLauncher','prismlauncher.exe')]);
  if(!file)throw new Error('Prism Launcher wurde nicht gefunden. Bitte ihn installieren oder die Instanz dort selbst starten.');
  return{kind:'file',target:file,name:'Prism Launcher'};
 }
 if(hasXboxProtocol)return{kind:'url',target:'ms-xbl-6af6e7cc://',name:'Minecraft Launcher'};
 const file=await firstFile([
  programFilesX86&&path.join(programFilesX86,'Minecraft Launcher','MinecraftLauncher.exe'),
  programFiles&&path.join(programFiles,'Minecraft Launcher','MinecraftLauncher.exe'),
  localAppData&&path.join(localAppData,'Programs','Minecraft Launcher','MinecraftLauncher.exe'),
  ...shortcuts.map(root=>path.join(root,'Minecraft Launcher.lnk')),
 ]);
 if(!file)throw new Error('Minecraft Launcher wurde nicht gefunden. Bitte installiere den offiziellen Launcher und starte diese Instanz dort.');
 return{kind:'file',target:file,name:'Minecraft Launcher'};
}
async function installedFabricProfile({folder,gameVersion,loaderVersion=''}){
 if(typeof gameVersion!=='string'||!/^[A-Za-z0-9_.+-]{1,60}$/.test(gameVersion)||typeof loaderVersion!=='string'||(loaderVersion&&!/^[A-Za-z0-9_.+-]{1,60}$/.test(loaderVersion)))throw new Error('Für dieses Minecraft-Profil fehlt eine gültige Spiel- oder Fabric-Version.');
 const versionsFolder=path.join(folder,'versions');
 const names=await fs.readdir(versionsFolder).catch(e=>e.code==='ENOENT'?[]:Promise.reject(e));
 const matches=names.filter(name=>name.startsWith('fabric-loader-')&&name.endsWith('-'+gameVersion)&&(!loaderVersion||name===`fabric-loader-${loaderVersion}-${gameVersion}`));
 const installed=[];
 for(const name of matches){
  const file=path.join(versionsFolder,name,name+'.json'),stat=await fs.lstat(file).catch(e=>e.code==='ENOENT'?null:Promise.reject(e));
  if(!stat?.isFile()||stat.isSymbolicLink()||stat.size>1024*1024)continue;
  try{const data=JSON.parse(await fs.readFile(file,'utf8'));if(data.id===name&&data.inheritsFrom===gameVersion)installed.push(name);}catch{}
 }
 if(!installed.length)throw new Error(`Fabric für Minecraft ${gameVersion} ist im Minecraft Launcher nicht installiert. Installiere Fabric für diese Version, bevor du dieses ModHarbor-Profil startest.`);
 for(const filename of ['launcher_profiles.json','launcher_profiles_microsoft_store.json']){
  const file=path.join(folder,filename),stat=await fs.lstat(file).catch(e=>e.code==='ENOENT'?null:Promise.reject(e));
  if(!stat?.isFile()||stat.isSymbolicLink()||stat.size>8*1024*1024)continue;
  try{
   const data=JSON.parse(await fs.readFile(file,'utf8'));
   for(const [key,profile] of Object.entries(data.profiles||{})){
    if(!profile||typeof profile!=='object'||!installed.includes(profile.lastVersionId))continue;
    if(profile.gameDir&&path.resolve(profile.gameDir)!==path.resolve(folder))continue;
    return{versionId:profile.lastVersionId,profileName:profile.name||key};
   }
  }catch{}
 }
 throw new Error(`Fabric für Minecraft ${gameVersion} ist vorhanden, aber kein passendes Launcher-Profil verbindet diese Installation mit dem gewählten Spielordner. Richte das Fabric-Profil im Minecraft Launcher ein.`);
}
module.exports={discoverMinecraft,isMinecraftRoot,sourceForInstance,resolveMinecraftLauncher,installedFabricProfile};
