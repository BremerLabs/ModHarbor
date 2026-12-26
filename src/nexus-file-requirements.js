'use strict';
const {bindingFor}=require('./games');
const valid=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(s),numeric=s=>/^[1-9][0-9]{0,11}$/.test(String(s));
// Only official fixed read-only endpoints; user's own API key never crosses IPC.
async function fileRequirements(catalog,profile,projectId,versionId){
 const domain=bindingFor(profile.gameId,'nexus'),key=catalog.getNexusKey?.();
 if(!key)throw Object.assign(Error('Für neue dateibezogene Anforderungen bitte den eigenen Nexus-API-Schlüssel unter Einstellungen verbinden. Downloads bestätigst du weiterhin selbst im Browser.'),{requirementIssue:'access'});
 const get=tail=>catalog.request('https://api.nexusmods.com/v3/'+tail,{headers:{apikey:key,'Application-Name':'ModHarbor','Application-Version':require('../package.json').version},timeout:15000,maxBytes:2*1024**2});
 const file=(await get(`games/${domain}/mod-file-versions/${versionId}`)).data;
 if(!file||!valid(file.id)||String(file.game_scoped_id)!==String(versionId))throw Error('Nexus-Dateikennung konnte nicht bestätigt werden.');
 const [raw,material]=await Promise.all([get(`mod-file-versions/${file.id}/dependencies`),get(`mod-file-versions/${file.id}/dependencies/ranges/materialized`)]);
 if(!Array.isArray(raw.dependency_definitions)||!Array.isArray(raw.dlc_dependency_definitions)||!Array.isArray(material.dependencies)||raw.dependency_definitions.length>50||raw.dlc_dependency_definitions.length>50||material.dependencies.length!==raw.dependency_definitions.length)throw Error('Dateibezogene Anforderungen sind unvollständig.');
 const deps=[],manual=[],seen=new Set();
 for(const d of material.dependencies){if(!valid(d.id)||seen.has(d.id)||!raw.dependency_definitions.some(x=>x.id===d.id)||!Array.isArray(d.candidate_mod_files)||!d.candidate_mod_files.length||d.candidate_mod_files.length>40)throw Error('Dateianforderung enthält keine eindeutig verfügbaren Kandidaten.');seen.add(d.id);
  const candidates=new Map();
  for(const c of d.candidate_mod_files){const m=c.mod;if(!numeric(m?.game_scoped_id)||m?.game?.domain_name!==domain||!Array.isArray(c.candidate_versions)||c.candidate_versions.length>100)throw Error('Eine Dateianforderung gehört zu einem anderen Spiel oder ist unvollständig.');const pid=String(m.game_scoped_id),old=candidates.get(pid)||{projectId:pid,name:String(m.name||'Nexus Mod '+pid).slice(0,200),versionIds:[]};for(const v of c.candidate_versions){if(!numeric(v.game_scoped_id))throw Error('Ungültige Dateianforderung.');old.versionIds.push(String(v.game_scoped_id));}candidates.set(pid,old);}
  if(candidates.size!==1)throw Error('Diese Dateianforderung bietet alternative Mods an. Bitte Alternativen auf Nexus prüfen; keine davon wird automatisch ausgewählt.');
  const dep=[...candidates.values()][0];dep.versionIds=[...new Set(dep.versionIds)];if(!dep.versionIds.length)throw Error('Keine verfügbare Datei erfüllt die Nexus-Versionsvorgabe.');deps.push(dep);
 }
 for(const d of raw.dlc_dependency_definitions){if(!Array.isArray(d.dlc_targets)||!d.dlc_targets.length||d.dlc_targets.length>50)throw Error('Unvollständige DLC-Vorgabe.');manual.push({name:'DLC: '+d.dlc_targets.map(x=>String(x.name||'Unbekannt').slice(0,200)).join(' ODER '),notes:'Eine der angegebenen DLC-Alternativen muss vorhanden sein.',url:''});}
 return{deps,manual};
}
module.exports={fileRequirements};
