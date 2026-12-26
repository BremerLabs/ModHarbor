'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {atomicJSON,readJSON,safeFile}=require('./files');
const {registry,gameIdFor,normalizeName}=require('./games');
const {canonicalGameId,installation,samePath}=require('./satisfactory-game');
const DAY=24*60*60*1000;
function parseVdf(input){
 if(typeof input!=='string'||Buffer.byteLength(input)>2*1024*1024)throw new Error('Spielmanifest ist zu groß.');
 const tokens=[];let i=0;
 while(i<input.length){if(/\s/.test(input[i])){i++;continue;}if(input.slice(i,i+2)==='//'){i=input.indexOf('\n',i);if(i<0)break;continue;}
  const c=input[i++];if(c==='{'||c==='}'){tokens.push(c);continue;}if(c!=='"')throw new Error('Ungültiges Spielmanifest.');
  let s='',closed=false;while(i<input.length){const ch=input[i++];if(ch==='"'){closed=true;break;}if(ch==='\\'){const next=input[i++];if(next==='\\'||next==='"')s+=next;else s+='\\'+(next||'');}else s+=ch;if(s.length>4096)throw new Error('Manifestwert zu lang.');}if(!closed)throw new Error('Unvollständiges Spielmanifest.');tokens.push({value:s});if(tokens.length>100000)throw new Error('Zu viele Manifestwerte.');
 }
 let n=0;function object(depth=0,inner=false){if(depth>16)throw new Error('Spielmanifest zu tief verschachtelt.');const out=Object.create(null);while(n<tokens.length){if(tokens[n]==='}'){if(!inner)throw new Error('Unerwartetes Manifestende.');n++;return out;}const key=tokens[n++];if(!key||typeof key!=='object')throw new Error('Ungültiger Manifestname.');if(Object.hasOwn(out,key.value))throw new Error('Mehrdeutiges Spielmanifest.');const v=tokens[n++];if(v==='{')out[key.value]=object(depth+1,true);else if(v&&typeof v==='object')out[key.value]=v.value;else throw new Error('Ungültiger Manifestwert.');}if(inner)throw new Error('Unvollständiges Spielmanifest.');return out;}return object();
}
async function boundedFile(file,max=2*1024*1024){const s=await fs.lstat(file);if(!s.isFile()||s.isSymbolicLink()||s.size>max)throw new Error('Manifest ist keine reguläre begrenzte Datei.');return fs.readFile(file,'utf8');}
function localRoot(folder){
 if(typeof folder!=='string'||/[\x00-\x1f]/.test(folder)||/^[\\/]{2}/.test(folder))return false;
 return process.platform==='win32'?/^[a-z]:[\\/]/i.test(folder):path.isAbsolute(folder);
}
async function directory(folder){if(!localRoot(folder))return false;const s=await fs.lstat(folder).catch(()=>null);if(!s?.isDirectory()||s.isSymbolicLink())return false;const canonical=path.resolve(await fs.realpath(folder)),supplied=path.resolve(folder);return process.platform==='win32'?canonical.toLowerCase()===supplied.toLowerCase():canonical===supplied;}
async function discoverInstalled({steamRoots=[],epicRoots=[],onlySatisfactory=false}={}){
 const candidates=[];
 async function acceptSatisfactory(folder,store){
   const info=await installation(folder,store);
   if(!candidates.some(c=>samePath(c.folder,folder)))candidates.push({id:'satisfactory',steamId:'526870',name:'Satisfactory',...info});
 }
 const found=new Map(),warnings=[],roots=new Set(steamRoots.filter(localRoot).map(s=>path.resolve(s)));
 for(const root of [...roots])try{const raw=parseVdf(await boundedFile(path.join(root,'steamapps','libraryfolders.vdf')));const libs=raw.libraryfolders||raw.LibraryFolders||{};for(const [k,v] of Object.entries(libs)){const p=typeof v==='string'?v:v.path;if(/^\d+$/.test(k)&&localRoot(p))roots.add(path.resolve(p));}}catch(e){if(e.code!=='ENOENT')warnings.push('Eine Steam-Bibliotheksliste konnte nicht gelesen werden: '+e.message);}
 let count=0;
 for(const root of [...roots].slice(0,40)){
  const apps=path.join(root,'steamapps'),names=await fs.readdir(apps).catch(()=>[]);
  for(const filename of names.sort()){if(onlySatisfactory&&filename!=='appmanifest_526870.acf')continue;const match=/^appmanifest_([1-9][0-9]{0,10})\.acf$/.exec(filename);if(!match)continue;if(++count>500){warnings.push('Erkennung auf 500 Steam-Manifeste begrenzt.');break;}
   try{const a=parseVdf(await boundedFile(path.join(apps,filename))).AppState;if(!a||a.appid!==match[1]||typeof a.name!=='string'||!a.name.trim()||a.name.length>200)throw new Error('Spielkennung oder Name ungültig.');if(a.appid==='228980'||/Steamworks.*Redistributables/i.test(a.name))continue;const dir=a.installdir;if(typeof dir!=='string'||!dir||dir==='.'||dir==='..'||/[\\/\x00-\x1f]/.test(dir))throw new Error('Ungültiger Installationspfad.');const folder=path.join(apps,'common',dir);if(!await directory(folder))throw new Error('Installationsordner fehlt oder ist verknüpft.');const id=gameIdFor({steamId:a.appid,name:a.name});if(id==='satisfactory'){
     if(a.StateFlags!=null&&!(Number(a.StateFlags)&4))throw Error('Satisfactory ist noch nicht vollständig installiert.');
     await acceptSatisfactory(folder,'steam');continue;
   }
   if(!found.has(id))found.set(id,{id,name:a.name,steamId:a.appid,folder,stores:['steam']});}catch(e){warnings.push(`${filename}: ${e.message}`);}
  }
 }
 for(const root of epicRoots.filter(localRoot).slice(0,20))for(const filename of (await fs.readdir(root).catch(()=>[])).filter(s=>s.endsWith('.item')).sort().slice(0,500)){
  try{const a=JSON.parse(await boundedFile(path.join(root,filename)));if(a.bIsIncompleteInstall||a.bIsApplication!==true)continue;const isSatisfactory=['satisfactory','satisfactoryearlyaccess','satisfactoryexperimental'].includes(normalizeName(a.DisplayName))||/^FactoryGameEGS\.exe$/i.test(a.LaunchExecutable||'');
   if(onlySatisfactory&&!isSatisfactory)continue;
   if(typeof a.DisplayName!=='string'||!a.DisplayName.trim()||a.DisplayName.length>200||typeof a.InstallLocation!=='string'||!await directory(a.InstallLocation))throw new Error('Epic-Spielname oder Installationsordner ungültig.');if(isSatisfactory){await acceptSatisfactory(a.InstallLocation,'epic');continue;}
   const name=a.DisplayName;let existing=[...found.values()].find(g=>normalizeName(g.name)===normalizeName(name));const id=existing?.id||gameIdFor({name});if(existing)existing.stores=[...new Set([...existing.stores,'epic'])];else found.set(id,{id,name,folder:a.InstallLocation,stores:['epic']});}catch(e){warnings.push(`${filename}: ${e.message}`);}
 }
 if(candidates.length===1)found.set('satisfactory',candidates[0]);
 if(candidates.length>1)warnings.unshift('Mehrere Satisfactory-Installationen gefunden. Bitte den gewünschten Spielordner auswählen. Eine bestehende Auswahl bleibt erhalten.');
 return {games:[...found.values()],warnings:warnings.slice(0,60)};

}
function exactGame(rows,name,getName){const wanted=normalizeName(name);const matches=rows.filter(g=>normalizeName(getName(g))===wanted);return matches.length===1?matches[0]:null;}
class GameLibrary{
  constructor({dataDir,catalog,gameRegistry=registry}){this.dataDir=dataDir;this.catalog=catalog;this.registry=gameRegistry;this.index=path.join(dataDir,'games.json');this.cache=path.join(dataDir,'source-directories.json');this.directories=null;this.pending=null;this.saves=Promise.resolve();this.lastSavedJSON=null;}
 async load(legacy={},profileGames=[]){
  const bytes=await fs.readFile(this.index).catch(e=>e.code==='ENOENT'?null:Promise.reject(e));let saved=[];
  try{saved=bytes?JSON.parse(bytes):[];}catch{throw new Error('Die gespeicherte Spieleliste (games.json) ist beschädigt.');}
  if(!Array.isArray(saved)||saved.length>1000)throw new Error('Gespeicherte Spieleliste ist ungültig.');
  if(saved.some(g=>typeof g.added!=='boolean')){
   const backup=await safeFile(this.dataDir,'backups/games-before-0.1.17.json',true);await fs.mkdir(path.dirname(backup),{recursive:true});let handle,created=false;
   try{handle=await fs.open(backup,'wx',0o600);created=true;await handle.writeFile(bytes);await handle.sync();}
   catch(e){if(created){await handle?.close();handle=null;await fs.rm(backup,{force:true}).catch(()=>{});}if(e.code!=='EEXIST')throw e;const original=await readJSON(backup,null);if(!Array.isArray(original))throw new Error('Die bestehende Spiele-Sicherung ist ungültig. Sie wurde nicht ersetzt.');}
   finally{await handle?.close();}
  }
  profileGames=profileGames.map(canonicalGameId);
  const old=saved.filter(g=>canonicalGameId(g.id)==='satisfactory');
  const current=old.find(g=>g.id==='satisfactory')||old[0];
  // 0.1.91 cached the private build's API restriction as a successful source check.
  if(Array.isArray(current?.sourceWarnings)){
   const warnings=current.sourceWarnings.filter(w=>w!=='FICSIT.app erlaubt seine API nur für quelloffene Anwendungen. Bitte die Website oder den offiziellen Manager verwenden. Vorhandene Profile bleiben nutzbar.');
   if(warnings.length!==current.sourceWarnings.length){current.sourceWarnings=warnings;current.sourceCheckedAt='';}
  }
  const explicitlyHidden=current?.added===false&&Boolean(current.folder||current.detected);
  for(const g of saved){
   if(g!==current&&canonicalGameId(g.id)==='satisfactory')continue;
   this.registry.register({...g,added:typeof g.added==='boolean'?g.added:Boolean(g.folder||profileGames.includes(canonicalGameId(g.id)))});
  }
  this.satisfactoryHidden=explicitlyHidden;
  if(current?.id&&current.id!=='satisfactory')saved=saved.map(g=>g===current?{...g,id:'satisfactory'}:g);
  if(!legacy.satisfactory&&legacy['steam-526870'])legacy={...legacy,satisfactory:legacy['steam-526870']};
   for(const g of this.registry.list()){const folder=g.folder||legacy[g.id]?.folder;if(folder||profileGames.includes(g.id))this.registry.register({...g,...(folder?{folder}:{}),added:g.added||!saved.some(x=>x.id===g.id&&x.added===false)});}
   const selected=this.registry.get('satisfactory');
   if(selected?.folder){
    try{this.registry.register({...selected,...await installation(selected.folder)});}
    catch(e){this.registry.register({...selected,configured:false,detected:false,build:'',gameVersion:'',sourceWarnings:[e.message]});}
   }
   this.lastSavedJSON=bytes?JSON.stringify(JSON.parse(bytes)):null;
  return this.registry.list();
 }
 async autoDetectSatisfactory(options={}){
   const previous=this.registry.get('satisfactory');
   if(previous?.folder||this.satisfactoryHidden)return previous;
   const result=await discoverInstalled({...options,onlySatisfactory:true});
   const candidate=result.games[0];
   if(candidate)return this.add({...previous,...candidate,added:true,detected:true});
   if(result.warnings.length)this.registry.register({...previous,sourceWarnings:result.warnings});
   return this.registry.get('satisfactory');
 }
  async save(){const task=this.saves.then(async()=>{const all=this.registry.list(),serialized=JSON.stringify(all);if(serialized===this.lastSavedJSON)return all;await atomicJSON(this.index,all);this.lastSavedJSON=serialized;return all;});this.saves=task.catch(()=>{});return task;}
  async add(raw){const task=this.saves.then(async()=>{if(canonicalGameId(raw.id)==='satisfactory'&&raw.folder){
    try{raw={...raw,...await installation(raw.folder)};}
    catch(e){
      if(raw.added!==false||!samePath(raw.folder,this.registry.get('satisfactory')?.folder||'.'))throw e;
      raw={...raw,detected:false,build:'',gameVersion:'',sourceWarnings:[e.message]};
    }
   }
   const game=this.registry.register(raw,false),all=this.registry.list();if(!all.some(g=>g.id===game.id)&&all.length>=1000)throw new Error('Die Spielebibliothek ist auf 1000 Einträge begrenzt.');const next=all.some(g=>g.id===game.id)?all.map(g=>g.id===game.id?game:g):[...all,game];await atomicJSON(this.index,next);this.lastSavedJSON=JSON.stringify(next);return this.registry.register(game);});this.saves=task.catch(()=>{});return task;}
 async select(id,added=true){const g=this.registry.get(id);if(!g)throw new Error('Spiel nicht gefunden.');if(typeof added!=='boolean')throw new Error('Ungültige Spieleauswahl.');return this.add({...g,added});}
 async manual({name,folder,platform='manual'}){if(!['steam','epic','gog','xbox','other','manual'].includes(platform))throw new Error('Ungültiger Spiele-Client.');if(!await directory(folder))throw new Error('Bitte einen vorhandenen Spielordner ohne Verknüpfung wählen.');const same=this.registry.list().filter(g=>normalizeName(g.name)===normalizeName(name));if(same.length>1)throw new Error('Spielname ist mehrdeutig. Bitte das vorhandene Spiel auswählen.');const prior=same[0];
   if(prior?.id==='satisfactory'){
     const details=await installation(folder,platform==='manual'?null:platform);
     return this.add({...prior,...details,added:true,detected:true,sourceWarnings:[]});
   }
   const game=await this.add({...prior,id:prior?.id||gameIdFor({name}),name,folder,steamId:prior?.steamId||null,added:true,platform,stores:[platform]});return this.resolveSources(game.id);}
 async addSource(id,source){const game=this.registry.get(id);if(!game)throw new Error('Spiel nicht gefunden.');return this.add({...game,extraSources:[...(game.extraSources||[]),source]});}
 async addMapSource(id,source){const game=this.registry.get(id);if(!game||!game.maps)throw new Error('Dieses Spiel hat noch keinen Kartenadapter.');return this.add({...game,extraMapSources:[...(game.extraMapSources||[]),source]});}
 async directoryData(deadline=Date.now()+35000){
  if(this.pending)return this.pending;
  this.pending=(async()=>{
   if(!this.directories)this.directories=await readJSON(this.cache,null);
   if(this.directories&&Array.isArray(this.directories.thunder)&&Array.isArray(this.directories.workshop)&&Array.isArray(this.directories.warnings)&&Date.now()-this.directories.at<DAY)return this.directories;
   if(this.directories&&this.lastDirectoryAttempt&&Date.now()-this.lastDirectoryAttempt<60000)return this.directories;
   this.lastDirectoryAttempt=Date.now();
   const warnings=[],next={at:Date.now(),thunder:[],workshop:require('./workshop-games.json'),warnings};
   const r=await Promise.allSettled([
    (async()=>{let url='https://thunderstore.io/api/experimental/community/';const seen=new Set();for(let n=0;url&&n<20;n++){if(Date.now()>=deadline)throw new Error('Zeitlimit der Quellenverzeichnisse erreicht.');if(seen.has(url))throw new Error('Wiederholte Thunderstore-Verzeichnisseite.');seen.add(url);const u=new URL(url);if(u.origin!=='https://thunderstore.io'||u.pathname!=='/api/experimental/community/')throw new Error('Ungültige Thunderstore-Verzeichnisseite.');const d=await this.catalog.request(url,{maxBytes:2*1024*1024,timeout:Math.max(100,Math.min(15000,deadline-Date.now()))});if(!Array.isArray(d.results))throw new Error('Unbekanntes Spieleverzeichnis.');next.thunder.push(...d.results.filter(g=>typeof g.name==='string'&&/^[a-z0-9][a-z0-9-]{0,100}$/.test(g.identifier)).map(g=>({name:g.name.slice(0,200),id:g.identifier})));url=d.pagination?.next_link||null;}if(url)warnings.push('Thunderstore-Spieleverzeichnis wurde begrenzt.');})(),

   ]);r.forEach((v,i)=>{if(v.status==='rejected'){warnings.push(`${['Thunderstore','ModWorkshop'][i]}: ${v.reason.message}`);next[i?'workshop':'thunder']=this.directories?.[i?'workshop':'thunder']||[];}});
   if(r.every(v=>v.status==='rejected'))next.at=0;this.directories=next;await atomicJSON(this.cache,next);return next;
  })();try{return await this.pending;}finally{this.pending=null;}
 }
 async resolveSources(id,{force=false,deadline=Date.now()+60000}={}){
  const g=this.registry.get(id);if(!g)throw new Error('Spiel nicht gefunden.');
  if(!force&&g.sourceCheckedAt&&Date.now()-Date.parse(g.sourceCheckedAt)<DAY)return structuredClone(g);
  if(Date.now()>=deadline)return this.add({...g,sourceWarnings:['Quellen noch nicht geprüft. Bitte beim Spiel „Quellen prüfen“ wählen.']});
  if(g.id==='satisfactory'){
   const warnings=[];
   try{
    const reply=await this.catalog.request('https://api.ficsit.app/v2/query',{method:'POST',
     body:{query:'{getModByReference(modReference:"SML"){mod_reference latestVersions{release{id version}}}}'},
     timeout:Math.min(12000,Math.max(100,deadline-Date.now())),maxBytes:512*1024});
    const mod=reply?.data?.getModByReference;
    if(reply?.errors?.length||mod?.mod_reference!=='SML'||!mod.latestVersions?.release?.id||!/^\d+\.\d+\.\d+/.test(mod.latestVersions?.release?.version))throw Error();
   }catch{warnings.push('FICSIT.app hat keine gültige Antwort für den Satisfactory Mod Loader geliefert. Bitte die Verbindung prüfen und erneut versuchen.');}
   return this.add({...g,sourceCheckedAt:warnings.length?'':new Date().toISOString(),sourceWarnings:warnings});
  }
  const dirs=await this.directoryData(Math.min(deadline,Date.now()+35000)),bindings={...g.bindings},warnings=[...dirs.warnings];
  const th=exactGame(dirs.thunder,g.name,x=>x.name);if(th)bindings.thunderstore=th.id;
  const bySteam=g.steamId?dirs.workshop.filter(x=>x.steamId===g.steamId):[];const mw=bySteam.length===1?bySteam[0]:exactGame(dirs.workshop.filter(x=>!g.steamId||!x.steamId||x.steamId===g.steamId),g.name,x=>x.name);if(mw)bindings.modworkshop=mw.id;
  const r=await Promise.allSettled([
   (async()=>{if(bindings.nexus)return;if(Date.now()>=deadline)throw new Error('Zeitlimit erreicht; Quellen beim Spiel erneut prüfen.');const d=await this.catalog.request('https://api.nexusmods.com/v2/graphql',{method:'POST',body:{query:'query($filter: GamesSearchFilter) { games(filter: $filter, count: 30, offset: 0) { nodes { id name domainName } } }',variables:{filter:{name:[{value:g.name,op:'WILDCARD'}]}}},maxBytes:1024*1024,timeout:Math.max(100,Math.min(18000,deadline-Date.now()))});if(d.errors?.length||!Array.isArray(d.data?.games?.nodes))throw new Error('Spielverzeichnis nicht verfügbar.');const m=exactGame(d.data.games.nodes,g.name,x=>x.name);if(m&&/^[a-z0-9][a-z0-9-]{0,100}$/.test(m.domainName))bindings.nexus=m.domainName;})(),
   (async()=>{if(bindings.gamebanana)return;if(Date.now()>=deadline)throw new Error('Zeitlimit erreicht; Quellen beim Spiel erneut prüfen.');const p=new URLSearchParams({_sSearchString:g.name,_sModelName:'Game'});const d=await this.catalog.request('https://gamebanana.com/apiv11/Util/Search/Results?'+p,{maxBytes:2*1024*1024,timeout:Math.max(100,Math.min(18000,deadline-Date.now()))});if(!Array.isArray(d._aRecords))throw new Error('Spielverzeichnis nicht verfügbar.');const m=exactGame(d._aRecords.filter(x=>x._sModelName==='Game'),g.name,x=>x._sName);if(m&&Number.isSafeInteger(m._idRow)&&m._idRow>0)bindings.gamebanana=m._idRow;})()
  ]);r.forEach((v,i)=>{if(v.status==='rejected')warnings.push(`${['Nexus','GameBanana'][i]}: ${v.reason.message}`);});
  return this.add({...g,bindings,sourceCheckedAt:warnings.length?'':new Date().toISOString(),sourceWarnings:warnings});
 }
 async detect(options){const deadline=Date.now()+60000;const result=await discoverInstalled(options);for(const raw of result.games){
   const prior=this.registry.get(raw.id);
   if(raw.id==='satisfactory'&&prior?.folder&&!samePath(prior.folder,raw.folder)){
     result.warnings.unshift('Eine weitere Satisfactory-Installation wurde erkannt. Der bisherige Spielordner bleibt ausgewählt.');
     continue;
   }
   await this.add({...raw,added:prior?.added||false,detected:true,platform:raw.stores[0]});
  }const detected=result.games.map(g=>g.id);let cursor=0;await Promise.all(Array.from({length:Math.min(3,detected.length)},async()=>{while(cursor<detected.length){const id=detected[cursor++];await this.resolveSources(id,{deadline}).catch(e=>result.warnings.push(this.registry.get(id).name+': '+e.message));}}));return {games:this.registry.list(),found:detected.length,warnings:result.warnings.slice(0,60)};}
}
module.exports={localRoot,GameLibrary,discoverInstalled,parseVdf,exactGame,directory};
