'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
const {safeFile}=require('./files');
const HF='steam-613100';
const LOADER={version:'v5.4.23.6',fileName:'BepInEx_win_x64_5.4.23.6.zip',id:'670748471',sha256:'6c57a714a892efb4e9e1fef63d608a3391f30ec984031c465404e4ee381a0755'};
function unsupported(message){const e=Error(message);e.code='HF_MANUAL_CONTENT';return e;}
function managedPlugin(data){
 if(data.length<256||data.toString('ascii',0,2)!=='MZ')return false;
 const pe=data.readUInt32LE(60);if(pe+24>data.length||data.toString('ascii',pe,pe+4)!=='PE\0\0')return false;
 const optional=pe+24,magic=data.readUInt16LE(optional),dir=optional+(magic===0x10b?96:magic===0x20b?112:0);if(dir===optional||dir+120>data.length)return false;
 const cli=data.readUInt32LE(dir+112);return cli!==0&&data.readUInt32LE(dir+116)>=72&&data.includes(Buffer.from('BepInEx'));
}
function mapHouseFiles(entries,item){
 const docs=/(?:^|\/)(?:readme(?:\.[^/]*)?|license(?:\.[^/]*)?|licence(?:\.[^/]*)?|changelog(?:\.[^/]*)?|manifest\.json|icon\.png)$/i;
 let content=entries.filter(f=>!docs.test(f.relative));
 if(!content.length)throw unsupported('Das Archiv enthält keine House-Flipper-Mod.');
 if(content.some(f=>/(?:^|\/)(?:UserSaves|Profiles|Profile\s*\d+)(?:\/|$)|\.(?:dat|sav|house)$/i.test(f.relative)))throw unsupported('Dies ist ein Spielstand oder Hausarchiv. Es wird nicht über deinen vorhandenen Spielstand kopiert; bitte die Anleitung des Autors verwenden.');
 if(content.some(f=>/\.ct$/i.test(f.relative)))throw unsupported('Dies ist eine Cheat-Engine-Tabelle. Sie muss in Cheat Engine geladen werden und ist keine automatisch kopierbare Spiel-Mod.');
 if(content.some(f=>/reshade|\.fxh?$/i.test(f.relative)))throw unsupported('Dieser Inhalt benötigt ReShade und dessen separate Einrichtung. Es ist keine BepInEx-Mod.');
 // Remove an unambiguous packaging wrapper, never a game-data/saves directory.
 const first=content[0].relative.split('/')[0];if(!/^(BepInEx|plugins|config)$/i.test(first)&&content.every(f=>f.relative.startsWith(first+'/'))&&content.some(f=>new RegExp('^'+first.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'/(BepInEx|plugins)/','i').test(f.relative)))content=content.map(f=>({...f,relative:f.relative.slice(first.length+1)}));
 const official=item.source==='github'&&item.id==='BepInEx/BepInEx';
 const slug=String(item.name||'Mod').replace(/[^a-z0-9_.-]/gi,'_').slice(0,70)||'Mod';const result=[];let plugins=0;
 for(const f of content){let relative=f.relative;const data=f.entry.getData();if(data.length!==f.entry.header.size)throw Error('Beschädigte Mod-Datei.');
  if(official){if(!/^(?:BepInEx\/core\/[^/]+\.(?:dll|xml)|winhttp\.dll|doorstop_config\.ini|\.doorstop_version)$/i.test(relative))throw unsupported('Unerwartete Datei im BepInEx-Paket: '+relative);}
  else {
   if(/^(?:plugins|config)\//i.test(relative))relative='BepInEx/'+relative;
   if(/^BepInEx\/plugins\/.+\.dll$/i.test(relative)||!/^BepInEx\//i.test(relative)&&/\.dll$/i.test(relative)){
    if(!managedPlugin(data))throw unsupported('Die DLL ist nicht als verwaltete BepInEx-Mod erkennbar. Der Installationspfad wird nicht geraten.');plugins++;if(!/^BepInEx\/plugins\//i.test(relative))relative='BepInEx/plugins/'+slug+'/'+relative;
   }else if(/^BepInEx\/config\/.+\.(?:cfg|ini|json|toml)$/i.test(relative)){
    if(data.includes(0))throw unsupported('Ungültige Konfigurationsdatei.');
   }else throw unsupported('Kein eindeutiger BepInEx-Modpfad für „'+relative+'“. ReShade, Spielstände, native DLLs und Installer benötigen eine eigene Einrichtung.');
  }
  result.push({path:relative,data});
 }
 if(!official&&!plugins)throw unsupported('Keine BepInEx-Mod-DLL erkannt.');return result;
}
async function checkRuntime(game){
 if(!game.folder)throw Error('Bitte House Flipper zuerst unter Installation mit seinem Spielordner verbinden.');
 const file=await safeFile(game.folder,'HouseFlipper.exe'),handle=await fs.open(file,'r');
 try{const header=Buffer.alloc(4096),{bytesRead}=await handle.read(header,0,header.length,0);const off=bytesRead>=64?header.readUInt32LE(60):-1;if(header.toString('ascii',0,2)!=='MZ'||off<64||off+6>bytesRead||header.toString('ascii',off,off+4)!=='PE\0\0'||header.readUInt16LE(off+4)!==0x8664)throw Error('Automatische Einrichtung unterstützt hier nur House Flipper für Windows x64.');}finally{await handle.close();}
 try{const mono=await safeFile(game.folder,'HouseFlipper_Data/Managed/Assembly-CSharp.dll');if(!(await fs.lstat(mono)).isFile())throw Error('Nicht regulär');}catch{throw Error('Die unterstützte Unity-Mono-Spielversion wurde nicht erkannt. Bitte den richtigen House-Flipper-Spielordner verbinden.');}
}
async function ensureLoader({profile,game,profiles,catalog,installOne}){
 await checkRuntime(game);const current=await profiles.get(profile.id),root=profiles.root(profile.id);
 const active=current.mods.filter(m=>m.enabled!==false),loader=active.find(m=>m.source==='github'&&m.projectId==='BepInEx/BepInEx');
 const has=async rel=>{try{return(await fs.lstat(await safeFile(root,rel))).isFile();}catch(e){if(e.code==='ENOENT')return false;throw e;}};
 if(await has('BepInEx/core/BepInEx.dll')&&await has('winhttp.dll'))return loader||null;
 if(active.some(m=>(m.files||[]).some(f=>/^BepInEx\/core\//i.test(typeof f==='string'?f:f.path))))throw Error('Im Profil ist bereits ein anderer oder unvollständiger BepInEx-Loader. Er wird nicht automatisch ersetzt.');
 const release=await catalog.request('https://api.github.com/repos/BepInEx/BepInEx/releases/tags/'+LOADER.version);const asset=release.assets?.find(a=>String(a.id)===LOADER.id&&a.name===LOADER.fileName);
 const url='https://github.com/BepInEx/BepInEx/releases/download/'+LOADER.version+'/'+LOADER.fileName;
 if(release.tag_name!==LOADER.version||release.draft||release.prerelease||!asset||asset.browser_download_url!==url||asset.digest!=='sha256:'+LOADER.sha256)throw Error('Das geprüfte offizielle BepInEx-Paket ist nicht verfügbar oder wurde verändert.');
 const item={id:'BepInEx/BepInEx',repository:'BepInEx/BepInEx',source:'github',gameId:HF,name:'BepInEx 5 · House Flipper'},version={id:LOADER.id,projectId:item.id,version:LOADER.version,fileName:LOADER.fileName,downloadUrl:url,hashes:{sha256:LOADER.sha256},compatible:'unknown',dependencies:[]};
 return installOne(current,item,version);
}
module.exports={HF,LOADER,mapHouseFiles,managedPlugin,checkRuntime,ensureLoader};
