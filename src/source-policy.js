'use strict';
const {bindingFor}=require('./games');
const {matchesDownload}=require('./nexus-file-identity');
const {safeArchivePath}=require('./safety');
const {supported}=require('./archive-formats');

// A provider returning HTTP 200 is not a licence for this application.
const cfNotice='Für diese Nutzung muss CurseForge den Launcher genehmigt haben. Bis zur Bestätigung bitte die Originalseite verwenden.';
function sources(list,settings){
 return list.map(s=>{
   if(s.id==='curseforge'&&!settings.curseforgeConnected)return {...s,mode:'browser',note:cfNotice};
   if(s.id==='nexus')return {...s,note:settings.nexusConnected?
    'Nach deiner Auswahl fragt ModHarbor jede Datei direkt bei Nexus an. Nur wenn Nexus es verlangt, öffnet sich die Dateiseite.':
    'Direktdownload nur mit autorisiertem Nexus-Zugang. Ohne Schlüssel bestätigst du die Datei auf Nexus.'};
   return s;
 });
}
function nexusUrl(value){
 let u;
 try{u=new URL(value);}catch{}
 if(!u||u.protocol!=='https:'||u.port||u.username||u.password||!/(^|\.)(nexusmods\.com|nexus-cdn\.com)$/i.test(u.hostname))
  throw Error('Nexus hat keine zulässige Downloadadresse geliefert.');
}
function checkNexusFile(version,gameId,url,bytes){
 nexusUrl(url);
 const file=version.fileName;
 let last='';
 try{last=decodeURIComponent(new URL(url).pathname.split('/').pop());}catch{}
 if(!version.storagePath&&last!==file)throw Error('Die Nexus-Zieldatei lässt sich nicht eindeutig bestätigen. Bitte die Originalseite verwenden.');
 if(!file||safeArchivePath(file)!==file||file.includes('/')||!supported(gameId,file)||
   !matchesDownload(version,file,[url],gameId)||version.fileSize&&Number(version.fileSize)!==bytes)
   throw Error('Der Nexus-Download stimmt nicht mit der freigegebenen Datei überein.');
}

// Recognise provider project pages only. Never fetch the supplied URL, forward
// its query parameters/cookies or infer a file link from the path.
function projectLink(value,gameId){
 let u;try{u=new URL(value);}catch{return null;}
 if(u.protocol!=='https:'||u.port||u.username||u.password||u.search||u.hash)return null;
 const host=u.hostname.replace(/^www\./,''),p=u.pathname;
 let m;
 if(host==='modrinth.com'&&gameId==='minecraft'&&(m=p.match(/^\/(mod|resourcepack|shader)\/([a-z0-9_-]{1,100})\/?(?:versions\/?)?$/i)))
   return {source:'modrinth',type:m[1].toLowerCase(),id:m[2]};
 if(host==='thunderstore.io'&&(m=p.match(/^\/c\/([a-z0-9-]+)\/p\/(\w+)\/(\w+)\/?$/))&&m[1]===bindingFor(gameId,'thunderstore'))
   return {source:'thunderstore',id:m[2]+'-'+m[3]};
 if(host==='github.com'&&gameId!=='satisfactory'&&(m=p.match(/^\/([a-zA-Z0-9_-]+\/[a-zA-Z0-9_.-]+)(?:\/releases)?\/?$/))&&!m[1].includes('..'))
   return {source:'github',id:m[1]};
 if(host==='gamebanana.com'&&bindingFor(gameId,'gamebanana')&&(m=p.match(/^\/mods\/([1-9]\d{0,11})\/?$/)))
   return {source:'gamebanana',id:m[1]};
 if(host==='nexusmods.com'&&(m=p.match(/^\/(?:games\/)?([a-z0-9-]+)\/mods\/([1-9]\d{0,11})\/?$/))&&bindingFor(gameId,'nexus')===m[1])
   return {source:'nexus',id:m[2]};
 if(host==='mods.vintagestory.at'&&bindingFor(gameId,'vintagestory')&&(m=p.match(/^\/show\/mod\/([1-9]\d{0,11})\/?$/)))
   return {source:'vintagestory',id:m[1]};
 if(host==='curseforge.com'&&gameId==='minecraft'&&(m=p.match(/^\/minecraft\/mc-mods\/([a-z0-9-]+)\/?$/)))
   return {source:'curseforge',id:m[1]};
 return null;
}
async function resolveProject(catalog,gameId,value){
 const link=projectLink(value,gameId);
 if(!link)throw Error('Kein unterstützter Projektlink für dieses Spiel. Bitte die Projektseite ohne Dateiauswahl, Suchparameter oder Zugangsdaten verwenden.');
 const {source,id,type}=link;
 let item;
 if(source==='modrinth'){
   const p=(await catalog.details({source,id,gameId,projectType:type})).project;
   if(p.id===id||p.url.split('/').pop()===id)item=p;
 }else if(source==='vintagestory'){
   item=(await catalog.versions({item:{source,id,gameId},checkProfile:false})).project;
 }else if(source==='thunderstore'){
   const data=await catalog.thunderPackages(gameId);
   if(data.stale)throw Error('Thunderstore ist gerade nicht erreichbar. Bitte später erneut prüfen.');
   const matches=data.items.filter(p=>p.full_name===id&&!p.is_removed&&!p.is_deprecated&&p.versions?.some(v=>v.is_active!==false));
   if(matches.length===1)item=catalog.thunderItem(matches[0],gameId);
 }else{
   const result=await catalog.search({gameId,source,query:id,repository:source==='github'?id:''});
   const matches=result.items.filter(p=>source==='curseforge'?p.url==='https://www.curseforge.com/minecraft/mc-mods/'+id:String(p.id)===id);
   if(matches.length===1)item=matches[0];
   if(!item&&result.warnings.length)throw Error(result.warnings[0]);
 }
 if(!item||item.gameId!==gameId||item.source!==source||!item.id)throw Error('Das Projekt konnte für dieses Spiel nicht eindeutig bestätigt werden. Bitte die Originalseite prüfen.');
 return item;
}
module.exports={sources,cfNotice,nexusUrl,checkNexusFile,projectLink,resolveProject};
