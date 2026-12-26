'use strict';
// Import only data. No exported launcher arguments, paths, scripts or account data.
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const AdmZip=require('adm-zip');
const {validateZip,stableModId}=require('./installer'),{validateManifest,validateSpec}=require('./profiles');
const {safeArchivePath,sha256,scanWithDefender,LIMITS}=require('./safety'),{atomicJSON}=require('./files');
const {bindingFor,requireGame,assertInstallable}=require('./games'),{Groups}=require('./groups');
const scalar=v=>{const s=v.trim();if(s.startsWith('"')){const value=JSON.parse(s);if(typeof value!=='string')throw Error('Ungültiger Exporttext.');return value;}if(s.startsWith("'")){if(!s.endsWith("'"))throw Error('Ungültiger Exporttext.');return s.slice(1,-1).replace(/''/g,"'");}if(!s||/[\x00-\x1f]|[:{}\[\]]|^[!&*|>]/.test(s))throw Error('Diese YAML-Schreibweise im r2modman-Export wird nicht unterstützt.');return s;};
function r2data(text){
 if(text.trim().startsWith('{'))return JSON.parse(text);
 const result={mods:[]};let current=null,inVersion=false;
 for(const line of text.replace(/^\uFEFF/,'').split(/\r?\n/)){if(!line.trim()||/^\s*#/.test(line))continue;let m;
  if((m=line.match(/^profileName:\s*(.+)$/))){result.profileName=scalar(m[1]);continue;}
  if(/^mods:\s*(?:\[\])?\s*$/.test(line))continue;
  if((m=line.match(/^\s{2}- name:\s*(.+)$/))){current={name:scalar(m[1]),version:{},enabled:true};result.mods.push(current);inVersion=false;continue;}
  if(current&&/^\s{4}version:\s*$/.test(line)){inVersion=true;continue;}
  if(current&&(m=line.match(/^\s{6}(major|minor|patch):\s*(\d+)\s*$/))&&inVersion){current.version[m[1]]=Number(m[2]);continue;}
  if(current&&(m=line.match(/^\s{4}enabled:\s*(true|false)\s*$/))){current.enabled=m[1]==='true';inVersion=false;continue;}
  throw Error('Unbekannte YAML-Struktur im r2modman-Export. Bitte erneut als Profildatei exportieren.');
 }
 return result;
}
function plain(v,max=120){if(typeof v!=='string'||!v.trim()||v.length>max||/[\x00-\x1f]/.test(v))throw Error('Ungültiger Text im Modpack.');return v.trim();}
async function readExport(file){
 const stat=await fs.lstat(file);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>LIMITS.download)throw Error('Ungültige oder zu große Exportdatei.');
 const h=await fs.open(file,'r');try{const bytes=Buffer.alloc(stat.size+1);let at=0;while(at<bytes.length){const r=await h.read(bytes,at,bytes.length-at,null);if(!r.bytesRead)break;at+=r.bytesRead;}if(at!==stat.size||(await h.stat()).size!==stat.size)throw Error('Exportdatei wurde während des Lesens verändert.');return bytes.subarray(0,at);}finally{await h.close();}
}
async function downloadThunderstoreCode(code,fetchImpl=globalThis.fetch){
 const key=String(code||'').trim();
 if(!/^[A-Za-z0-9_-]{4,128}$/.test(key))throw Error('Ungültiger Thunderstore-Profilcode.');
 const signal=AbortSignal.timeout(20000),endpoint='https://thunderstore.io/api/experimental/legacyprofile/get/'+key+'/';
 const get=async(url,redirect)=>{try{return await fetchImpl(url,{redirect,signal});}catch(error){throw Error('Thunderstore-Profil konnte nicht geladen werden: '+(error.cause?.message||error.message));}};
 let response=await get(endpoint,'manual');
 if([301,302,307,308].includes(response.status)){
  const location=response.headers.get('location');if(!location)throw Error('Thunderstore hat kein Downloadziel angegeben.');
  const target=new URL(location,endpoint);
  if(target.protocol!=='https:'||target.hostname!=='ccdn.thunderstore.io'||target.port||target.username||target.password||target.hash||target.pathname!=='/live/modpacks/legacyprofile/'+key)throw Error('Thunderstore hat ein unerwartetes Downloadziel angegeben.');
  await response.body?.cancel();
  response=await get(target.toString(),'error');
 }
 if(!response.ok)throw Error(response.status===404?'Dieser Thunderstore-Profilcode wurde nicht gefunden.':'Thunderstore-Profil konnte nicht geladen werden (HTTP '+response.status+').');
 const maxBody=32*1024*1024,declared=Number(response.headers.get('content-length'));
 if(Number.isFinite(declared)&&declared>maxBody)throw Error('Thunderstore-Profilcode ist zu groß.');
 if(!response.body)throw Error('Thunderstore hat keine Profildaten geliefert.');
 const chunks=[];let size=0;
 for await(const chunk of response.body){size+=chunk.length;if(size>maxBody)throw Error('Thunderstore-Profilcode ist zu groß.');chunks.push(Buffer.from(chunk));}
 const payload=Buffer.concat(chunks,size).toString('utf8');
 if(!payload.startsWith('#r2modman\n'))throw Error('Der Code enthält kein unterstütztes r2modman-Profil.');
 const encoded=payload.slice('#r2modman\n'.length).trim();
 if(!encoded||encoded.length%4||!/^[A-Za-z0-9+/]*={0,2}$/.test(encoded))throw Error('Thunderstore-Profilcode enthält ungültige Daten.');
 const bytes=Buffer.from(encoded,'base64');
 if(bytes.length>20_000_000||bytes.toString('base64')!==encoded)throw Error('Thunderstore-Profilcode enthält ungültige oder zu große Daten.');
 return bytes;
}
async function downloadCurseForgeCode(input,fetchImpl=globalThis.fetch){
 const supplied=String(input||'').trim();
 const match=supplied.match(/^https:\/\/(?:www\.)?curseforge\.com\/minecraft\/share\/([A-Za-z0-9_-]{4,128})\/?$/i);
 const code=match?match[1]:supplied;
 if(!/^[A-Za-z0-9_-]{4,128}$/.test(code))throw Error('Ungültiger CurseForge-Profilcode. Bitte nur den Code oder den Minecraft-Freigabelink eingeben.');
 const endpoint='https://api.curseforge.com/v1/shared-profile/'+encodeURIComponent(code),signal=AbortSignal.timeout(30000);
 const get=async(url,redirect)=>{try{return await fetchImpl(url,{redirect,signal});}catch(error){throw Error('CurseForge-Profil konnte nicht geladen werden: '+(error.cause?.message||error.message));}};
 let response=await get(endpoint,'manual');
 if([301,302,307,308].includes(response.status)){
  const location=response.headers.get('location');if(!location)throw Error('CurseForge hat kein Downloadziel angegeben.');
  const target=new URL(location,endpoint);
  if(target.protocol!=='https:'||target.hostname!=='shared-profile-media.forgecdn.net'||target.port||target.username||target.password||target.hash||!/^\/[a-f0-9-]{36}\.zip$/i.test(target.pathname))throw Error('CurseForge hat ein unerwartetes Downloadziel angegeben.');
  await response.body?.cancel();response=await get(target.toString(),'error');
 }
 if(!response.ok)throw Error(response.status===404?'Dieser CurseForge-Profilcode wurde nicht gefunden oder ist abgelaufen.':'CurseForge-Profil konnte nicht geladen werden (HTTP '+response.status+').');
 const maxBody=32*1024*1024,declared=Number(response.headers.get('content-length'));
 if(Number.isFinite(declared)&&declared>maxBody)throw Error('Der CurseForge-Code ist größer als 32 MiB. Bitte das Profil als ZIP-Datei importieren.');
 if(!response.body)throw Error('CurseForge hat keine Profildaten geliefert.');
 const chunks=[];let size=0;
 for await(const chunk of response.body){size+=chunk.length;if(size>maxBody)throw Error('Der CurseForge-Code ist größer als 32 MiB. Bitte das Profil als ZIP-Datei importieren.');chunks.push(Buffer.from(chunk));}
 const bytes=Buffer.concat(chunks,size);
 if(bytes.length<4||bytes[0]!==0x50||bytes[1]!==0x4b)throw Error('CurseForge hat keine gültige Profil-ZIP-Datei geliefert.');
 return bytes;
}
function curseForgeShare(profile,configs=[]){
 if(profile.gameId!=='minecraft')throw Error('CurseForge-Profilcodes unterstützen hier nur Minecraft.');
 const gameVersion=plain(profile.gameVersion,60),loader=String(profile.loader||''),loaderVersion=String(profile.loaderVersion||'');
 if(loader&&!['forge','neoforge','fabric','quilt'].includes(loader))throw Error('Dieser Minecraft-Loader kann nicht als CurseForge-Profil exportiert werden.');
 if(loader&&!loaderVersion)throw Error('Für den CurseForge-Export fehlt die Loader-Version.');
 const included=[],excluded=[],seen=new Set();
 for(const mod of profile.mods||[]){
  const name=String(mod.name||mod.projectId||'Unbekannte Mod').slice(0,120),projectId=String(mod.projectId||''),fileId=String(mod.versionId||'');
  if(mod.enabled===false){excluded.push({name,reason:'Im Profil deaktiviert.'});continue;}
  if(mod.source!=='curseforge'){excluded.push({name,reason:mod.source==='local'?'Lokal importiert; eine CurseForge-ZIP enthält diese Moddatei nicht.':'Mod von einer anderen Quelle.'});continue;}
  if(!/^[1-9]\d*$/.test(projectId)||!/^[1-9]\d*$/.test(fileId)||!Number.isSafeInteger(Number(projectId))||!Number.isSafeInteger(Number(fileId))){excluded.push({name,reason:'Keine gültige CurseForge-Projekt- oder Dateikennung.'});continue;}
  if(seen.has(projectId)){excluded.push({name,reason:'Projekt ist bereits im Export enthalten.'});continue;}
  seen.add(projectId);included.push({name,projectId:Number(projectId),fileId:Number(fileId)});
 }
 if(!included.length)throw Error('Dieses Profil enthält keine aktiven, eindeutig zuordenbaren CurseForge-Mods.');
 const manifest={minecraft:{version:gameVersion,modLoaders:loader?[{id:loader+'-'+plain(loaderVersion,60),primary:true}]:[]},manifestType:'minecraftModpack',manifestVersion:1,name:plain(profile.name),version:'1.0.0',author:'',files:included.map(m=>({projectID:m.projectId,fileID:m.fileId,required:true})),overrides:'overrides'};
 const safeConfigs=[];let bytes=0;
 for(const config of configs){if(!/^config\/.+\.(?:cfg|ini|toml|json|json5|jsonc|properties|txt|yaml|yml|snbt)$/i.test(config.path))continue;safeArchivePath(config.path);if(typeof config.text!=='string'||(bytes+=Buffer.byteLength(config.text))>2*1024*1024||safeConfigs.length>=500)throw Error('Die freigegebenen Konfigurationen sind für den CurseForge-Export zu groß.');safeConfigs.push(config);}
 return{manifest,included,excluded,configs:safeConfigs};
}
function thunderShareManifest(profile,available){
 if(!bindingFor(profile.gameId,'thunderstore'))throw Error('Für dieses Spiel ist kein Thunderstore-Profilcode verfügbar.');
 const included=[],excluded=[],seen=new Set();
 for(const mod of profile.mods||[]){
  const name=String(mod.name||mod.projectId||'Unbekannte Mod').slice(0,120);
  if(mod.source!=='thunderstore'){excluded.push({name,reason:mod.source==='local'?'Lokal importiert; der Code enthält keine Moddatei.':'Andere Mod-Quelle als Thunderstore.'});continue;}
  const projectId=String(mod.projectId||''),version=String(mod.version||'');
  if(!/^[A-Za-z0-9_]+-[A-Za-z0-9_]+$/.test(projectId)){excluded.push({name,reason:'Keine eindeutige Thunderstore-Paketkennung.'});continue;}
  if(!/^\d+\.\d+\.\d+$/.test(version)||version.split('.').some(part=>!Number.isSafeInteger(Number(part)))){excluded.push({name,reason:'Keine für r2modman geeignete Versionsnummer.'});continue;}
  if(available){const pkg=available.find(item=>(item.full_name||item.owner+'-'+item.name)===projectId);if(!pkg||!pkg.versions?.some(item=>item.version_number===version&&item.is_active!==false)){excluded.push({name,reason:'Diese genaue Version ist im Thunderstore-Katalog nicht verfügbar.'});continue;}}
  if(seen.has(projectId)){excluded.push({name,reason:'Paket ist bereits im Code enthalten.'});continue;}
  seen.add(projectId);included.push({name,projectId,version,enabled:mod.enabled!==false});
 }
 if(!included.length)throw Error('Dieses Profil enthält keine eindeutig zuordenbare Thunderstore-Mod.');
 const lines=['profileName: '+JSON.stringify(String(profile.name||'ModHarbor-Profil').slice(0,120)),'mods:'];
 for(const mod of included){const [major,minor,patch]=mod.version.split('.');lines.push('  - name: '+mod.projectId,'    version:','      major: '+major,'      minor: '+minor,'      patch: '+patch,'    enabled: '+mod.enabled);}
 return{manifest:lines.join('\n')+'\n',included,excluded};
}
async function uploadThunderstoreCode(zipBytes,fetchImpl=globalThis.fetch){
 if(!Buffer.isBuffer(zipBytes)||zipBytes.length>20_000_000)throw Error('Thunderstore-Profil ist zu groß.');
 const payload=Buffer.from('#r2modman\n'+zipBytes.toString('base64'));
 let response;try{response=await fetchImpl('https://thunderstore.io/api/experimental/legacyprofile/create/',{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:payload,redirect:'error',signal:AbortSignal.timeout(20000)});}catch(error){throw Error('Thunderstore-Code konnte nicht erzeugt werden: '+(error.cause?.message||error.message));}
 if(!response.ok)throw Error('Thunderstore-Code konnte nicht erzeugt werden (HTTP '+response.status+').');
 const length=Number(response.headers.get('content-length'));if(Number.isFinite(length)&&length>4096)throw Error('Thunderstore hat eine zu große Antwort geliefert.');
 if(!response.body)throw Error('Thunderstore hat keinen Code geliefert.');
 const chunks=[];let size=0;for await(const chunk of response.body){size+=chunk.length;if(size>4096)throw Error('Thunderstore hat eine zu große Antwort geliefert.');chunks.push(Buffer.from(chunk));}
 let data;try{data=JSON.parse(Buffer.concat(chunks,size).toString('utf8'));}catch{throw Error('Thunderstore hat keinen gültigen Code geliefert.');}
 if(typeof data.key!=='string'||!/^[A-Za-z0-9_-]{4,128}$/.test(data.key))throw Error('Thunderstore hat keinen gültigen Code geliefert.');
 return data.key;
}
function readJSON(bytes){if(bytes.length>3*1024*1024)throw Error('Modpack-Metadaten zu groß.');try{return JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/,''));}catch{throw Error('Ungültige JSON-Metadaten im Export.');}}
const CONFIG_PATH=/^config\/.+\.(?:cfg|ini|toml|json|json5|jsonc|properties|txt|yaml|yml|snbt)$/i;
const MAX_CONFIG=1024*1024;
function configSource(f){
 if(f.path!==safeArchivePath(f.path)||f.path.split('/').length>10||f.fileSize>MAX_CONFIG)throw Error('Ungültiger Konfigurationspfad oder Konfiguration größer als 1 MiB.');
 const name=path.posix.basename(f.path);
 for(const candidate of Array.isArray(f.downloads)?f.downloads:[]){
  if(typeof candidate!=='string'||candidate.length>1024)continue;
  const match=/^https:\/\/cdn\.modrinth\.com\/data\/[A-Za-z0-9]{1,64}\/versions\/[A-Za-z0-9]{1,64}\/([^/?#\\]+)$/.exec(candidate);
  if(!match)continue;
  try{
   // Reconstruct from the validated destination. Never follow a supplied mirror.
   if(decodeURIComponent(match[1])===name)return candidate.slice(0,candidate.lastIndexOf('/')+1)+encodeURIComponent(name);
  }catch{}
 }
 throw Error('Für „'+f.path+'“ fehlt eine eindeutige Downloadadresse bei Modrinth.');
}
async function fetchPackConfigs(manager,pack,stage,includeOptional){
 const selected=(pack.remoteConfigs||[]).filter(f=>!f.optional||includeOptional);
 if(!selected.length)return [];
 const folder=path.join(stage,'config-downloads'),configs=[];
 await fs.mkdir(folder,{mode:0o700});
 const deadline=Date.now()+120000;
 for(const f of selected){
  const timeout=Math.min(30000,deadline-Date.now());
  if(timeout<=0)throw Error('Zeitüberschreitung bei den Konfigurationen.');
  manager.onProgress({phase:'download',message:'Minecraft-Konfiguration wird geprüft ('+(configs.length+1)+'/'+selected.length+') …'});
  const {body,size,finalUrl}=await manager.configRequest(f.url,{redirects:0,timeout});
  const chunks=[];let count=0;
  const timer=setTimeout(()=>body.destroy(Error('Zeitüberschreitung beim Laden der Konfiguration.')),timeout);
  try{
   if(finalUrl!==f.url||size!=null&&size!==f.size)throw Error('Downloadziel oder Dateigröße stimmt nicht mit dem Modpack überein.');
   for await (const chunk of body){
    count+=chunk.length;
    if(count>f.size)throw Error('Konfiguration größer als im Modpack angegeben.');
    chunks.push(chunk);
   }
  }finally{clearTimeout(timer);body.destroy();}
  const bytes=Buffer.concat(chunks);
  if(bytes.length!==f.size||Object.entries(f.hashes).some(([algorithm,h])=>crypto.createHash(algorithm).update(bytes).digest('hex')!==h))throw Error('Prüfsumme oder Größe stimmt nicht überein: '+f.path);
  let text;
  try{text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);if(text.includes('\0'))throw Error();if(/\.json$/i.test(f.path))JSON.parse(text.replace(/^\uFEFF/,''));}
  catch{throw Error('Ungültige Textkonfiguration: '+f.path);}
  await fs.writeFile(path.join(folder,String(configs.length)+path.extname(f.path)),bytes,{flag:'wx',mode:0o600});
  configs.push({path:f.path,text});
 }
 const scan=await manager.scanner(folder);
 if(!scan||!['no-threat-detected','unavailable'].includes(scan.status)||(manager.scanRequired()&&scan.status!=='no-threat-detected'))throw Error(scan?.message||'Die Konfigurationen konnten nicht ausreichend geprüft werden.');
 return configs;
}
function parsePack(bytes,filename){
 if(!Buffer.isBuffer(bytes)||bytes.length>LIMITS.download)throw Error('Exportdatei zu groß.');
 if(/\.json$/i.test(filename)){const raw=readJSON(bytes);return{format:'ModHarbor',gameId:raw.gameId,name:raw.name,gameVersion:raw.gameVersion||'',loader:raw.loader||'',loaderVersion:raw.loaderVersion||'',raw,refs:[],configs:[],local:[],unsupported:[],warnings:[]};}
 const entries=/\.r2x$/i.test(filename)?[{relative:'export.r2x',entry:{getData:()=>bytes,header:{size:bytes.length}}}]:validateZip(bytes);
 const byName=new Map(entries.map(e=>[e.relative,e]));const get=n=>{const e=byName.get(n);if(!e)throw Error('Modpack-Metadaten fehlen.');if(e.entry.header.size>3*1024*1024)throw Error('Modpack-Metadaten zu groß.');return e.entry.getData();};
 const p={format:'',gameId:'',name:'Importiertes Profil',gameVersion:'',loader:'',loaderVersion:'',refs:[],configs:[],local:[],unsupported:[],warnings:[]};let metadata,roots=[];
  if(byName.has('export.r2x')){
  const raw=r2data(get('export.r2x').toString('utf8'));p.format='Thunderstore / r2modman';p.name=plain(raw.profileName);if(!Array.isArray(raw.mods))throw Error('Modliste fehlt.');p.loader='bepinex';metadata='export.r2x';roots=[['config/','BepInEx/config/'],['BepInEx/config/','BepInEx/config/']];
  if(raw.mods.length>500)throw Error('Höchstens 500 Mods können importiert werden.');
  p.refs=raw.mods.map(m=>{const name=plain(m.name);if(!/^[A-Za-z0-9_]+-[A-Za-z0-9_]+$/.test(name)){p.unsupported.push('Nicht eindeutig im Thunderstore-Katalog zuordenbar: '+name);return null;}const v=typeof m.version==='string'?m.version:['major','minor','patch'].map(k=>{if(!Number.isSafeInteger(m.version?.[k])||m.version[k]<0)throw Error('Ungültige Mod-Version.');return m.version[k];}).join('.');if(!/^\d+\.\d+\.\d+$/.test(v))throw Error('Ungültige Mod-Version.');if(m.enabled!==undefined&&typeof m.enabled!=='boolean')throw Error('Ungültiger Aktivierungsstatus.');return{source:'thunderstore',projectId:name,version:v,enabled:m.enabled!==false};}).filter(Boolean);
 }else if(byName.has('manifest.json')){
  const raw=readJSON(get('manifest.json'));if(raw.manifestType!=='minecraftModpack'||raw.manifestVersion!==1||!Array.isArray(raw.files))throw Error('Kein unterstützter CurseForge-Modpack-Export.');p.format='CurseForge';p.gameId='minecraft';p.name=plain(raw.name);p.gameVersion=plain(raw.minecraft?.version,60);metadata='manifest.json';
  const loaders=raw.minecraft?.modLoaders||[],chosen=loaders.filter(x=>x.primary===true);const l=chosen.length===1?chosen[0]:loaders.length===1?loaders[0]:null;if(loaders.length&&!l)throw Error('Der Modpack-Export nennt keinen eindeutigen Haupt-Loader.');if(l){const m=l.id?.match(/^(neoforge|forge|fabric|quilt)-(.+)$/);if(!m)throw Error('Unbekannter Mod-Loader im Modpack.');p.loader=m[1];p.loaderVersion=plain(m[2],60);}
  const root=raw.overrides||'overrides';safeArchivePath(root);roots=[[root.replace(/\/$/,'')+'/','']];p.refs=raw.files.map(f=>{if(!Number.isSafeInteger(f.projectID)||f.projectID<1||!Number.isSafeInteger(f.fileID)||f.fileID<1)throw Error('Ungültige CurseForge-Dateikennung.');return{source:'curseforge',projectId:String(f.projectID),versionId:String(f.fileID),optional:f.required===false,enabled:true};});
 }else if(byName.has('modrinth.index.json')){
  const raw=readJSON(get('modrinth.index.json'));if(raw.formatVersion!==1||raw.game!=='minecraft'||!Array.isArray(raw.files))throw Error('Kein unterstütztes Modrinth-Modpack.');p.format='Modrinth';p.gameId='minecraft';p.name=plain(raw.name);p.gameVersion=plain(raw.dependencies?.minecraft,60);metadata='modrinth.index.json';roots=[['overrides/',''],['client-overrides/','']];
  const types={'forge':'forge','neoforge':'neoforge','fabric-loader':'fabric','quilt-loader':'quilt'},deps=Object.entries(raw.dependencies||{}).filter(([k])=>k!=='minecraft');if(deps.length>1||deps.some(([k])=>!types[k]))throw Error('Unbekannte oder mehrere Loader-Abhängigkeiten im Modpack.');if(deps.length){p.loader=types[deps[0][0]];p.loaderVersion=plain(deps[0][1],60);}
  p.remoteConfigs=[];
  for(const f of raw.files){
   safeArchivePath(f?.path);
   if(f.env!==undefined&&(!f.env||typeof f.env!=='object'||Array.isArray(f.env)||Object.values(f.env).some(x=>!['required','optional','unsupported'].includes(x))))throw Error('Ungültige Client-/Server-Angabe.');
   if(f.env?.client==='unsupported'){p.warnings.push('Server-Datei ausgelassen: '+f.path);continue;}
   const config=CONFIG_PATH.test(f.path);
   if(!config&&!/^mods\/[^/]+\.jar$/i.test(f.path)){p.unsupported.push(f.path);continue;}
   if(typeof f.hashes?.sha512!=='string'||typeof f.hashes?.sha1!=='string'||!/^[a-f0-9]{128}$/i.test(f.hashes.sha512)||!/^[a-f0-9]{40}$/i.test(f.hashes.sha1))throw Error('Vollständige Modrinth-Prüfsummen fehlen.');
   if(!Number.isSafeInteger(f.fileSize)||f.fileSize<1||f.fileSize>LIMITS.download)throw Error('Ungültige Moddateigröße.');
   const ref={source:'modrinth',hashes:{sha512:f.hashes.sha512.toLowerCase(),sha1:f.hashes.sha1.toLowerCase()},path:f.path,size:f.fileSize,optional:f.env?.client==='optional',enabled:true};
   if(config)p.remoteConfigs.push({...ref,url:configSource(f)});else p.refs.push(ref);
  }
 }else{
  const candidates=entries.filter(e=>/(?:^|\/)mmc-pack\.json$/.test(e.relative));if(candidates.length!==1)throw Error('Exportformat nicht erkannt. Unterstützt: ModHarbor, r2modman/Thunderstore, CurseForge, Modrinth und Prism/MultiMC-Instanz-ZIP.');metadata=candidates[0].relative;const prefix=metadata.slice(0,-'mmc-pack.json'.length),raw=readJSON(get(metadata));if(raw.formatVersion!==1||!Array.isArray(raw.components))throw Error('Nicht unterstützte Prism/MultiMC-Instanz.');p.format='Prism / MultiMC';p.gameId='minecraft';const mc=raw.components.find(c=>c.uid==='net.minecraft');p.gameVersion=plain(mc?.version,60);p.name=prefix.replace(/\/$/,'')||'Importierte Minecraft-Instanz';const map={'net.neoforged':'neoforge','net.minecraftforge':'forge','net.fabricmc.fabric-loader':'fabric','org.quiltmc.quilt-loader':'quilt'};const loaders=raw.components.filter(c=>map[c.uid]);if(loaders.length>1)throw Error('Mehrere Loader in der Instanz werden nicht unterstützt.');if(loaders[0]){p.loader=map[loaders[0].uid];p.loaderVersion=plain(loaders[0].version,60);}const config=byName.get(prefix+'instance.cfg');if(config){const name=config.entry.getData().toString('utf8').match(/^name=(.+)$/m);if(name)p.name=plain(name[1]);}roots=[[prefix+'.minecraft/',''],[prefix+'minecraft/','']];
 }
  if(p.refs.length>500)throw Error('Höchstens 500 Mods können importiert werden.');
 const seen=new Set();let configBytes=0;
  for(const e of [...entries].sort((a,b)=>Number(a.relative.startsWith('client-overrides/'))-Number(b.relative.startsWith('client-overrides/')))){if(e.relative===metadata||/(?:^|\/)(?:instance\.cfg|modlist\.html|README[^/]*|icon\.png)$/i.test(e.relative))continue;if(e.relative.startsWith('server-overrides/'))continue;const root=roots.find(([prefix])=>e.relative.startsWith(prefix));if(!root){p.unsupported.push(e.relative);continue;}const target=root[1]+e.relative.slice(root[0].length);safeArchivePath(target);let kind='';if(/^(?:BepInEx\/)?config\/.+\.(?:cfg|ini|toml|json|json5|jsonc|properties|txt|yaml|yml|snbt)$/i.test(target))kind='config';else if(p.gameId==='minecraft'&&/^mods\/[^/]+\.jar$/i.test(target))kind='jar';else{p.unsupported.push(e.relative);continue;}
   if(seen.has(target.toLowerCase())){ // Client-specific overrides intentionally replace common override text.
   if(kind==='config'&&e.relative.startsWith('client-overrides/'))p.configs=p.configs.filter(c=>c.path.toLowerCase()!==target.toLowerCase());else throw Error('Doppelte Modpack-Zieldatei: '+target);
  }seen.add(target.toLowerCase());if(kind==='config'){if(e.entry.header.size>1024*1024||(configBytes+=e.entry.header.size)>4*1024*1024||p.configs.length>=500)throw Error('Konfigurationen im Modpack sind zu groß.');const text=e.entry.getData().toString('utf8');if(text.includes('\0'))throw Error('Binärdatei im Konfigurationsordner.');p.configs.push({path:target,text});}else p.local.push({path:target,data:e.entry.getData()});
 }
 for(const f of p.remoteConfigs||[]){
  const key=f.path.toLowerCase();
  if(seen.has(key))throw Error('Doppelte Modpack-Zieldatei: '+f.path);
  seen.add(key);
  if((configBytes+=f.size)>4*MAX_CONFIG||p.remoteConfigs.length+p.configs.length>500)throw Error('Konfigurationen im Modpack sind zu groß.');
 }
 if(p.refs.length+p.local.length>500)throw Error('Zu viele Moddateien im Pack.');p.unsupported=[...new Set(p.unsupported)].slice(0,10000);return p;
}
class ForeignProfiles{
 constructor({profiles,configs,catalog,installer,verify=()=>{},scanner=scanWithDefender,scanRequired=()=>true,onProgress=()=>{},fetchProfileCode=downloadThunderstoreCode,createProfileCode=uploadThunderstoreCode,fetchCurseForgeCode=downloadCurseForgeCode,configRequest=require('./safety').requestStream}){Object.assign(this,{profiles,configs,catalog,installer,verify,scanner,scanRequired,onProgress,fetchProfileCode,createProfileCode,fetchCurseForgeCode,configRequest});this.pending=new Map();this.pendingShares=new Map();this.pendingCurseForgeShares=new Map();}
 async prepareShare(profileId){const profile=await this.profiles.get(profileId),available=(await this.catalog.thunderPackages(profile.gameId)).items,share=thunderShareManifest(profile,available),token=crypto.randomUUID();for(const [key,value]of this.pendingShares)if(Date.now()-value.at>15*60000)this.pendingShares.delete(key);while(this.pendingShares.size>=2)this.pendingShares.delete(this.pendingShares.keys().next().value);this.pendingShares.set(token,{profileId,at:Date.now(),hash:sha256(Buffer.from(JSON.stringify(share)))});return{token,name:profile.name,gameId:profile.gameId,included:share.included,excluded:share.excluded};}
 async createShare(token){const entry=this.pendingShares.get(token);if(!entry||Date.now()-entry.at>15*60000)throw Error('Die Freigabevorschau ist abgelaufen. Bitte erneut öffnen.');this.pendingShares.delete(token);const profile=await this.profiles.get(entry.profileId),available=(await this.catalog.thunderPackages(profile.gameId)).items,share=thunderShareManifest(profile,available);if(sha256(Buffer.from(JSON.stringify(share)))!==entry.hash)throw Error('Das Profil oder die verfügbaren Modversionen haben sich seit der Vorschau geändert. Bitte erneut prüfen.');const zip=new AdmZip();zip.addFile('export.r2x',Buffer.from(share.manifest,'utf8'));const code=await this.createProfileCode(zip.toBuffer());return{code,mods:share.included.length,excluded:share.excluded.length};}
 async prepareCurseForgeShare(profileId){const profile=await this.profiles.get(profileId),share=curseForgeShare(profile,await this.configs.shared(profileId)),token=crypto.randomUUID();for(const [key,value]of this.pendingCurseForgeShares)if(Date.now()-value.at>15*60000)this.pendingCurseForgeShares.delete(key);while(this.pendingCurseForgeShares.size>=2)this.pendingCurseForgeShares.delete(this.pendingCurseForgeShares.keys().next().value);this.pendingCurseForgeShares.set(token,{profileId,at:Date.now(),hash:sha256(Buffer.from(JSON.stringify(share)))});return{token,name:profile.name,included:share.included,excluded:share.excluded,configs:share.configs.length};}
 async exportCurseForgeShare(token,file){const entry=this.pendingCurseForgeShares.get(token);if(!entry||Date.now()-entry.at>15*60000)throw Error('Die Exportvorschau ist abgelaufen. Bitte erneut öffnen.');if(typeof file!=='string'||!file.toLowerCase().endsWith('.zip'))throw Error('Bitte eine ZIP-Datei auswählen.');const profile=await this.profiles.get(entry.profileId),share=curseForgeShare(profile,await this.configs.shared(profile.id));if(sha256(Buffer.from(JSON.stringify(share)))!==entry.hash)throw Error('Das Profil hat sich seit der Vorschau geändert. Bitte erneut prüfen.');const zip=new AdmZip();zip.addFile('manifest.json',Buffer.from(JSON.stringify(share.manifest,null,2)+'\n','utf8'));zip.addFile('overrides/',Buffer.alloc(0));for(const config of share.configs)zip.addFile('overrides/'+config.path,Buffer.from(config.text,'utf8'));const bytes=zip.toBuffer();parsePack(bytes,'share.zip');await fs.writeFile(file,bytes);this.pendingCurseForgeShares.delete(token);return{file,mods:share.included.length,configs:share.configs.length,excluded:share.excluded.length};}
 async recover(){for(const old of await this.profiles.list())if(old.syncStagingFor===old.id)await this.profiles.mutate(all=>{const p=all.find(p=>p.id===old.id);if(!p||p.syncStagingFor!==p.id)return;delete p.syncStagingFor;delete p.subscription;delete p.pendingMods;delete p.pendingConfigs;p.importWarning='Der Import wurde unterbrochen. Dieses Profil kann unvollständig sein. Bereits eingerichtete Dateien bleiben erhalten; für einen vollständigen neuen Versuch die Exportdatei erneut importieren.';});}
 async prepare(file){const bytes=await readExport(file);return this.prepareBytes(bytes,path.basename(file),{file});}
 async prepareCode(code){const bytes=await this.fetchProfileCode(code);return this.prepareBytes(bytes,'shared.r2z',{bytes});}
 async prepareCurseForgeCode(code){const bytes=await this.fetchCurseForgeCode(code);return this.prepareBytes(bytes,'shared.zip',{bytes});}
 prepareBytes(bytes,filename,origin){const pack=parsePack(bytes,filename);if(pack.raw){if(pack.raw.signature||pack.raw.publisherKey)this.verify(pack.raw);validateManifest(pack.raw);}const token=crypto.randomUUID();for(const [k,v]of this.pending)if(Date.now()-v.at>15*60000)this.pending.delete(k);while(this.pending.size>=2)this.pending.delete(this.pending.keys().next().value);this.pending.set(token,{...origin,hash:sha256(bytes),pack,at:Date.now()});return{token,format:pack.format,name:pack.name,gameId:pack.gameId,gameVersion:pack.gameVersion,loader:pack.loader,loaderVersion:pack.loaderVersion,mods:pack.raw?.mods.length||pack.refs.length+pack.local.length,configs:pack.raw?.configs?.length||(pack.configs.length+(pack.remoteConfigs?.length||0)),optional:[...pack.refs,...(pack.remoteConfigs||[])].filter(r=>r.optional).length,unsupported:pack.unsupported,warnings:[...pack.warnings,...(pack.format==='Thunderstore / r2modman'?['Der Thunderstore-Export nennt kein Spiel. Wähle vor dem Import das Spiel, für das der Code erstellt wurde.']:[]),'Es entsteht ein neues Profil. Spiel und Loader werden nicht installiert oder geändert. Quellenzugänge und verifizierte Downloads bleiben erforderlich.']};}
 async resolve(pack,gameId,includeOptional){
  if(pack.raw)return validateManifest(pack.raw);
  const id=pack.gameId||gameId;requireGame(id);assertInstallable(id);if(pack.gameId&&gameId&&gameId!==pack.gameId)throw Error('Das gewählte Spiel passt nicht zum Export.');if(pack.format==='Thunderstore / r2modman'&&!bindingFor(id,'thunderstore'))throw Error('Dieses Spiel hat keine passende Thunderstore-Quelle.');
  const m={format:'modharbor-profile',schema:1,name:pack.name,gameId:id,gameVersion:pack.gameVersion,loader:pack.loader,loaderVersion:pack.loaderVersion,revision:crypto.randomUUID(),mods:[],configs:[]};
  for(const ref of pack.refs){if(ref.optional&&!includeOptional)continue;let item,version;
   if(ref.source==='thunderstore'){const pkg=(await this.catalog.thunderPackages(id)).items.find(p=>p.full_name===ref.projectId||p.owner+'-'+p.name===ref.projectId);if(!pkg)throw Error('Thunderstore-Mod nicht gefunden: '+ref.projectId);item=this.catalog.thunderItem(pkg,id);const versions=(await this.catalog.versions({item,profile:m,checkProfile:false})).versions;version=versions.find(v=>v.version===ref.version);}
   if(ref.source==='curseforge'){item=this.catalog.curseforge.item(await this.catalog.curseforge.project(ref.projectId));version=(await this.catalog.versions({item,profile:m,checkProfile:false,versionId:ref.versionId})).versions.find(v=>v.id===ref.versionId);}
   if(ref.source==='modrinth'){const v=await this.catalog.request('https://api.modrinth.com/v2/version_file/'+ref.hashes.sha512+'?algorithm=sha512');if(!v.project_id||!v.files?.some(f=>f.hashes?.sha512===ref.hashes.sha512&&f.hashes?.sha1===ref.hashes.sha1&&f.size===ref.size))throw Error('Die mrpack-Datei lässt sich nicht eindeutig bei Modrinth bestätigen: '+ref.path);const p=await this.catalog.request('https://api.modrinth.com/v2/project/'+encodeURIComponent(v.project_id));if(p.project_type!=='mod')throw Error('Die mrpack-Datei ist keine Mod.');item={id:v.project_id,source:'modrinth',gameId:id,name:p.title,author:'',icon:p.icon_url,url:'https://modrinth.com/mod/'+p.id};version=(await this.catalog.versions({item,profile:m,checkProfile:false,versionId:v.id})).versions.find(x=>x.id===v.id);if(version&&Object.entries(ref.hashes).some(([k,h])=>version.hashes?.[k]!==h))throw Error('Die mrpack-Mod verweist nicht auf die kanonische Mod-Datei.');}
   if(!version)throw Error('Die exportierte Mod-Version ist nicht mehr verfügbar: '+(item?.name||ref.projectId));if(version.compatible==='no'||version.supported===false)throw Error((item.name||ref.projectId)+': '+version.reason);m.mods.push(validateSpec({id:stableModId(item,version),source:item.source,projectId:item.id,versionId:version.id,name:item.name,version:version.version,enabled:ref.enabled,hashes:version.hashes,icon:item.icon,url:item.url},id));
  }
  return validateManifest(m);
 }
 async commit({token,gameId,includeOptional=false,allowPartial=false}={}){
  const entry=this.pending.get(token);if(!entry||Date.now()-entry.at>15*60000)throw Error('Importvorschau abgelaufen. Datei erneut auswählen.');this.pending.delete(token);
  if(typeof includeOptional!=='boolean'||typeof allowPartial!=='boolean')throw Error('Ungültige Importauswahl.');const bytes=entry.bytes||await readExport(entry.file);if(sha256(bytes)!==entry.hash)throw Error('Die Profildaten wurden seit der Vorschau verändert. Bitte erneut auswählen.');
  if(entry.pack.unsupported.length&&!allowPartial)throw Error('Dieses Pack enthält zusätzliche, nicht unterstützte Dateien. Übernahme nur nach ausdrücklicher Bestätigung.');
  const stage=path.join(this.profiles.dataDir,'pack-imports',crypto.randomUUID());await fs.mkdir(stage,{recursive:true,mode:0o700});let profile;
  try{
   const snapshot=path.join(stage,'original.pack');await fs.writeFile(snapshot,bytes,{flag:'wx',mode:0o600});const scan=await this.scanner(snapshot);if(!scan||!['no-threat-detected','unavailable'].includes(scan.status)||(this.scanRequired()&&scan.status!=='no-threat-detected'))throw Error(scan?.message||'Exportdatei konnte nicht ausreichend geprüft werden.');
   const configs=[...entry.pack.configs,...await fetchPackConfigs(this,entry.pack,stage,includeOptional)];
   const manifest=await this.resolve(entry.pack,gameId,includeOptional);profile=await this.profiles.create(manifest);await this.profiles.mutate(all=>{all.find(p=>p.id===profile.id).syncStagingFor=profile.id;});
   const file=path.join(stage,'import.modharbor.json');await atomicJSON(file,manifest);await this.profiles.update(profile.id,{subscription:{file,revision:''}});const groups=new Groups({profiles:this.profiles,configs:this.configs,catalog:this.catalog,installer:this.installer,onProgress:this.onProgress});await groups.syncProfile(await this.profiles.get(profile.id));
   for(const local of entry.pack.local){const name=path.posix.basename(local.path),dest=path.join(stage,name);await fs.writeFile(dest,local.data,{flag:'wx',mode:0o600});const record=await this.installer.importArchive({profile:await this.profiles.get(profile.id),filePath:dest});await this.profiles.update(profile.id,{mods:[...(await this.profiles.get(profile.id)).mods,record]});}
   await this.configs.applyShared(profile.id,configs);const personal=configs.filter(c=>/["']?(?:password|passwd|api[_-]?key|token|secret|authorization)["']?\s*[:=]/i.test(c.text)).map(c=>c.path);if(personal.length)await this.profiles.update(profile.id,{personalConfigs:personal});
   return await this.profiles.mutate(all=>{const p=all.find(p=>p.id===profile.id);delete p.syncStagingFor;delete p.subscription;delete p.pendingMods;delete p.pendingConfigs;return p;});
  }catch(e){if(profile)await this.profiles.delete(profile.id).catch(()=>{});throw e;}finally{await fs.rm(stage,{recursive:true,force:true});}
 }
}
module.exports={ForeignProfiles,parsePack,r2data,downloadThunderstoreCode,thunderShareManifest,uploadThunderstoreCode,downloadCurseForgeCode,curseForgeShare};
