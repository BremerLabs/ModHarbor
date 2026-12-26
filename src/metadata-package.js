'use strict';
// A source-declared dependency-only package, not an inferred alias by name/path.
function metadataPackage(entries,profile,item,version){
 if(item.source!=='thunderstore'||!item.id||!entries.length)return false;
 const docs=/^(?:manifest\.json|(?:readme|changelog|license|licence)(?:\.[a-z0-9]+)?|icon\.(?:png|jpg|jpeg)|(?:docs|images)\/.+\.(?:md|txt|png|jpg|jpeg))$/i;
 if(entries.some(e=>!docs.test(e.relative)))return false;
 const manifest=entries.find(e=>e.relative==='manifest.json');
 if(!manifest||manifest.entry.header.size>65536)throw Error('Das Abhängigkeitspaket hat kein gültiges Manifest.');
 let m;try{m=JSON.parse(manifest.entry.getData().toString('utf8'));}catch{throw Error('Ungültiges Paketmanifest.');}
 const identity=/^[A-Za-z0-9_]+-([A-Za-z0-9_]+)$/.exec(item.id);
 const deps=version.dependencies||[];
 if(!identity||item.gameId!==profile.gameId||m.name!==identity[1]||m.version_number!==version.version||!Array.isArray(m.dependencies)||!m.dependencies.length
 ||deps.some(d=>d.source!=='thunderstore'||d.type!=='required'||!d.id||!d.version))throw Error('Das Abhängigkeitspaket stimmt nicht mit der Quelle überein.');
 const wanted=deps.map(d=>`${d.id}-${d.version}`).sort(),actual=[...m.dependencies].sort();
 if(new Set(actual).size!==actual.length||JSON.stringify(actual)!==JSON.stringify(wanted))throw Error('Paketmanifest und veröffentlichte Abhängigkeiten stimmen nicht überein.');
 return true;
}
module.exports={metadataPackage};
