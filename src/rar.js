'use strict';
const {Worker}=require('node:worker_threads'),path=require('node:path');
const {safeArchivePath}=require('./safety');
const RAR_LIMITS=Object.freeze({download:64*1024*1024,entry:32*1024*1024,expanded:128*1024*1024,entries:2000,ratio:200,timeout:15000});
function rarEntries(bytes){
 if(bytes.length>RAR_LIMITS.download)return Promise.reject(Error('RAR-Dateien sind auf 64 MiB begrenzt.'));
 return new Promise((resolve,reject)=>{
  const worker=new Worker(path.join(__dirname,'rar-worker.js'),{workerData:{bytes,limits:RAR_LIMITS},resourceLimits:{maxOldGenerationSizeMb:192,maxYoungGenerationSizeMb:32,stackSizeMb:4}});let done=false;
  const finish=(error,value)=>{if(done)return;done=true;clearTimeout(timer);worker.terminate().catch(()=>{});error?reject(error):resolve(value);};
  const timer=setTimeout(()=>finish(Error('RAR-Entpackung hat das Zeitlimit erreicht.')),RAR_LIMITS.timeout);
  worker.once('error',()=>finish(Error('RAR-Entpackung wurde aus Sicherheitsgründen beendet.')));worker.once('exit',()=>{if(!done)finish(Error('RAR-Entpackung unvollständig.'));});
  worker.once('message',message=>{try{
   if(message.error)throw Error(message.error);if(!Array.isArray(message.files)||message.files.length>RAR_LIMITS.entries)throw Error('Ungültige RAR-Dateiliste.');
   let total=0;const seen=new Set();const result=message.files.map(f=>{const relative=safeArchivePath(f.relative),data=Buffer.from(f.data);if(seen.has(relative.toLowerCase())||data.length>RAR_LIMITS.entry||(total+=data.length)>RAR_LIMITS.expanded)throw Error('Ungültige RAR-Entpackgrenzen.');seen.add(relative.toLowerCase());return {relative,entry:{header:{size:data.length},getData:()=>data}};});finish(null,result);
  }catch(error){finish(error);}});
 });
}
module.exports={rarEntries,RAR_LIMITS};
