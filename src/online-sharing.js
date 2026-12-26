'use strict';
const {isGameId,assertInstallable}=require('./games');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { atomicJSON, readJSON } = require('./files');
const { ensureNoSymlinks } = require('./safety');
const { boundedManifest } = require('./groups');
const { DEVICE, GROUP } = require('./online-core');
const { validateInstalled } = require('./compatibility');

function publicKey(value) {
  try { const key=crypto.createPublicKey({key:Buffer.from(value,'base64'),type:'spki',format:'der'}); if(key.asymmetricKeyType==='ed25519'&&key.export({type:'spki',format:'der'}).toString('base64')===value)return value; } catch {}
  throw new Error('Ungültige Herausgeberkennung in der Online-Einladung.');
}
function decode(value,prefix) {
  if(typeof value!=='string'||value.length>4000||!value.trim().startsWith(prefix))throw new Error('Ungültiger Online-Code.');
  const encoded=value.trim().slice(prefix.length);
  if(!/^[A-Za-z0-9_-]+$/.test(encoded))throw new Error('Ungültiger Online-Code.');
  try{const data=JSON.parse(Buffer.from(encoded,'base64url').toString('utf8'));if(!data||Array.isArray(data)||data.schema!==2)throw Error();return data;}catch{throw new Error('Online-Code konnte nicht gelesen werden.');}
}
const encode=(prefix,data)=>prefix+Buffer.from(JSON.stringify(data)).toString('base64url');
function parseOnlineInvitation(value) {
  const d=decode(value,'MH2.');
  if(!GROUP.test(d.groupId||'')||!DEVICE.test(d.ownerDeviceId||'')||!/^[a-f0-9]{64}$/.test(d.secret||'')||!isGameId(d.gameId)||typeof d.name!=='string'||!d.name.trim()||d.name.length>120||/[\x00-\x1f]/.test(d.name))throw new Error('Die Online-Einladung enthält ungültige Gruppenangaben.');
  return{schema:2,groupId:d.groupId,ownerDeviceId:d.ownerDeviceId,publisherKey:publicKey(d.publisherKey),gameId:d.gameId,name:d.name.trim(),secret:d.secret};
}
function parseFriendCode(value) {
  const d=decode(value,'MHF2.');
  if(!GROUP.test(d.groupId||'')||!DEVICE.test(d.ownerDeviceId||'')||!DEVICE.test(d.friendDeviceId||'')||!/^[a-f0-9]{64}$/.test(d.mac||'')||d.ownerDeviceId===d.friendDeviceId)throw new Error('Ungültiger Freundscode. Bitte den Rückcode aus dem beigetretenen Launcher verwenden.');
  return{schema:2,groupId:d.groupId,ownerDeviceId:d.ownerDeviceId,friendDeviceId:d.friendDeviceId,mac:d.mac};
}
function approvalMac(secret,{groupId,ownerDeviceId,friendDeviceId}) {
  if(!/^[a-f0-9]{64}$/.test(secret||''))throw new Error('Einladungsschlüssel fehlt.');
  return crypto.createHmac('sha256',Buffer.from(secret,'hex')).update(`ModHarbor online approval v2\n${groupId}\n${ownerDeviceId}\n${friendDeviceId}`).digest('hex');
}

