'use strict';

// Parse only numeric releases. Snapshots and unfamiliar constraints remain
// unverified, never silently "compatible" or rejected by a guessed ordering.
function parts(s) {
  return typeof s === 'string' && /^\d{1,9}(?:\.\d{1,9}){0,7}$/.test(s) ? s.split('.').map(Number) : null;
}
function compare(a, b) {
  for (let i=0; i<Math.max(a.length,b.length); i++) {
    const diff=(a[i]||0)-(b[i]||0);
    if (diff) return diff;
  }
  return 0;
}
function matchesToken(value, token) {
  if (token==='*') return true;
  const wildcard=/^(\d+(?:\.\d+)?)(?:\.[xX*])+$/.exec(token);
  if (wildcard) {
    const prefix=parts(wildcard[1]);
    return prefix && compare(value.slice(0,prefix.length),prefix)===0;
  }
  const m=/^(>=|<=|>|<|=|\^|~)?([\d.]+)$/.exec(token);
  const target=m && parts(m[2]);
  if (!target) return null;
  const diff=compare(value,target);
  switch (m[1]) {
    case '>=': return diff>=0;
    case '<=': return diff<=0;
    case '>': return diff>0;
    case '<': return diff<0;
    case '^': return diff>=0 && value[0]===target[0];
    case '~': return diff>=0 && value[0]===target[0] && (value[1]||0)===(target[1]||0);
    default: return diff===0;
  }
}
function checkRange(actual, spec, label, file) {
  const value=parts(actual);
  if (!value || spec===undefined) return;
  // Fabric alternatives are OR, space-separated comparisons within one
  // alternative are AND. Reject only if every alternative is ruled out.
  const ranges=Array.isArray(spec)?spec:[spec];
  const excluded=ranges.every(range=>{
    const checks=range.trim().split(/\s+/).map(t=>matchesToken(value,t));
    return !checks.includes(null) && checks.includes(false);
  });
  if (excluded) throw Error(file+' benötigt '+label+' '+ranges.join(' oder ').slice(0,160)+'. Im Profil ist '+actual+' gewählt.');
}
const object=v=>!!v && typeof v==='object' && !Array.isArray(v);
const text=v=>typeof v==='string' && !!v.trim();
function readManifest(entry, name) {
  if (!entry.header.size || entry.header.size>1024*1024) throw Error(name+' ist leer oder größer als 1 MiB.');
  try {
    const bytes=entry.getData();
    if (bytes.length!==entry.header.size) throw Error();
    const raw=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
    if (!raw.trim()) throw Error();
    return name.endsWith('.json') ? JSON.parse(raw) : raw;
  } catch {
    throw Error(name+' ist beschädigt oder ungültig.');
  }
}
function checkFabric(data,profile,loader,file) {
  if (!object(data) || typeof data.id!=='string' || !/^[a-z][a-z0-9_-]{1,63}$/.test(data.id) || !text(data.version)
      || (data.schemaVersion!==undefined && (!Number.isInteger(data.schemaVersion) || data.schemaVersion<0))) {
    throw Error(file+' enthält eine ungültige fabric.mod.json. Mod-ID, Version und Format prüfen.');
  }
  if (data.environment==='server' || data.side==='server') throw Error(file+' ist ausschließlich für Minecraft-Server bestimmt.');
  if (data.depends===undefined || data.schemaVersion===0) return;
  if (!object(data.depends)) throw Error(file+' enthält ungültige Fabric-Abhängigkeiten.');
  for (const spec of Object.values(data.depends)) {
    if (!text(spec) && !(Array.isArray(spec) && spec.length && spec.every(text))) throw Error(file+' enthält eine ungültige Fabric-Versionsregel.');
  }
  checkRange(profile.gameVersion,data.depends.minecraft,'Minecraft',file);
  if (loader==='fabric') checkRange(profile.loaderVersion,data.depends.fabricloader,'Fabric Loader',file);
}
function checkMinecraftJar(files, file, profile={}) {
  const entries=new Map(files.map(f=>[f.relative,f.entry]));
  const loader=String(profile.loader||'').trim().toLowerCase();
  const names={fabric:'fabric.mod.json',quilt:'quilt.mod.json',forge:'META-INF/mods.toml',neoforge:'META-INF/neoforge.mods.toml',legacy:'mcmod.info'};
  // Preserve multi-loader JARs. A Quilt profile can also use Fabric metadata.
  // Before Minecraft 1.20.5, NeoForge shared mods.toml with Forge.
  const game=parts(profile.gameVersion);
  const choices={
    fabric:['fabric'], quilt:['quilt','fabric'], forge:['forge','legacy'],
    neoforge:game && compare(game,[1,20,5])>=0 ? ['neoforge'] : ['neoforge','forge']
  };
  const available=Object.keys(names).filter(k=>entries.has(names[k]));
  if (!available.length) throw Error(file+' enthält keine erkennbare Fabric-, Quilt-, Forge- oder NeoForge-Modbeschreibung. Server-Plugins und unbekannte JARs werden nicht als Minecraft-Mod eingerichtet.');
  const selected=Object.hasOwn(choices,loader) ? choices[loader].find(k=>available.includes(k)) : available[0];
  if (!selected) throw Error(file+' passt nicht zum Mod-Loader '+loader+' des Profils. Gefunden: '+available.map(k=>names[k]).join(', ')+'.');
  const name=names[selected];
  const data=readManifest(entries.get(name),name);
  if (selected==='fabric') { checkFabric(data,profile,loader,file); return data; }
  if (selected==='quilt' && (!text(data?.quilt_loader?.id) || !text(data?.quilt_loader?.version))) {
    throw Error(file+' enthält eine ungültige quilt.mod.json. Mod-ID und Version prüfen.');
  }
}
module.exports={checkMinecraftJar,checkRange,matchesToken,parts};
