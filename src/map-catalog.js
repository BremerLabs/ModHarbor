'use strict';
const crypto=require('node:crypto');
const {registry,normalizeName}=require('./games');
const {publicUrl}=require('./community');
const {apiPath,safeError}=require('./modio-access');
const ttl=15*60*1000;
const numeric=value=>Number.isSafeInteger(Number(value))&&Number(value)>0&&Number(value)<1e12?Number(value):null;
const text=(v,n=5000)=>typeof v==='string'?v.replace(/<[^>]*>/g,'').slice(0,n):'';
function mapSources(gameId,access={},gameRegistry=registry){
 const g=gameRegistry.get(gameId);if(!g)return[];
 let sources=[];
 if(gameId==='houseflipper2')sources=[
  {id:'modio-maps',name:'mod.io',url:'https://mod.io/g/hf2',mode:access.modioConnected?'api':'browser',note:access.modioConnected?'Kartenkatalog über deinen eigenen mod.io-API-Zugang.':'Karten und Aufträge im internen Browser. Originaldownloads werden automatisch geprüft und eingerichtet. Eine direkte API benötigt deinen eigenen gültigen Zugang.'},
  {id:'nexus-houses',name:'Nexus Mods',url:'https://www.nexusmods.com/games/houseflipper2/mods',mode:'browser',note:'Hier nur Hausdateien und Kartenarchive importieren. Spielstandersatz, Trainer und Programmdateien werden nicht als Karten installiert.'}];
 if(gameId==='minecraft')sources=[
  {id:'minecraftmaps',name:'Minecraft Maps',url:'https://www.minecraftmaps.com/',mode:'browser',note:'Spezialisierter Kartenkatalog. Java-Welten als ZIP werden direkt in deine gewählte Instanz eingerichtet. Keine öffentliche Datei-API bestätigt.'},
  {id:'planetminecraft-maps',name:'Planet Minecraft',url:'https://www.planetminecraft.com/projects/',mode:'browser',note:'Java-Karten und Bauprojekte. Nur echte Weltarchive mit level.dat werden eingerichtet; Schematics sind keine vollständigen Welten.'},
  {id:'curseforge-worlds',name:'CurseForge Worlds',url:'https://www.curseforge.com/minecraft/search?class=worlds',mode:access.curseforgeConnected?'api':'browser',note:access.curseforgeConnected?'Kartenkatalog über deinen genehmigten API-Zugang. Gesperrte Direktdownloads bleiben im Browser.':'Kartenkatalog im Browser. Direkte API benötigt einen genehmigten CurseForge-Schlüssel.'},
  {id:'minecraftforum-maps',name:'Minecraft Forum',url:'https://www.minecraftforum.net/forums/mapping-and-modding-java-edition/maps',mode:'browser',note:'Kartenprojekte mit Downloadverweisen. Unterstützte Original-ZIPs übernimmt ModHarbor aus der Webansicht.'}];
 return [...sources,...(g.extraMapSources||[]).map(s=>({...s,mode:'browser',note:'Eigene Kartenquelle. Unterstützte Originaldateien werden geprüft und im ausgewählten Spiel eingerichtet.'}))];
}
class MapCatalog{
 constructor({catalog,getAccess=()=>({}),getStatus,gameRegistry=registry}){Object.assign(this,{catalog,getAccess,getStatus,registry:gameRegistry});this.handles=new Map();this.cf=null;}
 clear(){this.handles.clear();this.cf=null;}
 sources(gameId){const a=this.getStatus?this.getStatus():this.getAccess();return mapSources(gameId,{modioConnected:a.modioConnected??(!!a.modioKey&&!!a.modioApiPath&&!!a.modioGameId),curseforgeConnected:a.curseforgeConnected??!!a.curseforgeKey},this.registry);}
 keep(provider,gameId,project,file){
  for(const [id,v]of this.handles)if(v.until<Date.now())this.handles.delete(id);
  if(this.handles.size>=300)this.handles.delete(this.handles.keys().next().value);
  const resultId=crypto.randomUUID();this.handles.set(resultId,{provider,gameId,projectId:project.id,fileId:file?.id,until:Date.now()+ttl});
  return{resultId,name:project.name,description:project.description,url:project.url,icon:project.icon,author:project.author,version:file?.version||'',fileId:file?.id?String(file.id):'',fileName:file?.name||'',gameVersions:file?.gameVersions||[],source:provider,downloadable:!!file?.id&&file.available!==false,warning:file?.warning||'Spielversion und benötigte Mods vor dem Spielen beachten. Die Funktion im Spiel ist nicht verifiziert.'};
 }
 async modioRequest(access,endpoint,params={}){
  const base=apiPath(access.modioApiPath);
  if(typeof access.modioKey!=='string'||!access.modioKey)throw new Error('Bitte zuerst deinen mod.io-API-Key und API-Pfad verbinden.');
  if(!/^\/games(?:\/[1-9][0-9]*(?:\/mods(?:\/[1-9][0-9]*(?:\/files(?:\/[1-9][0-9]*)?)?)?)?)?$/.test(endpoint))throw new Error('Ungültiger Karten-Endpunkt.');
  const query=new URLSearchParams({...params,api_key:access.modioKey});
  try{return await this.catalog.request(`${base}${endpoint}?${query}`,{maxBytes:4*1024*1024,timeout:25000});}
  catch(e){throw new Error(safeError(e,access.modioKey));}
 }
 async probeModio(access){
  const listed=await this.modioRequest(access,'/games',{name_id:'hf2',_limit:2});
  if(!Array.isArray(listed.data)||listed.data.length!==1||listed.result_total>1)throw new Error('House Flipper 2 wurde über diesen Zugang nicht eindeutig gefunden. Bitte API-Pfad und Zugriffsrechte prüfen.');
  const match=listed.data[0];if(!numeric(match.id)||match.name_id!=='hf2')throw new Error('Die gefundene Spielkennung gehört nicht zu House Flipper 2.');
  const g=await this.modioRequest(access,'/games/'+match.id);
  this.checkModioGame(g,match.id);
  const mods=await this.modioRequest(access,'/games/'+g.id+'/mods',{_limit:1});
  if(!Array.isArray(mods.data)||mods.data.some(m=>m.game_id!==g.id))throw new Error('Der Kartenkatalog hat keine gültige House-Flipper-2-Antwort geliefert.');
  return{gameId:g.id};
 }
 checkModioGame(g,id){
  if(!g||!numeric(g.id)||g.id!==numeric(id)||g.name_id!=='hf2')throw new Error('Der mod.io-Zugang gehört nicht zu House Flipper 2 (hf2).');
  if(!Number.isInteger(g.api_access_options)||!(g.api_access_options&1))throw new Error('House Flipper 2 erlaubt über diesen Zugang keine Drittanbieter-API. Bitte den internen Browser nutzen.');
  return g;
 }
 async modio(endpoint,params={}){
  const a=this.getAccess('modio'),id=numeric(a.modioGameId);
  if(!id)throw new Error('Bitte den mod.io-Zugang in den Einstellungen prüfen und verbinden. House Flipper 2 wird automatisch erkannt.');
  if(endpoint!==''&&!/^\/(?:mods(?:\/[1-9][0-9]*(?:\/files(?:\/[1-9][0-9]*)?)?)?)?$/.test(endpoint))throw new Error('Ungültiger Karten-Endpunkt.');
  return this.modioRequest(a,'/games/'+id+endpoint,params);
 }
 async modioGame(){return this.checkModioGame(await this.modio(''),this.getAccess('modio').modioGameId);}
 modioFile(f,g){return{id:numeric(f?.id),name:text(f?.filename,240),version:text(f?.version,100),available:!!numeric(f?.id)&&!(g.api_access_options&12),warning:(g.api_access_options&12)?'Dieser Download benötigt eine Anmeldung oder einen Kauf. Bitte im Browser herunterladen.':''};}
 async cfRequest(endpoint,params={}){const key=this.getAccess('curseforge').curseforgeKey;if(!key)throw new Error('Für die CurseForge-API ist ein genehmigter eigener Schlüssel nötig. Die Kartenquelle bleibt im Browser nutzbar.');return this.catalog.request('https://api.curseforge.com'+endpoint+(Object.keys(params).length?'?'+new URLSearchParams(params):''),{headers:{'x-api-key':key},maxBytes:4*1024*1024,timeout:25000});}
 async cfGame(){
  if(this.cf&&this.cf.until>Date.now())return this.cf;
  const matches=[];for(let index=0;index<500;index+=50){const r=await this.cfRequest('/v1/games',{index,pageSize:50});if(!Array.isArray(r.data))throw new Error('Unbekanntes CurseForge-Spieleverzeichnis.');matches.push(...r.data.filter(g=>g.slug==='minecraft'&&normalizeName(g.name)==='minecraft'));if(r.data.length<50||matches.length)break;}
  if(matches.length!==1||!numeric(matches[0].id))throw new Error('Minecraft konnte in der CurseForge-API nicht eindeutig zugeordnet werden.');
  const gameId=matches[0].id,r=await this.cfRequest('/v1/categories',{gameId,classesOnly:true});
  const classes=r.data?.filter(c=>c.gameId===gameId&&c.isClass===true&&c.slug==='worlds');
  if(classes?.length!==1||!numeric(classes[0].id))throw new Error('Die Kartenklasse ist in der CurseForge-API nicht eindeutig verfügbar.');
  return this.cf={gameId,classId:classes[0].id,until:Date.now()+ttl};
 }
 cfFile(f){return{id:numeric(f?.id),name:text(f?.fileName,240),version:text(f?.displayName,150),gameVersions:Array.isArray(f?.gameVersions)?f.gameVersions.filter(x=>typeof x==='string').slice(0,100):[],available:f?.isAvailable===true&&f.isEarlyAccessContent!==true&&!!publicUrl(f?.downloadUrl),warning:!f?.downloadUrl||f.isAvailable!==true||f.isEarlyAccessContent===true?'Der Autor oder Anbieter stellt keinen Direktdownload bereit. Bitte den Browser verwenden.':''};}
 async search({gameId,source,query=''}){
  if(typeof query!=='string'||query.length>300)throw new Error('Kartensuche auf 300 Zeichen begrenzt.');
  const available=this.sources(gameId),wanted=source&&source!=='all'?available.filter(s=>s.id===source&&s.mode==='api'):available.filter(s=>s.mode==='api');
  if(!wanted.length)return{items:[],warnings:['Für diese Quelle ist kein direkter API-Zugang eingerichtet. Öffne die Kartenquelle im internen Browser.']};
  const items=[],warnings=[];
  for(const s of wanted)try{
   if(s.id==='modio-maps'&&gameId==='houseflipper2'){
    const g=await this.modioGame(),r=await this.modio('/mods',{_limit:40,_sort:'-downloads_total',...(query?{_q:query}:{})});if(!Array.isArray(r.data))throw new Error('Unbekannte mod.io-Katalogantwort.');
    for(const m of r.data.slice(0,40)){if(!numeric(m.id)||m.game_id!==g.id||m.status!==1||m.visible!==1)continue;const slug=text(m.name_id,150);if(!/^[a-z0-9][a-z0-9-]*$/.test(slug))continue;items.push(this.keep(s.id,gameId,{id:m.id,name:text(m.name,200),description:text(m.summary||m.description_plaintext),url:`https://mod.io/g/hf2/m/${slug}`,icon:publicUrl(m.logo?.thumb_320x180)||'',author:text(m.submitted_by?.username,100)},this.modioFile(m.modfile,g)));}
   }else if(s.id==='curseforge-worlds'&&gameId==='minecraft'){
    const g=await this.cfGame(),r=await this.cfRequest('/v1/mods/search',{gameId:g.gameId,classId:g.classId,pageSize:40,searchFilter:query,sortField:2,sortOrder:'desc'});if(!Array.isArray(r.data))throw new Error('Unbekannte CurseForge-Katalogantwort.');
    for(const m of r.data.slice(0,40)){if(m.gameId!==g.gameId||m.classId!==g.classId||!numeric(m.id)||m.isAvailable===false)continue;const f=m.latestFiles?.find(f=>f.modId===m.id&&/\.zip$/i.test(f.fileName||''));const file=this.cfFile(f);if(m.allowModDistribution===false){file.available=false;file.warning='Der Autor erlaubt diesen Direktdownload nicht. Bitte im Browser herunterladen.';}items.push(this.keep(s.id,gameId,{id:m.id,name:text(m.name,200),description:text(m.summary),url:publicUrl(m.links?.websiteUrl)||s.url,icon:publicUrl(m.logo?.thumbnailUrl)||'',author:text(m.authors?.map(x=>x.name).join(', '),200)},file));}
   }
  }catch(e){warnings.push(`${s.name}: ${String(e.message).replace(/([?&]api_key=)[^&\s]+/g,'$1[entfernt]')}`);}
  return{items,warnings};
 }
 async resolve({gameId,resultId,fileId}){
  const h=this.handles.get(resultId);if(!h||h.gameId!==gameId||h.until<Date.now()||String(h.fileId)!==String(fileId))throw new Error('Kartentreffer abgelaufen oder verändert. Bitte erneut suchen.');
  if(h.provider==='modio-maps'){
   const g=await this.modioGame();if(g.api_access_options&12)throw new Error('Dieser Download benötigt eine Anmeldung oder einen Kauf; bitte den Browser verwenden.');
   const m=await this.modio('/mods/'+h.projectId),f=await this.modio('/mods/'+h.projectId+'/files/'+numeric(fileId));
   if(m.id!==h.projectId||m.game_id!==g.id||m.status!==1||m.visible!==1||f.mod_id!==m.id||f.id!==h.fileId||!publicUrl(f.download?.binary_url))throw new Error('Diese genaue Hausdatei ist nicht mehr direkt verfügbar.');
   if(!/\.(?:zip|house)$/i.test(f.filename)||!Number.isSafeInteger(f.filesize)||f.filesize<1)throw new Error('Die Datei ist kein unterstütztes Kartenformat.');
   return{name:text(m.name,200),source:h.provider,url:`https://mod.io/g/hf2/m/${m.name_id}`,filename:f.filename,downloadUrl:f.download.binary_url,hashes:f.filehash?.md5?{md5:f.filehash.md5}:{},projectId:m.id,version:String(f.version||f.id)};
  }
  if(h.provider==='curseforge-worlds'){
   const g=await this.cfGame(),m=(await this.cfRequest('/v1/mods/'+h.projectId)).data,f=(await this.cfRequest(`/v1/mods/${h.projectId}/files/${numeric(fileId)}`)).data;
   if(m?.id!==h.projectId||m.gameId!==g.gameId||m.classId!==g.classId||m.allowModDistribution===false||f?.modId!==m.id||f.id!==h.fileId||m.isAvailable===false||f.isAvailable!==true||f.isEarlyAccessContent===true||!publicUrl(f.downloadUrl)||!/\.zip$/i.test(f.fileName))throw new Error('Dieser Direktdownload ist nicht mehr freigegeben. Bitte die Originalquelle im Browser verwenden.');
   const hashes={};for(const h of f.hashes||[])if(h.algo===1)hashes.sha1=h.value;else if(h.algo===2)hashes.md5=h.value;
   return{name:text(m.name,200),source:h.provider,url:publicUrl(m.links?.websiteUrl),filename:f.fileName,downloadUrl:f.downloadUrl,hashes,projectId:m.id,version:String(f.id),gameVersions:f.gameVersions||[]};
  }
  throw new Error('Unbekannte Kartenquelle.');
 }
}
module.exports={MapCatalog,mapSources,numeric};