class OnlineSharing {
  constructor({profiles,sharing,signing,core,encrypt,decrypt,idle=async()=>{},onProgress=()=>{}}) {
    Object.assign(this,{profiles,sharing,signing,core,encrypt,decrypt,idle,onProgress});this.dataDir=profiles.dataDir;this.file=path.join(this.dataDir,'online','invitations.json');this.queue=Promise.resolve();this.operations=Promise.resolve();this.error='';
  }
  operation(fn){const job=this.operations.catch(()=>{}).then(fn);this.operations=job.catch(()=>{});return job;}
  share(id){return this.operation(()=>this.shareInternal(id));}
  join(code){return this.operation(()=>this.joinInternal(code));}
  allowFriend(id,code){return this.operation(()=>this.allowFriendInternal(id,code));}
  removeFriend(id,device){return this.operation(()=>this.removeFriendInternal(id,device));}
  detach(id){return this.operation(()=>this.detachInternal(id));}
  restore(){return this.operation(()=>this.restoreInternal());}
  // Only the verified contact service calls these methods. Renderer input can
  // never grant an arbitrary device or supply its own profile offer metadata.
  grantVerifiedPeer(profileId,deviceId){return this.operation(async()=>{
    if(!DEVICE.test(deviceId||''))throw new Error('Ungültige Freundkennung.');
    const p=await this.profiles.get(profileId),g=(await this.state()).groups[p.shared?.groupId];
    if(!g||g.role!=='owner'||g.profileId!==profileId)throw new Error('Keine eigene Online-Freigabe.');
    const data={schema:2,groupId:g.groupId,ownerDeviceId:g.ownerDeviceId,friendDeviceId:deviceId};
    return this.allowFriendInternal(profileId,encode('MHF2.',{...data,mac:approvalMac(g.secret,data)}));
  });}
  joinVerifiedOffer(offer,friendId,ownerDeviceId){return this.operation(async()=>{
    // A contact has already authenticated both devices. This local secret is
    // unused for admission and is never sent to the owner or exposed as a code.
    const result=await this.joinInternal(encode('MH2.',{schema:2,groupId:offer.groupId,ownerDeviceId,publisherKey:offer.publisherKey,gameId:offer.gameId,name:offer.name,secret:crypto.randomBytes(32).toString('hex')}));
    const profile=await this.profiles.get(result.profile.id);
    if(profile.subscription.friendId&&profile.subscription.friendId!==friendId)throw new Error('Dieses Profil gehört bereits zu einer anderen Freundschaft.');
    await this.profiles.update(profile.id,{subscription:{...profile.subscription,friendId,firstInstallRequested:!profile.subscription.revision}});
    await this.change(s=>{s.groups[offer.groupId].trustedFriendId=friendId;});
    return{profile:await this.profiles.get(profile.id),message:'Profil angenommen. Die geprüfte Installation beginnt, sobald der Profilstand angekommen ist.'};
  });}
  async state() {
    await ensureNoSymlinks(this.dataDir,'online/invitations.json');
    const stat=await fs.lstat(this.file).catch(e=>e.code==='ENOENT'?null:Promise.reject(e));
    if(!stat)return{schema:1,groups:{}};
    if(!stat.isFile()||stat.size>512*1024)throw new Error('Gespeicherte Online-Verbindungen sind beschädigt.');
    const envelope=await readJSON(this.file,null);
    try{if(envelope.schema!==1||typeof envelope.encrypted!=='string')throw Error();const bytes=Buffer.from(envelope.encrypted,'base64');const state=JSON.parse(await this.decrypt(bytes));if(state.schema!==1||!state.groups||Array.isArray(state.groups)||Object.keys(state.groups).length>100||Object.entries(state.groups).some(([id,g])=>!GROUP.test(id)||g.groupId!==id||!['owner','receiver'].includes(g.role)||!/^[a-zA-Z0-9_-]{1,100}$/.test(g.profileId||'')||!DEVICE.test(g.ownerDeviceId||'')||!/^[a-f0-9]{64}$/.test(g.secret||'')||(g.role==='owner'?(!Array.isArray(g.peers)||g.peers.length>20||g.peers.some(d=>!DEVICE.test(d))):!DEVICE.test(g.friendDeviceId||''))))throw Error();for(const group of Object.values(state.groups))publicKey(group.publisherKey);return state;}
    catch{throw new Error('Online-Einladungen können mit diesem Windows-Konto nicht entschlüsselt werden. Die vorhandene Identität bleibt erhalten.');}
  }
  change(fn) {const job=this.queue.catch(()=>{}).then(async()=>{const state=await this.state();const result=await fn(state);const plaintext=JSON.stringify(state),encrypted=await this.encrypt(plaintext);if(!Buffer.isBuffer(encrypted)||!encrypted.length||encrypted.equals(Buffer.from(plaintext)))throw new Error('Online-Einladungen konnten nicht sicher gespeichert werden.');await atomicJSON(this.file,{schema:1,encrypted:encrypted.toString('base64')});return result;});this.queue=job.catch(()=>{});return job;}
  async invitation(profileId) {
    const profile=await this.profiles.get(profileId),group=(await this.state()).groups[profile.shared?.groupId];
    if(!group||group.role!=='owner'||group.profileId!==profileId||group.publisherKey!==profile.shared.publisherKey)throw new Error('Für dieses Profil wurde noch keine Online-Freigabe eingerichtet.');
    return encode('MH2.',{schema:2,groupId:group.groupId,ownerDeviceId:group.ownerDeviceId,publisherKey:group.publisherKey,gameId:profile.gameId,name:profile.name,secret:group.secret});
  }
  async shareInternal(profileId) {
    const original=await this.profiles.get(profileId);assertInstallable(original.gameId);if(original.subscription)throw new Error('Für eigene Freigaben zuerst eine unabhängige Profilkopie erstellen.');
    await this.idle(original);validateInstalled(original);
    if(original.mods.some(m=>m.source==='local')&&!this.sharing.sharedArchives)throw new Error('Manuelle Downloads benötigen die geprüfte Originalarchiv-Freigabe.');
    const publisherKey=(await this.signing.key(profileId)).publisherKey;
    if(original.shared?.publisherKey&&original.shared.publisherKey!==publisherKey)throw new Error('Die Herausgeberkennung wurde verändert. Online-Freigabe angehalten.');
    const deviceId=await this.core.start();
    const currentState=await this.state();
    if(original.shared?.transport==='online') {
      const group=currentState.groups[original.shared.groupId];if(!group||group.profileId!==profileId||group.role!=='owner'||group.ownerDeviceId!==deviceId)throw new Error('Online-Freigabe und gespeicherte Geräteidentität stimmen nicht überein.');
      await this.core.configureFolder({id:group.groupId,role:'sendonly',peerIds:group.peers});const result=await this.sharing.publish(profileId);await this.core.scan(group.groupId);return{...result,invitation:await this.invitation(profileId),online:true};
    }
    const groupId='mh-'+crypto.randomBytes(16).toString('hex'),group={role:'owner',groupId,profileId,ownerDeviceId:deviceId,publisherKey,secret:crypto.randomBytes(32).toString('hex'),peers:[]};
    let stored=false,changed=false;
    try{
      const folder=await this.core.configureFolder({id:groupId,role:'sendonly'});
      await this.change(state=>{state.groups[groupId]=group;});stored=true;
      await this.profiles.update(profileId,{shared:{...(original.shared||{}),...(original.shared?.file?{previousFolderPublication:original.shared.file}:{}),transport:'online',groupId,file:path.join(folder,'profile.modharbor.json'),publisherKey,autoPublish:true}});changed=true;
      const result=await this.sharing.publish(profileId);await this.core.scan(groupId);this.error='';return{...result,invitation:await this.invitation(profileId),online:true,message:'Online-Freigabe erstellt. Einladungscode weitergeben und den Freundscode einmal im Launcher zulassen.'};
    }catch(e){if(changed)await this.profiles.mutate(all=>{const p=all.find(p=>p.id===profileId);if(p){if(original.shared)p.shared=original.shared;else delete p.shared;}}).catch(()=>{});if(stored)await this.change(state=>{delete state.groups[groupId];}).catch(()=>{});await this.core.removeFolder(groupId).catch(()=>{});throw e;}
  }
  async joinInternal(invitation) {
    const invite=parseOnlineInvitation(invitation);assertInstallable(invite.gameId);const deviceId=await this.core.start();
    if(invite.ownerDeviceId===deviceId)throw new Error('Dies ist deine eigene Einladung. Freunde müssen sie in ihrem eigenen Launcher öffnen.');
    const state=await this.state(),existing=state.groups[invite.groupId];
    if(existing){if(existing.role!=='receiver'||existing.publisherKey!==invite.publisherKey||existing.ownerDeviceId!==invite.ownerDeviceId)throw new Error('Diese Gruppenkennung ist bereits anders belegt.');return{profile:await this.profiles.get(existing.profileId),friendCode:await this.friendCode(existing.profileId),message:'Online-Gruppe ist bereits verbunden.'};}
    const profile=await this.profiles.create({gameId:invite.gameId,name:invite.name});let stored=false;
    try{
      const folder=await this.core.configureFolder({id:invite.groupId,role:'receiveonly',peerIds:[invite.ownerDeviceId]});
      await this.profiles.update(profile.id,{subscription:{transport:'online',file:path.join(folder,'profile.modharbor.json'),revision:'',publisherKey:invite.publisherKey,groupId:invite.groupId,ownerDeviceId:invite.ownerDeviceId}});
      await this.change(state=>{state.groups[invite.groupId]={...invite,role:'receiver',profileId:profile.id,friendDeviceId:deviceId};});stored=true;this.error='';
      return{profile:await this.profiles.get(profile.id),friendCode:await this.friendCode(profile.id),message:'Beitritt vorbereitet. Freundscode an den Herausgeber geben; er lässt dich einmal im Launcher zu.'};
    }catch(e){if(stored)await this.change(s=>{delete s.groups[invite.groupId];}).catch(()=>{});await this.core.removeFolder(invite.groupId).catch(()=>{});await this.profiles.delete(profile.id).catch(()=>{});throw e;}
  }
  async friendCode(profileId) {
    const profile=await this.profiles.get(profileId),group=(await this.state()).groups[profile.subscription?.groupId];
    if(!group||group.role!=='receiver'||group.profileId!==profileId)throw new Error('Dieses Profil hat keinen Online-Beitritt.');
    const data={schema:2,groupId:group.groupId,ownerDeviceId:group.ownerDeviceId,friendDeviceId:group.friendDeviceId};return encode('MHF2.',{...data,mac:approvalMac(group.secret,data)});
  }
  async allowFriendInternal(profileId,code) {
    const parsed=parseFriendCode(code),profile=await this.profiles.get(profileId),group=(await this.state()).groups[parsed.groupId];
    if(!group||group.role!=='owner'||group.profileId!==profileId||profile.shared?.groupId!==parsed.groupId||group.ownerDeviceId!==parsed.ownerDeviceId)throw new Error('Der Freundscode gehört nicht zu dieser Online-Freigabe.');
    const expected=Buffer.from(approvalMac(group.secret,parsed),'hex');if(!crypto.timingSafeEqual(expected,Buffer.from(parsed.mac,'hex')))throw new Error('Freundscode wurde verändert oder gehört zu einer anderen Einladung.');
    const device=await this.core.start();if(device!==group.ownerDeviceId)throw new Error('Die eigene Geräteidentität hat sich verändert. Freigabe angehalten.');
    const peers=[...new Set([...group.peers,parsed.friendDeviceId])];if(peers.length>20)throw new Error('Diese private Gruppe hat das Gerätelimit erreicht.');
    await this.core.configureFolder({id:group.groupId,role:'sendonly',peerIds:peers});
    try{await this.change(state=>{state.groups[group.groupId].peers=peers;});}catch(e){await this.core.configureFolder({id:group.groupId,role:'sendonly',peerIds:group.peers}).catch(()=>{});throw e;}
    await this.core.scan(group.groupId);return{message:'Freund zugelassen. Die Verbindung und spätere Updates laufen automatisch über ModHarbor.'};
  }
  async removeFriendInternal(profileId,deviceId) {
    if(!DEVICE.test(deviceId||''))throw new Error('Ungültige Freundkennung.');
    const p=await this.profiles.get(profileId),g=(await this.state()).groups[p.shared?.groupId];if(!g||g.role!=='owner'||g.profileId!==profileId)throw new Error('Keine eigene Online-Gruppe.');
    const peers=g.peers.filter(id=>id!==deviceId);await this.core.configureFolder({id:g.groupId,role:'sendonly',peerIds:peers});try{await this.change(s=>{s.groups[g.groupId].peers=peers;});}catch(e){await this.core.configureFolder({id:g.groupId,role:'sendonly',peerIds:g.peers}).catch(()=>{});throw e;}return{message:'Freund aus dieser Online-Freigabe entfernt. Bereits erhaltene Dateien bleiben auf seinem PC.'};
  }
  async detachInternal(profileId) {
    const state=await this.state(),group=Object.values(state.groups).find(g=>g.profileId===profileId);if(!group)return;
    await this.core.removeFolder(group.groupId);await this.change(s=>{delete s.groups[group.groupId];});
  }
  async restoreInternal() {
    const state=await this.state();if(!Object.keys(state.groups).length)return;
    const all=await this.profiles.list();for(const group of Object.values(state.groups))if(!all.some(p=>p.id===group.profileId))throw new Error('Eine gespeicherte Online-Gruppe hat kein lokales Profil. Wiederherstellung wurde angehalten.');
    const deviceId=await this.core.start();
    for(const g of Object.values(state.groups)){
      if((g.role==='owner'?g.ownerDeviceId:g.friendDeviceId)!==deviceId)throw new Error('Gespeicherte Online-Gruppe gehört zu einer anderen Geräteidentität.');
      await this.core.configureFolder({id:g.groupId,role:g.role==='owner'?'sendonly':'receiveonly',peerIds:g.role==='owner'?g.peers:[g.ownerDeviceId]});
    }
    this.error='';
  }
  async status() {
    let state;try{state=await this.state();}catch(e){return{enabled:true,error:e.message,groups:[]};}
    const entries=Object.values(state.groups);if(!entries.length)return{enabled:false,running:!!this.core.deviceId,error:this.error,groups:[]};
    let connections={};try{connections=await this.core.connections();}catch{this.error='Internetkomponente antwortet nicht. Über „Verbindung erneut starten“ wiederholen.';}
    const all=await this.profiles.list(),groups=[];
    for(const g of entries){
      const profile=all.find(p=>p.id===g.profileId);if(!profile)continue;
      const peers=(g.role==='owner'?g.peers:[g.ownerDeviceId]).map(id=>({id,connected:!!connections[id]?.connected}));
      let message=g.role==='owner'?(peers.length?`${peers.filter(p=>p.connected).length} von ${peers.length} Freunden verbunden`:'Einladung bereit · warte auf Freundscode'):'Warte auf Freigabe oder Verbindung zum Herausgeber';
      if(g.role==='receiver'){
        try{const manifest=await boundedManifest(profile.subscription.file,{verifyPublication:(raw,key)=>this.signing.verify(raw,key),expectedPublisherKey:g.publisherKey});message=manifest.revision===profile.subscription.revision?(peers[0].connected?'Verbunden · Profil aktuell':'Letzter Profilstand verfügbar · Herausgeber offline'):'Neue Zusammenstellung empfangen · Installation wartet auf die nächste Prüfung';}
        catch(e){if(e.code!=='ENOENT')message='Empfangenes Profil angehalten: '+e.message;else if(peers[0].connected)message='Verbunden · Profil wird empfangen';}
      }
      groups.push({profileId:profile.id,role:g.role,peers,message,connected:peers.some(p=>p.connected)});
    }
    return{enabled:true,running:!!this.core.deviceId,error:this.error,groups};
  }
}
module.exports={OnlineSharing,parseOnlineInvitation,parseFriendCode,approvalMac};
