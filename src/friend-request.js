'use strict';
const crypto=require('node:crypto');
const MAX_ANNOUNCEMENT=1024;
const PACKET=/^MHFR4\.([a-f0-9]{32})\.([A-Za-z0-9_-]+)$/;
const DOMAIN='ModHarbor encrypted friend request v4\n';
function requestId(packet){
 if(typeof packet!=='string'||packet.length>MAX_ANNOUNCEMENT)return null;
 const match=PACKET.exec(packet);return match?'mh-'+match[1]:null;
}
function packetKey(secret){
 if(typeof secret!=='string'||!/^[a-f0-9]{64}$/.test(secret))throw Error('Einladungsschlüssel fehlt.');
 return crypto.createHash('sha256').update(DOMAIN+'key\n').update(Buffer.from(secret,'hex')).digest();
}
function sealRequest(id,secret,reply){
 if(!/^mh-[a-f0-9]{32}$/.test(id||''))throw Error('Ungültige Anfragenkennung.');
 const values=[reply.friendDeviceId,reply.friendKey,reply.friendName,reply.mac];
 if(values.some(x=>typeof x!=='string'||x.length>180))throw Error('Ungültige Anfragedaten.');
 const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',packetKey(secret),iv);
 cipher.setAAD(Buffer.from(DOMAIN+id));
 const encrypted=Buffer.concat([cipher.update(JSON.stringify(values),'utf8'),cipher.final()]);
 const packet='MHFR4.'+id.slice(3)+'.'+Buffer.concat([iv,cipher.getAuthTag(),encrypted]).toString('base64url');
 if(!requestId(packet))throw Error('Die Freundschaftsanfrage ist zu groß.');
 return packet;
}
function openRequest(packet,secret){
 const id=requestId(packet);if(!id)throw Error('Ungültige Freundschaftsanfrage.');
 const encoded=packet.slice(packet.lastIndexOf('.')+1),bytes=Buffer.from(encoded,'base64url');
 if(bytes.length<30||bytes.toString('base64url')!==encoded)throw Error('Ungültige Freundschaftsanfrage.');
 try{
  const cipher=crypto.createDecipheriv('aes-256-gcm',packetKey(secret),bytes.subarray(0,12));
  cipher.setAAD(Buffer.from(DOMAIN+id));cipher.setAuthTag(bytes.subarray(12,28));
  const values=JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)),cipher.final()]).toString('utf8'));
  if(!Array.isArray(values)||values.length!==4||values.some(x=>typeof x!=='string'||x.length>180))throw Error();
  const [friendDeviceId,friendKey,friendName,mac]=values;
  return{id,reply:{friendDeviceId,friendKey,friendName,mac}};
 }catch{throw Error('Freundschaftsanfrage konnte nicht geprüft werden.');}
}
module.exports={sealRequest,openRequest,requestId,MAX_ANNOUNCEMENT};
