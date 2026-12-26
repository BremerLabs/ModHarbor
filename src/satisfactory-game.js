'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {safeFile}=require('./files');
const CLIENTS=[['steam','FactoryGameSteam'],['epic','FactoryGameEGS']];
const oldIds=new Set(['steam-526870','game-'+require('node:crypto').createHash('sha256').update('satisfactory').digest('hex').slice(0,24)]);
const canonicalGameId=id=>oldIds.has(id)?'satisfactory':id;
const samePath=(left,right)=>process.platform==='win32'?path.resolve(left).toLowerCase()===path.resolve(right).toLowerCase():path.resolve(left)===path.resolve(right);
async function regular(folder,relative,optional=false){
 try{
   const file=await safeFile(folder,relative);
   const st=await fs.lstat(file);
   if(!st.isFile()||!st.size)throw Error();
   return {file,size:st.size};
 }catch(error){
   if(optional&&error.code==='ENOENT')return null;
   throw new Error('Satisfactory ist unvollständig oder verknüpft. Bitte die Spieldateien prüfen. Erwartet wird '+relative+'.');
 }
}
async function metadata(folder,name,optional){
 const entry=await regular(folder,name,optional);
 if(!entry)return null;
 try{
   if(entry.size>1024*1024)throw Error();
   const data=JSON.parse((await fs.readFile(entry.file,'utf8')).replace(/^\uFEFF/,''));
   if(!data||typeof data!=='object'||Array.isArray(data))throw Error();
   return data;
 }catch{throw new Error('Die Versionsdatei von Satisfactory ist ungültig. Bitte die Spieldateien prüfen.');}
}
async function inspectGame(folder){
 if(typeof folder!=='string'||!path.isAbsolute(folder)||/^(?:\\\\|\/\/)/.test(folder)||folder.includes('\0'))
   throw new Error('Bitte den lokalen Installationsordner des Satisfactory-Clients wählen.');
 folder=path.resolve(folder);
 const real=await fs.realpath(folder).catch(()=>null);
 if(!real||!samePath(real,folder)||(await fs.lstat(folder)).isSymbolicLink())
   throw new Error('Der Satisfactory-Ordner fehlt oder ist verknüpft.');
 if(await regular(folder,'FactoryServer.exe',true))
   throw new Error('Dedicated Server werden hier nicht unterstützt. Bitte den Windows-Spielclient wählen.');
 const clients=[];
 for(const pair of CLIENTS)if(await regular(folder,pair[1]+'.exe',true))clients.push(pair);
 if(clients.length!==1)throw new Error('Bitte einen eindeutigen Spielordner mit FactoryGameSteam.exe oder FactoryGameEGS.exe auswählen.');
 const [store,base]=clients[0],binary=base+'-Win64-Shipping';
 const processName=binary+'.exe';
 await regular(folder,'Engine/Binaries/Win64/'+processName);
 const modules=await metadata(folder,'FactoryGame/Binaries/Win64/'+binary+'.modules');
 const version=await metadata(folder,'Engine/Binaries/Win64/'+binary+'.version',true);
 const build=String(modules.BuildId??'');
 if(!/^[1-9]\d{3,8}$/.test(build)||version&&(
   version.BuildId!=null&&String(version.BuildId)!==build||
   version.Changelist!=null&&String(version.Changelist)!==build))
   throw new Error('Die Satisfactory-Buildnummer fehlt oder ist widersprüchlich. Bitte das Spiel vollständig aktualisieren.');
 const gameVersion=typeof version?.GameVersion==='string'&&/^\d+(?:\.\d+){1,4}$/.test(version.GameVersion)?version.GameVersion:'';
 // Use only fixed Steam identity or the validated installation directory supported
 // by Epic's protocol. Never execute a launch command or argument from a manifest.
 const launchUrl=store==='steam'?'steam://rungameid/526870':'com.epicgames.launcher://apps/'+encodeURIComponent(folder.replaceAll('\\','/'))+'?action=launch&silent=true';
 return {store,build,gameVersion,executable:base+'.exe',processName,processFolder:path.join(folder,'Engine','Binaries','Win64'),launchUrl};
}
async function installation(folder,expectedStore){
 const info=await inspectGame(folder);
 if(expectedStore&&info.store!==expectedStore)throw new Error('Der gewählte Spiele-Client passt nicht zum Satisfactory-Ordner.');
 return {build:info.build,gameVersion:info.gameVersion,platform:info.store,stores:[info.store],folder:path.resolve(folder)};
}
module.exports={inspectGame,installation,canonicalGameId,samePath};
