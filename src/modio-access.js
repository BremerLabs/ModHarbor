'use strict';
const crypto=require('node:crypto');
function apiPath(value){
 if(typeof value!=='string'||value.length>180)throw new Error('Bitte den vollständigen API-Pfad von mod.io einfügen.');
 const s=value.trim();
 if(!/^https:\/\/[ug]-[1-9][0-9]{0,11}\.modapi\.io\/v1\/?$/.test(s))throw new Error('Der API-Pfad muss wie https://u-12345.modapi.io/v1 oder https://g-12345.modapi.io/v1 aussehen. Keine Spiel-ID, Schlüssel oder Zusatzparameter eintragen.');
 return s.replace(/\/$/,'');
}
function safeError(e,key=''){
 let s=String(e?.message||e||'Unbekannter Verbindungsfehler.');
 for(const secret of [key,encodeURIComponent(key)])if(secret)s=s.split(secret).join('[entfernt]');
 return s.replace(/([?&]api_key=)[^&\s]+/gi,'$1[entfernt]').slice(0,700);
}
function binding(state){return crypto.createHash('sha256').update(JSON.stringify([state.modioApiPath,state.modioGameId,state.modioKeyEncrypted])).digest('hex');}
function connected(state){
 try{return !!state.modioKeyEncrypted&&apiPath(state.modioApiPath)===state.modioApiPath&&Number.isSafeInteger(Number(state.modioGameId))&&Number(state.modioGameId)>0&&state.modioVerification?.binding===binding(state)&&typeof state.modioVerification.checkedAt==='string';}catch{return false;}
}
async function prepare({state,payload,decrypt,encrypt,probe}){
 const next=structuredClone(state);
 if(payload.modioKey===''){
  for(const n of ['modioKeyEncrypted','modioApiPath','modioGameId','modioVerification'])delete next[n];return next;
 }
 const base=apiPath(payload.modioApiPath??state.modioApiPath);
 const supplied=payload.modioKey;
 if(supplied!==undefined&&(typeof supplied!=='string'||supplied.length>4000||/[\x00-\x1f]/.test(supplied)))throw new Error('Ungültiger mod.io-API-Schlüssel.');
 const key=supplied?.trim()||decrypt();
 if(!key)throw new Error('Bitte deinen API Key von mod.io einfügen. Ein OAuth Access Token gehört nicht in dieses Feld.');
 let result;
 try{result=await probe({modioApiPath:base,modioKey:key});}catch(e){throw new Error('mod.io konnte nicht verbunden werden: '+safeError(e,key));}
 if(!Number.isSafeInteger(result?.gameId)||result.gameId<1||result.gameId>=1e12)throw new Error('House Flipper 2 konnte nicht eindeutig zugeordnet werden.');
 next.modioApiPath=base;next.modioGameId=String(result.gameId);
 if(supplied?.trim())next.modioKeyEncrypted=encrypt(key);
 const checkedAt=new Date().toISOString();next.modioVerification={binding:binding(next),checkedAt};
 return next;
}
module.exports={apiPath,safeError,connected,prepare};
