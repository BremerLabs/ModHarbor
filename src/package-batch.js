'use strict';
const {validatePlan,validateInstalled,candidateConflict}=require('./compatibility');
const {branchChanges,compareVersions,versionMatches}=require('./dependencies');
const {isAsset}=require('./asset-layers');
const CONFIG=/\.(?:cfg|ini|json|json5|jsonc|snbt|toml|yaml|yml|properties)$/i;
const key=x=>`${x.source}:${x.projectId||x.id}`;
const stepKey=e=>key(e.item);
function future(profile,entries){const replaced=new Set(entries.map(stepKey));return {...profile,mods:[...profile.mods.filter(m=>!replaced.has(key(m))),...entries.map(e=>({...e.version,source:e.item.source,projectId:e.item.id,versionId:e.version.id,name:e.item.name,enabled:e.enabled!==false}))]};}
function collision(file,incoming,owner){return Error(`Dateikonflikt: „${file}“ wird von „${incoming.item.name}“ (${incoming.item.id} ${incoming.version.version}) und „${owner.name}“ (${owner.projectId} ${owner.version}) beansprucht. Ein sicherer Paketwechsel ist mit den vorliegenden Quelldaten nicht nachgewiesen.`);}
// Only receives already-canonical entries in a cloned staging profile; never IPC objects.
async function applyBatch({profile,entries,catalog,installer,profiles,allowBridges=true,reviewBranches=true,onRecord=async()=>{},prepareStep,commitStep,validateFinal=true}){
 const selected=new Map(),prepared=new Map();let bytes=0,bridges=0;
 const initial=await profiles.get(profile.id);
 const add=e=>{const id=stepKey(e),old=selected.get(id);if(old&&String(old.version.id)!==String(e.version.id))throw Error('Widersprüchliche Paketversionen für '+e.item.name+'. Bitte die Versionskombination prüfen.');if(!old)selected.set(id,e);};
 entries.forEach(add);
 async function prepare(e){
  const id=stepKey(e);if(prepared.has(id))return prepared.get(id);
  const old=initial.mods.find(m=>key(m)===id);
  if(!e.force&&old&&String(old.versionId)===String(e.version.id))return null;
  const receipt=prepareStep?await prepareStep(e):await installer.prepareInstall({profile:initial,item:e.item,version:await catalog.resolveDownload({item:e.item,version:e.version})});
  prepared.set(id,receipt);bytes+=receipt.files.reduce((s,f)=>s+f.size,0);
  if(initial.gameId==='minecraft'&&e.force&&old&&String(old.versionId)===String(e.version.id)
    &&(!/^[a-f0-9]{64}$/i.test(old.hashes?.sha256||'')||old.hashes.sha256.toLowerCase()!==receipt.record.hashes?.sha256))
    throw Error('Die Reparatur von „'+e.item.name+'“ benötigt die unveränderte Originaldatei. Die Prüfsumme stimmt nicht mit der gespeicherten Version überein.');
  if(selected.size>100||bytes>512*1024*1024)throw Error('Die Paketänderung überschreitet die Vorbereitungsgrenze (100 Pakete / 512 MiB). Das bisherige Profil bleibt erhalten.');
  return receipt;
 }
 async function bridge(owner,incoming){
  if(!allowBridges||owner.source!=='thunderstore'||incoming.item.source!=='thunderstore'||selected.has(key(owner))||++bridges>16)return false;
  const source=await catalog.thunderPackages(initial.gameId,{refresh:true});if(source.stale)throw Error('Die Nachfolgeangaben sind nicht aktuell erreichbar. Der Paketwechsel wurde angehalten.');
  const item={id:owner.projectId,source:owner.source,gameId:initial.gameId,name:owner.name};
  const projected=future(initial,[...selected.values()]);
  const {versions}=await catalog.versions({item,profile:projected,checkProfile:false});
  const candidates=versions.filter(v=>compareVersions(v.version,owner.version)>0&&v.compatible!=='no'&&(v.dependencies||[]).some(d=>d.source==='thunderstore'&&d.type==='required'&&d.id===incoming.item.id&&versionMatches(incoming.version,d))).slice(0,10);
  for(const version of candidates){
   if(candidateConflict(projected,item,version))continue;
   const e={item,version,enabled:owner.enabled!==false};let receipt;
   try{receipt=await installer.prepareInstall({profile:initial,item,version:await catalog.resolveDownload(e)});}catch(error){throw Error(`Der mögliche Paketwechsel für „${owner.name}“ konnte nicht geprüft werden: ${error.message}`);}
   if(!receipt.record.metadataOnly){installer.forgetPrepared(receipt);continue;}
   prepared.set(stepKey(e),receipt);bytes+=receipt.files.reduce((s,f)=>s+f.size,0);
   const plan=await catalog.resolveInstallPlan({item,version,profile:projected});
   add(e);plan.forEach(add);return true;
  }
  return false;
 }
 try{
  const owners=new Map();
  for(const owner of initial.mods)for(const f of owner.files||[]){const p=typeof f==='string'?f:f.path,lower=p.toLowerCase();if(owners.has(lower)&&key(owners.get(lower))!==key(owner)&&!(initial.gameId==='fallout4'&&isAsset(p)))throw Error('Mehrere vorhandene Pakete beanspruchen „'+p+'“. Bitte das Profil prüfen.');owners.set(lower,owner);}
  for(let round=0;round<100;round++){
   if(selected.size>100)throw Error('Zu viele Pakete in der Änderung.');
   for(const e of selected.values())await prepare(e);
   let added=false;const incomingPaths=new Map();
   for(const [id,r] of prepared){const e=selected.get(id);for(const file of r.files){
    const lower=file.path.toLowerCase(),other=incomingPaths.get(lower);
    if(initial.gameId==='fallout4'&&isAsset(file.path))continue;
    if(other&&other!==id){const old=selected.get(other);throw collision(file.path,e,{name:old.item.name,projectId:old.item.id,version:old.version.version});}incomingPaths.set(lower,id);
    const owner=owners.get(lower);if(!owner||key(owner)===id)continue;
    const replacement=prepared.get(key(owner));
    if(replacement&&!CONFIG.test(file.path)&&!replacement.files.some(f=>f.path.toLowerCase()===lower))continue;
    if(await bridge(owner,e)){added=true;break;}throw collision(file.path,e,owner);
   }if(added)break;}
   if(added)continue;
   const plan=[...selected.values()];
   if(allowBridges)validatePlan(initial,plan);
   if(reviewBranches&&branchChanges(initial,plan).length)throw Error('Der Paketwechsel benötigt eine Vorschau mit Sicherung. Bitte die Versionskombination prüfen.');
   // Release only obsolete, hash-checked OWNED files. All receipts are scanned.
   for(const r of prepared.values()){const interim=await installer.releaseObsolete({profile:await profiles.get(profile.id),receipt:r});if(interim){const current=await profiles.get(profile.id);await profiles.update(current.id,{mods:current.mods.map(m=>m.id===interim.id?interim:m)});}}
   for(const e of plan){let current=await profiles.get(profile.id),record=current.mods.find(m=>key(m)===stepKey(e));const r=prepared.get(stepKey(e));
    if(r){record=commitStep?await commitStep(current,e,r):await installer.commitPrepared({profile:current,receipt:r});await onRecord(record,e);current=await profiles.get(profile.id);current=await profiles.update(current.id,{mods:[...current.mods.filter(m=>m.id!==record.id),record]});}
    const enabled=e.enabled!==false;
    if(record&&record.enabled!==enabled){await installer.toggle({profile:current,mod:record,enabled});current=await profiles.update(current.id,{mods:current.mods.map(m=>m.id===record.id?{...m,enabled}:m)});}
   }
   const current=await profiles.get(profile.id);if(validateFinal)validateInstalled(current);return current;
  }
  throw Error('Der Paketwechsel lässt sich nicht eindeutig auflösen.');
 }finally{for(const r of prepared.values())installer.forgetPrepared(r);}
}
module.exports={applyBatch};
