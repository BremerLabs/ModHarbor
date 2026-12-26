'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto'),{spawn}=require('node:child_process');
const {safeArchivePath}=require('./safety'),pin=require('./archive-binary.json');
async function binary(){
 const base=process.platform==='win32'&&__dirname.includes('app.asar')?path.join(process.resourcesPath,'archive-core'):path.join(__dirname,'..','vendor','7zip');
 const file=process.platform==='win32'?'7z.exe':'7zz';
 for(const n of process.platform==='win32'?['7z.exe','7z.dll']:['7zz']){
  const p=path.join(base,n),st=await fs.lstat(p);if(!st.isFile()||st.isSymbolicLink()||crypto.createHash('sha256').update(await fs.readFile(p)).digest('hex')!==pin.files[n])throw Error('Der geprüfte Archivhelfer fehlt oder wurde verändert.');
 }
 return path.join(base,file);
}
async function execute(args,maxBytes,deadline,stage='Archivdaten'){
 const exe=await binary();return new Promise((resolve,reject)=>{
  const child=spawn(exe,args,{shell:false,windowsHide:true,stdio:['ignore','pipe','pipe']}),parts=[];let length=0,err='',failure;
  const stop=e=>{failure||=e;child.kill('SIGKILL');};const timer=setTimeout(()=>stop(Error('Archivprüfung überschreitet das Zeitlimit.')),Math.max(1,deadline-Date.now()));
  child.stdout.on('data',b=>{length+=b.length;if(length>maxBytes)stop(Error(stage+': Der Archivhelfer liefert mehr Ausgabedaten als in der Dateiliste angegeben (erwartet höchstens '+maxBytes+' Byte, empfangen mindestens '+length+' Byte). Das Original bleibt erhalten.'));else parts.push(b);});child.stderr.on('data',b=>{if(err.length<4096)err+=b.toString();});
  child.once('error',e=>{clearTimeout(timer);reject(e);});child.once('close',code=>{clearTimeout(timer);if(failure)reject(failure);else if(code!==0)reject(Error('Archiv konnte nicht geprüft werden (verschlüsselt, beschädigt oder nicht unterstützt).'));else resolve(Buffer.concat(parts));});
 });
}
function parseList(text,limits,archiveBytes){
 const result=[],seen=new Set();let total=0;
 for(const block of text.trim().split(/\r?\n\r?\n/)){
  const values={};for(const line of block.split(/\r?\n/)){const match=/^([^=\r\n]+) = ?(.*)$/.exec(line);if(!match)throw Error('Ungültige Archiv-Dateiliste.');const k=match[1];if(Object.hasOwn(values,k))throw Error('Mehrdeutige Archiv-Dateiliste.');values[k]=match[2];}
  if(!values.Path)throw Error('Archivpfad fehlt.');const relative=safeArchivePath(values.Path);
  if(seen.has(relative.toLowerCase()))throw Error('Doppelte Archivpfade.');seen.add(relative.toLowerCase());if(seen.size>limits.entries)throw Error('Zu viele Archiveinträge.');
  if(values.Encrypted==='+'||values['Alternate Stream']==='+'||values['Split Before']==='+'||values['Split After']==='+'||/(?:^|\s)l[rwx-]{9}/.test(values.Attributes||'')||values['Symbolic Link']||values['Hard Link']||/^l|^.[lcbps]/.test(values.Mode||'')||/\bReparse\b/i.test(values.Attributes||''))throw Error('Verschlüsselung oder Verknüpfungen im Archiv sind nicht erlaubt.');
  if(values.Folder==='+'||/^D/.test(values.Attributes||''))continue;
  const size=Number(values.Size);if(!Number.isSafeInteger(size)||size<0||size>limits.entry||(total+=size)>limits.expanded||result.length>=limits.entries)throw Error('Archiv überschreitet die Entpackgrenzen.');
  result.push({relative,original:values.Path,size,crc:/^[a-f0-9]{8}$/i.test(values.CRC||'')?values.CRC.toLowerCase():null});
 }
 if(!result.length||total/Math.max(1,archiveBytes)>limits.ratio)throw Error('Leeres Archiv oder zu hohe Kompression.');return result;
}
async function entries(file,limits){
 const st=await fs.lstat(file);if(!st.isFile()||st.isSymbolicLink()||st.size>limits.download)throw Error('Archivdatei ungültig oder zu groß.');
 const h=await fs.open(file,'r');const sig=Buffer.alloc(8);await h.read(sig,0,8,0);await h.close();if(!(sig.subarray(0,6).equals(Buffer.from('377abcaf271c','hex'))||sig.subarray(0,6).equals(Buffer.from('526172211a07','hex'))))throw Error('Ungültige RAR/7z-Signatur.');
 const deadline=Date.now()+180000;
 const list=await execute(['l','-slt','-sccUTF-8','-p-',file],8*1024**2,deadline,'Archiv-Dateiliste'),listing=list.toString('utf8'),split=listing.indexOf('----------');if(split<0||/^Multivolume = \+/m.test(listing.slice(0,split))||/^Volumes = (?!1(?:\r?$))\d+/m.test(listing.slice(0,split))||/^Volume (?:Index|Number) = /m.test(listing.slice(0,split)))throw Error('Mehrteilige oder unbekannte Archive werden nicht unterstützt.');const records=parseList(listing.slice(split+10).trim(),limits,st.size),result=[];
 if(records.every(r=>r.crc!==null)){
  const total=records.reduce((n,r)=>n+r.size,0),data=await execute(['x','-so','-bso0','-bsp0','-bse2','-bd','-y','-p-','-mmt=2',file],total,deadline,'Entpacken');
  return splitStream(records,data);
 }
 // Some valid RAR variants omit per-file CRCs. Exact-name extraction remains
 // the conservative fallback for those archives, with one total deadline.
 for(const r of records){const data=await execute(['x','-so','-bso0','-bsp0','-bse2','-bd','-y','-p-','-spd','-mmt=2',file,'-i!'+r.original],r.size,deadline,'Entpacken von „'+r.relative+'“');if(data.length!==r.size)throw Error('Entpackte Dateigröße stimmt nicht.');result.push({relative:r.relative,entry:{header:{size:r.size},getData:()=>data}});}
 return result;
}
function splitStream(records,bytes){
 if(bytes.length!==records.reduce((n,r)=>n+r.size,0))throw Error('Entpackte Gesamtgröße stimmt nicht.');let offset=0;
 return records.map(r=>{const data=bytes.subarray(offset,offset+r.size);offset+=r.size;const crc=(require('adm-zip/util').crc32(data)>>>0).toString(16).padStart(8,'0');if(crc!==r.crc)throw Error('Archiv-Reihenfolge oder Datei-Prüfsumme stimmt nicht. Installation angehalten.');return {relative:r.relative,entry:{header:{size:r.size},getData:()=>data}};});
}
module.exports={binary,execute,parseList,splitStream,entries};
