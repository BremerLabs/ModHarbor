'use strict';
// In-memory decoding only: the unrar file-system API is never used.
const {parentPort,workerData}=require('node:worker_threads');
const fs=require('node:fs'),path=require('node:path');
const {safeArchivePath}=require('./safety');
(async()=>{
 const {limits}=workerData,bytes=Buffer.from(workerData.bytes);
 if(bytes.length>limits.download||!bytes.subarray(0,7).equals(Buffer.from([82,97,114,33,26,7,0]))&&!bytes.subarray(0,8).equals(Buffer.from([82,97,114,33,26,7,1,0])))throw Error('Keine unterstützte RAR-Datei.');
 const unrar=require('node-unrar-js'),wasmBinary=fs.readFileSync(path.join(path.dirname(require.resolve('node-unrar-js')),'js/unrar.wasm'));
 const extractor=await unrar.createExtractorFromData({data:bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),wasmBinary});
 const list=extractor.getFileList();if(list.arcHeader.flags.volume||list.arcHeader.flags.headerEncrypted)throw Error('Mehrteilige oder verschlüsselte RAR-Archive werden nicht eingerichtet.');
 const expected=new Map(),seen=new Set();let total=0,count=0;
 for(const h of list.fileHeaders){
  if(++count>limits.entries)throw Error('Das RAR-Archiv enthält zu viele Einträge.');
  const name=safeArchivePath(h.name.replace(/\/$/,''));
  if(h.flags.encrypted)throw Error('Verschlüsselte RAR-Dateien werden nicht eingerichtet.');
  if(h.flags.directory)continue;
  if(seen.has(name.toLowerCase()))throw Error('Doppelte RAR-Dateipfade.');seen.add(name.toLowerCase());
  if(!Number.isSafeInteger(h.unpSize)||h.unpSize<0||h.unpSize>limits.entry||(total+=h.unpSize)>limits.expanded||h.unpSize>1024*1024&&h.unpSize/Math.max(1,h.packSize)>limits.ratio)throw Error('RAR-Entpackgrenzen überschritten.');
  expected.set(h.name,{name,size:h.unpSize});
 }
 if(!expected.size)throw Error('Das RAR-Archiv enthält keine Dateien.');
 const result=[];let actual=0;
 for(const f of extractor.extract().files){if(f.fileHeader.flags.directory)continue;const e=expected.get(f.fileHeader.name);if(!e||!f.extraction||f.extraction.length!==e.size||(actual+=f.extraction.length)>limits.expanded)throw Error('RAR-Dateigröße oder Dateiliste ist ungültig.');expected.delete(f.fileHeader.name);result.push({relative:e.name,data:f.extraction});}
 if(expected.size)throw Error('Unvollständiges RAR-Archiv.');parentPort.postMessage({files:result});
})().catch(error=>parentPort.postMessage({error:'RAR konnte nicht sicher entpackt werden: '+String(error.message).slice(0,500)}));
