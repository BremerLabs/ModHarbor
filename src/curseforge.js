'use strict';
// Canonical Minecraft mod metadata. Credentials are sent only to the fixed API host.
const crypto=require('node:crypto');
const {publicUrl}=require('./community');
const {safeError}=require('./modio-access');
const ID=/^[1-9][0-9]{0,11}$/;
const loaders={forge:1,fabric:4,quilt:5,neoforge:6};
const clean=(v,n=2000)=>typeof v==='string'?v.replace(/<[^>]*>/g,'').slice(0,n):'';
function id(v){if(!ID.test(String(v)))throw Error('Ungültige CurseForge-Kennung.');return String(v);}
function binding(s){return crypto.createHash('sha256').update(s.curseforgeKeyEncrypted||'').digest('hex');}
function connected(s){return !!s.curseforgeKeyEncrypted&&s.curseforgeVerification?.binding===binding(s)&&typeof s.curseforgeVerification.checkedAt==='string';}
async function prepare({state,payload,decrypt,encrypt,probe}){
 const next=structuredClone(state),value=payload.curseforgeKey;
 if(value!==undefined&&(typeof value!=='string'||value.length>4000||/[\x00-\x1f]/.test(value)))throw Error('Ungültiger CurseForge-API-Schlüssel.');
 if(value===''){delete next.curseforgeKeyEncrypted;delete next.curseforgeVerification;return next;}
 const key=value?.trim()||decrypt();if(!key)throw Error('Bitte deinen eigenen CurseForge-API-Schlüssel eingeben.');
 try{await probe(key);}catch(e){throw Error('CurseForge konnte nicht verbunden werden: '+safeError(e,key));}
 if(value?.trim())next.curseforgeKeyEncrypted=encrypt(key);
 next.curseforgeVerification={binding:binding(next),checkedAt:new Date().toISOString()};return next;
}
class CurseForge{
 constructor(catalog,getKey=()=> ''){this.catalog=catalog;this.getKey=getKey;}
 async request(endpoint,params={},override){
  const key=override??await this.getKey();if(!key)throw Error('CurseForge: Bitte zuerst die Genehmigung für ModHarbor in den Einstellungen prüfen. Alternativ die Originalseite verwenden.');
  if(!/^\/v1\/(?:games\/432|categories|mods\/search|mods\/[1-9][0-9]{0,11}(?:\/description|\/files(?:\/[1-9][0-9]{0,11})?)?)$/.test(endpoint))throw Error('Ungültiger CurseForge-Endpunkt.');
  try{return await this.catalog.request('https://api.curseforge.com'+endpoint+'?'+new URLSearchParams(params),{headers:{'x-api-key':key},maxBytes:4*1024*1024,timeout:25000});}
  catch(e){throw Error(safeError(e,key));}
 }
 async game(key){
  const g=(await this.request('/v1/games/432',{},key)).data;
  if(g?.id!==432||g.slug!=='minecraft')throw Error('Dieser Zugang stellt Minecraft nicht bereit. Bitte die Minecraft-Zugriffsrechte des API-Schlüssels prüfen.');
  const c=(await this.request('/v1/categories',{gameId:432,classesOnly:true},key)).data;
  if(!Array.isArray(c)||!c.some(c=>c.id===6&&c.gameId===432&&c.isClass===true&&c.slug==='mc-mods'))throw Error('Die Minecraft-Modklasse ist über diesen Zugang nicht verfügbar.');
 }
 async probe(key){await this.game(key);const r=await this.request('/v1/mods/search',{gameId:432,classId:6,pageSize:1},key);if(!Array.isArray(r.data)||r.data.some(m=>m.gameId!==432||m.classId!==6))throw Error('CurseForge liefert keinen gültigen Minecraft-Modkatalog.');}
 check(m,expected){if(!m||String(m.id)!==id(expected)||m.gameId!==432||m.classId!==6||m.isAvailable===false)throw Error('Dieses Projekt ist keine verfügbare Minecraft-Mod.');return m;}
 item(m){return{id:String(m.id),source:'curseforge',gameId:'minecraft',name:clean(m.name,200),author:clean(m.authors?.map(a=>a.name).join(', '),200),summary:clean(m.summary),icon:publicUrl(m.logo?.thumbnailUrl)||'',url:this.url(m),downloads:Number(m.downloadCount)||0,updated:clean(m.dateModified,100)};}
 url(m){return publicUrl(m.links?.websiteUrl)?.startsWith('https://www.curseforge.com/minecraft/mc-mods/')?publicUrl(m.links.websiteUrl):'https://www.curseforge.com/minecraft/search?class=mc-mods';}
 async project(projectId){return this.check((await this.request('/v1/mods/'+id(projectId))).data,projectId);}
 async search({gameId,query='',gameVersion='',loader=''}){
  if(gameId!=='minecraft')return[];
  const params={gameId:432,classId:6,pageSize:50,index:0,searchFilter:clean(query,300),sortField:2,sortOrder:'desc'};
  if(gameVersion)params.gameVersion=clean(gameVersion,50);if(loaders[loader.toLowerCase()])params.modLoaderType=loaders[loader.toLowerCase()];
  const r=await this.request('/v1/mods/search',params);if(!Array.isArray(r.data))throw Error('Ungültige CurseForge-Katalogantwort.');
  return r.data.filter(m=>m?.gameId===432&&m.classId===6&&m.isAvailable!==false&&ID.test(String(m.id))).map(m=>this.item(m));
 }
 file(m,f,profile,compatible){
  if(!f||!ID.test(String(f.id))||f.modId!==m.id||f.gameId!==432)throw Error('Die CurseForge-Datei gehört zu einem anderen Projekt oder Spiel.');
  const tags=Array.isArray(f.gameVersions)?f.gameVersions.filter(x=>typeof x==='string'):[];
  const gameVersions=tags.filter(x=>/^\d+\.\d+(?:\.\d+)?(?:[-\w.]*)?$/.test(x));
  const declared=tags.map(x=>x.toLowerCase()).filter(x=>Object.hasOwn(loaders,x));
  const hashes={};for(const h of f.hashes||[])if(h.algo===1&&/^[a-f0-9]{40}$/i.test(h.value))hashes.sha1=h.value.toLowerCase();
  const dependencies=[];
  for(const d of f.dependencies||[]){if(!ID.test(String(d.modId)))throw Error('Ungültige CurseForge-Abhängigkeit.');if(d.relationType===3||d.relationType===5)dependencies.push({source:'curseforge',id:String(d.modId),type:d.relationType===3?'required':'incompatible'});else if(![1,2,4,6].includes(d.relationType))throw Error('Unbekannte CurseForge-Abhängigkeitsregel.');}
  const blocked=m.allowModDistribution===false||f.isAvailable!==true||f.isEarlyAccessContent===true||!publicUrl(f.downloadUrl);
  const supported=/^[^\\/\x00-\x1f]+\.(?:jar|zip)$/i.test(f.fileName||'')&&!f.isServerPack;
  const secondary=!!(f.exposeAsAlternative||f.parentProjectFileId);
  const releaseType=({1:'release',2:'beta',3:'alpha'})[f.releaseType]||'unknown';
  const match=compatible(gameVersions,declared,profile);
  return{id:String(f.id),projectId:String(m.id),source:'curseforge',releaseType,secondary,name:clean(f.displayName,200)||String(f.id),version:clean(f.displayName,200)||String(f.id),fileName:clean(f.fileName,240),downloadUrl:blocked?'':publicUrl(f.downloadUrl),hashes,dependencies,gameVersions,loaders:declared,date:clean(f.fileDate,100),fileSize:Number(f.fileLength)||undefined,supported:supported&&!blocked,requiresWebsite:blocked,url:this.url(m),...match,reason:blocked?'Kein freigegebener Direktdownload. Bitte die Originalquelle im Browser öffnen.':!supported?'Nur Minecraft-Moddateien im JAR- oder ZIP-Format werden hier eingerichtet.':match.reason};
 }
 async versions(item,profile,compatible,versionId){
  if(item.gameId!=='minecraft')throw Error('CurseForge-Mods sind hier nur für Minecraft Java angebunden.');
  const m=await this.project(item.id),files=[];let limited=false;
  if(versionId){const f=(await this.request('/v1/mods/'+id(item.id)+'/files/'+id(versionId))).data;if(String(f?.id)!==String(versionId))throw Error('Die angeforderte CurseForge-Dateiversion wurde nicht geliefert.');return{versions:[this.file(m,f,profile,compatible)],project:this.item(m),warnings:[]};}
  // Profile-filtered pages keep old compatible releases reachable; an unfiltered
  // first page also makes newer incompatible releases visible with their reason.
  const params={pageSize:50};if(profile.gameVersion)params.gameVersion=profile.gameVersion;if(loaders[String(profile.loader).toLowerCase()])params.modLoaderType=loaders[String(profile.loader).toLowerCase()];
  if(params.gameVersion||params.modLoaderType){
    const first=await this.request('/v1/mods/'+id(item.id)+'/files',{pageSize:50,index:0});if(!Array.isArray(first.data))throw Error('Ungültige CurseForge-Dateiliste.');files.push(...first.data);
  }
  for(let index=0,page=0;index<300&&page<12;page++){
    const r=await this.request('/v1/mods/'+id(item.id)+'/files',{...params,index,pageSize:Math.min(50,300-index)});
    if(!Array.isArray(r.data)||r.data.length>50||(r.pagination?.index!=null&&r.pagination.index!==index))throw Error('Ungültige CurseForge-Dateiliste.');
    files.push(...r.data);
    index+=r.data.length;
    const total=r.pagination?.totalCount;
    limited=r.data.length>0&&(Number.isSafeInteger(total)?index<total:r.data.length===50);
    if(!limited)break;
  }
  const unique=[...new Map(files.map(f=>[f.id,f])).values()];
  const rank={release:0,beta:1,unknown:2,alpha:3};
  const versions=unique.map(f=>this.file(m,f,profile,compatible)).sort((a,b)=>({yes:0,unknown:1,no:2}[a.compatible]-{yes:0,unknown:1,no:2}[b.compatible])||Number(b.supported)-Number(a.supported)||Number(a.secondary)-Number(b.secondary)||rank[a.releaseType]-rank[b.releaseType]||new Date(b.date)-new Date(a.date));
  return{versions,project:this.item(m),warnings:['CurseForge nennt benötigte Projekte, aber keine vollständigen Versionsbedingungen dieser Abhängigkeiten. Die Funktion zusammen im Spiel bleibt unbestätigt.',...(limited?['Die Versionssuche ist auf 300 gefilterte und 50 neueste Dateien begrenzt.']:[])]};
 }
 async resolve(item,version,compatible){
  if(item.gameId!=='minecraft')throw Error('Ungültiges CurseForge-Spiel.');
  const m=await this.project(item.id),f=(await this.request('/v1/mods/'+id(item.id)+'/files/'+id(version.id))).data;
  if(String(f?.id)!==String(version.id))throw Error('CurseForge hat eine andere Dateiversion geliefert.');
  const current=this.file(m,f,{},compatible);if(current.supported!==true||!current.downloadUrl)throw Error(current.reason);
  if(current.fileName!==version.fileName||['hashes','dependencies','gameVersions','loaders','secondary','releaseType'].some(k=>JSON.stringify(current[k])!==JSON.stringify(version[k])))throw Error('Die CurseForge-Dateiangaben haben sich geändert. Bitte erneut Versionen laden.');
  return{...current,compatible:version.compatible,reason:version.reason};
 }
}
module.exports={CurseForge,prepare,connected};
