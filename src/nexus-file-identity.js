'use strict';
const {supported}=require('./archive-formats');
function storagePath(value){if(typeof value!=='string'||!/^([a-f0-9]{2}\/){3}[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value))return '';const v=value.toLowerCase(),parts=v.split('/');return parts.slice(0,3).join('')===parts[3].replace(/-/g,'').slice(0,6)?v:'';}
function matchesDownload(version,filename,chain,gameId){
 if(typeof filename!=='string'||filename.includes('/')||filename.includes('\\')||!supported(gameId,filename))return false;
 if(!Array.isArray(chain)||!chain.length||chain.length>10||!chain.every(v=>{try{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password&&(!u.port||u.port==='443')&&/(?:^|\.)(?:nexusmods\.com|nexus-cdn\.com)$/i.test(u.hostname);}catch{return false;}}))return false;
 const storage=storagePath(version.storagePath);
 if(storage){if(version.detectedExtension&&filename.toLowerCase().split('.').at(-1)!==version.detectedExtension)return false;const uuid=storage.split('/').at(-1);return chain.some(v=>{try{const path=decodeURIComponent(new URL(v).pathname).replace(/\/$/,'').toLowerCase();return path.endsWith('/'+storage)||path.endsWith('/'+uuid);}catch{return false;}});}
 return version.fileName===filename;
}
function fileIdentity(file,gameId){const storage=storagePath(file.uri),extension=typeof file.detectedFileExtension==='string'?file.detectedFileExtension.toLowerCase().replace(/^\./,''):'';if(storage)return{fileName:'',storagePath:storage,detectedExtension:/^[a-z0-9]{1,8}$/.test(extension)?extension:'',supported:!extension||supported(gameId,'file.'+extension)};return{fileName:typeof file.uri==='string'?file.uri:'',supported:supported(gameId,file.uri||'')};}
module.exports={storagePath,matchesDownload,fileIdentity};
