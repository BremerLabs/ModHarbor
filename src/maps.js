'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto'),zlib=require('node:zlib');
const {atomicJSON,readJSON,digest}=require('./files');
const {validateZip}=require('./installer');
const {LIMITS,safeArchivePath,downloadToFile,verifyHashes,scanWithDefender,sha256}=require('./safety');
const {registry}=require('./games');
const {flatManifest,publishFlat,matchesFlat,rollbackFlat}=require('./house-publish');
const {discoverMinecraft}=require('./minecraft-instances');
const SUPPORTED=new Set(['minecraft','houseflipper2']);
const MARKER='modharbor-map.json';
const FORBIDDEN=/\.(?:exe|com|bat|cmd|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|scr|msi|lnk|url|reg|hta|dll|so|dylib|sh|py|jar|class|html?|svg|wasm)$/i;
function supported(id){if(!SUPPORTED.has(id))throw new Error('Für dieses Spiel ist noch kein Kartenformat eingerichtet.');}
function validRecord(r){return r&&typeof r==='object'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(r.id)&&SUPPORTED.has(r.gameId)&&typeof r.name==='string'&&r.name.length>0&&r.name.length<=200&&typeof r.folder==='string'&&path.isAbsolute(r.folder)&&path.basename(r.folder)==='ModHarbor-'+r.id&&/^[a-f0-9]{64}$/.test(r.sha256)&&typeof r.source==='string'&&r.source.length<=100&&typeof r.installedAt==='string'&&Number.isFinite(Date.parse(r.installedAt))&&['no-threat-detected','unavailable'].includes(r.scan?.status)&&(r.gameId!=='houseflipper2'||r.targetFolder===path.dirname(r.folder)&&Array.isArray(r.installedFiles)&&r.installedFiles.length>0&&r.installedFiles.length<=LIMITS.entries&&r.installedFiles.every(p=>typeof p==='string'&&path.isAbsolute(p)&&path.dirname(p)===r.targetFolder&&path.basename(p).startsWith('ModHarbor-'+r.id+'--')&&/\.(?:house|png|jpe?g|webp)$/i.test(p)));}
async function existing(file){return fs.lstat(file).catch(e=>e.code==='ENOENT'?null:Promise.reject(e));}
async function boundedCopy(source,target){
 const {pipeline}=require('node:stream/promises'),{Transform}=require('node:stream'),{createReadStream,createWriteStream}=require('node:fs');let count=0;
 const meter=new Transform({transform(chunk,encoding,done){count+=chunk.length;done(count>LIMITS.download?new Error('Karten-Datei ist zu groß.'):null,chunk);}});
 const timer=setTimeout(()=>meter.destroy(new Error('Zeitlimit beim Kartenimport.')),LIMITS.timeout);
 try{await pipeline(createReadStream(source),meter,createWriteStream(target,{flags:'wx',mode:0o600}));}finally{clearTimeout(timer);}
}
function entryData(entry){const data=entry.getData();if(data.length!==entry.header.size)throw new Error('Beschädigte Kartendatei im ZIP.');return data;}
async function directoryTree(folder){
 if(typeof folder!=='string'||!path.isAbsolute(folder)||folder.includes('\0'))throw new Error('Ungültiger Kartenordner.');
 const resolved=path.resolve(folder),parsed=path.parse(resolved);let current=parsed.root;
 for(const part of resolved.slice(parsed.root.length).split(path.sep).filter(Boolean)){
  current=path.join(current,part);const s=await fs.lstat(current);
  if(s.isSymbolicLink()||!s.isDirectory())throw new Error('Kartenordner dürfen keine Datei, Verknüpfung oder Junction sein.');
 }
 const real=await fs.realpath(resolved);if((process.platform==='win32'?real.toLowerCase():real)!==(process.platform==='win32'?resolved.toLowerCase():resolved))throw new Error('Verknüpfte Kartenpfade werden nicht verwendet.');
 const s=await fs.stat(resolved);return{folder:resolved,dev:s.dev,ino:s.ino};
}
function validNbt(buffer){
 let data;try{data=zlib.gunzipSync(buffer,{maxOutputLength:8*1024*1024});}catch{throw new Error('level.dat ist keine gültige begrenzte Minecraft-Java-Weltdatei.');}
 let at=0,nodes=0;const need=n=>{if(!Number.isSafeInteger(n)||n<0||at+n>data.length)throw new Error('Beschädigte Minecraft-Weltdatei.');};
 const byte=()=>{need(1);return data[at++];},int=()=>{need(4);const n=data.readInt32BE(at);at+=4;return n;};
 const string=()=>{need(2);const n=data.readUInt16BE(at);at+=2;need(n);const s=data.toString('utf8',at,at+n);at+=n;return s;};
 function payload(type,depth){if(++nodes>200000||depth>64)throw new Error('Minecraft-Weltdaten sind zu komplex.');
  const sizes={1:1,2:2,3:4,4:8,5:4,6:8};if(sizes[type]){need(sizes[type]);at+=sizes[type];return;}
  if(type===7||type===11||type===12){const n=int(),size=type===7?1:type===11?4:8;need(n*size);at+=n*size;return;}
  if(type===8){string();return;}
  if(type===9){const t=byte(),n=int();if(n<0||n>200000||(!t&&n))throw new Error('Ungültige Minecraft-Liste.');for(let i=0;i<n;i++)payload(t,depth+1);return;}
  if(type===10){for(;;){const t=byte();if(!t)break;string();payload(t,depth+1);}return;}
  throw new Error('Unbekannter Minecraft-Datentyp.');
 }
 if(byte()!==10)throw new Error('Das Archiv enthält keine Minecraft-Java-Welt.');string();let world=false;
 for(;;){const type=byte();if(!type)break;const name=string();if(type===10&&name==='Data')world=true;payload(type,1);}
 if(!world||at!==data.length)throw new Error('Die Minecraft-Weltdatei enthält keinen gültigen Data-Bereich.');return true;
}
function mapFiles(buffer,filename,gameId){
 supported(gameId);const name=safeArchivePath(filename);if(name.includes('/'))throw new Error('Ungültiger Karten-Dateiname.');
 if(gameId==='houseflipper2'&&/\.house$/i.test(name)){
  if(!buffer.length||buffer.length>LIMITS.entry||buffer.subarray(0,2).toString()==='MZ'||buffer.subarray(0,2).toString()==='#!')throw new Error('Die Hausdatei ist leer, zu groß oder erkennbar ein Programm.');
  return[{path:name,data:buffer}];
 }
 if(!/\.zip$/i.test(name))throw new Error(gameId==='minecraft'?'Bitte eine Minecraft-Java-Welt als ZIP verwenden. Bedrock-.mcworld, RAR und Schematics benötigen einen anderen Import.':'House Flipper 2 unterstützt hier .house-Dateien oder ZIP-Kartenarchive.');
 const entries=validateZip(buffer).filter(x=>!/(?:^|\/)__MACOSX\//i.test(x.relative));
 if(entries.some(x=>FORBIDDEN.test(x.relative)||x.relative.toLowerCase().split('/').includes(MARKER)))throw new Error('Das Kartenarchiv enthält Programmdateien, Skripte oder einen reservierten Pfad.');
 if(gameId==='minecraft'){
  const roots=entries.filter(x=>path.posix.basename(x.relative).toLowerCase()==='level.dat');
  if(roots.length!==1)throw new Error('Das ZIP muss genau eine Minecraft-Java-Welt mit level.dat enthalten. Mods, Schematics und mehrere Welten bitte getrennt importieren.');
  validNbt(entryData(roots[0].entry));const root=path.posix.dirname(roots[0].relative),prefix=root==='.'?'':root+'/';
  const files=entries.filter(x=>!prefix||x.relative.startsWith(prefix)).map(({entry,relative})=>({path:relative.slice(prefix.length),data:entryData(entry)}));
  const budget={bytes:files.reduce((n,f)=>n+f.data.length,0),entries:files.length};for(const file of files)if(/\.zip$/i.test(file.path))validateNested(file.data,0,budget);
  return files;
 }
 const houses=entries.filter(x=>/\.house$/i.test(x.relative));
 if(!houses.length)throw new Error('Das ZIP enthält keine .house-Datei. Spielstandersatz und Programm-Mods werden nicht als Häuser eingerichtet.');
 if(entries.some(x=>!/\.(?:house|png|jpe?g|webp|txt|md)$/i.test(x.relative)))throw new Error('Dieses Hausarchiv enthält weitere unbekannte Dateiformate und benötigt eine manuelle Prüfung.');
 const files=entries.map(({entry,relative})=>({path:relative,data:entryData(entry)}));
 for(const f of files.filter(x=>/\.house$/i.test(x.path)))if(!f.data.length||f.data.subarray(0,2).toString()==='MZ')throw new Error('Ungültige Hausdatei.');return files;
}
function validateNested(bytes,depth,budget){if(depth>2)throw new Error('Zu viele verschachtelte Kartenarchive.');for(const e of validateZip(bytes)){budget.bytes+=e.entry.header.size;budget.entries++;if(budget.bytes>LIMITS.expanded||budget.entries>LIMITS.entries)throw new Error('Verschachtelte Kartenarchive überschreiten die Entpackgrenzen.');if(FORBIDDEN.test(e.relative))throw new Error('Ein eingebettetes Kartenpaket enthält Programmdateien.');if(/\.zip$/i.test(e.relative))validateNested(entryData(e.entry),depth+1,budget);}}
class Maps{
 constructor({dataDir,gameRegistry=registry,homeDir,appDataDir,documentsDir,assertIdle=async()=>{},onProgress=()=>{},scanRequired=()=>true,scanner=scanWithDefender,fetch:fetchImpl,lookup,hook=async()=>{}}){Object.assign(this,{dataDir,registry:gameRegistry,homeDir,appDataDir,documentsDir,assertIdle,onProgress,scanRequired,scanner,fetch:fetchImpl,lookup,hook});this.file=path.join(dataDir,'maps.json');this.journals=path.join(dataDir,'map-transactions');this.state={schema:1,targets:{},entries:[]};this.warnings=[];this.error='';this.discovery=null;this.discoveryPending=null;}
 async init(){try{const s=await readJSON(this.file,this.state);if(s.schema!==1||!s.targets||typeof s.targets!=='object'||Array.isArray(s.targets)||!Array.isArray(s.entries)||s.entries.length>5000||!s.entries.every(validRecord))throw new Error('Ungültige Kartenübersicht.');for(const [id,folder]of Object.entries(s.targets)){supported(id);if(typeof folder!=='string'||!path.isAbsolute(folder))throw new Error('Ungültiger gespeicherter Kartenordner.');}this.state=s;await fs.mkdir(this.journals,{recursive:true});await this.recover();}catch{this.error='Die gespeicherte Kartenübersicht (maps.json) konnte nicht geladen werden. Kartenänderungen sind angehalten; vorhandene Spielstände bleiben erhalten.';}}
 async save(next){await atomicJSON(this.file,next);this.state=next;}
 list(gameId){return this.state.entries.filter(x=>!gameId||x.gameId===gameId).map(x=>({...x}));}
 clearDiscovery(){this.discovery=null;}
 async discoverMinecraft(){
  if(this.discovery&&Date.now()-this.discovery.at<10000)return this.discovery.value;
  if(this.discoveryPending)return this.discoveryPending;
  this.discoveryPending=discoverMinecraft({homeDir:this.homeDir,appDataDir:this.appDataDir,validateDirectory:directoryTree}).catch(()=>({candidates:[],complete:false,warnings:['Die automatische Minecraft-Instanzsuche konnte nicht abgeschlossen werden. Bitte die Instanz manuell verbinden.']})).then(value=>{this.discovery={at:Date.now(),value};return value;});
  try{return await this.discoveryPending;}finally{this.discoveryPending=null;}
 }
 async candidates(gameId){
  supported(gameId);const candidates=[];
  if(gameId==='minecraft'){
   const folder=this.registry.get(gameId)?.folder;
   if(folder)try{await directoryTree(folder);const saves=path.join(folder,'saves'),s=await existing(saves);if(!s||s.isDirectory()){if(s)await directoryTree(saves);candidates.push({id:sha256(Buffer.from(saves)),name:'Welten der gewählten Minecraft-Instanz',folder:saves,instanceFolder:folder,source:'Verbundene Instanz'});}}catch{}
   else{const found=await this.discoverMinecraft();for(const c of found.candidates)candidates.push({...c,id:sha256(Buffer.from(c.folder))});}
  }else{
   const roots=[path.join(this.homeDir,'AppData','LocalLow','Frozen District','House Flipper 2','Profiles'),...(this.documentsDir?[path.join(this.documentsDir,'House Flipper 2','Profiles'),path.join(this.documentsDir,'HouseFlipper2','Profiles')]:[])];
   for(const root of roots)try{await directoryTree(root);for(const name of (await fs.readdir(root)).sort().slice(0,100)){if(!name||/[\\/\x00-\x1f]/.test(name))continue;const profile=path.join(root,name);try{await directoryTree(profile);const folder=path.join(profile,'Sandbox Houses'),s=await existing(folder);if(s)await directoryTree(folder);candidates.push({id:sha256(Buffer.from(folder)),name:'House-Flipper-Spielstand '+name,folder});}catch{}}}catch{}
  }
  return [...new Map(candidates.map(c=>[c.folder,c])).values()];
 }
 async target(gameId,{create=false}={}){
  supported(gameId);let folder=this.state.targets[gameId];
  if(!folder){const options=await this.candidates(gameId);if(gameId==='minecraft'&&!this.registry.get(gameId)?.folder&&!(await this.discoverMinecraft()).complete)throw new Error('Die Instanzsuche ist unvollständig. Bitte die gewünschte Minecraft-Instanz auswählen oder manuell verbinden.');if(options.length!==1)throw new Error(options.length?'Mehrere Instanzen oder Spielstände gefunden. Bitte unter Karten das gewünschte Ziel auswählen.':gameId==='minecraft'?'Keine Minecraft-Java-Instanz in den bekannten Ordnern gefunden. Minecraft einmal starten oder die Instanz manuell verbinden.':'House Flipper 2 einmal starten und danach den Sandbox-Kartenordner auswählen.');folder=options[0].folder;}
  await this.validateTarget(gameId,folder,{create});return folder;
 }
 async validateTarget(gameId,folder,{create=false}={}){
  const base=path.basename(folder),parent=path.dirname(folder);await directoryTree(parent);
  if(gameId==='minecraft'){
   const instance=this.registry.get(gameId)?.folder;if(instance&&/^(?:mods|config|saves)$/i.test(path.basename(instance)))throw new Error('Bitte den Minecraft-Instanzordner eine Ebene über mods, config und saves verbinden.');if(base.toLowerCase()!=='saves'||(instance?path.resolve(instance)!==path.resolve(parent):!(await this.candidates(gameId)).some(c=>path.resolve(c.folder)===path.resolve(folder))))throw new Error('Minecraft-Karten müssen im saves-Ordner deiner verbundenen Instanz oder einer erkannten Instanz liegen.');
  }else if(base!=='Sandbox Houses'||path.basename(path.dirname(parent))!=='Profiles')throw new Error('Bitte den Sandbox Houses-Ordner eines House-Flipper-2-Spielstands wählen. Story-Spielstände werden nicht verwendet.');
  const stat=await existing(folder);if(!stat&&create)await fs.mkdir(folder);else if(!stat)return;
  await directoryTree(folder);
 }
 async choose(gameId,folder){if(this.error)throw new Error(this.error);supported(gameId);await this.validateTarget(gameId,folder);await this.save({...this.state,targets:{...this.state.targets,[gameId]:folder}});return this.status(gameId);}
 async select(gameId,id){const c=(await this.candidates(gameId)).find(c=>c.id===id);if(!c)throw new Error('Dieser Kartenordner ist nicht mehr verfügbar. Bitte erneut prüfen.');return this.choose(gameId,c.folder);}
 async status(gameId){const candidates=await this.candidates(gameId);let folder='',error=this.error;try{if(!this.error)folder=await this.target(gameId);}catch(e){error=e.message;}return{gameId,folder,error,candidates,entries:this.list(gameId),warnings:[...this.warnings,...(gameId==='minecraft'&&!this.registry.get(gameId)?.folder?(await this.discoverMinecraft()).warnings:[])]};}
 async install({gameId,filePath,filename=path.basename(filePath||''),downloadUrl,hashes={},name,source='local',url='',version='',projectId}){
  if(this.error)throw new Error(this.error);if(this.state.entries.length>=5000)throw new Error('Die Kartenübersicht ist auf 5000 Einträge begrenzt.');supported(gameId);await this.assertIdle(gameId);if(gameId==='minecraft'&&!this.registry.get(gameId)?.folder)this.clearDiscovery();const root=await this.target(gameId,{create:true}),identity=await directoryTree(root);
  const id=crypto.randomUUID(),staging=path.join(root,'.modharbor-map-'+id+'.stage'),final=path.join(root,'ModHarbor-'+id),journal=path.join(this.journals,id+'.json');
  const cache=path.join(this.dataDir,'map-downloads',id+path.extname(filename).toLowerCase());let moved=false,committed=false,tx;const created=[];
  try{
   let original=filePath;
   if(downloadUrl){const d=await downloadToFile(downloadUrl,cache,{fetch:this.fetch,lookup:this.lookup,maxBytes:LIMITS.download,onProgress:p=>this.onProgress({phase:'download',gameId,message:'Karte herunterladen: '+(name||filename),...p})});verifyHashes(d.hashes,hashes);original=cache;}
   const stat=await fs.lstat(original);if(!stat.isFile()||stat.isSymbolicLink()||!stat.size||stat.size>LIMITS.download)throw new Error('Karten-Datei ist leer, verknüpft oder zu groß.');
   // Copy the native/browser input to owned storage before inspecting/scanning;
   // no later external file edit can change the exact bytes being installed.
   if(!downloadUrl){await fs.mkdir(path.dirname(cache),{recursive:true});await boundedCopy(original,cache);original=cache;}
   const bytes=await fs.readFile(original);const actual=Object.fromEntries(['sha256','sha512','sha1','md5'].map(k=>[k,crypto.createHash(k).update(bytes).digest('hex')]));verifyHashes(actual,hashes);
   const files=mapFiles(bytes,filename,gameId);await this.scan(original);
   const before=await directoryTree(root);if(before.dev!==identity.dev||before.ino!==identity.ino)throw new Error('Der Kartenordner wurde während des Imports verändert.');
   await fs.mkdir(staging,{mode:0o700});
   const manifest=[];for(const f of files){const relative=safeArchivePath(f.path);if(!relative||relative===MARKER)throw new Error('Reservierter Kartenpfad.');const destination=path.join(staging,...relative.split('/'));await fs.mkdir(path.dirname(destination),{recursive:true});await fs.writeFile(destination,f.data,{flag:'wx',mode:0o600});manifest.push({path:relative,sha256:sha256(f.data),bytes:f.data.length});}
   const scan=await this.scan(staging);const record={id,gameId,name:String(name||path.basename(filename,path.extname(filename))).slice(0,200),source,url:require('./community').publicUrl(url)||'',version:String(version).slice(0,100),...(projectId?{projectId:String(projectId)}:{}),sha256:actual.sha256,scan,folder:final,installedAt:new Date().toISOString(),format:gameId==='minecraft'?'Minecraft Java Welt':'House Flipper 2 Haus / Auftrag',compatibility:'nicht verifiziert'};
   tx={schema:1,id,gameId,root,staging,final,files:manifest,record};if(gameId==='houseflipper2'){tx.published=flatManifest(id,manifest);record.targetFolder=root;record.installedFiles=tx.published.map(f=>path.join(root,f.target));}await fs.writeFile(path.join(staging,MARKER),JSON.stringify({id,gameId}),{flag:'wx',mode:0o600});await atomicJSON(journal,tx);
   await this.hook('beforeCommit',tx);await this.assertIdle(gameId);await this.validateTarget(gameId,root);const now=await directoryTree(root);if(now.dev!==identity.dev||now.ino!==identity.ino)throw new Error('Der Kartenordner wurde inzwischen ersetzt.');
   if(await existing(final))throw new Error('Der neue Kartenordner ist bereits belegt. Bestehende Welten werden nicht überschrieben.');
   await fs.rename(staging,final);moved=true;await this.hook('afterMove',tx);await publishFlat(tx,{created,hook:this.hook});await this.hook('afterPublish',tx);
   await this.save({...this.state,entries:[...this.state.entries,record]});committed=true;await fs.rm(journal);this.onProgress({phase:'done',gameId,message:'Karte eingerichtet: '+record.name});return record;
  }catch(e){
   if(moved&&!committed&&tx){const owned=await this.matchesPayload(tx)&&await rollbackFlat(tx,created);if(owned)await fs.rm(final,{recursive:true});else{this.warnings.push('Eine unvollständig registrierte Karte wurde extern verändert und zur Sicherheit beibehalten.');throw new Error('Die neue Karte wurde verändert und bleibt erhalten. Bitte Kartenübersicht neu prüfen.');}}
   if(!committed)await fs.rm(journal,{force:true});throw e;
  }finally{await fs.rm(staging,{recursive:true,force:true}).catch(()=>{});await fs.rm(cache,{force:true}).catch(()=>{});}
 }
 async scan(file){const r=await this.scanner(file);if(!r||r.status==='blocked'||(this.scanRequired()&&r.status!=='no-threat-detected'))throw new Error(r?.message||'Die Virenprüfung ist nicht verfügbar oder fehlgeschlagen.');if(!['no-threat-detected','unavailable'].includes(r.status))throw new Error(r.message||'Die Virenprüfung ist fehlgeschlagen.');return r;}
 async matches(t){return await this.matchesPayload(t)&&await matchesFlat(t);}
 async matchesPayload(t){
  try{await directoryTree(t.final);const marker=await readJSON(path.join(t.final,MARKER),null);if(marker?.id!==t.id||marker.gameId!==t.gameId)return false;const seen=[],dirs=[],expected=new Set();for(const f of t.files){let d=path.posix.dirname(f.path);while(d!=='.'){expected.add(d);d=path.posix.dirname(d);}}
   const walk=async(folder,relative='')=>{for(const e of await fs.readdir(folder,{withFileTypes:true})){const p=relative?relative+'/'+e.name:e.name;if(e.isSymbolicLink())throw Error();if(e.isDirectory()){dirs.push(p);await walk(path.join(folder,e.name),p);}else if(e.isFile())seen.push(p);else throw Error();}};await walk(t.final);if(seen.length!==t.files.length+1||dirs.length!==expected.size||dirs.some(d=>!expected.has(d)))return false;for(const f of t.files){const file=path.join(t.final,...f.path.split('/'));if(!seen.includes(f.path)||(await fs.stat(file)).size!==f.bytes||await digest(file)!==f.sha256)return false;}return true;}catch{return false;}
 }
 validTransaction(t){return t?.schema===1&&SUPPORTED.has(t.gameId)&&/^[a-f0-9-]{36}$/.test(t.id)&&typeof t.root==='string'&&path.isAbsolute(t.root)&&t.staging===path.join(t.root,'.modharbor-map-'+t.id+'.stage')&&t.final===path.join(t.root,'ModHarbor-'+t.id)&&validRecord(t.record)&&t.record.id===t.id&&t.record.gameId===t.gameId&&t.record.folder===t.final&&Array.isArray(t.files)&&t.files.length>0&&t.files.length<=LIMITS.entries&&t.files.every(f=>typeof f.sha256==='string'&&/^[a-f0-9]{64}$/.test(f.sha256)&&safeArchivePath(f.path)===f.path&&f.path!==MARKER&&Number.isSafeInteger(f.bytes)&&f.bytes>=0&&f.bytes<=LIMITS.entry)&&t.files.reduce((n,f)=>n+f.bytes,0)<=LIMITS.expanded&&(t.gameId!=='houseflipper2'||JSON.stringify(t.published)===JSON.stringify(flatManifest(t.id,t.files))&&t.record.targetFolder===t.root&&JSON.stringify(t.record.installedFiles)===JSON.stringify(t.published.map(f=>path.join(t.root,f.target))));}
 async recover(){
  for(const name of (await fs.readdir(this.journals)).filter(n=>/^[a-f0-9-]{36}\.json$/.test(n)).slice(0,100))try{
   const file=path.join(this.journals,name),t=await readJSON(file,null);if(!this.validTransaction(t)||name!==t.id+'.json')throw Error('Ungültiges Kartenjournal.');await this.validateTarget(t.gameId,t.root);await directoryTree(t.root);
   if(this.state.entries.some(e=>e.id===t.id)){await fs.rm(file);continue;}
   if(await existing(t.final)){if(!await this.matchesPayload(t))throw Error('Die unvollständige Karte wurde verändert und bleibt erhalten.');await this.assertIdle(t.gameId);await publishFlat(t,{resume:true});if(!await this.matches(t))throw Error('Die unvollständige Karte wurde verändert und bleibt erhalten.');await this.save({...this.state,entries:[...this.state.entries,t.record]});}
   if(await existing(t.staging)){const marker=await readJSON(path.join(t.staging,MARKER),null);if(marker?.id!==t.id)throw Error('Karten-Zwischenablage hat keine passende Eigentumskennung.');await directoryTree(t.staging);await fs.rm(t.staging,{recursive:true});}await fs.rm(file);
  }catch(e){this.warnings.push('Kartenwiederherstellung wartet: '+e.message);}
 }
}
module.exports={Maps,mapFiles,validNbt,directoryTree,SUPPORTED,MARKER};
