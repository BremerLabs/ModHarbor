'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {sha256,ensureNoSymlinks}=require('./safety');
const PINS=Object.freeze([
 Object.freeze({version:'0.7.8',runtime:'1.11.221',sha256:'e0da785bd00abe353d538bcfb3466051389d9ba913f26b12a3f86ff0f52a64b0',wrapper:'f4se_0_07_08/',payload:Object.freeze(require('./f4se-078.json'))}),
 Object.freeze({version:'0.7.9',runtime:'1.11.240',sha256:'48677acc460d8dca0f2f6303b0ef7fe16bdb8a97bdc37c6ffb96ec604fec1a48',wrapper:'f4se_0_07_09/',payload:Object.freeze(require('./f4se-079.json'))})
]);
// Keep the original default for internal0.1.33 callers; version-aware paths must
// choose from the actual staged/installed original hash, never a latest global.
const PIN=PINS[0],PAYLOAD=PIN.payload;
function identify(hash){return PINS.find(p=>p.sha256===hash)||null;}

// Read only the x64 PE's RT_VERSION resource. Do not guess from filenames,
// profile labels or a loose VS_FIXEDFILEINFO signature in executable bytes.
function peVersion(b){
 const fail=()=>{throw Error('Die Version von Fallout4.exe konnte nicht eindeutig gelesen werden.');};
 const span=(o,n)=>{if(!Number.isSafeInteger(o)||o<0||o+n>b.length)fail();};
 const u16=o=>(span(o,2),b.readUInt16LE(o)),u32=o=>(span(o,4),b.readUInt32LE(o));
 if(b.length<64||u16(0)!==0x5a4d)fail();
 const pe=u32(60);span(pe,24);if(u32(pe)!==0x4550||u16(pe+4)!==0x8664)fail();
 const count=u16(pe+6),opt=pe+24,optSize=u16(pe+20);span(opt,optSize);
 if(!count||count>96||optSize<136||u16(opt)!==0x20b||u32(opt+108)<3)fail();
 const sections=opt+optSize;span(sections,count*40);
 const rva=(address,size)=>{const matches=[];for(let i=0;i<count;i++){const s=sections+i*40,va=u32(s+12),bytes=u32(s+16),raw=u32(s+20);if(address>=va&&address-va+size<=bytes){const o=raw+address-va;span(o,size);matches.push(o);}}if(matches.length!==1)fail();return matches[0];};
 const baseRva=u32(opt+128),length=u32(opt+132);if(length<16||length>16*1024*1024)fail();
 const base=rva(baseRva,length),end=base+length;
 const resourceSpan=(o,n)=>{span(o,n);if(o<base||o+n>end)fail();};
 function dir(offset){const o=base+offset;resourceSpan(o,16);const n=u16(o+12)+u16(o+14);if(!n||n>512)fail();resourceSpan(o+16,n*8);return Array.from({length:n},(_,i)=>({id:u32(o+16+i*8),to:u32(o+20+i*8)}));}
 const type=dir(0).filter(x=>x.id===16);if(type.length!==1||!(type[0].to>>>31))fail();
 const versions=[];
 for(const id of dir(type[0].to&0x7fffffff)){
  if(!(id.to>>>31))fail();
  for(const lang of dir(id.to&0x7fffffff)){
   if(lang.to>>>31)fail();const entry=base+lang.to;resourceSpan(entry,16);
   const size=u32(entry+4);if(size<92||size>1024*1024)fail();const data=rva(u32(entry),size);
   const total=u16(data),valueLength=u16(data+2);if(total>size||total<92||valueLength!==52||u16(data+4)!==0)fail();
   const key=Buffer.from('VS_VERSION_INFO\0','utf16le');span(data+6,key.length);if(!b.subarray(data+6,data+6+key.length).equals(key))fail();
   const v=data+Math.ceil((6+key.length)/4)*4;if(v+52>data+total||u32(v)!==0xfeef04bd||u32(v+4)!==0x10000)fail();
   const ms=u32(v+8),ls=u32(v+12);versions.push([ms>>>16,ms&65535,ls>>>16,ls&65535].join('.'));
  }
 }
 if(!versions.length||new Set(versions).size!==1)fail();return versions[0];
}
async function checkRuntime(game,pin=PIN){
 if(!PINS.includes(pin))throw Error('Unbekannte F4SE-Laufzeitzuordnung.');
 if(game?.id!=='fallout4'||!path.isAbsolute(game.folder||''))throw Error('Fallout 4 wurde noch nicht gefunden. Bitte „Spiele erkennen“ verwenden.');
 const exe=await ensureNoSymlinks(game.folder,'Fallout4.exe',{allowMissing:false});
 const stat=await fs.lstat(exe);if(!stat.isFile()||stat.size>256*1024*1024)throw Error('Fallout4.exe ist keine unterstützte Spieldatei.');
 const found=peVersion(await fs.readFile(exe));
 if(found.split('.').slice(0,3).join('.')!==pin.runtime)throw Error(`F4SE ${pin.version} benötigt Fallout 4 ${pin.runtime}. Installiert ist ${found}. Bitte eine zur Spielversion passende F4SE-Version verwenden; dein Download bleibt erhalten.`);
 return found;
}
function mapArchive(entries,hash){
 const pin=identify(hash);
 if(!pin){if(entries.some(e=>/(?:^|\/)f4se_loader\.exe$/i.test(e.relative)))throw Error('Diese F4SE-Version oder Downloadvariante ist noch nicht für die automatische Einrichtung hinterlegt. Der geprüfte Originaldownload bleibt erhalten.');return null;}
 const mapped=[];
 for(const {relative,entry} of entries){
  if(!relative.startsWith(pin.wrapper))throw Error('Unerwartete F4SE-Archivstruktur.');
  const p=relative.slice(pin.wrapper.length);
  if(Object.hasOwn(pin.payload,p)){
   const data=entry.getData();if(data.length!==entry.header.size||sha256(data)!==pin.payload[p])throw Error('Beschädigte oder veränderte F4SE-Datei.');mapped.push({path:p,data});
  }else if(!['CustomControlMap.txt','f4se_readme.txt','f4se_whatsnew.txt',`src/f4se-${pin.version}.tar.gz`].includes(p))throw Error('Unbekannter F4SE-Archivinhalt.');
 }
 if(mapped.length!==Object.keys(pin.payload).length||!Object.keys(pin.payload).every(p=>mapped.filter(f=>f.path===p).length===1))throw Error('Das F4SE-Archiv ist unvollständig.');
 return mapped;
}
module.exports={PINS,PIN,PAYLOAD,identify,peVersion,checkRuntime,mapArchive};
