'use strict';
// Native picker input only. A loose managed BepInEx DLL is packaged with its
// original bytes for the same checked archive pipeline; it is never executed.
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto'),AdmZip=require('adm-zip');
const {safeArchivePath,ensureNoSymlinks}=require('./safety');
const {adapterFor}=require('./games');
async function prepare(file,gameId,dataDir){
 if(gameId==='satisfactory'&&!/\.(?:zip|smod)$/i.test(file))throw Error('Bitte die vollständige Windows-Mod als .smod- oder ZIP-Datei auswählen. Einzelne DLLs und Serverpakete eignen sich nicht für den Spielclient.');
 if(!/\.dll$/i.test(file))return {file,cleanup:async()=>{}};
 if(adapterFor(gameId)!=='bepinex')throw Error('Einzelne DLLs werden nur als verwaltete BepInEx-Mod unterstützt. Für dieses Spiel bitte das vollständige Mod-Archiv importieren.');
 if(!path.isAbsolute(file))throw Error('Ungültige eigene Datei.');const name=safeArchivePath(path.basename(file));
 const st=await fs.lstat(file);if(!st.isFile()||st.isSymbolicLink()||st.size>32*1024**2)throw Error('Eigene DLL ist ungültig oder größer als32MiB.');
 const bytes=await fs.readFile(file);if(bytes.length>32*1024**2||!require('./houseflipper-install').managedPlugin(bytes))throw Error('Diese DLL ist nicht als verwaltete BepInEx-Mod erkennbar. Native DLLs werden nicht automatisch zugeordnet.');
 const dir=await ensureNoSymlinks(dataDir,'local-imports/'+crypto.randomUUID());await fs.mkdir(dir,{recursive:true,mode:0o700});
 const stem=path.basename(name,path.extname(name)),archive=path.join(dir,stem+'.zip'),zip=new AdmZip();zip.addFile('BepInEx/plugins/'+stem+'/'+name,bytes);for(const e of zip.getEntries())e.header.time=new Date('2000-01-01T00:00:00Z');
 try{await fs.writeFile(archive,zip.toBuffer(),{flag:'wx',mode:0o600});return {file:archive,cleanup:()=>fs.rm(dir,{recursive:true,force:true})};}catch(e){await fs.rm(dir,{recursive:true,force:true});throw e;}
}
module.exports={prepare};
