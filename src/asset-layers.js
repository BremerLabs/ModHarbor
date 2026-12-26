'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
const {sha256,ensureNoSymlinks}=require('./safety');
const ASSET=/^Data\/.+\.(?:dds|nif|tri|bgsm|bgem|wav|xwm|fuz|lip|hkx|kf|swf|gfx|png|jpg|jpeg|tga|strings|dlstrings|ilstrings)$/i;
const isToolConfig=p=>typeof p==='string'&&/^Data\/Tools\/BodySlide\/(?:Config|BodySlide|OutfitStudio|BuildSelection|RefTemplates)\.xml$/i.test(p);
const isBodySlideResource=p=>typeof p==='string'&&/^Data\/Tools\/BodySlide\/(?:(?:ConversionSets|SliderSets)\/(?:[^/]+\/)*[^/]+\.osp|ShapeData\/(?:[^/]+\/)*[^/]+\.osd)$/i.test(p);
const isF4SEConfig=p=>typeof p==='string'&&/^Data\/F4SE\/Plugins\/(?:[^/]+\/)*[^/]+\.ini$/i.test(p);
const isAafXml=p=>typeof p==='string'&&/^Data\/AAF\/(?:[^/]+\/)*[^/]+\.xml$/i.test(p);
const isPlugin=p=>typeof p==='string'&&/^Data\/[^/]+\.(?:esp|esm|esl)$/i.test(p);
const isScript=p=>typeof p==='string'&&/^Data\/Scripts\/(?:[^/]+\/)*[^/]+\.pex$/i.test(p);
const isAsset=p=>typeof p==='string'&&(ASSET.test(p)||isToolConfig(p)||isBodySlideResource(p)||isF4SEConfig(p)||isAafXml(p)||isPlugin(p)||isScript(p));
function priority(v=0){if(!Number.isSafeInteger(v)||Math.abs(v)>10000)throw Error('Ungültiger Dateivorrang.');return v;}
const rank=m=>priority(m.assetPriority??0);
function view(mods,includeDisabled=false){const result=new Map(),ties=new Map();for(const m of Object.values(mods)){rank(m);if(!includeDisabled&&m.enabled===false)continue;const seen=new Set();for(const f of m.files.filter(f=>isAsset(f.path))){const k=f.path.toLowerCase();if(seen.has(k))throw Error('Doppelte Spieldatei in einer Mod.');seen.add(k);const old=result.get(k);if(!ties.has(k))ties.set(k,new Map());const ranks=ties.get(k);if(ranks.has(rank(m))&&ranks.get(rank(m))!==f.sha256)throw Error('Dateikonflikt: „'+f.path+'“ benötigt einen eindeutigen Dateivorrang.');ranks.set(rank(m),f.sha256);if(!old||rank(m)>rank(old.mod))result.set(k,{mod:m,file:f});}}return result;}
async function read(root,p){const target=await ensureNoSymlinks(root,p);return fs.readFile(target).catch(e=>e.code==='ENOENT'?null:Promise.reject(e));}
async function cached(paths,f){const data=await read(paths.base,'asset-cache/'+f.sha256);if(!data||sha256(data)!==f.sha256)throw Error('Die gesicherte Mod-Datei „'+f.path+'“ fehlt oder wurde verändert.');return data;}
async function put(paths,data,write){const h=sha256(data),p=await ensureNoSymlinks(paths.base,'asset-cache/'+h),existing=await fs.readFile(p).catch(e=>e.code==='ENOENT'?null:Promise.reject(e));if(existing){if(sha256(existing)!==h)throw Error('Die Mod-Dateisicherung wurde verändert.');}else await write(p,data);return h;}
async function migrate(paths,manifest,write){const cleanup=[];if(manifest.assetLayers===1&&manifest.toolConfigLayers===1&&manifest.bodySlideResourceLayers===1&&manifest.f4seConfigLayers===1&&manifest.aafXmlLayers===1&&manifest.pluginLayers===1&&manifest.scriptLayers===1)return cleanup;for(const m of Object.values(manifest.mods))for(const f of m.files.filter(f=>isAsset(f.path)&&(!(manifest.assetLayers===1)||isToolConfig(f.path)&&manifest.toolConfigLayers!==1||isBodySlideResource(f.path)&&manifest.bodySlideResourceLayers!==1||isF4SEConfig(f.path)&&manifest.f4seConfigLayers!==1||isAafXml(f.path)&&manifest.aafXmlLayers!==1||isPlugin(f.path)&&manifest.pluginLayers!==1||isScript(f.path)&&manifest.scriptLayers!==1))){const root=m.enabled===false?path.join(paths.base,'disabled',m.id):paths.files,b=await read(root,f.path);if(!b||sha256(b)!==f.sha256)throw Error('„'+f.path+'“ wurde außerhalb des Launchers verändert oder fehlt.');await put(paths,b,write);if(m.enabled===false)cleanup.push({path:'disabled/'+m.id+'/'+f.path,before:b,data:null});}return cleanup;}
function markLayers(manifest){manifest.assetLayers=1;manifest.toolConfigLayers=1;manifest.bodySlideResourceLayers=1;manifest.f4seConfigLayers=1;manifest.aafXmlLayers=1;manifest.pluginLayers=1;manifest.scriptLayers=1;manifest.schema=8;}
async function changes(paths,before,after,affected){const result=[];for(const k of affected){const old=before.get(k),next=after.get(k),p=old?.file.path||next?.file.path;if(!p)continue;const actual=await read(paths.files,p);if(old){if(!actual||sha256(actual)!==old.file.sha256)throw Error('„'+p+'“ wurde außerhalb des Launchers verändert oder fehlt.');}else if(actual)throw Error('Die vorhandene Datei „'+p+'“ wird nicht überschrieben.');if(old?.file.sha256===next?.file.sha256)continue;result.push({path:'files/'+p,before:actual,data:next?await cached(paths,next.file):null});}return result;}
async function install({paths,manifest,record,mapped,review,write}){
 const old=manifest.mods[record.id],before=view(manifest.mods),incoming=mapped.filter(f=>isAsset(f.path)),affected=new Set([...(old?.files||[]).filter(f=>isAsset(f.path)).map(f=>f.path.toLowerCase()),...incoming.map(f=>f.path.toLowerCase())]);
 const canonical=new Map(),owners=new Map();for(const m of Object.values(manifest.mods))for(const f of m.files.filter(f=>isAsset(f.path))){const k=f.path.toLowerCase();if(!canonical.has(k))canonical.set(k,f.path);if(m.id!==record.id){if(!owners.has(k))owners.set(k,[]);owners.get(k).push({mod:m,file:f});}}
 const provided=record.assetPriority!==undefined;let chosen=provided?rank(record):rank(old||{});const conflicts=[];for(const f of incoming){const h=sha256(f.data);for(const {mod:m,file:other} of owners.get(f.path.toLowerCase())||[]){if(conflicts.length>=40000)throw Error('Zu viele gemeinsame Dateikonflikte in einer Änderung.');conflicts.push({path:other.path,mod:m.name,modId:m.id,priority:rank(m),different:other.sha256!==h});}}
 const oldPaths=new Set((old?.files||[]).map(f=>f.path.toLowerCase()));
 const configReview=conflicts.some(c=>isToolConfig(c.path)&&c.different&&(!old?.toolConfigPriorityReviewed||!oldPaths.has(c.path.toLowerCase())));
 const resourceReview=conflicts.some(c=>isBodySlideResource(c.path)&&c.different&&(!old?.bodySlideResourcePriorityReviewed||!oldPaths.has(c.path.toLowerCase())));
 const f4seReview=conflicts.some(c=>isF4SEConfig(c.path)&&c.different&&(!old?.f4seConfigPriorityReviewed||!oldPaths.has(c.path.toLowerCase())));
 if(configReview||resourceReview||f4seReview||!provided&&conflicts.some(c=>c.different&&(!old||!oldPaths.has(c.path.toLowerCase())||c.priority===chosen))){
  if(!review)throw Error('Dateikonflikt: „'+conflicts[0].path+'“ gehört bereits zu einer anderen Mod. Dateivorrang wählen.');
  const answer=await review({name:record.name,toolConfiguration:configReview||resourceReview,f4seConfiguration:f4seReview,conflicts:conflicts.map(({different,...c})=>c)});
  if(!['incoming','existing'].includes(answer)){const error=Error('Installation abgebrochen. Der bisherige Profilstand bleibt erhalten.');error.code='INSTALL_CANCELLED';throw error;}
  if(configReview)record.toolConfigPriorityReviewed=true;if(resourceReview)record.bodySlideResourcePriorityReviewed=true;if(f4seReview)record.f4seConfigPriorityReviewed=true;const values=Object.values(manifest.mods).filter(m=>m.id!==record.id).map(rank);chosen=priority(answer==='incoming'?Math.max(0,...values)+1:Math.min(0,...values)-1);
 }
 if(old?.toolConfigPriorityReviewed&&!configReview)record.toolConfigPriorityReviewed=true;
 if(old?.bodySlideResourcePriorityReviewed&&!resourceReview)record.bodySlideResourcePriorityReviewed=true;
 if(old?.f4seConfigPriorityReviewed&&!f4seReview)record.f4seConfigPriorityReviewed=true;
 if(incoming.length||(old?.files||[]).some(f=>isAsset(f.path)))record.assetPriority=chosen;
 const cleanup=await migrate(paths,manifest,write);
 for(const f of incoming){const p=canonical.get(f.path.toLowerCase())||f.path,h=await put(paths,f.data,write);record.files.push({path:p,sha256:h,size:f.data.length});}
 return {mapped:mapped.filter(f=>!isAsset(f.path)),finish:async()=>{
  // Validate disabled as well as enabled contributor priorities, so re-enabling
  // never needs an arbitrary equal-priority winner.
  view(manifest.mods,true);markLayers(manifest);
  return [...cleanup,...await changes(paths,before,view(manifest.mods),affected)];
 }};
}
async function mutate({paths,manifest,id,enabled,remove=false,assetPriority,write}){const record=manifest.mods[id],before=view(manifest.mods),affected=new Set(record.files.filter(f=>isAsset(f.path)).map(f=>f.path.toLowerCase()));const cleanup=await migrate(paths,manifest,write);if(remove)delete manifest.mods[id];else {if(enabled!==undefined)record.enabled=enabled;if(assetPriority!==undefined)record.assetPriority=priority(assetPriority);}view(manifest.mods,true);markLayers(manifest);return [...cleanup,...await changes(paths,before,view(manifest.mods),affected)];}
async function gc(paths,manifest){try{const keep=new Set(Object.values(manifest.mods).flatMap(m=>m.files.filter(f=>isAsset(f.path)).map(f=>f.sha256)));for(const n of await fs.readdir(path.join(paths.base,'asset-cache'))){if(!/^[a-f0-9]{64}$/.test(n)||keep.has(n))continue;const p=path.join(paths.base,'asset-cache',n),s=await fs.lstat(p);if(s.isFile()&&!s.isSymbolicLink())await fs.rm(p);}}catch{/* Unused cache never affects committed files; retry cleanup later. */}}
module.exports={isToolConfig,isBodySlideResource,isF4SEConfig,isAafXml,isPlugin,isScript,isAsset,priority,rank,view,install,mutate,cached,gc};
