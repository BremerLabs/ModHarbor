'use strict';
const fs=require('node:fs'),crypto=require('node:crypto');
// Receipts originate in the main-process checked DownloadLibrary. Never derive
// canonical project/file identity from an archive filename or supplied URL.
async function verifyReceipt(downloads,profile,receiptId,{projectId,version,expectedHash}={}){
 if(!downloads)throw Error('Downloadablage nicht verfügbar.');
 const r=(await downloads.list()).find(x=>x.id===receiptId);
 if(!r||r.source!=='nexus'||r.profileId!==profile.id||r.gameId!==profile.gameId||String(r.projectId)!==String(projectId)||!version||String(r.versionId)!==String(version.id)||(version.storagePath?r.nexusStoragePath!==version.storagePath:r.fileName!==version.fileName)||!/^[a-f0-9]{64}$/.test(r.sha256||'')||expectedHash&&r.sha256!==expectedHash)throw Error('Die gespeicherte Nexus-Datei passt nicht zur bestätigten Auswahl.');
 if(r.scan?.status!=='no-threat-detected')throw Error('Der gespeicherte Download benötigt eine erfolgreiche erneute Dateiprüfung.');
 const file=await downloads.file(receiptId),hash=crypto.createHash('sha256');for await(const b of fs.createReadStream(file))hash.update(b);
 if(hash.digest('hex')!==r.sha256)throw Error('Der gespeicherte Originaldownload wurde verändert.');return r;
}
module.exports={verifyReceipt};
