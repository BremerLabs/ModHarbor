'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
const {digest}=require('./files');

// HF2 enumerates houses in Sandbox Houses itself. The owned payload folder is
// recovery evidence; the game receives exclusive, exact-byte links at its root.
function flatManifest(id,files){
 const names=new Set(),result=[];
 for(const f of files){
  if(!/\.(?:house|png|jpe?g|webp)$/i.test(f.path))continue;
  const base=path.posix.basename(f.path),ext=path.posix.extname(base),stem=base.slice(0,-ext.length);
  const target='ModHarbor-'+id+'--'+stem.slice(0,150)+ext;
  if(names.has(target.toLowerCase()))throw new Error('Das Hausarchiv enthält gleichnamige Dateien in mehreren Unterordnern. Bitte die Häuser einzeln importieren.');
  names.add(target.toLowerCase());result.push({path:f.path,target,sha256:f.sha256,bytes:f.bytes});
 }
 return result;
}
async function stat(file){return fs.lstat(file).catch(e=>e.code==='ENOENT'?null:Promise.reject(e));}
async function sameLink(t,f){
 const source=path.join(t.final,...f.path.split('/')),target=path.join(t.root,f.target);
 const [a,b]=await Promise.all([stat(source),stat(target)]);
 return !!(a&&b&&a.isFile()&&b.isFile()&&!a.isSymbolicLink()&&!b.isSymbolicLink()&&a.dev===b.dev&&a.ino===b.ino&&b.size===f.bytes&&await digest(target)===f.sha256);
}
async function publishFlat(t,{resume=false,created=[],hook=async()=>{}}={}){
 if(t.gameId!=='houseflipper2')return;
 // Preflight every destination, then use link()'s atomic EEXIST refusal. Never
 // rename/copy over an existing house, even between the preflight and commit.
 for(const f of t.published){if(await stat(path.join(t.root,f.target))){if(!resume||!await sameLink(t,f))throw new Error('Ein Ziel-Haus ist bereits belegt oder wurde verändert. Vorhandene Dateien bleiben erhalten.');}}
 for(const f of t.published){
  if(resume&&await sameLink(t,f))continue;
  const source=path.join(t.final,...f.path.split('/')),s=await stat(source);
  if(!s?.isFile()||s.isSymbolicLink()||s.size!==f.bytes||await digest(source)!==f.sha256)throw new Error('Die geprüfte Hausdatei wurde inzwischen verändert.');
  try{await fs.link(source,path.join(t.root,f.target));}catch(e){throw new Error('Die Hausdatei konnte nicht direkt in Sandbox Houses eingerichtet werden ('+e.code+'). Vorhandene Dateien werden nicht ersetzt.');}
  created.push(f);if(!await sameLink(t,f))throw new Error('Die neue Hausdatei wurde während der Einrichtung verändert.');
  await hook('afterPublishFile',t,f);
 }
}
async function matchesFlat(t){if(t.gameId!=='houseflipper2')return true;for(const f of t.published)if(!await sameLink(t,f))return false;return true;}
async function rollbackFlat(t,created){
 if(t.gameId!=='houseflipper2')return true;
 for(const f of created)if(!await sameLink(t,f))return false;
 for(const f of created)await fs.unlink(path.join(t.root,f.target));
 return true;
}
module.exports={flatManifest,publishFlat,matchesFlat,rollbackFlat};
