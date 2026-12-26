'use strict';
// A .smod is a ZIP containing one packaged Unreal plugin. Its reference, not
// the download name or the display name, controls the destination directory.
const path=require('node:path');
const {safeArchivePath}=require('./safety');
const reference=/^[A-Za-z_][A-Za-z0-9_]{0,99}$/;
const stores=['steam','epic'];
const validRef=ref=>typeof ref==='string'&&reference.test(ref)&&safeArchivePath(ref)===ref;
const validVersion=v=>typeof v==='string'&&/^\d+\.\d+\.\d+(?:-[0-9a-z.-]+)?(?:\+[0-9a-z.-]+)?$/i.test(v)&&v.length<100;
const condition=v=>typeof v==='string'&&v.length>0&&v.length<=160&&/^[a-zA-Z0-9.*=<>~^|,+ -]+$/.test(v);
function matches(value,range){
 return condition(range)&&require('./ficsit').satisfies(String(value),range);
}
function downloadGuard(item,version){
 const id=version.id;
 if(item.gameId!=='satisfactory'||item.source!=='ficsit'||!validRef(item.id)||!validVersion(version.version)||
    version.compatible!=='yes'||typeof id!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(id)||
    !/^[a-f0-9]{64}$/i.test(version.hashes?.sha256||''))throw Error('Für diese Satisfactory-Datei fehlt eine bestätigte Windows-Version mit FICSIT-Prüfsumme.');
 const api='https://api.ficsit.app/v1/version/'+id+'/Windows/download';
 if(version.downloadUrl!==api)throw Error('Nur der offizielle Windows-Download der gewählten FICSIT-Version ist erlaubt.');
 return value=>{
   const url=new URL(value);
   if(value!==api&&(url.origin!=='https://storage.ficsit.app'||!url.pathname.startsWith('/file/smr-prod-s3/mods/')||
     url.username||url.password||url.hash))throw Error('Unbekanntes Weiterleitungsziel beim FICSIT-Download.');
 };
}
function bytes(entry){
 const data=entry.getData();
 if(!Buffer.isBuffer(data)||data.length!==entry.header.size)throw Error('Die Satisfactory-Datei ist beschädigt.');
 return data;
}
function json(entry){
 if(entry.header.size>512*1024)throw Error('Die Satisfactory-Paketbeschreibung ist ungewöhnlich groß.');
 let result;
 try{result=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes(entry)));}catch{throw Error('Die Satisfactory-Paketbeschreibung ist beschädigt.');}
 if(!result||Array.isArray(result)||typeof result!=='object')throw Error('Ungültige Satisfactory-Paketbeschreibung.');
 return result;
}
function dependencies(meta,ref,version){
 const deps=[];
 function add(id,type,range){
   if(!validRef(id)||id.toLowerCase()===ref.toLowerCase()||!condition(range))throw Error('Ungültige Abhängigkeit im Satisfactory-Paket.');
   if(!deps.some(d=>d.id===id&&d.type===type&&d.condition===range))deps.push({source:'ficsit',id,type,condition:range});
 }
 if(meta.Plugins!==undefined&&(!Array.isArray(meta.Plugins)||meta.Plugins.length>150))throw Error('Ungültige Liste der Satisfactory-Abhängigkeiten.');
 for(const d of meta.Plugins||[]){
   if(!d||!validRef(d.Name))throw Error('Ungültige Plugin-Kennung in der Satisfactory-Mod.');
   if(d.Enabled===false||d.BasePlugin===true)continue;
   add(d.Name,d.Optional===true?'optional':'required',d.SemVersion||'*');
 }
 for(const d of version.dependencies||[]){
   if(d.source!=='ficsit'||!['required','optional','incompatible'].includes(d.type))throw Error('Unbekannte Quelle für eine Satisfactory-Abhängigkeit.');
   add(d.id,d.type,d.condition||'*');
 }
 if(ref!=='SML'&&!deps.some(d=>d.id==='SML'&&d.type==='required'))add('SML','required',version.smlVersion||'*');
 return deps;
}
function assertTarget(info,build,store){
 if(!/^[1-9]\d{3,8}$/.test(String(build))||!matches(build,info.gameVersion))
   throw Error('„'+info.reference+'“ benötigt Satisfactory-Build '+info.gameVersion+'. Bitte Spielversion und Mod prüfen.');
 if(store&&(!stores.includes(store)||!info.stores.includes(store)))
   throw Error('„'+info.reference+'“ enthält keine passende Windows-Version für '+(store==='epic'?'Epic':'Steam')+'.');
}
function assertProfile(profile,{build=profile.gameVersion,store}={}){
 if(profile.gameId!=='satisfactory'||!Array.isArray(profile.mods))throw Error('Kein gültiges Satisfactory-Profil.');
 const active=profile.mods.filter(m=>m.enabled!==false);
 if(!active.length)return true;
 if(profile.loader!=='sml'||String(profile.gameVersion)!==String(build))throw Error('Satisfactory-Build oder SML-Profil stimmt nicht mit dem Spiel überein. Bitte das Profil prüfen.');
 const refs=new Map(),moduleOwners=new Map();
 for(const mod of active){
   const info=mod.satisfactory;
   if(!info||!validRef(info.reference)||!validVersion(mod.version)||!Array.isArray(info.dependencies)||!Array.isArray(info.stores))
     throw Error('Satisfactory-Paketinformationen fehlen. Bitte die Mod neu einrichten.');
   const key=info.reference.toLowerCase();
   if(refs.has(key))throw Error('Mehrere aktive Satisfactory-Pakete verwenden dieselbe Kennung „'+info.reference+'“.');
   refs.set(key,mod);assertTarget(info,build,store);
   for(const moduleName of info.modules||[]){
     if(!validRef(moduleName))throw Error('Ungültiger Satisfactory-Modulname.');
     const key=moduleName.toLowerCase(),owner=moduleOwners.get(key);
     if(owner)throw Error('„'+owner+'“ und „'+info.reference+'“ beanspruchen dasselbe Windows-Modul „'+moduleName+'“.');
     moduleOwners.set(key,info.reference);
   }
 }
 if(!refs.has('sml'))throw Error('Der Satisfactory Mod Loader (SML) fehlt oder ist deaktiviert.');
 if(profile.loaderVersion&&profile.loaderVersion!==refs.get('sml').version)throw Error('Die installierte SML-Version passt nicht zur im Profil festgelegten Version.');
 for(const mod of active)for(const d of mod.satisfactory.dependencies){
   if(!validRef(d.id)||!condition(d.condition)||!['required','optional','incompatible'].includes(d.type))throw Error('Ungültige Satisfactory-Abhängigkeit.');
   const installed=refs.get(d.id.toLowerCase());
   if(!installed&&d.type!=='required')continue;
   if(d.type==='incompatible'?matches(installed.version,d.condition):!installed||!matches(installed.version,d.condition))
     throw Error('„'+mod.satisfactory.reference+'“ '+(d.type==='incompatible'?'ist unverträglich mit':'benötigt')+' „'+d.id+'“ '+d.condition+'. Bitte die aktive Version prüfen.');
 }
 return true;
}
function inspect(entries,profile,item={},version={},store){
 const descriptors=entries.filter(f=>/\.uplugin$/i.test(f.relative));
 if(descriptors.length!==1)throw Error('Bitte genau eine vollständige Satisfactory-Windows-Mod mit .uplugin-Datei auswählen.');
 const descriptor=descriptors[0],name=path.posix.basename(descriptor.relative);
 const ref=name.slice(0,-8),prefix=descriptor.relative.slice(0,-name.length);
 if(!validRef(ref)||name!==ref+'.uplugin'||!['',ref+'/', 'Mods/'+ref+'/', 'FactoryGame/Mods/'+ref+'/'].includes(prefix))throw Error('Der Mod-Ordner muss genau wie die .uplugin-Datei heißen.');
 const meta=json(descriptor.entry),sem=meta.SemVersion||meta.VersionName;
 if(meta.PreBuildSteps||meta.PostBuildSteps||meta.AdditionalPluginDirectories||meta.AdditionalRootDirectories)
   throw Error('Ein Satisfactory-Entwicklungspaket mit externen Pfaden oder Build-Skripten ist nicht für den Spielclient bestimmt.');
 if(meta.SupportedTargetPlatforms!==undefined&&(!Array.isArray(meta.SupportedTargetPlatforms)||
    meta.SupportedTargetPlatforms.length&&!meta.SupportedTargetPlatforms.some(p=>/^(?:Windows|Win64)$/i.test(p))))
   throw Error('Die Satisfactory-Mod unterstützt den Windows-Spielclient nicht.');
 if(!Number.isInteger(meta.FileVersion)||meta.FileVersion<1||!validVersion(sem)||!condition(meta.GameVersion))
   throw Error('Die Satisfactory-Mod benötigt eine gültige Versions- und Buildangabe in der .uplugin-Datei.');
 if(profile.gameId!=='satisfactory'||profile.loader!=='sml')throw Error('Dieses Paket benötigt ein Satisfactory-Profil mit SML.');
 if(item.source==='ficsit'){
   if(item.id!==ref||version.projectId&&version.projectId!==ref||version.version!==sem||
      version.gameVersion&&!matches(profile.gameVersion,version.gameVersion))throw Error('FICSIT und .uplugin stimmen bei Mod, Version oder Spiel-Build nicht überein.');
 }else if(item.source&&item.source!=='local')throw Error('Für Satisfactory bitte ein Originalpaket von FICSIT oder einen lokalen Import nutzen.');
 if(meta.Modules!==undefined&&(!Array.isArray(meta.Modules)||meta.Modules.length>128))throw Error('Ungültige Satisfactory-Modulliste.');
 const modules=new Set();
 for(const m of meta.Modules||[]){
   if(!m||!validRef(m.Name)||modules.has(m.Name))throw Error('Ungültiges Satisfactory-Modul.');
   if(!/^(?:Editor|Developer|ServerOnly|Program)/i.test(m.Type||''))modules.add(m.Name);
 }
 if(meta.Modules?.length&&!modules.size)throw Error('Dieses Satisfactory-Paket enthält kein Modul für den Spielclient.');
 if(ref==='SML'&&!modules.has('SML'))throw Error('Das SML-Paket enthält kein SML-Laufzeitmodul.');
 const mapped=[],files=new Map(),dlls=new Set(),declared=new Set(),targets=new Set();
 let hasContent=false;
 for(const {relative,entry} of entries){
   if(/^(?:readme|changelog|licen[cs]e)(?:\.(?:md|txt))?$/i.test(relative))continue;
   if(!relative.startsWith(prefix))throw Error('Das Archiv enthält Dateien außerhalb der Satisfactory-Mod.');
   const file=safeArchivePath(relative.slice(prefix.length));
   if(/^(?:readme|changelog|licen[cs]e)(?:\.(?:md|txt))?$/i.test(file)||/^Resources\/.+\.(?:pdn|psd|xcf)$/i.test(file)||
      /^Binaries\/Win64\/FactoryGame(?:Steam|EGS)-[\w]+-Win64-Shipping\.pdb$/.test(file))continue;
   if(files.has(file.toLowerCase()))throw Error('Doppeltes Satisfactory-Dateiziel.');
   const target=safeArchivePath('FactoryGame/Mods/'+ref+'/'+file);
   if(/^Binaries\/Win64\/FactoryGame(?:Steam|EGS)-\w+-Win64-Shipping\.dll$/.test(file)){
     dlls.add(path.posix.basename(file));
   }else if(/^Binaries\/Win64\/FactoryGame(?:Steam|EGS)-Win64-Shipping\.modules$/.test(file)){
     const mod=json(entry);
     if(mod.BuildId!=='SML'||!mod.Modules||typeof mod.Modules!=='object'||Array.isArray(mod.Modules)||!Object.keys(mod.Modules).length)
       throw Error('Die Windows-Moduldatei gehört nicht zum Satisfactory Mod Loader.');
     const launcher=file.includes('GameSteam-')?'Steam':'EGS';
     for(const [key,dll] of Object.entries(mod.Modules)){
       if(!modules.has(key)||dll!=='FactoryGame'+launcher+'-'+key+'-Win64-Shipping.dll')throw Error('Die DLL-Zuordnung passt nicht zur Satisfactory-Mod.');
       declared.add(dll);
     }
     if([...modules].every(key=>Object.hasOwn(mod.Modules,key)))targets.add(launcher==='Steam'?'steam':'epic');
   }else if(/^Content\/Paks\/Windows\/[^/]+\.(?:pak|ucas|utoc|sig)$/i.test(file)){
     if(/\.pak$/i.test(file)&&entry.header.size)hasContent=true;
   }else if(file!==name&&!/^(?:Resources\/.+\.(?:png|jpe?g|ico)|Config\/.+\.(?:ini|json)|Content\/Localization\/.+\.(?:locres|locmeta))$/i.test(file)){
     throw Error('Ein Dateityp oder Ziel passt nicht zu einer Satisfactory-Windows-Mod. Unzulässiger Pfad: '+file);
   }
   const data=bytes(entry);
   if(/\.dll$/i.test(file)){
     const pe=data.length>=64?data.readUInt32LE(60):0;
     if(data[0]!==77||data[1]!==90||pe<64||pe+24>data.length||data.readUInt32LE(pe)!==0x4550||data.readUInt16LE(pe+4)!==0x8664||!(data.readUInt16LE(pe+22)&0x2000))
       throw Error('Die Windows-Mod enthält keine gültige 64-Bit-DLL.');
   }
   mapped.push({path:target,data});files.set(file.toLowerCase(),true);
 }
 if(dlls.size!==declared.size||[...dlls].some(d=>!declared.has(d))||modules.size&&!targets.size)
   throw Error('Die Windows-DLLs fehlen oder passen nicht zur .modules-Datei.');
 if(!modules.size&&(!hasContent||ref==='SML'))throw Error('Dieses Paket enthält keine spielbare Satisfactory-Windows-Mod.');
 for(const file of files.keys())if(/\.(?:ucas|utoc)$/.test(file)&&!files.has(file.slice(0,-4)+(file.endsWith('ucas')?'utoc':'ucas')))throw Error('Das Paket enthält unvollständige Satisfactory-Spieldaten.');
 const info={reference:ref,gameVersion:meta.GameVersion,stores:modules.size?[...targets]:[...stores],modules:[...modules],dependencies:dependencies(meta,ref,version)};
 assertTarget(info,profile.gameVersion,store);
 return {info,mapped,version:sem,name:typeof meta.FriendlyName==='string'&&meta.FriendlyName.trim()?meta.FriendlyName.trim().slice(0,200):ref};
}
module.exports={inspect,assertProfile,assertTarget,downloadGuard};
