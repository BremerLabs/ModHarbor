'use strict';
const {DOMParser}=require('@xmldom/xmldom');
const {safeArchivePath,sha256}=require('./safety');
const kids=n=>Array.from(n?.childNodes||[]).filter(x=>x.nodeType===1),one=(n,tag)=>kids(n).find(x=>x.tagName===tag),attr=(n,k,f='')=>n?.hasAttribute(k)?n.getAttribute(k):f;
const text=n=>(n?.textContent||'').trim().slice(0,12000);
const isOfficeOwnerFile=p=>/(?:^|\/)~\$[^/]+\.(?:rtf|doc|docx|xls|xlsx|ppt|pptx)$/i.test(p);
function allowed(n,names){for(const c of kids(n))if(!names.includes(c.tagName))throw Error('Nicht unterstützte FOMOD-Funktion: '+c.tagName);}
function ordered(n,tag){const a=kids(n);if(a.some(x=>x.tagName!==tag))throw Error('Ungültige FOMOD-Liste.');const order=attr(n,'order','Ascending');if(!['Ascending','Descending','Explicit'].includes(order))throw Error('Unbekannte FOMOD-Sortierung.');return order==='Explicit'?a:a.sort((x,y)=>(attr(x,'name').localeCompare(attr(y,'name'),'en'))*(order==='Descending'?-1:1));}
function relative(s,empty=false){const n=String(s||'').replace(/\\/g,'/').replace(/\/$/,'');return !n&&empty?'':safeArchivePath(n);}
function decode(b){if(b[0]===255&&b[1]===254)return b.subarray(2).toString('utf16le');if(b[0]===254&&b[1]===255)return Buffer.from(b.subarray(2)).swap16().toString('utf16le');return b.toString('utf8').replace(/^\uFEFF/,'');}
// A passive info.xml plus preview images describes a mod; it is not a chooser.
// Unknown/scripted installer contents remain unsupported rather than discarded.
function passiveEntries(entries){
 const metadata=entries.filter(e=>/(?:^|\/)fomod\//i.test(e.relative));
 if(!metadata.length)return entries;
 for(const e of metadata){const tail=e.relative.replace(/^.*?(?:^|\/)fomod\//i,'');
  if(tail.toLowerCase()==='info.xml'){if(e.entry.header.size>1024**2)throw Error('FOMOD-Metadaten zu groß.');const xml=decode(e.entry.getData());if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error('DTD/Entitäten sind in FOMOD nicht erlaubt.');let bad=false;const doc=new DOMParser({errorHandler:{warning:()=>bad=true,error:()=>bad=true,fatalError:()=>bad=true}}).parseFromString(xml,'application/xml');if(bad||doc.documentElement?.tagName!=='fomod'||kids(doc).length!==1)throw Error('Ungültige passive FOMOD-Metadaten.');}
  else if(!/\.(?:png|jpg|jpeg|gif|bmp|txt|md)$/i.test(tail))throw Error('FOMOD-Auswahldatei fehlt; unbekannte oder skriptbasierte Installationsdatei „'+e.relative+'“ benötigt eine unterstützte Einrichtung.');
 }
 return entries.filter(e=>!metadata.includes(e));
}
function parse(entries){
 // Some authors put ModuleConfig.xml directly beside the payload. Resolve
 // exactly one package root, never infer a root from the mod's name.
 const found=entries.filter(e=>/(?:^|\/)moduleconfig\.xml$/i.test(e.relative));
 if(!found.length){passiveEntries(entries);return null;}
 if(found.length!==1)throw Error('Mehrere FOMOD-Installer im Archiv.');const f=found[0];if(f.entry.header.size>1024**2)throw Error('FOMOD-XML zu groß.');const xml=decode(f.entry.getData());
 if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error('DTD/Entitäten sind in FOMOD nicht erlaubt.');let bad=false;const doc=new DOMParser({errorHandler:{warning:()=>{bad=true;},error:()=>{bad=true;},fatalError:()=>{bad=true;}}}).parseFromString(xml,'application/xml');
 if(bad||doc.documentElement?.tagName!=='config'||kids(doc).length!==1)throw Error('Ungültige FOMOD-XML.');let count=0;function bound(n,d=0){if(++count>20000||d>48)throw Error('FOMOD-Struktur zu komplex.');for(const c of kids(n))bound(c,d+1);}bound(doc.documentElement);
 const config=doc.documentElement;allowed(config,['moduleName','moduleImage','moduleDependencies','requiredInstallFiles','installSteps','conditionalFileInstalls']);
 const suffix=/(?:^|\/)fomod\/moduleconfig\.xml$/i.test(f.relative)?'fomod/moduleconfig.xml':'moduleconfig.xml';
 const prefix=f.relative.slice(0,-suffix.length);const files=new Map();for(const e of entries){if(prefix&&!e.relative.toLowerCase().startsWith(prefix.toLowerCase()))throw Error('Mehrdeutige FOMOD-Paketwurzel.');files.set(e.relative.slice(prefix.length).toLowerCase(),e);}
 const metadataOnly=files.size===1;
 return {config,files,metadataOnly,name:text(one(config,'moduleName'))||'Mod-Auswahl',xmlHash:sha256(Buffer.from(xml))};
}
function dep(node,ctx,flags){
 if(!node)return true;const tag=node.tagName;
 if(['moduleDependencies','visible','dependencies'].includes(tag)){const op=attr(node,'operator','And');if(!['And','Or'].includes(op))throw Error('Unbekannte Abhängigkeitsverknüpfung.');const values=kids(node).map(n=>dep(n,ctx,flags));return op==='And'?values.every(Boolean):values.some(Boolean);}
 // Interoperability convention documented by Wrye Bash: FOMM's own version
 // condition is not a game/runtime version check in another mod manager.
 if(tag==='fommDependency')return true;
 if(tag==='flagDependency')return (flags.get(attr(node,'flag'))||'')===attr(node,'value');
 if(tag==='fileDependency'){const file=relative(attr(node,'file')).replace(/^data\//i,'').toLowerCase(),state=attr(node,'state');if(!['Active','Inactive','Missing'].includes(state))throw Error('Unbekannter Plugin-Zustand.');return (ctx.files?.[file]||'Missing')===state;}
 if(tag==='gameDependency'||tag==='foseDependency'){
  const actual=tag==='gameDependency'?ctx.gameVersion:ctx.extenderVersion,expected=attr(node,'version');if(!actual||!/^\d+(?:\.\d+)*$/.test(actual)||!/^\d+(?:\.\d+)*$/.test(expected))throw Error('Für diese FOMOD-Bedingung ist die '+(tag==='gameDependency'?'Spielversion':'Script-Extender-Version')+' nicht verifiziert.');
  const a=actual.split('.').map(Number),b=expected.split('.').map(Number);for(let i=0;i<Math.max(a.length,b.length);i++){if((a[i]||0)!==(b[i]||0))return (a[i]||0)>(b[i]||0);}return true;
 }
 throw Error('Nicht unterstützte FOMOD-Abhängigkeit: '+tag);
}
// Diagnostics mirror the evaluator without changing its truth values. Bounded
// independently of XML bounds to avoid flooding the renderer with author input.
function dependencyReport(node,ctx,flags=new Map(),budget={left:128}){
 if(!node)return null;if(--budget.left<0)return {kind:'limit',matched:false,description:'Weitere Bedingungen: Anzeige gekürzt. Die vollständige Prüfung bleibt aktiv.',children:[]};
 const kind=node.tagName,matched=dep(node,ctx,flags),children=[];let description;
 if(['moduleDependencies','visible','dependencies'].includes(kind)){
  description=attr(node,'operator','And')==='Or'?'Mindestens eine Bedingung (ODER)':'Alle Bedingungen (UND)';
  for(const child of kids(node)){if(budget.left<0)break;children.push(dependencyReport(child,ctx,flags,budget));}
 }else if(kind==='fileDependency'){
  const file=relative(attr(node,'file')).replace(/^data\//i,''),actual=ctx.files?.[file.toLowerCase()]||'Missing',labels={Active:'aktiv',Inactive:'deaktiviert',Missing:'nicht im Profil vorhanden'};
  description=file+': benötigt „'+labels[attr(node,'state')]+'“, erkannt „'+labels[actual]+'“.';
 }else if(kind==='gameDependency'||kind==='foseDependency')description=(kind==='gameDependency'?'Fallout':'Script-Extender')+': mindestens '+attr(node,'version')+', erkannt '+(kind==='gameDependency'?ctx.gameVersion:ctx.extenderVersion)+'.';
 else if(kind==='flagDependency')description='Installer-Auswahl „'+attr(node,'flag')+'“: benötigt „'+attr(node,'value')+'“, erkannt „'+(flags.get(attr(node,'flag'))||'')+'“.';
 else description='Mod-Manager-Versionsbedingung (Interoperabilität).';
 return {kind,matched,description:description.slice(0,1800),children};
}
const types=['Required','Optional','Recommended','NotUsable','CouldBeUsable'];
function pluginType(p,ctx,flags){const d=one(p,'typeDescriptor');if(!d)return 'Optional';allowed(d,['type','dependencyType']);let t=attr(one(d,'type'),'name');const dt=one(d,'dependencyType');if(dt){allowed(dt,['defaultType','patterns']);t=attr(one(dt,'defaultType'),'name');for(const pattern of kids(one(dt,'patterns'))){if(pattern.tagName!=='pattern')throw Error('Ungültige Typbedingung.');allowed(pattern,['dependencies','type']);if(dep(one(pattern,'dependencies'),ctx,flags)){t=attr(one(pattern,'type'),'name');break;}}}if(!types.includes(t))throw Error('Unbekannter FOMOD-Optionstyp.');return t;}
function boolean(n,k){const v=attr(n,k,'false');if(!['true','false','1','0'].includes(v))throw Error('Ungültige FOMOD-Dateibedingung.');return v==='true'||v==='1';}
function fileList(n,selected=true,usable=true){
 allowed(n,['file','folder']);return kids(n).filter(x=>selected||boolean(x,'alwaysInstall')||(usable&&boolean(x,'installIfUsable'))).map(x=>{const priority=Number(attr(x,'priority','0'));if(!Number.isSafeInteger(priority)||Math.abs(priority)>1000000)throw Error('Ungültige FOMOD-Priorität.');const source=relative(attr(x,'source'),x.tagName==='folder'),hasDestination=x.hasAttribute('destination'),rawDestination=attr(x,'destination');return {folder:x.tagName==='folder',source,destination:hasDestination?relative(rawDestination,true):source,destinationFolder:hasDestination&&(!rawDestination||/[\\/]$/.test(rawDestination)),priority};});
}
function image(model,p){const filename=attr(one(p,'image'),'path');if(!filename)return '';const file=model.files.get(relative(filename).toLowerCase());if(!file||file.entry.header.size>2*1024**2)return '';const b=file.entry.getData();if(b.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')))return 'data:image/png;base64,'+b.toString('base64');if(b[0]===255&&b[1]===216&&b[2]===255)return 'data:image/jpeg;base64,'+b.toString('base64');return '';}
function evaluate(model,choices={},ctx={}){
 if(!choices||typeof choices!=='object'||Array.isArray(choices)||Object.keys(choices).length>500)throw Error('Ungültige FOMOD-Auswahl.');
 const flags=new Map(),selectedFiles=fileList(one(model.config,'requiredInstallFiles')),steps=[],errors=[],known=new Set();
 if(!dep(one(model.config,'moduleDependencies'),ctx,flags)){const error=Error('Die Voraussetzungen des FOMOD-Installers sind im gewählten Profil nicht erfüllt.');error.dependencyDetails=dependencyReport(one(model.config,'moduleDependencies'),ctx,flags);throw error;}
 let si=0;for(const step of ordered(one(model.config,'installSteps'),'installStep')){const sid='s'+si++;allowed(step,['visible','optionalFileGroups']);const visible=dep(one(step,'visible'),ctx,flags),groups=[];let gi=0;
  for(const group of ordered(one(step,'optionalFileGroups'),'group')){const id=sid+'g'+gi++;known.add(id);allowed(group,['plugins']);const kind=attr(group,'type');if(!['SelectAny','SelectAll','SelectExactlyOne','SelectAtMostOne','SelectAtLeastOne'].includes(kind))throw Error('Unbekannte FOMOD-Auswahlregel.');
   const raw=ordered(one(group,'plugins'),'plugin');const options=raw.map((p,i)=>{allowed(p,['description','image','files','conditionFlags','typeDescriptor']);return {id:id+'p'+i,name:attr(p,'name').slice(0,300),description:text(one(p,'description')),type:pluginType(p,ctx,flags),image:image(model,p)};});
   const supplied=Object.hasOwn(choices,id);let selected=supplied?choices[id]:options.filter(o=>o.type==='Required'||o.type==='Recommended').map(o=>o.id);
   if(!Array.isArray(selected)||selected.some(x=>typeof x!=='string'||!options.some(o=>o.id===x))||new Set(selected).size!==selected.length)throw Error('Manipulierte FOMOD-Auswahl.');selected=[...selected];
   if(visible){for(const o of options)if((o.type==='Required'||kind==='SelectAll')&&o.type!=='NotUsable'&&!selected.includes(o.id))selected.push(o.id);
    if(!supplied&&['SelectExactlyOne','SelectAtMostOne'].includes(kind)&&selected.length>1){const required=selected.filter(id=>options.find(o=>o.id===id).type==='Required');selected=required.length?required:selected.slice(0,1);}
    if(selected.some(id=>options.find(o=>o.id===id).type==='NotUsable'))errors.push(attr(group,'name')+': nicht verfügbare Option gewählt.');
    if((kind==='SelectExactlyOne'&&selected.length!==1)||(kind==='SelectAtMostOne'&&selected.length>1)||(kind==='SelectAtLeastOne'&&!selected.length))errors.push(attr(group,'name')+': '+({SelectExactlyOne:'genau eine',SelectAtMostOne:'höchstens eine',SelectAtLeastOne:'mindestens eine'}[kind])+' Option wählen.');
    for(let i=0;i<options.length;i++){const p=raw[i],o=options[i],chosen=selected.includes(o.id);selectedFiles.push(...fileList(one(p,'files'),chosen,o.type!=='NotUsable'));if(chosen){allowed(one(p,'conditionFlags'),['flag']);for(const flag of kids(one(p,'conditionFlags')))flags.set(attr(flag,'name'),text(flag));}}
   }else selected=[];
   groups.push({id,name:attr(group,'name').slice(0,300),kind,options,selected});
  }
  steps.push({id:sid,name:attr(step,'name').slice(0,300),visible,groups});
 }
 for(const id of Object.keys(choices))if(!known.has(id))throw Error('Unbekannte FOMOD-Auswahlgruppe.');
 const conditional=one(model.config,'conditionalFileInstalls');allowed(conditional,['patterns']);for(const pattern of kids(one(conditional,'patterns'))){if(pattern.tagName!=='pattern')throw Error('Ungültige bedingte Dateiliste.');allowed(pattern,['dependencies','files']);if(dep(one(pattern,'dependencies'),ctx,flags))selectedFiles.push(...fileList(one(pattern,'files')));}
 return {name:model.name,steps,errors,files:selectedFiles};
}
function resolveSelection(model,evaluation){
 if(evaluation.errors.length)throw Error(evaluation.errors.join('\n'));const output=new Map(),warnings=[],officeOwners=new Set();
 // Sort is stable: after ascending priority, later FOMOD collection entries
 // replace earlier entries inside this one archive. Profile ownership is checked
 // separately by Installer.commitFiles and is never relaxed here.
 for(const spec of [...evaluation.files].sort((a,b)=>a.priority-b.priority)){
  const src=spec.source.toLowerCase(),matches=[...model.files].filter(([n])=>n===src||!src||n.startsWith(src+'/'));
  if(!matches.length){warnings.push('Kein Archivinhalt für „'+spec.source+'“. Dieser Verweis wird übersprungen; es kann ein Platzhalter oder eine fehlende Datei sein.');continue;}
  for(const [name,file] of matches){
   if(isOfficeOwnerFile(file.relative)){officeOwners.add(file.relative);continue;}
   let dest;
   if(name===src){dest=spec.destination;if(spec.destinationFolder)dest=(dest?dest+'/':'')+spec.source.split('/').pop();}
   else {const suffix=file.relative.slice(file.relative.length-name.length+(src?src.length+1:0));dest=(spec.destination?spec.destination+'/':'')+suffix;}
   dest=relative(dest);if(/(?:^|\/)fomod\//i.test(dest)||/(?:^|\/)moduleconfig\.xml$/i.test(dest)||/(?:^|\/)fomod\//i.test(name)||/(?:^|\/)moduleconfig\.xml$/i.test(name)||name==='info.xml')throw Error('Installer-Metadaten sind kein Spielinhalt.');output.set(dest.toLowerCase(),{...file,relative:dest});
  }
 }
 if(officeOwners.size)warnings.push(officeOwners.size+' temporäre Office-Sperrdatei(en) aus der FOMOD-Auswahl werden nicht installiert: '+[...officeOwners].slice(0,3).join(', ')+(officeOwners.size>3?' …':'')+'. Die Originaldateien bleiben im Archiv erhalten.');
 if(!output.size){const error=Error('Die Auswahl enthält keine installierbaren Dateien. Möglicherweise fehlt das benötigte Hauptpaket. Bitte die Anforderungen des Mod-Autors prüfen.');error.warnings=[...new Set(warnings)];throw error;}return {entries:[...output.values()],warnings:[...new Set(warnings)]};
}
function selectedEntries(model,evaluation,{acknowledgeMissing=false}={}){
 const result=resolveSelection(model,evaluation);if(result.warnings.length&&!acknowledgeMissing)throw Error('Ausgelassene FOMOD-Dateien müssen vor der Installation ausdrücklich bestätigt werden.');return result.entries;
}
module.exports={passiveEntries,parse,evaluate,selectedEntries,resolveSelection,dep,dependencyReport};
