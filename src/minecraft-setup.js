'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {safeFile}=require('./files');
const {LIMITS,sha256,safeArchivePath}=require('./safety');
const {checkMinecraftJar,checkRange,parts,matchesToken}=require('./minecraft-manifest');

function configPath(name) {
  const match=/^(?:(?:client-)?overrides\/)?(config\/.+\.(?:cfg|ini|toml|json|json5|jsonc|properties|yaml|yml|snbt|txt))$/i.exec(name);
  if(!match)return null;
  if(safeArchivePath(name)!==name || name.split('/').some(s=>s.startsWith('.')))throw Error('Ungültiger Konfigurationspfad.');
  return 'config/'+match[1].slice(7);
}
function defaults(entries,jar=false) {
  const configs=new Map();
  let total=0;
  for(const {relative,entry} of entries){
    // Plain JAR resources are private to the mod. Only explicit overrides are external.
    if(jar&&!/^(?:client-)?overrides\//i.test(relative))continue;
    const target=configPath(relative);
    if(!target)continue;
    if(entry.header.size>1024**2||(total+=entry.header.size)>4*1024**2||configs.size>=500)
      throw Error('Zu viele oder zu große Minecraft-Konfigurationen.');
    const data=entry.getData();
    try {
      if(data.length!==entry.header.size||data.includes(0))throw Error();
      const text=new TextDecoder('utf8',{fatal:true}).decode(data);
      if(/\.json$/i.test(target))JSON.parse(text);
    } catch { throw Error('Ungültige Minecraft-Konfiguration in '+relative+'.'); }
    const key=target.toLowerCase(),client=/^client-overrides\//i.test(relative),prior=configs.get(key);
    if(prior?.client===client)throw Error('Doppelte Minecraft-Konfiguration in '+target+'.');
    if(!prior||client)configs.set(key,{path:target,data,client});
  }
  return [...configs.values()].map(({path,data})=>({path,data}));
}

// A missing file may be restored from a newly checked receipt. Never replace
// modified JARs or claim user-generated settings as installer-owned files.
async function checkReceipt(installer,profile,record) {
  const paths=installer.paths(profile);
  if(!/^mod-[a-f0-9]{24}$/.test(record.id))throw Error('Ungültige Minecraft-Paketkennung.');
  const root=record.enabled===false?path.join(paths.base,'disabled',record.id):paths.files;
  let missing=!record.files?.length;
  for(const f of record.files||[]){
    try {
      const file=await safeFile(root,f.path),stat=await fs.lstat(file);
      if(!stat.isFile()||stat.size>LIMITS.download)throw Error('Ungültige Profildatei: '+f.path);
      if(!configPath(f.path)&&(stat.size!==f.size||sha256(await fs.readFile(file))!==f.sha256))
        throw Error('Die Datei „'+f.path+'“ wurde verändert. Bitte sichere sie vor einer Neuinstallation.');
    }catch(error){if(error.code!=='ENOENT')throw error;missing=true;}
  }
  return missing;
}
async function repairPlan(installer,profile,plan){
  for(const step of plan) {
    const installed=profile.mods.find(m=>m.source===step.item.source&&String(m.projectId)===step.item.id&&String(m.versionId)===step.version.id);
    if(installed&&await checkReceipt(installer,profile,installed))step.force=true;
  }
}

// Never turn an arbitrary Fabric ID into a project URL. These stable Modrinth
// projects are fallback identities for common libraries omitted in API data.
// The resulting JARs still have to provide the requested ID and version.
const libraries=new Map(Object.entries({
  'fabric-api':'P7dR8mSH',fabric:'P7dR8mSH','fabric-language-kotlin':'Ha28R6CL',
  libipn:'onSQdWhM',sodium:'AANobbMI','cloth-config':'9s6osm5g',modmenu:'mOgUt4GM',
  architectury:'lhGA9TYQ','fabric-lifecycle-events-v1':'P7dR8mSH',
  'fabric-resource-loader-v0':'P7dR8mSH','fabric-resource-loader-v1':'P7dR8mSH'
}));
const runtime=new Set(['minecraft','java','fabricloader']);
const numeric=s=>String(s).replace(/\+[^\s]+/g,'');
function collect(files,file,profile,info,level=0){
  const manifest=files.find(e=>e.relative==='fabric.mod.json');
  if(!manifest&&level)return;
  if(level&&manifest.entry.header.size<=1024**2){
    try{if(JSON.parse(manifest.entry.getData().toString('utf8')).environment==='server')return;}catch{}
  }
  const m=checkMinecraftJar(files,file,level?{}:profile);
  if(!m)return;
  if(!level){
    if(info.roots.has(m.id))throw Error('Doppelte Fabric-Mod „'+m.id+'“ in '+info.roots.get(m.id).file+' und '+file+'.');
    info.roots.set(m.id,{m,file,mod:info.owner});
  }
  for(const id of [m.id,...(Array.isArray(m.provides)?m.provides:[])]){
    if(typeof id!=='string')continue;
    if(!info.versions.has(id))info.versions.set(id,new Set());
    info.versions.get(id).add(m.version);
  }
  for(const nested of Array.isArray(m.jars)?m.jars:[]){
    const child=files.find(e=>e.relative===nested?.file);
    if(!child||!child.relative.endsWith('.jar'))throw Error(file+' enthält eine ungültige eingebettete Fabric-Bibliothek.');
    if(level>=5||++info.count>1024||(info.bytes+=child.entry.header.size)>LIMITS.expanded)
      throw Error('Die eingebetteten Fabric-Bibliotheken überschreiten die Prüfgrenze.');
    const data=child.entry.getData();
    if(data.length!==child.entry.header.size)throw Error('Beschädigte Fabric-Bibliothek in '+file);
    collect(require('./installer').validateZip(data,LIMITS,{caseSensitivePaths:true}),child.relative,profile,info,level+1);
  }
}
async function inspect(profile,profiles){
  if(profile.gameId!=='minecraft'||profile.loader?.toLowerCase()!=='fabric')return [];
  const info={versions:new Map(),roots:new Map(),bytes:0,count:0};
  for(const mod of profile.mods.filter(m=>m.enabled!==false)){
    info.owner=mod;
    for(const f of mod.files||[]){
      if(!/^mods\/[^/]+\.jar$/i.test(f.path))continue;
      let file;
      try{file=await safeFile(profiles.root(profile.id),f.path);}
      catch(e){
        if(e.code!=='ENOENT')throw e;
        const error=Error('„'+mod.name+'“ fehlt im Profil. Bitte in der Modsuche für diese Mod „Einrichtung prüfen“ wählen.');
        return [{record:mod,error,restore:true}];
      }
      const stat=await fs.lstat(file);
      if(!stat.isFile()||stat.size>LIMITS.download)throw Error('Ungültige Moddatei: '+f.path);
      const data=await fs.readFile(file);
      if(sha256(data)!==f.sha256)throw Error('„'+f.path+'“ wurde nach der Installation verändert.');
      collect(require('./installer').validateZip(data,LIMITS,{caseSensitivePaths:true}),f.path,profile,info);
    }
  }
  const missing=[];
  for(const {m,file} of info.roots.values()){
    if(m.schemaVersion===0)continue;
    for(const [id,spec] of Object.entries(m.depends||{})){
      if(runtime.has(id))continue;
      const versions=info.versions.get(id);
      if(!versions){missing.push({id,spec,file,project:libraries.get(id)});continue;}
      let error;
      for(const actual of versions){
        try{checkRange(numeric(actual),[].concat(spec).map(numeric),id,file);error=null;break;}catch(e){error=e;}
      }
      if(error){
        const record=info.roots.get(id)?.mod;
        if(!record)throw error;
        missing.push({id,spec,file,error,record});
      }
    }
    for(const [id,spec] of Object.entries(m.breaks||{})){
      const other=info.roots.get(id);
      if(!other)continue;
      const v=parts(numeric(other.m.version));
      if([].concat(spec).some(r=>typeof r==='string'&&(r==='*'||v&&r.trim().split(/\s+/).every(t=>matchesToken(v,t)===true))))
        throw Error(file+' ist laut Fabric mit '+other.file+' unvereinbar.');
    }
  }
  return missing;
}
async function complete({profile,profiles,installer,catalog,allowDownload=false,progress=()=>{},selected}){
  if(profile.gameId!=='minecraft'||profile.loader?.toLowerCase()!=='fabric')return;
  const attempted=new Set();
  for(;;){
    progress('Fabric-Bibliotheken und Versionsangaben werden geprüft …');
    const missing=await inspect(profile,profiles);
    if(!missing.length)return;
    const need=missing[0];
    const fail=()=>need.error||Error(need.file+' benötigt „'+need.id+'“ ('+[].concat(need.spec).join(' oder ').slice(0,120)+'). Keine passende aktive Bibliothek gefunden. Bitte die Quelle oder die Version prüfen.');
    const old=need.record,source=old?.source||'modrinth',project=old?.projectId||need.project;
    const key=source+':'+project;
    if(!allowDownload||!project||!['modrinth','curseforge'].includes(source)||attempted.has(key)||attempted.size>=12)throw fail();
    if(old&&!need.restore&&selected?.source===source&&selected.id===project)throw fail();
    if(need.restore&&!old.versionId)throw fail();
    attempted.add(key);
    const item={id:project,gameId:'minecraft',source,name:old?.name||need.id,projectType:'mod',
      url:old?.url||('https://modrinth.com/mod/'+project),icon:old?.icon};
    progress('Passende Bibliothek für „'+item.name+'“ wird geprüft …');
    const {versions}=await catalog.versions({item,profile,checkProfile:true,...(need.restore?{versionId:old.versionId}:{})});
    const version=versions.find(v=>{
      if(v.supported===false||v.compatible!=='yes'||v.minecraftSide==='server'||v.releaseType==='alpha'||v.secondary)return false;
      if(need.restore)return v.id===old.versionId;
      if(old&&v.id===old.versionId)return false;
      if(old||need.id==='libipn'||need.id==='fabric-language-kotlin'){
        try{checkRange(numeric(v.version),[].concat(need.spec).map(numeric),need.id,need.file);}catch{return false;}
      }
      return true;
    });
    if(!version)throw fail();
    const entries=await catalog.resolveInstallPlan({item,version,profile});
    // A fallback must not undo the selected version of an active package.
    if(entries.some(step=>profile.mods.some(m=>m.enabled!==false&&m.source===step.item.source&&m.projectId===step.item.id&&m.versionId!==step.version.id&&m.id!==old?.id)))throw fail();
    await repairPlan(installer,profile,entries);
    profile=await require('./package-batch').applyBatch({profile,entries,catalog,installer,profiles});
  }
}
module.exports={configPath,defaults,repairPlan,inspect,complete};
