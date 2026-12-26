'use strict';
// Public SMR GraphQL queries. Neither URLs nor package metadata from the UI are authoritative.
const endpoint='https://api.ficsit.app/v2/query';
const GAME='satisfactory', SOURCE='ficsit';
const fields='id name mod_reference approved hidden logo downloads updated_at short_description authors{user{username}} compatibility{EA{state note} EXP{state note}}';
const releases='id mod_id version stability approved game_version required_on_remote targets{targetName link hash size} dependencies{mod_reference optional condition}';
const reference=v=>typeof v==='string'&&/^[A-Za-z_][A-Za-z0-9_]{0,99}$/.test(v);
const token=v=>typeof v==='string'&&/^[A-Za-z0-9]{1,64}$/.test(v);
const plain=(s,n=300)=>typeof s==='string'?s.replace(/[\x00-\x08\x0b-\x1f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,n):'';
const identity=x=>x?.source===SOURCE&&x.gameId===GAME&&reference(x.id);
const projectPage=m=>'https://ficsit.app/mod/'+m.id;
function check(item,profile){
 if(!identity(item)||profile?.gameId&&profile.gameId!==GAME)throw Error('Diese Mod gehört nicht zum Satisfactory-Katalog.');
}
async function request(catalog,query,variables){
 const response=await catalog.request(endpoint,{method:'POST',body:{query,variables},maxBytes:4*1024*1024,timeout:22000});
 if(!response?.data||response.errors?.length)throw Error('FICSIT.app hat keine vollständigen Daten geliefert. Bitte die Abfrage wiederholen.');
 return response.data;
}
function itemOf(m,expected){
 // Unlisted libraries (e.g. MarcioCommonLibs) are returned by the public API
 // by exact reference. Never list them in searches and still require approval.
 if(!m||m.approved!==true||typeof m.hidden!=='boolean'||!token(m.id)||!reference(m.mod_reference)||expected&&m.mod_reference!==expected)
   throw Error('Das angeforderte FICSIT-Projekt ist nicht öffentlich verfügbar oder stimmt nicht mit der Modkennung überein.');
 const icon=/^https:\/\/storage\.ficsit\.app\/file\/smr-prod-s3\/images\/mods\/[\w./%-]+\.(?:webp|png|jpe?g)$/i.test(m.logo)?m.logo:'';
 return {source:SOURCE,gameId:GAME,id:m.mod_reference,name:plain(m.name,200)||m.mod_reference,icon,url:projectPage(m),unlisted:m.hidden,
   author:(m.authors||[]).slice(0,6).map(a=>plain(a?.user?.username,60)).filter(Boolean).join(', '),
   summary:plain(m.short_description,2000),downloads:Number.isSafeInteger(m.downloads)?m.downloads:0,updated:plain(m.updated_at,80)};
}

// Only stable numeric releases are automatically selected. An invalid expression,
// even as one alternative in a disjunction, never becomes an unrestricted match.
function parts(v){
 const s=String(v);
 if(!/^(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){0,2}$/.test(s))return null;
 const n=s.split('.').map(Number);return [n[0],n[1]||0,n[2]||0];
}
function compare(a,b){return a[0]-b[0]||a[1]-b[1]||a[2]-b[2];}
function parseCondition(condition){
 if(typeof condition!=='string'||condition.length>160||!condition.trim())return null;
 const branches=[];
 for(const raw of condition.split('||')){
   const terms=[];
   for(const clause of raw.trim().replace(/(>=|<=|[<>=~^])\s+(?=\d)/g,'$1').split(/\s+/)){
     if(clause==='*'&&raw.trim()==='*'){terms.push(()=>true);continue;}
     const m=/^(>=|<=|>|<|=|\^|~)?(\d+(?:\.\d+){0,2})$/.exec(clause);
     const target=m&&parts(m[2]);if(!target)return null;
     const op=m[1]||'=';
     if(op==='^'||op==='~'){
       const pivot=op==='~'?1:target[0]?0:target[1]?1:2;
       const upper=target.map((n,i)=>i===pivot?n+1:i>pivot?0:n);
       terms.push(x=>compare(x,target)>=0&&compare(x,upper)<0);
     }else terms.push(x=>{
       const c=compare(x,target);
       return op==='='?c===0:op==='>'?c>0:op==='>='?c>=0:op==='<'?c<0:c<=0;
     });
   }
   branches.push(terms);
 }
 return version=>branches.some(terms=>terms.every(f=>f(version)));
}
function satisfies(version,condition){
 if(!['string','number'].includes(typeof version))return false;
 const n=parts(version),test=parseCondition(condition);
 return !!(n&&test&&test(n));
}
function dependencies(row){
 if(!Array.isArray(row.dependencies)||row.dependencies.length>100)return null;
 const result=[];
 for(const d of row.dependencies){
   if(!reference(d?.mod_reference)||typeof d.optional!=='boolean'||!parseCondition(d.condition))return null;
   result.push({source:SOURCE,id:d.mod_reference,type:d.optional?'optional':'required',condition:d.condition});
 }
 return result;
}
function versionOf(m,row,profile={}){
 if(!token(row?.id)||row.mod_id!==m.id||row.approved!==true||!Array.isArray(row.targets))return null;
 const targets=row.targets.filter(t=>t?.targetName==='Windows');
 const path='/v1/version/'+row.id+'/Windows/download',file=targets[0];
 const valid=targets.length===1&&file.link===path&&typeof file.hash==='string'&&/^[\da-f]{64}$/i.test(file.hash)&&Number.isSafeInteger(file.size)&&file.size>0;
 const stable=row.stability==='release'&&typeof row.version==='string'&&row.version.split('.').length===3&&!!parts(row.version);
 const deps=dependencies(row),sml=deps?.find(d=>d.id==='SML'&&d.type==='required');
 const state=m.compatibility?.[profile.experimental===true?'EXP':'EA'];
 const build=String(profile.gameVersion||'');
 let reason='',compatible='no';
 if(!valid)reason='Keine eindeutige Windows-Spielversion mit geprüfter Dateiangabe und SHA-256 verfügbar.';
 else if(!stable)reason='Vorabversion oder unbekanntes Versionsformat. Die automatische Einrichtung erfordert eine stabile Ausgabe.';
 else if(!deps||m.mod_reference!=='SML'&&!sml)reason='Angaben zu SML oder Abhängigkeiten fehlen oder sind nicht eindeutig prüfbar.';
 else if(profile.loader&&String(profile.loader).toLowerCase()!=='sml')reason='Diese Datei benötigt ein SML-Profil.';
 else if(['Broken','Damaged'].includes(state?.state))reason='FICSIT meldet Probleme mit diesem Projekt. '+plain(state.note,500);
 else if(!/^[1-9]\d{3,8}$/.test(build)||!parseCondition(row.game_version)||state?.state!=='Works'){
   compatible='unknown';reason='Build oder Kompatibilität ungeklärt. Prüfe den Spielordner und die Hinweise auf FICSIT.app.';
 }else if(!satisfies(build,row.game_version))reason='Benötigt Spielbuild '+row.game_version+'. Das Profil verwendet '+build+'.';
 else if(profile.loaderVersion&&!(m.mod_reference==='SML'?profile.loaderVersion===row.version:satisfies(profile.loaderVersion,sml.condition)))
   reason='Die festgelegte SML-Version passt nicht zu dieser Datei.';
 else{
   compatible='yes';reason='Windows · Build '+build+(sml?' · SML '+sml.condition:'')+'. Passend laut FICSIT-Metadaten.'+
     (row.required_on_remote?' Auch die Gegenstelle benötigt diese Mod.':'')+(state.note?' '+plain(state.note,800):'');
 }
 const version=plain(row.version,80),projectId=m.mod_reference;
 return {source:SOURCE,projectId,id:row.id,name:version,version,compatible,reason,supported:compatible==='yes',
   fileName:stable?projectId+'-Windows-'+version+'.smod':'',fileSize:valid?file.size:0,downloadUrl:compatible==='yes'?'https://api.ficsit.app'+path:'',
   url:projectPage(m),hashes:valid?{sha256:file.hash.toLowerCase()}:{},dependencies:deps||[],gameVersion:plain(row.game_version,256),
   smlVersion:sml?.condition||'',requiredOnRemote:row.required_on_remote===true,build,experimental:profile.experimental===true,
   description:plain(row.changelog,5000)};
}
async function search(catalog,{gameId,query='',gameVersion,loader}){
 if(gameId!==GAME)throw Error('FICSIT ist nur für Satisfactory verfügbar.');
 const term=plain(query,160),filter={limit:50,order_by:term?'search':'downloads',order:'desc',hidden:false};
 if(term)filter.search=term;
 const data=await request(catalog,'query Browse($filter:ModFilter!){getMods(filter:$filter){mods{'+fields+' latestVersions{release{'+releases+'}}}}}',{filter});
 if(!Array.isArray(data.getMods?.mods))throw Error('FICSIT-Suche ohne gültige Projektliste.');
 const items=[];
 for(const m of data.getMods.mods.slice(0,50)){
   if(!m||m.hidden!==false||m.approved!==true||!reference(m.mod_reference)||!token(m.id))continue;
   const item=itemOf(m),latest=versionOf(m,m.latestVersions?.release,{gameVersion,loader});
   if(latest?.compatible==='yes'){item.matchingVersion=latest.version;item.matchingVersionId=latest.id;}
   else if(latest)item.summary=latest.reason+' '+item.summary;
   items.push(item);
 }
 const score=item=>[item.id,item.name].some(v=>v.toLowerCase()===term.toLowerCase())?2:item.name.toLowerCase().includes(term.toLowerCase())?1:0;
 return items.sort((a,b)=>score(b)-score(a));
}
async function details(catalog,item){
 check(item);
 const {getModByReference:m}=await request(catalog,'query Details($ref:ModReference!){getModByReference(modReference:$ref){'+fields+' full_description latestVersions{release{dependencies{mod_reference condition optional}}}}}',{ref:item.id});
 const project=itemOf(m,item.id),deps=dependencies(m.latestVersions?.release||{});
 return {project,description:plain(m.full_description,70000)||project.summary,images:project.icon?[{url:project.icon,title:project.name}]:[],
   dependencies:(deps||[]).map(d=>d.id+' '+d.condition+(d.type==='optional'?' (optional)':'')),license:'',website:project.url,
   warnings:[m.compatibility?.EA?.note].filter(Boolean).map(s=>plain(s,1000))};
}
async function projectVersions(catalog,ref,profile){
 const {getModByReference:m}=await request(catalog,'query Versions($ref:ModReference!){getModByReference(modReference:$ref){'+fields+' versions(filter:{limit:100,order_by:created_at,order:desc}){'+releases+'}}}',{ref});
 const item=itemOf(m,ref);
 if(!Array.isArray(m.versions))throw Error('FICSIT hat keine Versionsliste geliefert.');
 const versions=m.versions.slice(0,100).map(row=>versionOf(m,row,profile)).filter(Boolean);
 versions.sort((a,b)=>Number(b.supported)-Number(a.supported)||(a.supported?compare(parts(b.version),parts(a.version)):0));
 return {item,versions};
}
async function exact(catalog,ref,id,profile){
 if(!token(id))throw Error('Ungültige FICSIT-Dateikennung.');
 const {getVersion:r}=await request(catalog,'query Exact($id:VersionID!){getVersion(versionId:$id){'+releases+' changelog mod{'+fields+'}}}',{id});
 const item=itemOf(r?.mod,ref);
 const version=versionOf(r.mod,r,profile);
 if(!version||version.id!==id)throw Error('Die FICSIT-Datei stimmt nicht mehr mit dem gewählten Projekt überein.');
 return {item,version};
}
async function versions(catalog,item,profile={},versionId){
 check(item,profile);
 if(versionId)return [(await exact(catalog,item.id,versionId,profile)).version];
 return (await projectVersions(catalog,item.id,profile)).versions;
}
async function resolveDownload(catalog,item,version){
 check(item);
 const checked=(await exact(catalog,item.id,version?.id,{gameVersion:version?.build,experimental:version?.experimental})).version;
 if(checked.compatible!=='yes'||version.source!==SOURCE||version.projectId!==item.id||checked.version!==version.version||
     checked.hashes.sha256!==version.hashes?.sha256||checked.fileSize!==version.fileSize||checked.downloadUrl!==version.downloadUrl||
     checked.gameVersion!==version.gameVersion||JSON.stringify(checked.dependencies)!==JSON.stringify(version.dependencies))
   throw Error('Die FICSIT-Dateiangaben haben sich geändert oder passen nicht. Bitte die Version neu auswählen.');
 return checked;
}

// Resolve the whole graph before handing any archive to the existing staging transaction.
// Reusing a local dependency never changes its origin or replaces it with a web download.
const refOf=m=>m.satisfactory?.reference||(m.source===SOURCE?m.projectId:undefined);
const depsOf=m=>m.satisfactory?.dependencies||m.dependencies||[];
function localStep(m){
 const id=refOf(m);
 return {item:{source:m.source,gameId:GAME,id,name:m.name||id},
   version:{id:m.versionId,projectId:id,version:m.version,source:m.source,dependencies:depsOf(m)},existing:true};
}
async function graph(catalog,root,profile){
 const installed=new Map(),cache=new Map();
 for(const mod of profile.mods||[]){
   const id=refOf(mod);if(!id)continue;
   if(installed.has(id))throw Error('Mehrere Installationen von '+id+' im gleichen Profil. Bitte zuerst die Dubletten prüfen.');
   installed.set(id,mod);
 }
 const requested=root.item.id;
 const existingRoot=installed.get(requested);
 if(existingRoot&&existingRoot.source!==root.item.source)throw Error('Die Mod '+requested+' stammt bereits aus einer anderen Quelle. Bitte erst die vorhandene Installation prüfen.');
 let budget=1200,problem='';
 const build=String(profile.gameVersion||'');
 async function solve(chosen){
   if(--budget<0||chosen.size>100)throw Error('Zu viele Satisfactory-Versionskombinationen oder Abhängigkeiten. Das Profil bleibt unverändert.');
   const needed=new Set(),rules=new Map();
   function requirement(d,owner,required){
     if(!reference(d.id)||!parseCondition(d.condition))throw Error('Unbekannte Abhängigkeitsangabe bei '+owner+'.');
     if(!rules.has(d.id))rules.set(d.id,[]);
     rules.get(d.id).push({owner,condition:d.condition});
     if(required)needed.add(d.id);
   }
   for(const [id,step] of chosen){
     for(const dep of step.version.dependencies||[]){
       if(dep.type==='required'||dep.type==='optional')requirement(dep,id,dep.type==='required');
     }
   }
   // Also keep already enabled consumers compatible when replacing a shared library.
   for(const [id,m] of installed)if(m.enabled!==false&&!chosen.has(id)){
     for(const dep of depsOf(m))if(dep.type==='required'&&dep.source===SOURCE)requirement(dep,id,false);
   }
   const fits=(id,v)=>(rules.get(id)||[]).every(rule=>satisfies(v,rule.condition));
   function conflict(id){
     problem='Keine passende Version für '+id+'. Gefordert von '+(rules.get(id)||[]).map(r=>r.owner+' ('+r.condition+')').join(', ')+'.';
     return null;
   }
   for(const [id,step] of chosen)if(!fits(id,step.version.version))return conflict(id);
   const id=[...needed].find(k=>!chosen.has(k));
   if(!id){
     const result=[],visiting=new Set(),done=new Set();
     function visit(key){
       if(done.has(key))return;
       if(visiting.has(key))throw Error('Zyklische Mod-Abhängigkeit bei '+key+'.');
       visiting.add(key);
       const step=chosen.get(key);
       for(const d of step.version.dependencies||[])if(d.type==='required')visit(d.id);
       visiting.delete(key);done.add(key);
       if(!step.existing)result.push(step);
     }
     visit(requested);return result;
   }
   const next=step=>solve(new Map([...chosen,[id,step]]));
   const old=installed.get(id);
   if(old&&fits(id,old.version)&&(!old.satisfactory?.gameVersion||satisfies(build,old.satisfactory.gameVersion))&&
      (id!=='SML'||!profile.loaderVersion||old.version===profile.loaderVersion)){
     if(old.source==='local'&&old.enabled===false)throw Error('Bitte die vorhandene lokale Abhängigkeit '+id+' vor der Installation aktivieren.');
     if(old.enabled!==false){
       const answer=await next(localStep(old));if(answer)return answer;
     }
   }
   if(old&&old.source!==SOURCE)return conflict(id);
   if(!cache.has(id)){
     if(cache.size>=99)throw Error('Zu viele benötigte FICSIT-Projekte.');
     cache.set(id,await projectVersions(catalog,id,profile));
   }
   const {item,versions}=cache.get(id);
   let tried=false;
   for(const version of versions){
     if(version.compatible!=='yes'||!fits(id,version.version))continue;
     if(old?.enabled!==false&&old?.versionId===version.id)continue;
     tried=true;
     const answer=await next({item,version});if(answer)return answer;
   }
   return tried?null:conflict(id);
 }
 const result=await solve(new Map([[requested,root]]));
 if(!result)throw Error(problem||'Die benötigten Versionen passen nicht zusammen.');
 return result;
}
async function resolveInstallPlan(catalog,item,version,profile){
 check(item,profile);
 if(!profile||profile.gameId!==GAME||version?.source!==SOURCE||version.projectId!==item.id)
   throw Error('Die gewählte Version gehört nicht zu diesem Satisfactory-Profil.');
 const root=await exact(catalog,item.id,version.id,profile);
 if(root.version.compatible!=='yes')throw Error(root.version.reason);
 if(root.version.hashes.sha256!==version.hashes?.sha256||root.version.version!==version.version)
   throw Error('Die gewählte FICSIT-Version wurde geändert. Bitte erneut prüfen.');
 return graph(catalog,root,profile);
}
async function resolveLocalPlan(catalog,record,profile){
 if(profile?.gameId!==GAME||record?.source!=='local'||!reference(record.satisfactory?.reference))
   throw Error('Keine geprüfte lokale Satisfactory-Mod.');
 return graph(catalog,localStep(record),profile);
}
module.exports={search,details,versions,resolveDownload,resolveInstallPlan,resolveLocalPlan,satisfies};
